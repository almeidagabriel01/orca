"""E2E que espera só a vaga do grupo e2e vai sozinho ao Mac livre (21/12/2026: o 2297129 esperou 1 h com o Mac vazio).
Sem rede: o `ssh` falso roda o lado do Mac aqui, com o estado do "Mac" em outra pasta.
Uso: python3 mac-grupo.py [caminho do vps-heavy]"""
import fcntl, json, os, runpy, shutil, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path
from mac_passada import passada

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:800]}"), flush=True)
    if not cond: FAILED.append(name)
def until(f, s):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(0.2)
    return False

FAKE_SSH = r'''#!/usr/bin/env python3
import os, subprocess, sys
if "mac-fake" not in sys.argv: sys.exit(255)
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"]}
sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env=env).returncode)
'''

def main(t):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_, mark = home / ".local/bin", t / "mark"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac / "config", mark): d.mkdir(parents=True, exist_ok=True)
    for d in (state, mac):
        for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (d / k).write_text(str(v))
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    (bin_ / "ssh").write_text(FAKE_SSH); (bin_ / "ssh").chmod(0o755)
    (bin_ / "orca").write_text("#!/usr/bin/env bash\n[ \"$2\" = lease ] || exit 0\necho '{\"id\":\"j'$$'\",\"status\":\"waiting\"}'\n"
                               "echo '{\"id\":\"j'$$'\",\"status\":\"running\"}'\nexec sleep 120\n")
    (bin_ / "orca").chmod(0o755)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac),
           "MARK": str(mark), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_NATIVE": "1"}
    os.environ.update(env)
    repo = home / "orca/workspaces/app/cestinha"
    (repo / "scripts").mkdir(parents=True)
    (repo / "scripts/e2e.sh").write_text('#!/usr/bin/env bash\npwd > "$MARK/pwd"\n')
    (repo / "scripts/e2e.sh").chmod(0o755)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", "git@example.invalid:time/cestinha.git"], check=True)
    subprocess.run(["git", "clone", "-q", str(repo), str(home / "roots/cestinha")], check=True)
    subprocess.run(["git", "-C", home / "roots/cestinha", "remote", "set-url", "origin", "https://example.invalid/time/cestinha.git"], check=True)
    lock = t / "mac-sim-lock"; lock.write_text("")
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macRoots": [str(home / "roots")],
              "macMirrorRoot": str(t / "mirrors"), "macLocks": [str(lock)], "macMoveRepos": ["time/cestinha"], "macPrepRetryS": 1, "macCopyMaxKB": 1024, "macCheckTimeoutS": 60, "macProbeGapS": 0,
              "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-nunca-casa"},
              "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}
    (mac / "config/native.json").write_text(json.dumps({"nativeQueue": False, "brake": {"enabled": False}}))  # a carga real daqui não é a do Mac
    def conf_set(**kw): (state / "config/native.json").write_text(json.dumps({**native, **kw}))
    conf_set()
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))["mac_pass"].__globals__; move = passada(s)

    def job(argv, **kw):  # job esperando só a vaga do grupo e2e (direto no estado, para o mac_move)
        d = {"pid": 4242, "status": "waiting", "cwd": str(repo), "argv": argv, "command": " ".join(argv), "lastWait": "group",
             "queuedAt": time.time(), "est": {"samples": 3, "durationS": 600, "memMB": 500, "cpu": 1}, **kw}
        (state / "jobs/4242.json").write_text(json.dumps(d))
    gm = lambda **kw: move("4242", {**s["native_conf"](), **kw})
    job(["bash", "-c", "scripts/e2e.sh"])
    req, why = gm()
    ok("repo em macMoveRepos, Mac livre: pede o move-host pelo espelho", req and req["mirror"] and req["auto"] and why is None, (req, why))
    ok("macMoveGroups e macMoveAll desligados: fica", gm(macMoveGroups=[], macMoveAll=False) == (None, "macMoveAll desligado"))
    ok("repo fora de macMoveRepos: fica, com o motivo", gm(macMoveRepos=[]) == (None, "repositório fora de macMoveRepos"))
    def aviso(argv, **kw):  # o que o stderr diz ao enfileirar, sem esperar a vez
        conf, d = {**s["native_conf"](), **kw}, {"command": " ".join(argv), "cwd": str(repo), "argv": argv, "group": "e2e"}
        data, why = s["mac_elig"](conf, argv, d); return None if data else s["mac_stay"](conf, argv, d, why)
    fora = Path(tempfile.mkdtemp(dir="/tmp", prefix="vh-grupo-fora-"))
    try:
        (fora / "p.sh").write_text("scripts/e2e.sh\n"); (fora / "grande").write_bytes(b"x" * (2 << 20)); (fora / "q.sh").write_text(f"scripts/e2e.sh < {fora}/grande\n")
        job(["bash", f"{fora}/p.sh"], group="e2e"); ok("script de /tmp: vai junto", gm()[0] is not None, gm())
        got = aviso(["bash", f"{fora}/q.sh"]) or ""
        ok("aviso ao enfileirar: arquivo grande demais, com o conserto", f"{fora}/grande: maior que macCopyMaxKB. Conserto: " in got, got)
        got = aviso(["npx", "playwright", "test", "--output", f"{fora}/r"]) or ""
        ok("aviso ao enfileirar: saída fora da worktree", f"grava em {fora}/r" in got and f"Conserto: grave ao lado do script ou dentro de {repo}" in got, got)
        ok("aviso: job que pode ir não avisa", aviso(["bash", "-c", "scripts/e2e.sh"]) is None)
        ok("aviso: job que nunca iria ao Mac não avisa", aviso(["bash", f"{fora}/q.sh"], macMoveRepos=[]) is None)
        r = subprocess.run([str(SCRIPT), "--no-dedupe", "--group", "e2e", "--", "bash", f"{fora}/q.sh"], cwd=repo, env=env, capture_output=True, text=True, timeout=60)
        ok("aviso sai no stderr e o job roda na VPS", r.returncode == 0 and "este job não pode ir ao Mac: " in r.stderr, r.stderr[-600:])
        linha = json.loads((state / "history.jsonl").read_text().splitlines()[-1]); (state / "history.jsonl").unlink()
        ok("a linha do histórico diz por que não foi ao Mac", any("macCopyMaxKB" in w for w in linha.get("macWhy") or []), linha)
    finally: shutil.rmtree(fora)
    def docker(*gb):  # VM do Docker do Mac: 8 GB, com estes contêineres
        rows = "".join(f"c{i} {g}GiB / 7.8GiB\\n" for i, g in enumerate(gb))
        (bin_ / "docker").write_text(f'#!/usr/bin/env bash\n[ "$1" = info ] && echo 8589934592\n[ "$1" = stats ] && printf "{rows}"\nexit 0\n')
        (bin_ / "docker").chmod(0o755)
    portao = lambda *parts: ["bash", "-c", "scripts/e2e.sh supabase", "x", *parts]
    um, dois = portao("e2e/a.e2e.ts e2e/b.e2e.ts"), portao("e2e/a.e2e.ts e2e/b.e2e.ts", "e2e/c.e2e.ts e2e/d.e2e.ts")
    real = {"samples": 1, "durationS": 2557, "memMB": 10347, "cpu": 1}  # o 3550917: 10,3 GB somando navegador, build e contêiner
    ran = lambda **kw: json.dumps({"t": int(time.time()), "familyVersion": 1, "proj": "x", "rc": 0, "durationS": 900, "cpu": 1, **kw}) + "\n"
    key = lambda argv: s["job_key"]({"argv": argv, "command": " ".join(argv), "cwd": str(repo)})
    docker(1.3)
    job(um, est=real)
    ok("caso real: 10,3 GB no total, 6,7 GB livres no Docker, sem histórico: vai (vale o padrão por parte)", gm()[0] is not None, gm())
    (state / "history.jsonl").write_text(ran(k="outro", memMB=3000, dockerMB=1200, stack="supabase", parts=1))
    docker(5.5)  # livre: 8 − 5,5 − 0,5 de folga = 2,0 GB
    ok("uma parte de 1,2 GB, medida em outro job da mesma pilha, cabe em 2,0 GB: vai", gm()[0] is not None, gm())
    job(dois, est=real)
    req, why = gm()
    ok("duas partes não cabem em 2,0 GB: ficam, com o motivo", req is None and "memória do Docker do Mac: o job usa 2.3 GB em contêineres, livre 2.0 GB de 8.0 GB" in (why or ""), why)
    job(um, est=real)
    with (state / "history.jsonl").open("a") as f: f.write(ran(k=key(um), memMB=9000, dockerMB=2500, stack="supabase", parts=1))
    ok("a medida do próprio comando vale mais que a da pilha", "o job usa 2.4 GB em contêineres" in (gm()[1] or ""), gm())
    (mac / "history.jsonl").write_text(ran(k=key(um), memMB=2000, real=True, dockerMB=1100, stack="supabase", parts=1))
    ok("a medida do Mac vale mais que a da VPS: vai", gm()[0] is not None, gm())
    (mac / "fake-total-mb").write_text("16000"); (mac / "fake-mem").write_text("7000")  # margem de ~2,4 GB: livres ~4,5 GB
    ok("macOS com 4,5 GB livres recebe 2 GB de fora do Docker + 1,1 GB da VM, não os 10,3 GB", gm()[0] is not None, gm())
    (mac / "fake-mem").write_text("4500")
    ok("macOS sem lugar para a parte dele: fica", "memória: precisa de" in (gm()[1] or ""), gm())
    (mac / "fake-mem").write_text("200000"); (mac / "fake-total-mb").write_text("256000")
    (mac / "history.jsonl").unlink(); (state / "history.jsonl").unlink()
    young = {"status": "running", "startedAt": time.time(), "dockerNeed": 1200, "dockerMB": 200}
    ok("job que acabou de começar no Mac reserva o que ainda vai pôr no Docker; o antigo, não",
       s["docker_pending"]([young, {**young, "startedAt": time.time() - 3600}, {**young, "status": "waiting", "dockerMB": 0}]) == 2200)
    (bin_ / "docker").unlink()
    job(["bash", "-c", "scripts/e2e.sh"], lastWait="order")
    r = gm(); ok("pesado atrás de outros na ordem, Mac livre: vai", r[0] is not None, r)
    job(["bash", "-c", "scripts/e2e.sh"], lastWait="ramp")
    ok("espera de segundos, que não é de recurso: nada", gm() == (None, None))
    heavy = subprocess.Popen(["vps-heavy", "60"], executable="/bin/sleep")  # o ls de lá só mostra job vivo da fila
    porta = {"pid": heavy.pid, "status": "running", "group": "e2e", "startedAt": int(time.time()), "command": "x", "cwd": str(repo), "argv": ["x"], "ports": [4310], "queuedAt": int(time.time()), "slot": 1, "v": 3, "sched": 9, "est": {"samples": 3, "durationS": 600, "memMB": 500, "cpu": 1}}
    (mac / "jobs").mkdir(exist_ok=True); (mac / f"jobs/{heavy.pid}.json").write_text(json.dumps(porta)); (mac / "config/native.json").write_text(json.dumps({"nativeQueue": False, "brake": {"enabled": False}, "tune": {"endToEndMax": 4}}))
    ready = lambda ports: s["mac_ready"](s["native_conf"](), "mac-fake", {"pid": 1, "ports": ports, "command": "x", "argv": ["x"], "cwd": str(repo), "est": {"samples": 3, "memMB": 1, "cpu": 0, "durationS": 9}})
    ok("a porta do job já é de um que roda no Mac: não vai", "a porta 4310 é de um job que já está no Mac" in ready([4310]), ready([4310]))
    ok("outra porta: vai", ready([4791]) == [], ready([4791]))
    heavy.kill(); heavy.wait(); (mac / f"jobs/{heavy.pid}.json").unlink(missing_ok=True); (mac / "config/native.json").write_text(json.dumps({"nativeQueue": False, "brake": {"enabled": False}}))
    job(["npx", "vitest", "run"], lastWait="cpu")
    ok("espera CPU e macMoveAll desligado: fica", gm(macMoveAll=False) == (None, "macMoveAll desligado"))
    job(["bash", "-c", "scripts/e2e.sh"])
    with open(lock) as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        req, why = gm()
    ok("trava do simulador no Mac não barra quem não usa simulador", req is not None, why)
    (mac / "jobs").mkdir(exist_ok=True)
    (state / "jobs/4242.json").unlink()

    # de ponta a ponta: um e2e roda na VPS; o segundo espera só a vaga do grupo e vai sozinho ao Mac
    conf_set(macMoveRepos=[])  # fora da lista: máquina ocupada não manda o 1º ao Mac
    holder = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--here", "--group", "e2e", "--", "sleep", "60"], cwd=repo, env=env,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        ok("o 1º e2e roda na VPS", until(lambda: (json.loads((state / f"jobs/{holder.pid}.json").read_text()) if (state / f"jobs/{holder.pid}.json").exists() else {}).get("status") == "running", 30))
        w = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--", "bash", "-c", "scripts/e2e.sh"], cwd=repo, env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        ls = lambda: {j["pid"]: j for j in json.loads(subprocess.run([str(SCRIPT), "ls", "--json"], capture_output=True, text=True, env=env).stdout)["jobs"]}
        seen = until(lambda: "não vai ao Mac: repositório fora de macMoveRepos" in (ls().get(w.pid, {}).get("reason") or ""), 30)
        ok("ls mostra por que não vai ao Mac", seen, ls().get(w.pid))
        os.killpg(w.pid, 15); w.wait(20); conf_set()  # a lista vale para quem entra
        w = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--", "bash", "-c", "scripts/e2e.sh"], cwd=repo, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        rc = w.wait(90)
        pwd = (mark / "pwd").read_text().strip() if (mark / "pwd").exists() else ""
        ok("na lista: vai sozinho ao Mac, roda no espelho e devolve 0", rc == 0 and pwd.startswith(str(t / "mirrors")), (rc, pwd, w.stderr.read().decode()[-600:]))
        ok("o 1º e2e segue na VPS", holder.poll() is None)
        holder.kill(); holder.wait(); (mark / "pwd").unlink(missing_ok=True)
        argv = ["bash", "-c", "scripts/e2e.sh", "x"]; k = key(argv)
        (state / "history.jsonl").write_text(ran(k=k, proj="app", memMB=500, durationS=900) + json.dumps({"t": int(time.time()), "kind": "mac-run", "k": k, "proj": "app", "runS": 5}) + "\n")
        r = subprocess.run([str(SCRIPT), "--no-dedupe", "--", *argv], cwd=repo, env=env, capture_output=True, text=True, timeout=90)
        pwd = (mark / "pwd").read_text().strip() if (mark / "pwd").exists() else ""
        ok("VPS livre: o e2e vai ao Mac porque termina antes lá", r.returncode == 0 and pwd.startswith(str(t / "mirrors")), (r.returncode, pwd, r.stderr[-600:]))
    finally:
        if holder.poll() is None: holder.kill()

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-grupo-"))
    try: main(t)
    finally:
        subprocess.run(["pkill", "-f", f"{t}"], capture_output=True)
        shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
