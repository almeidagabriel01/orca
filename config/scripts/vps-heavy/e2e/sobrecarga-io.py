"""Contenção de sobrecarga crítica + IO PSI: lentidão por disco, trava total de admissão, alívio rápido e pausa crítica.
Uso: python3 sobrecarga-io.py [caminho do vps-heavy]"""
import json, os, subprocess, sys, tempfile, time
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

def spawn(age, cmd=None):
    p = subprocess.Popen(["bash", "-c", "sleep 60 & wait"], preexec_fn=lambda: os.nice(max(0, 10 - os.nice(0)))); PROCS.append(p)
    return {"pid": p.pid, "status": "running", "command": cmd or f"npm run build-{p.pid}", "cwd": "/tmp/x",
            "startedAt": int(Clock.t - age), "lastCpuAt": int(Clock.t), "cpuNow": 1.5, "rssMB": 1000,
            "est": {"memMB": 1000, "cpu": 1.5, "durationS": 1200, "p50S": 1200, "samples": 4}}

def main(t: Path):
    state = t / "state"; (state / "config").mkdir(parents=True)
    (state / "fake-mem").write_text("24000")
    (state / "fake-cpu").write_text("1.0")
    (state / "fake-ncpu").write_text("12")
    (state / "fake-total-mb").write_text("48000")
    os.environ.update(HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="0")
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    g["time"] = Clock()

    j_sens = spawn(300, "pnpm playwright test")
    j_old = spawn(250, "npm run build-old")
    j_new = spawn(100, "npm run build-new")
    jobs = [j_sens, j_old, j_new]
    time.sleep(0.3)
    for j in jobs: g["save_job"](j)
    g["running_jobs"] = lambda: [j for j in jobs if j["status"] == "running"]
    g["is_wrapper"] = lambda p: str(p) in {str(j["pid"]) for j in jobs}
    g["outside_totals"] = lambda: {}  # a CPU real de fora da fila mudaria o fator provável do caso
    base = Clock.t

    def io_psi_liga_lentidao_e_aprende_regra():
        # IO PSI some avg60 = 20.5% (>= slowIoPsi 15%), CPU PSI baixo
        disk = {"cpu": 20, "load": 1.5, "ioSome": 12, "ioSome60": 20.5, "availMB": 24000}
        for share in (None, 0.1):  # disco ocupado por quem é de fora da fila (ou sem prova): não é lentidão da fila
            (state / "fake-brake.json").write_text(json.dumps({**disk, "ioShare": share}))
            for _ in range(3): Clock.t += 65; g["slow_pass"](Clock.t)
            assert not g["slow_state"]() and not Path(g["RULES"]).exists(), ("disco de fora", share)
        (state / "fake-brake.json").write_text(json.dumps({**disk, "ioShare": 0.8}))  # a fila faz 80% da gravação
        Clock.t += 5
        g["slow_pass"](Clock.t)
        assert not g["slow_state"](), "ainda não sustentou slowSustainS"
        Clock.t += 65
        g["slow_pass"](Clock.t)
        sl = g["slow_state"]()
        assert sl and sl.get("ioPsi") == 20.5, sl
        rules = json.loads(Path(g["RULES"]).read_text())["rules"]
        assert any(r["kind"] == "io" for r in rules), rules
        # recuperação abaixo de slowIoPsiOk (8%)
        (state / "fake-brake.json").write_text(json.dumps({"cpu": 10, "load": 0.5, "ioSome": 3, "ioSome60": 4, "availMB": 24000}))
        Clock.t += 10; g["slow_pass"](Clock.t)
        Clock.t += 125; g["slow_pass"](Clock.t)
        assert not g["slow_state"](), "deveria ter saído da lentidão após IO PSI cair"
    check("IO PSI (some avg10/avg60) aciona lentidão e registra regra de disco", io_psi_liga_lentidao_e_aprende_regra)

    def sobrecarga_critica_trava_admissao_inclusive_piso():
        # Cenário real de 18/12: load 4.45/núcleo, CPU PSI 73.5%, IO PSI 20.5%
        (state / "fake-brake.json").write_text(json.dumps({"cpu": 73.5, "load": 4.45, "ioSome": 20.5, "availMB": 24000}))
        w_job = {"pid": 9100, "status": "waiting", "command": "npm run lint", "cwd": "/tmp/x",
                 "queuedAt": int(Clock.t), "sched": 2,
                 "est": {"memMB": 200, "cpu": 0.2, "durationS": 20, "samples": 5, "trusted": 5}}
        g["save_job"](w_job)
        # Mesmo com run=[] (piso / mínimo garantido), sobrecarga crítica trava!
        w, _ = g["admit_walk"](["9100"], lambda _p: False, [])
        assert w["9100"] and w["9100"]["code"] == "overload", w
        assert "sobrecarga crítica" in g["reason"](w["9100"], {"cap": 9})
    check("sobrecarga crítica (load/núcleo + CPU/IO PSI) trava novas admissões inclusive piso", sobrecarga_critica_trava_admissao_inclusive_piso)

    def disco_de_fora():  # 22/12 13:31: fstrim e restic, IO PSI 30%, CPU em 8,5 de 12 e 31 GB livres
        def sinais(share, io=30, age=0, cpu=50):
            sig = {"cpu": cpu, "load": 3.5, "ioSome": io, "availMB": 31000}
            (state / "fake-brake.json").write_text(json.dumps(sig)); Path(g["SLOW"]).write_text(json.dumps({"ioShare": share, "ts": Clock.t - age}))
            assert bool(g["critical_overload"]()) == bool(g["critical_overload"](sig)), "com e sem sinais prontos: a mesma conta"
            return g["critical_overload"]()
        (state / "fake-cpu").write_text("8.5"); slow = Path(g["SLOW"]).read_text()
        try:
            assert not sinais(0.02), "disco de fora da fila não trava a admissão"
            w, _ = g["admit_walk"](["9100"], lambda _p: False, []); assert w["9100"] is None, w
            assert "CPU PSI" in sinais(0.02, cpu=73)[0] and len(sinais(0.02, cpu=73)) == 1, "a CPU segue travando"
            assert sinais(0.8), "a fila faz o disco: trava"
            assert sinais(0.02, io=65), "PSI de E/S muito alta: trava seja de quem for"
            assert sinais(None) and sinais(0.02, age=600), "sem medida fresca de quem grava: trava"
            (state / "fake-cpu").write_text("11.5")
            assert (sinais(0.02), any("IO PSI" in x for x in g["fast_pressure"]()))[1] is False, "faixa rápida: a mesma conta"
            assert (sinais(0.8), any("IO PSI" in x for x in g["fast_pressure"]()))[1] is True
        finally: (state / "fake-cpu").write_text("1.0"); Path(g["SLOW"]).write_text(slow)
    check("disco de fora da fila não trava a admissão; muito alto ou sem medida, trava", disco_de_fora)

    def alivio_rapido_sem_esperar_120s():
        (state / "fake-brake.json").write_text(json.dumps({"cpu": 73.5, "load": 4.45, "ioSome": 20.5, "availMB": 24000}))
        t0 = Clock.t
        g["slow_relief"](t0, {})  # marca critSince mesmo sem slow_state ligado
        assert os.getpriority(os.PRIO_PROCESS, j_new["pid"]) == 10
        Clock.t = t0 + 20  # 20s >= critReliefAfterS (15s), muito antes de 120s!
        g["slow_relief"](Clock.t, {})
        assert os.getpriority(os.PRIO_PROCESS, j_new["pid"]) == 19, "deveria aliviar o mais novo não sensível em 15s"
        assert os.getpriority(os.PRIO_PROCESS, j_sens["pid"]) == 10, "sensível (playwright) deve ser preservado"
    check("alívio rápido em sobrecarga crítica age em 15s (sem esperar 120s) e preserva sensível", alivio_rapido_sem_esperar_120s)

    def pausa_critica_e_retomada():
        (state / "fake-brake.json").write_text(json.dumps({"cpu": 73.5, "load": 4.45, "ioSome": 20.5, "availMB": 24000}))
        t0 = Clock.t
        g["brake_pass"]()  # inicia critSince e registra evento critical
        assert not g["paused_marker"](j_new["pid"]), "não pausa antes de critPauseAfterS"
        Clock.t = t0 + 35  # > critPauseAfterS (30s)
        g["brake_pass"]()
        m = g["paused_marker"](j_new["pid"])
        assert m and "sobrecarga crítica" in m.get("why", ""), f"esperava pausar j_new: {m}"
        assert not g["paused_marker"](j_sens["pid"]), "sensível não deve ser pausado na sobrecarga crítica"
        bs = g["brake_state"]()
        assert bs.get("critical"), bs
        # Alivia: deve retomar automaticamente
        (state / "fake-brake.json").write_text(json.dumps({"cpu": 10, "load": 0.5, "ioSome": 1, "availMB": 24000}))
        Clock.t += 60
        g["brake_pass"]()
        assert not g["paused_marker"](j_new["pid"]), "deveria retomar após sobrecarga crítica passar"
        log_text = Path(f"{g['Q']}/brake.log").read_text()
        assert '"ev": "critical"' in log_text and '"ev": "pause"' in log_text, log_text
    check("sobrecarga crítica sustentada pausa o mais novo não sensível, grava brake.log e retoma ao aliviar", pausa_critica_e_retomada)

    def pausa_poupa_prioritario():
        g["prio_for"], old = (lambda cwd: "alvo" if cwd == "/tmp/alvo" else None), g["prio_for"]; pick, c = g["pick_victim"], {**g["brake_conf"](True), "minRunning": 0, "pauseTests": True}
        live = {"lastCpuAt": int(Clock.t + 900)}; sens, plain, top = {**spawn(300, "pnpm playwright test"), **live}, {**spawn(250), **live}, {**spawn(100), **live, "cwd": "/tmp/alvo"}
        try:
            was = list(jobs); jobs[:] = [sens, top]; [g["save_job"](j) for j in jobs]
            (state / "fake-brake.json").write_text(json.dumps({"cpu": 73.5, "load": 4.45, "ioSome": 20.5, "availMB": 24000}))
            try:
                for _ in range(8): g["brake_pass"](); Clock.t += 10
                assert g["brake_state"]().get("critical") and not g["paused_marker"](top["pid"]), "crítica pela fila de verdade: o projeto prioritário não para com um comum rodando"
            finally: jobs[:] = was; (state / "fake-brake.json").write_text(json.dumps({"cpu": 10, "load": 0.5, "ioSome": 1, "availMB": 24000})); Clock.t += 60; g["brake_pass"]()
            assert pick([plain, top], c, Clock.t, (), [sens, plain, top])["pid"] == plain["pid"], "há comum que pode parar: é ele"
            assert pick([top], c, Clock.t, (), [sens, top]) is None, "só o sensível de comum: ninguém é pausado, o projeto prioritário segue"
            assert pick([top], c, Clock.t, (), [top])["pid"] == top["pid"], "sem comum rodando: ele pode parar"
            assert pick([top], c, Clock.t, (), [{**plain, "lane": "fast", "startedAt": int(Clock.t)}, top])["pid"] == top["pid"], "rápido não conta como comum"
            assert pick([sens, top], {**c, "pauseTests": False}, Clock.t)["pid"] == top["pid"], "travamento: proteger a máquina vem antes"
        finally: g["prio_for"] = old
    check("pausa do freio poupa o projeto prioritário enquanto há comum rodando", pausa_poupa_prioritario)

with tempfile.TemporaryDirectory() as d:
    try: main(Path(d))
    finally:
        for p in PROCS:
            try: subprocess.run(["pkill", "-P", str(p.pid)]); p.kill(); p.wait()
            except OSError: pass
        subprocess.run(["pkill", "-KILL", "-P", str(os.getpid())])  # o `_guard` da pausa ainda grava em state e quebra a limpeza
        try:
            while True: os.wait()
        except ChildProcessError: pass
sys.exit(1 if FAILED else 0)
