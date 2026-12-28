"""Job em leque (node --test, vitest): a fila mede a CPU real do escopo, limita o espalhamento à parte do job e, sob fila de CPU
com alguém esperando, põe CPUQuota no job culpado em vez de só barrar os outros. Estado temporário, relógio real.
Uso: python3 cpu-teto.py [caminho do vps-heavy]   (as partes com systemd rodam só se `systemd-run --user` funcionar)"""
import json, os, re, shutil, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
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
    (state / "fake-mem").write_text("40000")  # a memória real da máquina não decide o teste
    JOBS, LOG = Path(g["JOBS"]), Path(g["Q"]) / "brake.log"
    def job(pid, got, est=2.75, **kw):
        d = {"pid": pid, "status": "running", "command": f"bash -c node --test {pid}", "cwd": "/tmp/x", "startedAt": time.time() - 300,
             "est": {"cpu": est, "memMB": 800, "durationS": 59, "samples": 0}, "cpuNow": got, "cg": f"/sys/fs/cgroup/x/vh{pid}-1.scope", **kw}
        (JOBS / f"{pid}.json").write_text(json.dumps(d)); return d
    logs = lambda ev: [json.loads(l) for l in LOG.read_text().splitlines() if json.loads(l)["ev"] == ev] if LOG.exists() else []
    me = os.getpid()  # alive() e is_wrapper(): o próprio teste faz papel de wrapper
    g["is_wrapper"] = lambda p: True

    def plan():
        hw = g["hardware"]
        for cores, want in ((12, (3, 3, 3)), (8, (3, 2, 2)), (4, (2, 1, 2)), (16, (4, 3, 4)), (1, (2, 1, 1))):
            g["hardware"] = lambda c=cores: (c, 48000); p = g["cpu_plan"]()
            assert (p["procs"], p["heavy"], p["fastCores"]) == want, (cores, p)
        g["hardware"] = hw
        cfg = state / "config" / "native.json"
        try:
            cfg.write_text(json.dumps({"tune": {"procsPerJob": 4}})); p = g["cpu_plan"]()
            assert (p["procs"], p["heavy"], p["fastCores"]) == (4, 2, 4) and g["cpu_share"]() == 4.0, ("editável", p)
            time.sleep(0.05); cfg.write_text(json.dumps({"tune": {"procsPerJob": 12}})); p = g["cpu_plan"]()  # mtime novo: o tune relê
            assert (p["heavy"], p["fastCores"]) == (1, 1), ("um comando com a máquina toda: 1 pesado e ainda 1 rápido", p)
        finally: cfg.unlink()
        cs = g["ceiling_state"]; g["ceiling_state"] = lambda change=None: {"base": 7, "bonus": 2}
        try: assert g["auto_slots"]() == 9, "teto de jobs = orçamento de processos (3 pesados × 3), mesmo com a memória deixando 9+"
        finally: g["ceiling_state"] = cs
        g["ceiling_state"] = lambda change=None: {"base": 5, "bonus": 0}
        try: assert g["auto_slots"]() == 5, "a memória aprendida segura antes"
        finally: g["ceiling_state"] = cs
        assert g["fast_slots"]() == 3, "vagas rápidas = o que sobra"
        (state / "config" / "fast-slots").write_text("5"); assert g["fast_slots"]() == 5, "vps-heavy fast-slots N vale"; (state / "config" / "fast-slots").unlink()
    check("uma conta só: processos por comando, teto de pesados e reserva dos rápidos pela máquina, editáveis", plan)

    def e2e_group():
        ag = g["auto_group"]
        assert ag("/w", "scripts/supabase-local.sh run -- npx playwright test x") == "e2e" and ag("/w", "npm run e2e") == "e2e" and ag("/w", "npx cypress run") == "e2e"
        assert ag("/w", "npx tsc --noEmit") == "" and ag("/w", "npx eslint e2etools.ts") == "", "tsc e lint fora do grupo"
        assert ag("/w", "npx eslint e2e/contas-extrato.e2e.ts src/a.ts") == "" and ag("/w", "npx prettier --check e2e/x.e2e.ts") == "", "caminho de arquivo e2e citado não é e2e"
        assert ag("/w", "bash /tmp/fotos643.sh\ncd app && npx playwright test e2e/fotos.spec.ts") == "e2e", "script com playwright dentro"
        wrap = "scripts/supabase-local.sh run -- /tmp/t.sh\n# Supabase local para a automação (testes, e2e, prints)\nexport E2E_SUPABASE_URL=$url  # o que web/e2e lê\nexec \"$@\""
        assert ag("/w", wrap) == "" and ag("/w", wrap + "\nnpx playwright test") == "e2e", "comentário do script não é e2e; código é"
        assert ag("/w", "node e2e/run-all.js") == "e2e" and ag("/w", "bash e2e/sessao.sh") == "e2e", "arquivo executado e script .sh continuam"
        lint = "npx tsc --noEmit && npx eslint src worker e2e && npx vitest run --maxWorkers=2; echo FIM=$?"
        assert ag("/w", lint) == "" and ag("/w", "npx vitest run e2e") == "" and ag("/w", lint + " && npx playwright test") == "e2e", "pasta e2e como argumento de lint e teste de unidade não é e2e"
        assert not g["is_sensitive"]({"command": lint}) and g["is_sensitive"]({"command": "npx playwright test"}), "a estimativa também não o trata como tela"
        assert ag("/w", "cd web && npx playwright test --list --reporter=json") == "", "listar não executa"
        w = Path(tempfile.mkdtemp()); (w / "web").mkdir(); enq = lambda cmd: ag(str(w), "\n".join([cmd, *g["called_scripts"](str(w), cmd, cmd.split())]))
        (w / "banco.sh").write_text("# testes, e2e, prints\nexec \"$@\"\n"); (w / "web/job.sh").write_text("npx eslint e2e\nfoto() { npx playwright test -g \"$1\"; }\n")
        (w / "web/lint.sh").write_text("npx eslint src e2e\n"); (w / "portao.sh").write_text("npx eslint src e2e\nnpx playwright test $arquivos\n")
        assert enq("bash web/job.sh") == "e2e" and enq("bash web/lint.sh") == "" and ag("/w", "cd e2e && npm test") == "e2e", "vale o que o script roda"
        assert [enq("bash portao.sh " + m) for m in ("e2e", "", "leve", "instalar")] == ["e2e", "e2e", "", ""], "modos leves do portão não sobem tela"
        (state / "config" / "native.json").write_text(json.dumps({"tune": {"endToEndGroupRx": ""}}))
        try: assert ag("/w", "npx playwright test") == "", "vazio desliga"
        finally: (state / "config" / "native.json").unlink()
        assert g["group_of"]({"group": "meu", "command": "npx playwright test"}) == "meu", "grupo pedido pelo dono vale"
    check("e2e: no máximo 1 por vez (grupo e2e), editável", e2e_group)

    def reserve():
        calls, real = [], g["subprocess"].run
        class Sp:
            def __getattr__(self, k): return getattr(subprocess, k)
            def run(self, a, **kw):
                if a[0] == "systemctl": calls.append(a); return subprocess.CompletedProcess(a, 0)
                return real(a, **kw)
        g["subprocess"] = Sp(); c = {"cgroup": True, "nice": 10, "ioNice": 7, "memReserveMB": 1024, "cpuWeight": 400}
        try:
            if not systemd_ok(): return "skip"
            assert "--slice=vpsheavy.slice" in g["cg_wrap"](["true"], c, True), "desligado (padrão): slice de sempre"
            (state / "config" / "native.json").write_text(json.dumps({"tune": {"fastReserve": True}}))
            assert "--slice=vpsheavy-pesada.slice" in g["cg_wrap"](["true"], c, True) and any("CPUQuota=900%" in x for a in calls for x in a), calls
            assert "--slice=vpsheavy.slice" in g["cg_wrap"](["true"], c, False), "rápido fica fora do sub-slice"
        finally:
            g["subprocess"] = subprocess; p_ = state / "config" / "native.json"
            if p_.exists(): p_.unlink()
    check("reserva dos rápidos no cgroup: desligada por padrão; ligada, pesados no sub-slice com CPUQuota = teto × processos", reserve)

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
        G = "-Dorg.gradle.daemon=false -Dkotlin.compiler.execution.strategy=in-process -Dorg.gradle.project.kotlin.compiler.execution.strategy=in-process -Dorg.gradle.workers.max="
        assert env["GRADLE_OPTS"] == G + "2", env  # sem variável com ponto no nome: o sh (dash) a apaga
        assert env["TEST_MAX_WORKERS"] == env["E2E_WORKERS"] == env["TEST_CONCURRENCY"] == "2", "nomes que os projetos leem"
        assert env["CMAKE_BUILD_PARALLEL_LEVEL"] == "2" and env["MAKEFLAGS"] == "-j2", "NDK, cmake e make seguem a parte"
        e7 = {"MAKEFLAGS": "-j8", "CMAKE_BUILD_PARALLEL_LEVEL": "8"}; sl(["make"], 2, e7); assert e7 == {**e7, "MAKEFLAGS": "-j8", "CMAKE_BUILD_PARALLEL_LEVEL": "8"}, "o do dono vale"
        e8 = {"MAKEFLAGS": "--silent"}; sl(["make"], 3, e8); assert e8["MAKEFLAGS"] == "--silent -j3", e8
        e5 = {"E2E_WORKERS": "1"}; sl(["npx", "playwright", "test"], 3, e5); assert e5["E2E_WORKERS"] == "1" and e5["TEST_MAX_WORKERS"] == "3", "o do dono vale"
        e6 = {"GRADLE_OPTS": "-Dkotlin.compiler.execution.strategy=daemon"}; sl(["./gradlew"], 3, e6)
        assert e6["GRADLE_OPTS"] == "-Dkotlin.compiler.execution.strategy=daemon -Dorg.gradle.daemon=false -Dorg.gradle.workers.max=3", ("estratégia do dono vale", e6)
        e3 = {"GRADLE_OPTS": "-Xmx2g"}; sl(["./gradlew", "assembleDebug"], 3, e3); assert e3["GRADLE_OPTS"] == "-Xmx2g " + G + "3", e3
        e4 = {"GRADLE_OPTS": "-Dorg.gradle.workers.max=8 -Dorg.gradle.daemon=true"}; sl(["./gradlew"], 3, e4)
        assert e4["GRADLE_OPTS"] == "-Dorg.gradle.workers.max=8 -Dorg.gradle.daemon=true -Dkotlin.compiler.execution.strategy=in-process -Dorg.gradle.project.kotlin.compiler.execution.strategy=in-process", "o que o dono escreveu vale"
    check("node --test, vitest e gradle abrem só a parte do job; argumento de script e escolha do dono não mudam", spread)

    def idle_daemon():
        oh, g["tune"] = g["outside_heavy"], g["tune"]
        d = "/usr/lib/jvm/java-21/bin/java -cp gradle-daemon-main.jar org.gradle.launcher.daemon.bootstrap.GradleDaemon 9.3.1"
        assert not oh({"cpu": 0, "rssMB": 7600, "command": d}), "daemon do gradle ocioso com 7,6 GB: não ocupa vaga"
        assert oh({"cpu": 380, "rssMB": 7600, "command": d}), "daemon de fora em uso (380%): ocupa vaga"
        assert oh({"cpu": 0, "rssMB": 7600, "command": "node vite --port 4211"}), "outro processo grande segue ocupando"
        assert not oh({"cpu": 5, "rssMB": 100, "command": "node x"})
    check("daemon ocioso de fora não ocupa vaga só pela memória; em uso, ocupa", idle_daemon)

    def slack():  # 22/12/2026: build --priority preso a 3 núcleos com metade dos núcleos ociosos
        keep = {k: g[k] for k in ("running_jobs", "alive")}
        g["running_jobs"], g["alive"] = (lambda: [json.loads((JOBS / f"{me}.json").read_text())]), (lambda p: True)
        now, cpu, get = time.time(), state / "fake-cpu", lambda: json.loads((JOBS / f"{me}.json").read_text()).get("cpuCap")
        def waiter(code, **kw):
            (JOBS / "9001.json").write_text(json.dumps({"pid": 9001, "status": "waiting", "command": "x", "cwd": "/tmp/x", "lastWait": code, "queuedAt": now - 500, **kw})); (Path(g["Q"]) / "order").write_text("9001\n")
        def go(busy, dt=0): cpu.write_text(str(busy)); g["cpu_cap_pass"](now + dt); return get()
        (state / "fake-load").write_text("30"); (state / "fake-brake.json").write_text(json.dumps({"cpu": 81}))
        psi = lambda: g["cpu_psi"]()
        g_psi = g.get("cpu_psi_raw"); name = "cpu_psi_raw" if g_psi else "cpu_psi"; keep[name] = g[name]; g[name] = lambda: 81.0
        try:
            waiter("group"); job(me, 11.0)
            assert go(12) is None, "só quem espera vaga de e2e: não limita"
            waiter("cpu"); job(me, 11.0, priority=True)
            assert go(12) is None, "--priority não cede a job comum"
            keep["prio_for"] = g["prio_for"]; g["prio_for"] = lambda cwd: "alvo" if cwd == "/tmp/alvo" else None
            job(me, 11.0, cwd="/tmp/alvo"); assert go(12) is None, "projeto com prioridade também não"
            waiter("cpu", cwd="/tmp/alvo"); assert go(12) == 3.0, "projeto com prioridade cede a outro do mesmo nível"
            job(me, 11.0, priority=True); assert go(12) == 3.0, "e o --priority a ele"
            job(me, 11.0, priority=True)
            waiter("cpu", priority=True); assert go(12) == 3.0, "--priority cede a outro --priority"
            waiter("cpu"); job(me, 11.0); assert go(6) is None, "6 núcleos ociosos: a cota não entra"
            job(me, 3.0, cpuCap=3.0, cpuCapAt=now - 100); assert go(12) == 3.0 and psi() == 81, "máquina cheia de verdade: a cota fica e a PSI vale"
            assert go(10) == 3.0, "entre os dois limiares nada muda"
            assert go(6) > 3.0 and psi() == 0, "folga: a cota sobe, e a PSI que ela cria não conta"
            up = get(); assert up == 7.0, up  # 3 + floor(6 − 1,5)
            job(me, up, cpuCap=up, cpuCapAt=now)
            for dt in (5, 65, 125, 600): assert go(10, dt) == up, "usando a folga, a cota não oscila"
            assert go(12, 5) == up and go(12, 65) == 3.0, "encheu de novo: volta à parte, só depois de capHoldS"
            job(me, up, cpuCap=up, cpuCapAt=now - 10); waiter("cpu", queuedAt=now); assert go(10) == 3.0, "chegou quem precisa de CPU: cede já"
            job(me, 1.0, cpuCap=3.0, cpuCapAt=now - 100); assert go(4) > 3.0, "não usa a cota toda e sobra CPU: sobe, não sai; solto, tomaria tudo na próxima subida"
            job(me, 11.0, cpuCapAt=now - 10); assert go(12) is None and go(12, 61) == 3.0, "a cota que acabou de sair não volta antes de capHoldS"
            for code in ("orca", "memory", "cpu", "brake", "rule", "ramp", "settle", "starve", "order"):  # 27/12: a publicação passou um segundo em "orca" e o render voltou a tomar tudo
                job(me, 3.0, cpuCap=3.0, cpuCapAt=now - 100); waiter(code, priority=True); assert go(10) == 3.0, f"--priority espera recurso ({code}): a cota fica"
                job(me, 1.0, cpuCap=3.0, cpuCapAt=now - 100); assert (go(9.5) or 0) >= 3, f"nem quando o job não a usa toda ({code})"
            for code, kw in (("group", {"priority": True}), ("lock", {"priority": True})):
                job(me, 3.0, cpuCap=3.0, cpuCapAt=now - 100); waiter(code, **kw); assert go(10) is None, f"espera que não é recurso ({code}): sai"
            job(me, 11.0); waiter("orca", priority=True); assert go(12) is None, "só mantém a cota: quem ainda não a tem não ganha uma"
            job(me, 3.0, cpuCap=3.0, cpuCapAt=now - 100, priority=True); waiter("memory"); assert go(10) is None, "e --priority limitado não cede a comum"
        finally:
            g.update(keep); (JOBS / "9001.json").unlink(); (Path(g["Q"]) / "order").write_text("")
            for f in ("fake-load", "fake-brake.json"): (state / f).unlink()
            cpu.write_text("12"); LOG.unlink()
    check("cota só com a CPU cheia: folga sobe, e2e e prioridade não limitam, a espera da cota não é pressão", slack)

    def stuck():  # 27/12/2026, 23:08 a 23:32: render com 7,8 de 12 núcleos, 2 ociosos, sem fila de CPU no kernel; o próximo precisa de 3 e a cota nunca voltou
        keep = {k: g[k] for k in ("running_jobs", "alive", "cpu_psi_raw")}; files = ("fake-load", "fake-brake.json", "fake-cpu")
        g["running_jobs"], g["alive"], g["cpu_psi_raw"] = (lambda: [json.loads((JOBS / f"{me}.json").read_text())]), (lambda p: True), (lambda: 20.0)
        now, get = time.time(), lambda: json.loads((JOBS / f"{me}.json").read_text()).get("cpuCap")
        def queue(*ws):  # (motivo da espera, núcleos que precisa, mais campos)
            for i, (code, cpu, *kw) in enumerate(ws):
                (JOBS / f"{9001 + i}.json").write_text(json.dumps({"pid": 9001 + i, "status": "waiting", "command": "x", "cwd": "/tmp/x", "lastWait": code, "queuedAt": now - 500,
                                                                   "est": {"cpu": cpu, "memMB": 800, "durationS": 69, "samples": 0, "sensitive": False}, **(kw[0] if kw else {})}))
            (Path(g["Q"]) / "order").write_text("".join(f"{9001 + i}\n" for i in range(len(ws))))
        def go(busy, dt=0): (state / "fake-cpu").write_text(str(busy)); g["cpu_cap_pass"](now + dt); return get()
        (state / "fake-load").write_text("10"); (state / "fake-brake.json").write_text(json.dumps({"cpu": 20}))
        limited = lambda cap=3.0, got=3.0, **kw: job(me, got, cpuCap=cap, cpuCapAt=now - 100, **kw)
        try:
            queue(("cpu", 3.01), ("starve", 3.01)); job(me, 7.8); assert go(9.9) == 3.0, "o próximo não cabe e o render passa da parte dele: a cota entra sem fila de CPU no kernel"
            queue(("cpu", 1.0)); job(me, 7.8); assert go(9.9) is None, "cabe agora: não limita ninguém"
            queue(("cpu", 3.01)); job(me, 3.5); assert go(9.9) is None, "job dentro da parte dele: não é ele que segura"
            queue(("cpu", 3.01)); job(me, 7.8, priority=True); assert go(9.9) is None, "--priority não cede a comum"
            queue(("group", 3.01)); job(me, 7.8); assert go(9.9) is None, "espera que menos CPU não resolve"
            queue(("cpu", 3.01, {"est": {"cpu": 3.01, "memMB": 800, "durationS": 69, "samples": 0, "sensitive": True}})); job(me, 5.0, cpuS=7.8 * 300)
            assert go(8.0) == 3.0, "sensível a tempo: vale a soma das necessidades, não só a CPU do instante"
            for code in ("orca", "starve", "settle", "brake", "ramp", "order", "memory"):  # o motivo muda por um instante entre duas esperas por CPU
                queue((code, 3.01)); limited(); assert go(10) == 3.0, f"job comum em {code}: a cota fica"
                limited(got=1.0); assert (go(9.5) or 0) >= 3, f"e fica se o job não a usa toda ({code})"
            for code in ("group", "lock"): queue((code, 3.01)); limited(); assert go(10) is None, f"{code}: sai"
            queue(("orca", 3.01)); limited(); assert go(8.9) == 3.0, "3,1 ociosos são do próximo: a cota não sobe (23:08:18)"
            limited(); assert go(4) == 7.0, "8 ociosos: sobe pelo que sobra depois dos 3 dele"
            queue(("cpu", 3.01)); job(me, 7.0, cpuCap=7.0, cpuCapAt=now - 100); assert go(8.9) == 7.0, "e ele cabe com a cota nova: não oscila"
            job(me, 7.0, cpuCap=7.0, cpuCapAt=now - 100); assert go(9.9) == 3.0, "deixou de caber: volta à parte"
            queue(("memory", 3.01)); limited(); assert go(8.0) == 5.0, "quem espera memória não guarda núcleo ocioso"
            queue(("memory", 3.01), ("cpu", 5.0)); limited(); assert go(6) == 4.0 and go(7.5, 61) == 3.0 and go(6.5, 122) == 3.0, "memória na frente: os núcleos são do 1º que espera CPU, atrás dela"
            tight = {"est": {"cpu": 4.0, "memMB": 800, "durationS": 69, "samples": 0, "sensitive": True}}
            queue(("cpu", 4.0, tight)); limited(); d = g["capacity"]; g["capacity"] = lambda run=None: {**d(run), "cpuDemand": 9.0}
            try: assert go(4) == 3.0, "sensível que não cabe na soma das necessidades: a cota não sobe para descer depois"
            finally: g["capacity"] = d
            queue(("cpu", 2.01)); job(me, 7.8); (state / "fake-load").write_text("13"); g["cpu_psi_raw"] = lambda: 50.0
            assert go(9.9) == 3.0, "fila de CPU: a admissão arredonda os núcleos do próximo para cima, e a cota também"
            (state / "fake-load").write_text("10"); g["cpu_psi_raw"] = lambda: 20.0
            queue(); limited(); assert go(10) is None, "a espera acabou: sai"
        finally:
            g.update(keep); (Path(g["Q"]) / "order").write_text("")
            for f in files: (state / f).unlink(missing_ok=True)
            for i in range(3): (JOBS / f"{9001 + i}.json").unlink(missing_ok=True)
            (state / "fake-cpu").write_text("12"); LOG.unlink(missing_ok=True)
    check("render acima da parte e o próximo sem caber: a cota entra, fica até a espera acabar e só sobe pelo que sobra", stuck)

    def screen():  # 27/12/2026, 06:07 a 06:37: teste de tela com 8 núcleos, sem cota nenhuma, e pesados esperando até 30 min; 28/12: o único que esperava era do mesmo grupo
        keep = {k: g[k] for k in ("running_jobs", "alive", "screen_job", "cpu_psi_raw")}; now = time.time(); others = []
        get = lambda: json.loads((JOBS / f"{me}.json").read_text())
        g["running_jobs"], g["alive"], g["screen_job"], g["cpu_psi_raw"] = (lambda: [get(), *others]), (lambda p: True), (lambda d: d["pid"] == me), (lambda: 75.0)
        def queue(*ws):
            for i, (code, cpu, *kw) in enumerate(ws):
                (JOBS / f"{9001 + i}.json").write_text(json.dumps({"pid": 9001 + i, "status": "waiting", "command": "x", "cwd": "/tmp/x", "lastWait": code, "queuedAt": now - 500,
                                                                   "est": {"cpu": cpu, "memMB": 800, "durationS": 900, "samples": 0, "sensitive": False}, **(kw[0] if kw else {})}))
            (Path(g["Q"]) / "order").write_text("".join(f"{9001 + i}\n" for i in range(len(ws))))
        def go(busy, dt=0): (state / "fake-cpu").write_text(str(busy)); g["cpu_cap_pass"](now + dt); return get().get("cpuCap")
        conf = state / "config" / "native.json"; on = lambda v=True: conf.write_text(json.dumps({"tune": {"screenCap": v}}))
        tela = lambda got=8.5, **kw: job(me, got, group="e2e", **kw); limited = lambda cap=5.0, got=5.0, **kw: tela(got, **{"cpuCap": cap, "cpuCapAt": now - 100, "cpuCapSoft": int(now - 100), "screenAt": now, **kw})
        (state / "fake-load").write_text("48")
        try:
            conf.unlink(missing_ok=True); queue(("overload", 3.01)); tela(); assert go(11.6) is None, "screenCap desligado, o padrão: teste de tela sem cota"
            g["screen_job"] = lambda d: False; job(me, 8.5); assert go(11.6) == 3.0, "e o job comum segue com a dele"
            g["screen_job"] = lambda d: d["pid"] == me; on(); tela(); assert go(11.6) == 5.0, "ligado com a fila rodando: vale na volta seguinte"
            on(False); assert go(11.6, 5) is None and logs("cap-end")[-1]["pid"] == me, "desligado no meio: a cota da tela sai na hora"; on()
            queue(("overload", 3.01)); tela(); assert go(11.6) == 5.0, "o pesado que espera precisa de 2,6: o teste de tela cede só isso, não cai para a parte de 3"
            queue(("overload", 2.08, {"group": "e2e"})); tela(); assert go(11.6) is None, "quem espera é do grupo que ele ocupa: menos CPU só atrasaria os dois"
            tela(3.0); others.append({**get(), "pid": 9100}); job(me, 8.5); g["screen_job"] = lambda d: False; assert go(11.6) is None, "vale para job comum, com o grupo preso por outro"
            others.clear(); g["screen_job"] = lambda d: d["pid"] == me
            queue(("overload", 3.01)); tela(4.6); assert go(11.6) is None, "sem descer da parte não abriria lugar: não limita à toa"
            queue(("overload", 3.01, {"lane": "fast"})); tela(); assert go(11.6) is None, "o rápido entra pela porta da sobrecarga"
            queue(("overload", 3.01)); tela(exclusive=True); assert go(11.6) is None, "exclusivo segue sozinho e sem cota"
            queue(("cpu", 3.01)); limited(); assert go(8.5) == 5.0, "cabe: a cota fica como está até ele entrar"
            queue(("cpu", 2.01)); limited(); assert go(10.5) == 4.0, "ainda falta: cede mais, nunca abaixo da parte"
            queue(("cpu", 3.01)); limited(); assert go(11.6) == 5.0, "não alcança nem na parte: não desce à toa"
            others.append({"pid": 9100, "status": "running", "command": "y", "cwd": "/tmp/x", "startedAt": now - 50, "cpuNow": 3.0, "est": {"cpu": 3, "memMB": 800, "durationS": 900, "samples": 0}})
            queue(("cpu", 1.01)); limited(); assert go(11.6) == 5.0, "um já entrou no lugar cedido: o teste de tela não cede de novo para o próximo"
            others[0]["startedAt"] = now - 150; queue(("cpu", 3.01)); limited(7.0, 7.0, cpuCapSoft=int(now - 200)); assert go(11.6) == 7.0, "a cota subiu depois que ele entrou: ele ainda conta"
            others.clear(); queue(("cpu", 3.01)); limited(); real, free = g["cpu_real"], g["cpu_free"]; g["cpu_real"] = lambda: 10.2
            try:
                g["cpu_free"] = lambda: (0.4, 4.0); tela(); assert go(11.6) == 5.0, "a carga acabou de subir e a média está em 8: a 1ª cota vale pelo instante, senão sai tímida e não abre lugar"
                g["cpu_free"] = lambda: (1.8, 3.9); limited(); assert go(8.1) == 5.0, "o uso já caiu e só a média de cpuAvgS está alta: não desce de novo"
                limited(7.0, 7.0); g["cpu_real"], g["cpu_free"] = (lambda: 12), (lambda: (0, 4.0)); assert go(12) == 7.0, "pico de 2 s com a média em 8: não desce"
                (JOBS / f"{me}.json").write_text(json.dumps({**limited(7.0, 7.0), "est": {"cpu": 7.0, "memMB": 800, "durationS": 900, "samples": 5, "sensitive": True}})); assert go(12) == 7.0, "o mesmo pico com job sensível"
            finally: g["cpu_real"], g["cpu_free"] = real, free
            queue(("overload", 3.01)); (JOBS / f"{me}.json").write_text(json.dumps({**tela(5.0), "est": {"cpu": 8.0, "memMB": 800, "durationS": 900, "samples": 5, "sensitive": True}})); assert go(8) == 5.0, "sensível num vale: falta pela necessidade de 8, não pelo uso; 5 basta, não a parte"
            queue(("cpu", 2.01)); limited(7.0, 4.0); assert go(11.6) == 7.0, "usa menos que a cota: baixá-la não abre lugar"
            two = {"status": "running", "command": "y", "cwd": "/tmp/x", "startedAt": now - 900, "cpuS": 0, "est": {"cpu": 3, "memMB": 800, "durationS": 900, "samples": 0}}
            def pair(a, b, screens, **kw):
                job(me, a); (JOBS / "9100.json").write_text(json.dumps({**two, "pid": 9100, "cpuNow": b, **kw})); old = g["running_jobs"], g["screen_job"]
                g["running_jobs"], g["screen_job"] = (lambda: [get(), json.loads((JOBS / "9100.json").read_text())]), (lambda d: d["pid"] in screens)
                try: return go(11.0), json.loads((JOBS / "9100.json").read_text()).get("cpuCap")
                finally: g["running_jobs"], g["screen_job"] = old; (JOBS / "9100.json").unlink()
            queue(("overload", 2.51)); got = pair(5.0, 5.0, (me, 9100)); assert got == (3.0, None), ("duas telas: só uma cede", got)
            got = pair(6.0, 5.5, (me,)); assert got == (None, 3.0), ("o job comum cede antes e basta", got)
            got = pair(6.0, 6.0, (me,), cpuCap=6.0, cpuCapAt=now - 100); assert got == (None, 3.0), ("o comum já limitado desce e basta", got)
            quota = g["set_quota"]; g["set_quota"] = lambda d, c: d["pid"] == me
            try: got = pair(6.0, 5.5, (me,)); assert got == (4.0, None), ("a cota do comum falhou: a tela cede a falta", got)
            finally: g["set_quota"] = quota
            queue(("overload", 3.01, {"est": {"cpu": 3.01, "memMB": 4e5, "durationS": 900, "samples": 0, "sensitive": False}}), ("overload", 3.01)); tela(); assert go(11.6) == 5.0, "o 1º não cabe na memória: vale o próximo que cabe"
            for kw, why in (({"est": {"cpu": 3.01, "memMB": 4e5, "durationS": 900, "samples": 0, "sensitive": False}}, "não cabe na memória"), ({"alone": True}, "medição"), ({"exclusive": True}, "exclusivo")):
                queue(("overload", 3.01, kw)); tela(); assert go(11.6) is None, ("menos CPU não abre lugar para ele", why)
            queue(("overload", 3.01)); tela(alone=True); assert go(11.6) is None, "medição --alone não recebe cota, nem de tela"
            g["screen_job"] = lambda d: False
            for kw in ({"exclusive": True}, {"alone": True}): job(me, 8.5, **kw); assert go(11.6) is None, ("job comum que roda sozinho", kw)
            g["screen_job"] = lambda d: d["pid"] == me
            others.clear(); queue(); limited(); assert go(10) is None, "ninguém esperando: sai"
            queue(("cpu", 3.01)); job(me, 3.0, cpuCap=3.0, cpuCapAt=now - 100); assert go(10) is None, "a tela começou com a cota comum: ela sai na hora"
        finally:
            g.update(keep); (Path(g["Q"]) / "order").write_text(""); (JOBS / "9001.json").unlink(missing_ok=True); (state / "fake-load").unlink(); conf.unlink(missing_ok=True); (state / "fake-cpu").write_text("12"); LOG.unlink(missing_ok=True)
    check("screenCap ligado: teste de tela em leque cede só os núcleos do próximo pesado, uma vez; nada por quem espera o grupo dele", screen)

    def own_psi():  # 27/12/2026, job real: PSI da máquina 49 a 55%, a do render com cota 45 a 48%; com menos de 1,5 núcleo ocioso ela valia inteira e segurava a fila como lentidão
        keep = {k: g[k] for k in ("running_jobs", "cpu_psi_raw")}; a, b = t / "a.scope", t / "b.scope"; load0 = (state / "fake-load").read_text() if (state / "fake-load").exists() else None
        def psi(raw, busy, **some):
            for d, v in ((a, some.get("capped")), (b, some.get("other"))):
                d.mkdir(exist_ok=True); f = d / "cpu.pressure"
                if v is None: f.unlink(missing_ok=True)
                else: f.write_text(f"some avg10={v:.2f} avg60=0.00 avg300=0.00 total=1\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n")
            g["cpu_psi_raw"] = lambda: raw; (state / "fake-cpu").write_text(str(busy)); return round(g["cpu_psi"](), 2)
        one = {"status": "running", "command": "x", "startedAt": time.time() - 300, "cpuNow": 3.0}
        g["running_jobs"] = lambda: [{**one, "pid": me, "cpuCap": 3.0, "cg": str(a)}, {**one, "pid": me + 1, "cg": str(b)}]
        try:
            assert psi(54.85, 11.3, capped=47.76, other=5.0) == 7.09, "a espera do job com cota não é da máquina"
            assert psi(80.0, 11.9, capped=60.0, other=70.0) == 70.0, "disputa de verdade: vale a do job sem cota"
            assert psi(54.85, 9.0, capped=47.76, other=30.0) == 0, "núcleos ociosos: como antes"
            assert psi(54.85, 11.3) == 54.85, "sem a medida do escopo: vale a da máquina"
            assert psi(85.0, 12, capped=60.0, other=70.0) == 70.0 and psi(85.0, 12, capped=70.0) == 15.0, "carga normal: só a espera da cota sai"
            (state / "fake-load").write_text(str(3.3 * g["hardware"]()[0]))  # a tarefa parada pela cota não entra na carga: carga assim é disputa de verdade, também a de fora da fila
            assert psi(85.0, 12, capped=70.0) == 85.0 and g["critical_overload"](), "a cota de um não esconde a sobrecarga crítica"
        finally: g.update(keep); (state / "fake-cpu").write_text("12"); (state / "fake-load").unlink(missing_ok=True) if load0 is None else (state / "fake-load").write_text(load0)
    check("PSI: a espera que a cota cria é descontada também com a máquina quase cheia", own_psi)

    WAIT = {"lastWait": "cpu", "est": {"cpu": 3.01, "memMB": 800, "durationS": 69, "samples": 0, "sensitive": False}}
    def cap():
        job(me, 11.0)
        g["running_jobs"] = lambda: [json.loads((JOBS / f"{me}.json").read_text())]
        g["cap_waiters"], g["cpu_queued"], g["critical_overload"] = (lambda d: [WAIT] * 3), (lambda: True), (lambda sig=None: [])
        g["cpu_cap_pass"](time.time())
        d = json.loads((JOBS / f"{me}.json").read_text())
        assert d.get("cpuCap") == 3.0, d.get("cpuCap")  # 12 / (1 + 3)
        c = logs("cap"); assert c and c[-1]["pid"] == me and c[-1]["got"] == 11.0, c
        assert g["run_need"](d, 120) == 3.0, "a admissão conta o job pela cota, não pelo que ele tomava"
        g["cpu_cap_pass"](time.time()); assert len(logs("cap")) == 1, "limitado não é limitado de novo"
    check("fila de CPU, 3 esperando, job usa 11 núcleos: CPUQuota = 3 e o brake.log aponta o job", cap)

    def lift():
        g["cap_waiters"] = lambda d: []
        g["cpu_cap_pass"](time.time())
        d = json.loads((JOBS / f"{me}.json").read_text())
        assert "cpuCap" not in d and logs("cap-end"), d
    check("ninguém esperando: a cota sai", lift)

    def follow():
        job(me, 11.0); g["cap_waiters"], g["cpu_queued"] = (lambda d: [WAIT] * 3), (lambda: True)
        g["cpu_cap_pass"](time.time()); assert json.loads((JOBS / f"{me}.json").read_text())["cpuCap"] == 3.0
        g["cpu_queued"] = lambda: False
        g["cpu_cap_pass"](time.time()); assert "cpuCap" in json.loads((JOBS / f"{me}.json").read_text()), "sem fila de CPU, mas antes de capHoldS: fica"
        (state / "fake-cpu").write_text("4")
        g["cpu_cap_pass"](time.time() + 61); assert json.loads((JOBS / f"{me}.json").read_text())["cpuCap"] == 7.0, "folga por capHoldS: sobe mesmo com gente esperando, menos os 3 núcleos do próximo"
        (state / "fake-cpu").write_text("12")
        job(me, 11.0, cpuCap=3.0, cpuCapAt=int(time.time())); g["cpu_queued"] = lambda: True
        (state / "config" / "native.json").write_text(json.dumps({"tune": {"cpuCap": False}}))
        try:
            g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "chave desligada: solta o que estava limitado"
            g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "desligada: não limita"
        finally: (state / "config" / "native.json").unlink()
    check("a cota sai sem pressão e com a chave desligada", follow)

    def no_cap():
        job(me, 11.0); (state / "fake-cpu").write_text("8")
        g["cap_waiters"], g["cpu_queued"] = (lambda d: [WAIT] * 3), (lambda: False)
        g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "sem fila de CPU e o próximo cabe: não limita"
        (state / "fake-cpu").write_text("12"); g["cpu_queued"], g["cap_waiters"] = (lambda: True), (lambda d: [])
        g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "sem ninguém esperando: não limita"
        job(me, 3.5); g["cap_waiters"] = lambda d: [WAIT] * 3
        g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "3,5 ≤ 1,25 × 3: dentro da tolerância"
        job(me, 11.0, lane="fast", startedAt=time.time()); g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "faixa rápida não é limitada"
        job(me, 1.6, est=1.0); g["cpu_cap_pass"](time.time()); assert "cpuCap" not in json.loads((JOBS / f"{me}.json").read_text()), "1,6 contra parte 1: menos de 1 núcleo além, não vale a cota"
        rx = g["tune"]("capBuildRx")
        for argv0, hit in (("ninja", True), ("/opt/ndk/clang++", True), ("node /x/make-fixtures.js", False), ("node /x/playwright test", False)):
            k = subprocess.Popen(["bash", "-c", f'exec -a "{argv0}" sleep 30'])
            try:
                time.sleep(0.3); Path(g["SNAP"]).unlink(missing_ok=True)
                assert g["args_match"](g["job_args"]({"pid": me}), rx) == hit, (argv0, hit)  # a árvore real do teste (ps)
            finally: k.kill(); k.wait()
        Path(g["SNAP"]).unlink(missing_ok=True)
        dp = g["DOCKER_PAT"]
        assert not dp.search('grep -q "kwriuifcwyvdrxtspjiz\\.supabase\\.co" "$js"') and not dp.search("https://x.supabase.co"), "URL não é contêiner"
        assert dp.search("scripts/supabase-local.sh run") and dp.search("docker compose up") and dp.search("supabase start")
    check("sem pressão, sem espera, dentro da tolerância, pouco além, faixa rápida: nada muda", no_cap)

    class Proc:  # processo vivo na árvore do job, com o nome dado
        def __init__(self, argv0): self.a = argv0
        def __enter__(self): self.k = subprocess.Popen(["bash", "-c", 'exec -a "$0" sleep 60', self.a]); time.sleep(0.3); Path(g["SNAP"]).unlink(missing_ok=True)
        def __exit__(self, *e): self.k.kill(); self.k.wait(); Path(g["SNAP"]).unlink(missing_ok=True)
    capped = lambda: json.loads((JOBS / f"{me}.json").read_text()).get("cpuCap")
    PW, CHROME = "node /w/node_modules/.bin/playwright test", "/root/.cache/ms-playwright/chromium-1217/chrome-linux64/chrome --headless"

    def by_process():  # 22/12/2026: job 1503822, node --test por dentro com 7,73 núcleos, sem cota porque o script citava "e2e" e havia contêiner
        w = Path(tempfile.mkdtemp(dir=t)); (w / "testar-mudou.mjs").write_text("const e2e = mudou('web/e2e/'); // playwright\n")
        real = {"command": "node testar-mudou.mjs --leve --portao", "argv": ["node", "testar-mudou.mjs", "--leve"], "cwd": str(w), "docker": True}
        g["cap_waiters"], g["cpu_queued"] = (lambda d: [WAIT] * 13), (lambda: True); now = time.time(); go = lambda dt=0: g["cpu_cap_pass"](now + dt)
        with Proc("node --test /home/x/e2e-enxuto/playwright/a.test.mjs"):
            job(me, 7.73, est=3.65, **real); go(); assert capped() == 3.0, "palavra no script, no caminho e contêiner não provam teste de tela"
        job(me, 7.73, cpuBox=6.0, **real); go(); assert not capped(), "a CPU é do contêiner, que a cota não alcança"
        assert g["run_need"]({"pid": me, "cpuNow": 9.0, "cpuBox": 6.0, "cpuCap": 3.0, "est": {"cpu": 3, "memMB": 1, "durationS": 9, "samples": 0}}, 120) == 9.0, "a admissão conta o contêiner fora da cota"
        for name in (PW, "/w/node_modules/playwright/driver/node cli.js", "Xvfb :99", "/sdk/emulator/qemu/linux-x86_64/qemu-system-x86_64-headless -avd x"):
            with Proc(name): job(me, 11.0, command="npm test"); go(); assert not capped(), ("teste de tela vivo: sem cota", name)
        with Proc(CHROME):
            job(me, 11.0, command="npx cypress run"); go(); assert not capped(), "navegador e palavra: tela"
            job(me, 11.0, command="node render.mjs"); go(); assert capped() == 3.0, "navegador de render segue com cota"
        with Proc("ninja"), Proc(PW): job(me, 11.0, command="npm test"); go(); assert capped() == 3.0, "build na árvore: sempre com cota"
        job(me, 11.0, command="npm test"); go(); assert capped() == 3.0
        with Proc(PW): go(5); assert not capped(), "o teste de tela começou: a cota sai na hora"
        go(30); assert not capped(), "entre dois navegadores a cota não volta"
        go(5 + 61); assert capped() == 3.0, "a tela acabou: a cota volta"
    check("teste de tela é o processo vivo, não a palavra no script: 1503822 contido, tela de verdade sem cota", by_process)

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
        g["rules_learn"](case); assert not Path(g["RULES"]).exists(), "sem culpado, mas com 1 pesado só: nenhuma regra"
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
                assert g["set_quota"]({"cg": cg}, None), "solta"
                m = Path(cg, "cpu.max").read_text().split() if Path(cg, "cpu.max").exists() else ["max"]
                assert m[0] == "max" or int(m[0]) >= g["hardware"]()[0] * int(m[1]), ("solta: sem cpu.max, max ou todos os núcleos", m)
                class NoEmpty:  # systemd que recusa CPUQuota= vazio: solta com todos os núcleos
                    def __getattr__(self, k): return getattr(subprocess, k)
                    def run(self, a, **kw): return subprocess.CompletedProcess(a, 1) if a[-1] == "CPUQuota=" else subprocess.run(a, **kw)
                g["set_quota"]({"cg": cg}, 1.5); real, g["subprocess"] = g["subprocess"], NoEmpty()
                try: assert g["set_quota"]({"cg": cg}, None) and Path(cg, "cpu.max").read_text().split() == [str(g["hardware"]()[0] * 100000), "100000"], Path(cg, "cpu.max").read_text()
                finally: g["subprocess"] = real
                assert not g["set_quota"]({"cg": ""}, 2), "sem escopo: não finge"
            finally: g["SD"] = sd
        check("cota real no systemd: CPUQuota grava cpu.max e solta", quota)
    finally:
        p.kill(); subprocess.run(["systemctl", "--user", "stop", f"{unit}.scope"], capture_output=True); p.wait()

with tempfile.TemporaryDirectory() as d: main(Path(d))
sys.exit(1 if FAILED else 0)
