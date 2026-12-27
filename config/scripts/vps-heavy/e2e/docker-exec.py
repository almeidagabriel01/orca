"""Controle e limpeza de docker exec: detecção, nunca ocioso, teto por contêiner, limpeza no stop/saída e no reap.
Uso: python3 docker-exec.py [caminho do vps-heavy]"""
import json, os, stat, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED, PROCS = [], []

class Clock:
    t = time.time()
    def __getattr__(self, k): return getattr(time, k)
    def time(self): return Clock.t

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:300]}", flush=True)

def make_fake_docker(bindir: Path, log_file: Path, scan_rows: Path, cid: str):
    script = bindir / "docker"
    script.write_text(f"""#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
log = Path({str(log_file)!r})
rows_file = Path({str(scan_rows)!r})
args = sys.argv[1:]
with open(log, "a") as f: f.write(json.dumps(args) + "\\n")
if args[:2] == ["inspect", "--format"]:
    print("{cid} true")
    sys.exit(0)
if args[:2] == ["ps", "--format"]:
    print("{cid[:12]} laravel-app")
    sys.exit(0)
if args[:1] == ["exec"]:
    # scan ou kill?
    joined = " ".join(args)
    if "sed -n 's/^VPS_HEAVY_EXEC_ID=//p'" in joined:
        if rows_file.exists():
            sys.stdout.write(rows_file.read_text())
        sys.exit(0)
    if "kill -TERM" in joined:
        # registra qual exec_id foi limpo (penúltimo arg antes do prot)
        target = args[-2]
        with open(log, "a") as f: f.write(json.dumps({{"killed": target, "container": args[1]}}) + "\\n")
        sys.exit(0)
    # comando simulado de docker exec (dorme esperando sinal)
    import time
    time.sleep(30)
sys.exit(0)
""")
    script.chmod(script.stat().st_mode | stat.S_IEXEC)

def main(t: Path):
    state = t / "state"; (state / "config").mkdir(parents=True)
    bindir = t / "bin"; bindir.mkdir()
    cg = t / "cg"; cg.mkdir()
    cid = "aabbccddeeff11223344556677889900aabbccddeeff11223344556677889900"
    scope = cg / f"docker-{cid}.scope"; scope.mkdir()
    (scope / "cpu.stat").write_text("usage_usec 1000000\n")
    (scope / "memory.stat").write_text("anon 536870912\n")
    (state / "fake-mem").write_text("24000")
    (state / "fake-cpu").write_text("0.5")
    (state / "fake-ncpu").write_text("8")
    (state / "fake-total-mb").write_text("24028")
    (state / "reap-docker").write_text("1")
    log_file = t / "docker.log"
    scan_rows = t / "scan.tsv"
    make_fake_docker(bindir, log_file, scan_rows, cid)

    old_path = os.environ.get("PATH", "")
    os.environ.update(
        PATH=f"{bindir}:{old_path}",
        HEAVY_STATE_DIR=str(state),
        VPS_HEAVY_NATIVE="0",
        VPS_HEAVY_CGROUP_ROOT=str(cg),
    )
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    g["time"] = Clock()

    def deteccao_e_injecao():
        assert g["docker_exec_target"](["docker", "exec", "-i", "-e", "FOO=1", "laravel-app", "php", "artisan", "test"]) == "laravel-app"
        assert g["docker_exec_target"](["bash", "-c", "cd /srv && docker exec -it laravel-app vendor/bin/phpunit"]) == "laravel-app"
        assert g["docker_exec_target"](["pnpm", "test"]) is None
        inj = g["inject_docker_exec_id"](["docker", "exec", "-i", "laravel-app", "php", "-v"], "vh-100-1")
        assert inj[:4] == ["docker", "exec", "-e", "VPS_HEAVY_EXEC_ID=vh-100-1"], inj
        inj_sh = g["inject_docker_exec_id"](["bash", "-c", "docker exec laravel-app php artisan test"], "vh-100-2")
        assert "docker exec -e VPS_HEAVY_EXEC_ID=vh-100-2 laravel-app" in inj_sh[2], inj_sh
    check("detecta contêiner em docker exec direto e bash -c e injeta VPS_HEAVY_EXEC_ID", deteccao_e_injecao)

    def nunca_ocioso_e_cpu_conteiner():
        p = subprocess.Popen(["sleep", "30"]); PROCS.append(p)
        d = {"pid": p.pid, "status": "running", "command": "docker exec laravel-app php artisan test",
             "cwd": "/tmp", "startedAt": int(Clock.t - 2400), "lastCpuAt": int(Clock.t - 2400),
             "dockerExec": "laravel-app", "dockerExecId": f"vh-{p.pid}-1", "dockerExecActive": True}
        g["save_job"](d)
        assert not g["is_idle"](d), "docker exec ativo nunca pode ser marcado ocioso"
        assert g["holds_slot"](d), "docker exec ativo continua contando no teto"
        st = {"per": {}, "cpuS": 0.0, "peak": 0, "t": Clock.t - 5, "last": Clock.t - 2400}
        g["sample"](p.pid, p.pid, st)
        (scope / "cpu.stat").write_text("usage_usec 6000000\n")  # +5s de CPU no contêiner
        Clock.t += 5
        g["sample"](p.pid, p.pid, st)
        d2 = g["load"](p.pid)
        assert not d2["idle"], d2
        assert d2["cpuS"] >= 4.0 and d2["rssMB"] >= 500, d2
    check("docker exec nunca fica [ocioso] com contêiner ativo e contabiliza CPU/RAM do contêiner", nunca_ocioso_e_cpu_conteiner)

    def teto_por_conteiner():
        # 8 cores -> dockerExecMaxPerContainer = 2
        r1 = {"pid": 1101, "status": "running", "command": "docker exec laravel-app phpunit", "cwd": "/tmp",
              "startedAt": int(Clock.t - 60), "dockerExec": "laravel-app", "dockerExecActive": True,
              "est": {"memMB": 500, "cpu": 0.5, "durationS": 300, "samples": 2}}
        r2 = {**r1, "pid": 1102}
        w_same = {"pid": 1103, "status": "waiting", "command": "docker exec laravel-app phpunit", "cwd": "/tmp",
                  "queuedAt": int(Clock.t), "sched": 2, "dockerExec": "laravel-app",
                  "est": {"memMB": 500, "cpu": 0.5, "durationS": 300, "samples": 2}}
        w_other = {**w_same, "pid": 1104, "command": "docker exec other-app phpunit", "dockerExec": "other-app"}
        for j in (r1, r2, w_same, w_other): g["save_job"](j)
        w, _ = g["admit_walk"](["1103", "1104"], lambda _p: False, [r1, r2])
        assert w["1103"] and w["1103"]["code"] == "docker-exec" and w["1103"]["container"] == "laravel-app", w
        assert w["1104"] is None, f"outro contêiner deveria passar: {w}"
    check("limita docker exec simultâneos no mesmo contêiner sem travar outro contêiner", teto_por_conteiner)

    def kill_tree_limpa_conteiner():
        log_file.write_text("")
        p = subprocess.Popen(["sleep", "30"]); PROCS.append(p)
        eid = f"vh-{p.pid}-999"
        g["save_job"]({"pid": p.pid, "status": "running", "command": "docker exec laravel-app phpunit",
                       "cwd": "/tmp", "dockerExec": "laravel-app", "dockerExecId": eid})
        g["kill_tree"](p.pid, True)
        lines = [json.loads(l) for l in log_file.read_text().splitlines() if l.strip()]
        assert any(isinstance(x, dict) and x.get("killed") == eid and x.get("container") == "laravel-app" for x in lines), lines
    check("kill_tree (stop/timeout) limpa processo filho via VPS_HEAVY_EXEC_ID no contêiner", kill_tree_limpa_conteiner)

    def reap_limpa_orfaos():
        log_file.write_text("")
        # job vivo (pid atual como wrapper simulado) vs job morto (pid 999999) + processos protegidos
        live_id = f"vh-{os.getpid()}-555"
        dead_id = "vh-999999-111"
        g["running_jobs"] = lambda: [{"pid": os.getpid(), "status": "running", "dockerExec": "laravel-app", "dockerExecId": live_id}]
        scan_rows.write_text("\n".join([
            f"1\t0\t{dead_id}\t/sbin/init",
            f"42\t1\t{dead_id}\tphp-fpm: master process",
            f"43\t1\t{dead_id}\tmysqld --datadir=/var/lib/mysql",
            f"55\t1\t{live_id}\tphp vendor/bin/phpunit",
            f"77\t1\t{dead_id}\tphp vendor/bin/phpunit --filter=SlowTest",
        ]) + "\n")
        dry = g["reap_scan"](True)
        dx = [e for e in dry if e["rule"] == "docker-exec"]
        assert len(dx) == 1 and dx[0]["pid"] == 77 and dx[0]["execId"] == dead_id, dx
        g["reap_scan"](False)
        lines = [json.loads(l) for l in log_file.read_text().splitlines() if l.strip()]
        assert any(isinstance(x, dict) and x.get("killed") == dead_id for x in lines), lines
        assert not any(isinstance(x, dict) and x.get("killed") == live_id for x in lines), lines
    check("reap detecta e limpa apenas órfãos de jobs mortos, preservando PID 1, php-fpm, mysqld e jobs vivos", reap_limpa_orfaos)

with tempfile.TemporaryDirectory() as d:
    try: main(Path(d))
    finally:
        for p in PROCS:
            try: p.kill(); p.wait()
            except OSError: pass
sys.exit(1 if FAILED else 0)
