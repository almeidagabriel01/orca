"""Job em leque (node --test, vitest): a fila mede a CPU real do escopo, limita o espalhamento à parte do job e, sob fila de CPU
com alguém esperando, põe CPUQuota no job culpado em vez de só barrar os outros. Estado temporário, relógio real.
Uso: python3 cpu-teto.py [caminho do vps-heavy]   (as partes com systemd rodam só se `systemd-run --user` funcionar)"""
import json, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path

sys.dont_write_bytecode = True
SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED = []

def check(name, fn):
    try: r = fn(); print(("SKIP " if r == "skip" else "PASS ") + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:300]}", flush=True)

def systemd_ok():
    if not shutil.which("systemd-run"): return False
    os.environ.setdefault("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")
    return subprocess.run(["systemd-run", "--user", "--scope", "--quiet", "--collect", "true"], capture_output=True).returncode == 0

def main(t):
    state = t / "state"; (state / "config").mkdir(parents=True)
    os.environ.update(HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="0")
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    g["hardware"], g["max_jobs"] = (lambda: (12, 48000)), (lambda: 8)
    JOBS, LOG = Path(g["JOBS"]), Path(g["Q"]) / "brake.log"
    def job(pid, got, est=2.75, **kw):
        d = {"pid": pid, "status": "running", "command": f"bash -c node --test {pid}", "cwd": "/tmp/x", "startedAt": time.time() - 300,
             "est": {"cpu": est, "memMB": 800, "durationS": 59, "samples": 0}, "cpuNow": got, "cg": f"/sys/fs/cgroup/x/vh{pid}-1.scope", **kw}
        (JOBS / f"{pid}.json").write_text(json.dumps(d)); return d
    logs = lambda ev: [json.loads(l) for l in LOG.read_text().splitlines() if json.loads(l)["ev"] == ev] if LOG.exists() else []
    me = os.getpid()  # alive() e is_wrapper(): o próprio teste faz papel de wrapper
    g["is_wrapper"] = lambda p: True

    def share():
        d = {"pid": 1, "est": {"cpu": 2.75}}
        assert g["cpu_share"](d, run=[], waiting=8) == 2.75, "8 esperando: a estimativa vale (12/9 < 2,75)"
        assert g["cpu_share"](d, run=[], waiting=0) == 12, "sozinho e sem fila: a máquina toda"
        assert g["cpu_share"]({"pid": 1, "est": {"cpu": 0.5}}, run=[{"pid": 2}, {"pid": 3}], waiting=1) == 3, "4 pesados: 12/4"
        assert g["cpu_share"]({"pid": 1}, run=[], waiting=99) == 1.5, "fila enorme: divide pelo teto (8), não por 100 (a CPU ficaria ociosa)"
        g["max_jobs"] = lambda: 40
        assert g["cpu_share"]({"pid": 1}, run=[], waiting=99) == 1, "teto alto e fila enorme: no mínimo 1"
        g["max_jobs"] = lambda: 8
    check("parte de CPU do job: estimativa ou núcleos ÷ pesados", share)

    def spread():
        sl, env = g["spread_limit"], {}
        assert sl(["bash", "-c", "npx tsc && node --test $(cat l) > /tmp/o 2>&1"], 2.75, env)[2] == "npx tsc && node --test --test-concurrency=2 $(cat l) > /tmp/o 2>&1"
        assert env["VITEST_MAX_WORKERS"] == env["VITEST_MAX_FORKS"] == env["VITEST_MAX_THREADS"] == env["VPS_HEAVY_CPUS"] == "2"
        assert sl(["node", "--test", "a.js"], 3, {}) == ["node", "--test", "--test-concurrency=3", "a.js"]
        assert sl(["/usr/bin/node", "--import", "tsx", "--test", "x"], 3, {})[0] == "/usr/bin/node", "argv com valor de opção solto: não mexe no lugar errado"
        assert sl(["bash", "-c", "node --import tsx --test src/*.test.ts;echo"], 4, {})[2] == "node --import tsx --test --test-concurrency=4 src/*.test.ts;echo"
        e2 = {"VITEST_MAX_WORKERS": "6"}
        assert sl(["node", "--test", "--test-concurrency=8", "a"], 2, e2) == ["node", "--test", "--test-concurrency=8", "a"] and e2["VITEST_MAX_WORKERS"] == "6", "o que o dono escreveu vale"
        for keep in (["node", "script.js", "--test"], ["bash", "-c", "node script.js --test"], ["bash", "-c", "mynode --test x"], ["npx", "tsc"]):
            assert sl(keep, 2, {}) == keep, keep
        assert sl(["node", "--test"], 0.4, {}) == ["node", "--test", "--test-concurrency=1"], "nunca abaixo de 1"
        assert env["GRADLE_OPTS"] == "-Dorg.gradle.workers.max=2", env
        e3 = {"GRADLE_OPTS": "-Xmx2g"}; sl(["./gradlew", "assembleDebug"], 3, e3); assert e3["GRADLE_OPTS"] == "-Xmx2g -Dorg.gradle.workers.max=3", e3
        e4 = {"GRADLE_OPTS": "-Dorg.gradle.workers.max=8"}; sl(["./gradlew"], 3, e4); assert e4["GRADLE_OPTS"] == "-Dorg.gradle.workers.max=8", "o que o dono escreveu vale"
    check("node --test, vitest e gradle abrem só a parte do job; argumento de script e escolha do dono não mudam", spread)

    def gradle():
        burn = "import time\nwhile True: pass"
        # daemon de verdade é órfão (pai = init): não pode ser filho deste teste, que tem "vps-heavy" no argv e passa por wrapper
        dpid = int(subprocess.run(["bash", "-c", f"{sys.executable} -c '{burn}' org.gradle.launcher.daemon.bootstrap.GradleDaemon >/dev/null 2>&1 & echo $!"], capture_output=True, text=True).stdout)
        client = subprocess.Popen(["bash", "-c", "sleep 30; : ./gradlew assembleDebug"])
        other = subprocess.Popen(["bash", "-c", "sleep 30; : npx tsc"])
        try:
            for c, want in ((client, True), (other, False)):
                job(me, 0.0, cg=""); st = {"per": {}, "cpuS": 0.0, "peak": 0, "t": time.time(), "last": time.time()}  # igual ao wrapper
                g["sample"](me, c.pid, st); time.sleep(2.2); g["sample"](me, c.pid, st)
                d = json.loads((JOBS / f"{me}.json").read_text())
                if want: assert d["cpuNow"] >= 0.5 and d.get("gradle"), f"cliente gradle na árvore: a CPU do daemon é do job ({d['cpuNow']})"
                else: assert d["cpuNow"] < 0.3 and not d.get("gradle"), f"sem cliente gradle: o daemon não é do job ({d['cpuNow']})"
            job(me, 0.0, cg="", gradle=True); g["running_jobs"] = lambda: [json.loads((JOBS / f"{me}.json").read_text())]
            inside = g["queue_ctx"](g["snapshot"]())
            assert inside(str(dpid)), "daemon usado por job da fila: não é carga de fora"
            job(me, 0.0, cg=""); assert not g["queue_ctx"](g["snapshot"]())(str(dpid)), "sem job gradle: o daemon volta a ser de fora"
            job(me, 11.0, gradle=True); g["waiting_n"], g["cpu_queued"] = (lambda: 3), (lambda: True)
            g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "daemon fora do escopo: sem cota (quem limita é o workers.max)"
        finally:
            for x in (client, other): x.kill(); x.wait()
            os.kill(dpid, 9)
    check("daemon do gradle: CPU do job que usa o cliente, fora da carga de fora, sem cota", gradle)

    def cap():
        fan, small = job(me, 11.0), None
        g["running_jobs"] = lambda: [json.loads((JOBS / f"{me}.json").read_text())]
        g["waiting_n"], g["cpu_queued"], g["critical_overload"] = (lambda: 3), (lambda: True), (lambda sig=None: [])
        g["cpu_cap_pass"](time.time())
        d = json.loads((JOBS / f"{me}.json").read_text())
        assert d.get("cpuCap") == 3.0, d.get("cpuCap")  # 12 / (1 + 3)
        c = logs("cap"); assert c and c[-1]["pid"] == me and c[-1]["got"] == 11.0, c
        assert g["run_need"](d, 120) == 3.0, "a admissão conta o job pela cota, não pelo que ele tomava"
        g["cpu_cap_pass"](time.time()); assert len(logs("cap")) == 1, "limitado não é limitado de novo"
    check("fila de CPU, 3 esperando, job usa 11 núcleos: CPUQuota = 3 e o brake.log aponta o job", cap)

    def lift():
        g["waiting_n"] = lambda: 0
        g["cpu_cap_pass"](time.time())
        d = json.loads((JOBS / f"{me}.json").read_text())
        assert "cpuCap" not in d and logs("cap-end"), d
    check("ninguém esperando: a cota sai", lift)

    def follow():
        job(me, 11.0); g["waiting_n"], g["cpu_queued"] = (lambda: 3), (lambda: True)
        g["cpu_cap_pass"](time.time()); assert json.loads((JOBS / f"{me}.json").read_text())["cpuCap"] == 3.0
        g["waiting_n"] = lambda: 1
        g["cpu_cap_pass"](time.time()); assert json.loads((JOBS / f"{me}.json").read_text())["cpuCap"] == 6.0, "1 esperando: parte 12/2, a cota sobe junto"
        g["cpu_queued"] = lambda: False
        g["cpu_cap_pass"](time.time()); assert "cpuCap" in json.loads((JOBS / f"{me}.json").read_text()), "sem fila de CPU, mas antes de capHoldS: fica"
        g["cpu_cap_pass"](time.time() + 61); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "sem fila de CPU por capHoldS: sai mesmo com gente esperando"
        job(me, 11.0, cpuCap=3.0, cpuCapAt=int(time.time())); g["cpu_queued"] = lambda: True
        (state / "config" / "native.json").write_text(json.dumps({"tune": {"cpuCap": False}}))
        try:
            g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "chave desligada: solta o que estava limitado"
            g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "desligada: não limita"
        finally: (state / "config" / "native.json").unlink()
    check("a cota acompanha a fila, sai sem pressão e com a chave desligada", follow)

    def no_cap():
        job(me, 11.0)
        g["waiting_n"], g["cpu_queued"] = (lambda: 3), (lambda: False)
        g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "sem fila de CPU: não limita"
        g["cpu_queued"], g["waiting_n"] = (lambda: True), (lambda: 0)
        g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "sem ninguém esperando: não limita"
        job(me, 3.5); g["waiting_n"] = lambda: 3
        g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "3,5 ≤ 1,25 × 3: dentro da tolerância"
        job(me, 11.0, lane="fast", startedAt=time.time()); g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "faixa rápida não é limitada"
        job(me, 1.6, est=1.0); g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "1,6 contra parte 1: menos de 1 núcleo além, não vale a cota"
        job(me, 11.0, command="scripts/supabase-local.sh run -- npx cypress run"); g["cpu_cap_pass"](time.time())
        assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "e2e (cypress) é sensível a tempo: sem cota"
        job(me, 11.0, docker=True); g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "job com contêiner: sem cota"
        job(me, 11.0, cpuCap=1.0, command="npx cypress run"); g["cpu_cap_pass"](time.time())
        assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "cota antiga num sensível sai mesmo com gente esperando"
    check("sem pressão, sem espera, dentro da tolerância, pouco além, faixa rápida, e2e ou contêiner: nada muda", no_cap)

    def culprit():
        job(me, 11.0)
        g["running_jobs"] = lambda: [json.loads((JOBS / f"{me}.json").read_text())]
        g["brake_signals"] = lambda: {"cpu": 80, "mem": 0, "memFull": 0, "io": 0, "ioSome": 2.6, "ioSome60": 7.7, "load": 3.0, "swapPct": 1, "swapIO": 0, "availMB": 40000}
        g["outside_totals"] = lambda: {}
        case = g["slow_case"](time.time(), None, 80)
        assert case["factor"] == "cpu-fila", case["scores"]  # antes: disco 0,52 contra cpu-fila 0,23 (estimativa)
        assert case["culprit"]["pid"] == me and case["culprit"]["got"] == 11.0, case.get("culprit")
        assert any(f"culpado: job {me}" in x["why"] for x in logs("slow-case"))
        g["rules_learn"](case); assert not Path(g["RULES"]).exists(), "culpado conhecido: nenhuma regra que barre todos"
        job(me, 2.0); case = g["slow_case"](time.time(), None, 80)
        assert "culprit" not in case, "dentro da estimativa: sem culpado"
        g["rules_learn"](case); assert Path(g["RULES"]).exists(), "sem culpado a regra segue sendo aprendida como antes"
    check("diagnóstico pela CPU real: culpado apontado e sem regra geral", culprit)

    if not systemd_ok():
        check("cota real no systemd", lambda: "skip"); check("CPU real do escopo com filhos curtos", lambda: "skip"); return
    unit = f"vhteste{me}-{int(time.time())}"
    burn = "while :; do for i in 1 2 3; do timeout 0.25 sh -c 'while :; do :; done' & done; wait; done"  # até o fim do teste: a janela sempre pega filhos
    p = subprocess.Popen(["systemd-run", "--user", "--scope", "--quiet", "--collect", "--slice=vpsheavy.slice", f"--unit={unit}", "--", "bash", "-c", burn])
    try:
        time.sleep(1)
        cg = g["cg_of"](p.pid); assert cg.endswith(f"{unit}.scope"), cg

        def real():
            job(me, 0.0, cg=cg); st = {"per": {}, "cpuS": 0.0, "peak": 0, "t": time.time(), "last": time.time()}  # igual ao wrapper
            for _ in range(3): g["sample"](me, p.pid, st); time.sleep(2.1)  # o snapshot tem cache de 2 s; a 1ª leitura do escopo só marca a base
            got = json.loads((JOBS / f"{me}.json").read_text())["cpuNow"]
            assert got >= 1.0, f"3 filhos de 0,25 s girando: o ps quase não os vê, o cpu.stat sim (cpuNow={got})"
        check("CPU real do escopo com filhos curtos (antes ~0)", real)

        def quota():
            sd, g["SD"] = g["SD"], ""
            try:
                assert g["set_quota"]({"cg": cg}, 1.5), "systemctl set-property"
                assert Path(cg, "cpu.max").read_text().split() == ["150000", "100000"]
                assert g["set_quota"]({"cg": cg}, None) and (not Path(cg, "cpu.max").exists() or Path(cg, "cpu.max").read_text().split()[0] == "max"), "CPUQuota= solta (sem cpu.max ou max)"
                assert not g["set_quota"]({"cg": ""}, 2), "sem escopo: não finge"
            finally: g["SD"] = sd
        check("cota real no systemd: CPUQuota grava cpu.max e solta", quota)
    finally:
        p.kill(); subprocess.run(["systemctl", "--user", "stop", f"{unit}.scope"], capture_output=True); p.wait()

with tempfile.TemporaryDirectory() as d: main(Path(d))
sys.exit(1 if FAILED else 0)
