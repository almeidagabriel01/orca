"""Janela reservada da medição (EASY backfill): relógio falso, script real, estado em pasta temporária.
Uso: python3 reserva.py [caminho do vps-heavy]            testes
     python3 reserva.py --sim <script antigo>             compara espera da medição e vazão com a regra antiga"""
import contextlib, io, json, os, random, statistics, sys, tempfile, time, types
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

HERE = Path(__file__).resolve().parent
SIM = sys.argv[1:2] == ["--sim"]
NEW = HERE.parent / "vps-heavy"
SCRIPT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 and not SIM else NEW
FAILED = []

class Clock:
    t = float(int(time.time()))
    def __getattr__(self, k): return getattr(time, k)
    def time(self): return Clock.t

class World:  # uma fila falsa: jobs em JOBS, admissão pelo admit_walk do script
    def __init__(self, script=SCRIPT, cap=6, brake=None, tune=None):
        self.dir = Path(tempfile.mkdtemp()); (self.dir / "config").mkdir()
        (self.dir / "config/native.json").write_text(json.dumps({"brake": {"countOutside": False, "diskMinGB": 0, **(brake or {})}, "tune": {"simUseRx": "zz-nunca-casa", "strictAlone": True, **(tune or {})}}))
        (self.dir / "config/max-jobs").write_text(str(cap))
        for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (self.dir / k).write_text(str(v))
        os.environ.update(HEAVY_STATE_DIR=str(self.dir), VPS_HEAVY_NATIVE="0")
        g = {"__name__": "lib", "__file__": str(script)}
        exec(compile(script.read_text(), str(script), "exec"), g)
        for n in ("sim_sweep", "reap_gate", "overrun_pass"): g[n] = lambda *a, **k: None
        g["outside_jobs"] = lambda *a, **k: []
        g["time"] = Clock()
        g["running_jobs"] = lambda: list(self.run.values())
        self.g, self.run, self.wait, self.pid, self.log = g, {}, {}, 1000, []

    def job(self, dur, p90=None, known=True, cmd=None, mem=500, **kw):
        self.pid += 1
        return {"pid": self.pid, "status": "waiting", "command": cmd or f"npm run job{self.pid}", "cwd": "/tmp/x", "sched": 2,
                "queuedAt": Clock.t, "startedAt": None, "slot": self.pid % 90, "rssMB": mem, "cpuNow": 0.5, "lastCpuAt": None,
                "est": {"memMB": mem, "cpu": 0.1, "durationS": int(p90 or dur), "p50S": int(dur), "p90S": int(p90 or dur), "samples": 4 if known else 0, "trusted": 4 if known else 0},
                "dur": dur, **kw}

    def put(self, d): (Path(self.g["JOBS"]) / f"{d['pid']}.json").write_text(json.dumps(d))
    def add(self, *a, **kw):
        d = self.job(*a, **kw); self.wait[str(d["pid"])] = d; self.put(d); return d
    def add_run(self, *a, ago=0, **kw):
        d = self.job(*a, **kw); d.update(status="running", startedAt=Clock.t - ago); self.run[str(d["pid"])] = d; self.put(d); return d
    def meas(self, dur=600, cmd="node perf/medir.mjs", **kw): return self.add(dur, cmd=cmd, known=False, **kw)

    def keep(self):
        k = sorted(self.wait, key=lambda p: not self.wait[p].get("priority"))
        st = lambda p: self.g["is_strict"](self.wait[p])
        return [p for p in k if not st(p)] + [p for p in k if st(p)]
    def walk(self):
        k = self.keep()
        return self.g["admit_walk"](k, lambda p: False, list(self.run.values()), me_pid=k[0])[0] if k else {}
    def why(self, d): return self.walk().get(str(d["pid"]))
    def finish(self, d):
        p = str(d["pid"]); self.run.pop(p); (Path(self.g["JOBS"]) / f"{p}.json").unlink()
        if self.g["is_strict"](d) and "meas_chain" in self.g: self.g["meas_chain"](False)
    def step(self):  # termina quem acabou, admite quem puder (um por vez, como os wrappers)
        for d in list(self.run.values()):
            if Clock.t >= d["startedAt"] + d["dur"]: self.finish(d)
        while True:
            go = next((p for p, w in self.walk().items() if w is None), None)
            if go is None: return
            d = self.wait.pop(go); d.update(status="running", startedAt=Clock.t)
            running = [x for x in self.run.values() if self.g["is_strict"](x)]
            assert not running, f"job {d['pid']} começou com a medição {running[0]['pid']} rodando"
            if self.g["is_strict"](d):
                assert not self.run, f"medição começou junto de {list(self.run)}"
                if "meas_chain" in self.g: self.g["meas_chain"](True)
            self.run[go] = d; self.put(d); self.log.append((Clock.t, d))

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:400]}", flush=True)

def stream(w, rng, known=1.0, n=8):  # mantém n jobs de 5 a 60 min esperando
    while sum(not w.g["is_strict"](d) for d in w.wait.values()) < n:
        dur = rng.randint(300, 3600); w.add(dur, known=rng.random() < known)

def tests():
    def the_240():
        for seed in range(10):
            Clock.t = float(int(Clock.t) + 10 ** 6); rng = random.Random(seed); w = World()
            for _ in range(120):
                stream(w, rng); w.step(); Clock.t += 60
            longest = max(d["startedAt"] + d["dur"] for d in w.run.values())
            m = w.meas(); t0 = Clock.t
            while str(m["pid"]) in w.wait:
                stream(w, rng); w.step(); Clock.t += 60
                assert Clock.t - t0 < 4 * 3600, "nunca começou"
            start = next(t for t, d in w.log if d["pid"] == m["pid"])
            assert start <= longest + 60, f"seed {seed}: começou {int(start - longest)}s depois do job mais longo que já rodava"
            while str(m["pid"]) in w.run:
                stream(w, rng); w.step(); Clock.t += 60  # step() falha se algo começar com ela rodando
    check("2 h 40: fluxo contínuo de 5 a 60 min, começa até o fim do mais longo que já rodava", the_240)

    def backfill():
        w = World(); w.add_run(3000); m = w.meas()
        short, long_, unknown = w.add(600), w.add(3600), w.add(60, known=False)
        r = w.walk()
        assert r[str(short["pid"])] is None, r
        for x in (long_, unknown):
            assert r[str(x["pid"])]["code"] == "strict" and r[str(x["pid"])]["at"] == Clock.t + 3000, r
        mw = r[str(m["pid"])]
        hhmm = time.strftime("%H:%M", time.localtime(Clock.t + 3000))
        assert w.g["reason"](mw, {"cap": 6}) == f"medição reservada para {hhmm}", w.g["reason"](mw, {"cap": 6})
        assert w.g["reason"](r[str(long_["pid"])], {"cap": 6}) == f"espera a medição de {hhmm}"
        assert w.g["missing"](mw, {"cap": 6}) and w.g["missing"](r[str(long_["pid"])], {"cap": 6})
    check("curto conhecido entra antes de T; longo e sem histórico esperam", backfill)

    def fast_lane():
        w = World(); w.add_run(3000); w.meas()
        ok, no = w.add(600, lane="fast"), w.add(3600, lane="fast")
        r = w.walk()
        assert r[str(ok["pid"])] is None and r[str(no["pid"])]["code"] == "strict", r
    check("faixa rápida segue a mesma conta", fast_lane)

    def fast_unknown():  # 02:51 de 21/12: portão de p90 81 min rodando há 11 min; lighthouse reservou 04:00; vitest rápido sem histórico parado
        w = World(); w.add_run(4860, ago=660, cmd="bash scripts/portao.sh")
        m = w.meas(cmd="lighthouse ci-local 318ab597e80c", hold=True, holdKey="k")
        vt = w.add(90, known=False, lane="fast", mem=800, cmd="npm exec -w pallas-web -- vitest run --maxWorkers=2 src/__tests__/ci-local-jobs")
        heavy = w.add(90, known=False, cmd="npm run sem-historico")
        r = w.walk()
        assert r[str(vt["pid"])] is None, r
        assert r[str(heavy["pid"])]["code"] == "strict" and r[str(m["pid"])]["code"] == "strict", r
        sc, res = w.g["brake_conf"](True), {"t": Clock.t + 4200}
        e = dict(vt["est"]); e.pop("p50S"); e.pop("p90S")
        assert w.g["fill_dur"](vt, e, sc) == w.g["tune"]("fastMaxS"), "sem amostra nem parente: o teto da faixa rápida"
        assert w.g["fill_dur"](vt, dict(e, p50S=600, p90S=5000), sc) == 5000, "parentes de 83 min: o p90 deles"
        assert not w.g["fits_before"](vt, dict(e, p50S=600, p90S=5000), res, sc)
        w.wait.pop(str(heavy["pid"])); (Path(w.g["JOBS"]) / f"{heavy['pid']}.json").unlink()
        vt["dur"] = 5000; w.step()
        assert str(vt["pid"]) in w.run, "o rápido entrou"
        Clock.t += 4300; w.step()  # o portão acabou; o rápido passou da reserva: a medição espera ele, como espera quem já roda
        assert str(m["pid"]) in w.wait and str(vt["pid"]) in w.run, (list(w.run), list(w.wait))
        Clock.t += 800; w.step()
        assert str(m["pid"]) in w.run, "o rápido acabou: a medição começa"
    check("rápido sem histórico cabe antes da reserva pelo teto da faixa; atrasado, a medição espera", fast_unknown)

    def priority():  # entregas de 40 min sem histórico chegam sem parar: passam à frente da medição que não começou, mas só até strictMaxWaitS
        for seed in range(5):
            Clock.t = float(int(Clock.t) + 10 ** 6); rng = random.Random(seed); w = World()
            w.add_run(3000); m = w.meas(); t0 = Clock.t
            while str(m["pid"]) in w.wait:
                while len(w.wait) < 5: w.add(2400, known=False, priority=True)
                w.step(); Clock.t += 60
                assert Clock.t - t0 < 4 * 3600, f"seed {seed}: --priority empurrou a medição sem fim"
            start = next(t for t, d in w.log if d["pid"] == m["pid"])
            assert start <= t0 + 3600 + 2400 + 120, f"seed {seed}: começou {int(start - t0)}s depois de entrar"
        w = World(); w.add_run(3000); w.meas(); p = w.add(2400, known=True, priority=True, p90=600)
        assert w.walk()[str(p["pid"])] is None, "prioridade com histórico e p90 antes de T preenche"
        w = World(); w.add_run(3000); w.meas(); p, q = w.add(2400, known=False, priority=True), w.add(2400, known=False)
        r = w.walk(); assert r[str(p["pid"])] is None and r[str(q["pid"])]["code"] == "strict", r  # a entrega passa; o comum segue esperando
        w2 = World(); w2.add_run(3000, cmd="node perf/medir.mjs"); p2 = w2.add(10, priority=True)
        assert w2.walk()[str(p2["pid"])]["code"] == "strict", "medição rodando: nada começa"
    check("entrega passa à frente da medição que não começou, com limite; a que já roda termina", priority)

    def delivery():  # um render pausa sozinho para a entrega entrar e volta depois; nada fica parado além da duração típica dele
        w = World(cap=2); g, t0 = w.g, Clock.t
        def mark(d, c, why, by="freio", sig=None):
            assert not c["reclaim"]; (Path(g["PAUSED"]) / f"{d['pid']}.json").write_text(json.dumps({"token": "x", "at": Clock.t, "how": "stop", "pids": [], "containers": [], "maxS": 9, "why": why, "by": by}))
        g["pause_job"] = mark; paused = lambda d: g["paused_marker"](d["pid"])
        render = w.add_run(1200, cmd="npx remotion render src/index.ts X", group="lote", ago=300)
        other = w.add_run(1200, cmd="npx vitest run", ago=300); sem = lambda **kw: w.job(600, **kw)
        for cmd in ("bash deploy.sh remotion", "npx remotion render && psql x", "supabase db push # remotion", "npx playwright test remotion", "node migrate.js remotion", "npm run job"):
            assert not g["delivery_victim"](sem(cmd=cmd), g["brake_conf"](True), Clock.t), cmd
        assert not g["delivery_victim"](sem(cmd="npx remotion render", priority=True), g["brake_conf"](True), Clock.t), "render que é entrega"
        t = w.add(600, priority=True, group="lote", lastWait="cap", queuedAt=t0 - 100); g["write_order"]([str(t["pid"])])
        full = lambda d: g["group_full"](d, list(w.run.values()))
        assert full(t) and w.why(t)["code"] == "cap", w.why(t)
        run = lambda: list(w.run.values())
        g["delivery_pass"](run(), Clock.t); m = paused(render)
        assert m and m["delivery"] == t["pid"] and m["maxS"] == 1200 and not paused(other), m
        assert not full(t) and w.why(t) is None, "pausado não ocupa vaga nem o grupo da entrega"
        assert full(sem(group="lote")), "para os comuns o grupo segue ocupado"
        g["prio_pass"](); assert paused(render), "entrega ainda esperando: segue pausado"
        t.update(status="running", startedAt=Clock.t); w.put(t); w.run[str(t["pid"])] = w.wait.pop(str(t["pid"])); g["write_order"]([])
        g["delivery_pass"](run(), Clock.t); assert paused(render), "a entrega usa a vaga do grupo dele"
        w.finish(t); Clock.t += 700; g["delivery_pass"](run(), Clock.t); assert not paused(render), "entrega acabou: volta"
        Clock.t += 601; assert g["delivery_left"](render) == 500 and g["delivery_victim"](render, g["brake_conf"](True), Clock.t)
        (Path(g["META"]) / f"{render['pid']}.json").write_text(json.dumps({"pausedS": 1200})); assert not g["delivery_victim"](render, g["brake_conf"](True), Clock.t), "já ficou parado a duração típica dele"
        med = w.add_run(600, cmd="node perf/medir.mjs"); t2 = w.add(600, priority=True, lastWait="cap", queuedAt=Clock.t - 100); g["write_order"]([str(t2["pid"])])
        (Path(g["META"]) / f"{render['pid']}.json").unlink(); g["delivery_pass"](run(), Clock.t); assert not paused(render), "medição rodando: pausar não ajuda"
    check("render pausa para a entrega, solta vaga e grupo, e volta com limite", delivery)

    def deliveries(tune=None, brake=None, typical=1200):  # pausa e volta reais, sem processo: só o relógio é falso
        w = World(cap=2, tune=tune, brake=brake); g = w.g; Path(g["Q"]).mkdir(exist_ok=True)
        g.update(tree=lambda p: [], own_cg=lambda *a: "", docker_owned=lambda: {}, subprocess=types.SimpleNamespace(Popen=lambda *a, **k: None, DEVNULL=None), slow_state=lambda: None)
        render = w.add_run(typical, cmd="npx remotion render src/index.ts X", ago=300, cpu=0.1)
        def wait(**kw): t = w.add(600, priority=True, lastWait="cpu", queuedAt=Clock.t - 100, **kw); g["write_order"]([str(t["pid"])]); return t
        def leave(t): w.wait.pop(str(t["pid"])); (Path(g["JOBS"]) / f"{t['pid']}.json").unlink(); g["write_order"]([])
        go = lambda: g["delivery_pass"](list(w.run.values()), Clock.t); meta = lambda: g["jload"](f"{g['META']}/{render['pid']}.json", {})
        return w, g, render, wait, leave, go, meta, lambda: g["paused_marker"](render["pid"])
    def immune():  # 27/12: solto por uma entrega, o render ficou 10 min sem poder parar para a seguinte
        w, g, render, wait, leave, go, meta, paused = deliveries()
        a = wait(); go(); assert paused()["delivery"] == a["pid"]
        Clock.t += 18; leave(a); go(); assert not paused() and meta()["until"] == int(Clock.t) + 600, meta()
        Clock.t += 35; b = wait(); c = g["brake_conf"](True)
        assert not g["pausable"](render, c, Clock.t), "contra job comum a imunidade não muda"
        go(); assert paused() and paused()["delivery"] == b["pid"], "a segunda entrega espera a imunidade da primeira"
        leave(b); g["resume_job"](render["pid"], "sobrecarga passou"); Clock.t += 35; wait(); go(); assert paused(), "solto pelo freio: a entrega também pode"
        for back in (lambda p: g["op_resume"](p), lambda p: g["op_brake"](["resume", p]), lambda p: g["op_brake"](["resume"])):
            w, g, render, wait, leave, go, meta, paused = deliveries(); g["alive"] = g["is_wrapper"] = lambda p: True
            wait(); go(); assert paused()
            with contextlib.redirect_stdout(io.StringIO()): back(str(render["pid"]))
            Clock.t += 35; go(); assert not paused(), "o dono retomou à mão: a entrega respeita"
            Clock.t += 600; go(); assert paused(), "e só pela imunidade"
    check("a imunidade de quem acabou de voltar não segura outra entrega; a do dono, sim", immune)

    def swing():  # a pausa abre a vaga, mas a memória do render segue ocupada: o motivo vai e volta, e a mesma entrega não gasta as pausas dele
        w, g, render, wait, leave, go, meta, paused = deliveries(); a, b = wait(), wait(); g["write_order"]([str(a["pid"]), str(b["pid"])]); t0, when = Clock.t, []
        while Clock.t - t0 < 560:
            for t in (a, b): t["lastWait"] = "memory" if paused() else "cap"; w.put(t)
            was = paused(); go(); m = paused()
            if m and not was: when.append((m["delivery"], Clock.t - t0))
            Clock.t += 5
        assert [p for p, _ in when] == [a["pid"], b["pid"]] and meta()["pauses"] == 2, when
        while Clock.t - t0 < 700 and not paused(): Clock.t += 5; a["lastWait"] = "cap"; w.put(a); go()
        assert paused() and paused()["delivery"] == a["pid"], "passada a imunidade, a mesma entrega pode de novo"
    check("motivo que vai e volta: cada entrega pausa o mesmo render uma vez por immuneS", swing)

    def ceiling():  # 27/12, 23:57: teto de processos cheio, e a entrega não parava ninguém: a pausa do dono gastou a última do render, e a geração de voz e o teste sem prazo não eram candidatos
        w, g, render, wait, leave, go, meta, paused = deliveries(); g["alive"] = g["is_wrapper"] = lambda p: True
        c = g["brake_conf"](True)
        for _ in range(2): g["pause_job"](render, c, "memória"); g["resume_job"](render["pid"]); Clock.t += 700
        g["pause_job"](render, c, "pedido do dono", "dono"); g["resume_job"](render["pid"], "pedido manual", True); Clock.t += 700
        assert meta()["pauses"] == 2, "a pausa do dono não gasta as que a fila pode fazer"
        left = g["delivery_left"](render); g["pause_job"](render, c, "pedido do dono", "dono"); Clock.t += 1300; g["resume_job"](render["pid"], "pedido manual", True); Clock.t += 700
        assert g["delivery_left"](render) == left and meta()["pausedS"] >= 1300, "nem o tempo que a entrega pode deixá-lo parado; a duração segue descontando"
        t = wait(); t["lastWait"] = "cap"; w.put(t); go(); assert paused() and paused()["delivery"] == t["pid"], "teto cheio: a entrega abre lugar"
        leave(t); go(); Clock.t += 700; wait(); go(); assert not paused() and meta()["pauses"] == 3, "e maxPausesPerJob segue valendo"
        d = Path(tempfile.mkdtemp()); (d / "t.sh").write_text("cd api\npytest -q tests\n"); (d / "p.sh").write_text("timeout 400 pytest -q tests\n"); (d / "v.sh").write_text("npx vitest run\n"); (d / "dois.sh").write_text("bash v.sh\nnode --test a.mjs\n"); (d / "api").mkdir(); (d / "bin").mkdir()
        for f, text in {"ut.sh": "timeout 400 python3 -m unittest", "m1.sh": "bash m2.sh\npytest -q", "m2.sh": "npx prisma migrate deploy", "ci.sh": "pytest -q\nnpm run unit", "prazo.py": "@pytest.mark.timeout(5)", "test_a.py": "# npm test\ndef test_a(): pass", "bin/pytest": "from _pytest.config import main"}.items(): (d / f).write_text(text + "\n")
        can = lambda cmd: bool(g["delivery_victim"](w.add_run(1200, cmd=cmd, ago=300, cpu=0.1, cwd=str(d), argv=cmd.split(), est={"cpu": 3, "memMB": 800, "durationS": 1200, "samples": 5, "sensitive": False}), c, Clock.t))
        for cmd in ("bash /x/voicestudio/gerar.sh", "pytest -q", "pytest -q test_a.py", "bin/pytest -q", "node --test a.mjs", "python3 -m unittest", "cd api && pytest -q"): assert can(cmd), ("render ou teste sem prazo", cmd)
        for cmd in ("npx vitest run", "npm test", "bash p.sh", "bash v.sh", "bash dois.sh", "pytest --timeout=60", "node --test --test-timeout=900 a.mjs", "npx playwright test", "pytest && ./deploy.sh", "docker exec x pytest", "npm run build", "timeout 400 python3 -m unittest", "bash ut.sh", "bash t.sh", "bash m1.sh", "bash ci.sh", "pytest -q && npm run unit", "pytest -q prazo.py", "pytest -q; bash m2.sh",
                    "npx eslint src/voice", "npm --prefix voice-app run build", "curl -m 60 https://x/voice"): assert not can(cmd), ("tem prazo, não chama o executor direto, ou não é teste", cmd)
        for f in ("pytest.ini", "pyproject.toml", "setup.cfg", "tox.ini", "conftest.py"):
            (d / f).write_text("timeout = 60\n"); assert not can("pytest -q") and not can("cd api && pytest -q"), ("prazo na configuração, também na pasta de cima", f); (d / f).unlink()
        (d / "api/tests").mkdir(); (d / "api/tests/test_b.py").write_text("def test_b(): pass\n"); assert can("pytest -q api/tests")
        for f in ("api/pytest.ini", "api/tests/conftest.py"):
            (d / f).write_text("timeout = 60\n"); assert not any(map(can, ("pytest -q api/tests", "pytest -q api/tests/test_b.py::test_b", "cd api && pytest -q tests"))), ("prazo na configuração da pasta dada ao pytest", f); (d / f).unlink()
    check("teto cheio: a entrega pausa render ou teste sem prazo; a pausa do dono não gasta o limite", ceiling)

    def many_deliveries():  # entregas sem parar: o render nunca fica parado além de deliveryPauseS nem mais vezes que maxPausesPerJob
        for tune, brake, limit, times in (({}, {}, 1200, 3), ({"deliveryPauseS": 300}, {}, 300, 3), ({"deliveryPauseS": 300}, {"maxPausesPerJob": 99}, 300, 99), ({}, {"maxPausesPerJob": 1}, 1200, 1)):
            for each in (20, 90, 5000):
                w, g, render, wait, leave, go, meta, paused = deliveries(tune, brake); t0, stopped, count, was = Clock.t, 0, 0, None
                t = wait(); since = Clock.t
                while Clock.t - t0 < 4 * 3600:
                    left, was_ = g["delivery_left"](render), paused(); go(); m = paused(); assert not m or was_ or left >= g["brake_conf"](True)["pauseGapS"], left; count += bool(m) and m != was and not was; was = m
                    if m and Clock.t - m["at"] >= m["maxS"]: g["resume_job"](render["pid"], "tempo máximo pausado"); was = None  # o que o brake_pass faz
                    if Clock.t - since >= each: leave(t); go(); was = paused(); t = wait(); since = Clock.t  # outra entrega
                    Clock.t += 5; stopped += 5 if paused() else 0
                assert not paused() and 0 < stopped <= limit + 5 * count and count == meta()["pauses"] <= times, (tune, brake, each, stopped, count, meta())
    check("entregas seguidas: o render para no máximo deliveryPauseS ao todo e maxPausesPerJob vezes", many_deliveries)

    def fixed_t():
        w = World(); a = w.add_run(1000); m = w.meas(); w.walk(); t = Clock.t + 1000
        Clock.t += 10
        w.add_run(5000, priority=True)  # admitido depois da medição
        x = w.add(2000); r = w.walk()
        assert r[str(x["pid"])]["code"] == "strict", r
        assert w.g["reservation"](w.keep(), lambda p: False, list(w.run.values()))["t"] == t, "job admitido depois não empurra T"
        w.finish(a); y = w.add(5)
        assert w.walk()[str(y["pid"])]["code"] == "strict", "quem já rodava terminou: não preenche mais"
    check("T não anda por job admitido depois; acabando os antigos, para de preencher", fixed_t)

    def early():
        w = World(); a, b = w.add_run(600), w.add_run(3000); m = w.meas()
        assert w.why(m)["at"] == Clock.t + 3000
        w.finish(b); assert w.why(m)["at"] == Clock.t + 600, "recalcula quando um termina antes"
        w.finish(a); assert w.why(m) is None
    check("T recalcula quando um termina; a medição começa antes", early)

    def over():
        w = World(); w.add_run(2000, p90=1000, ago=1500); m = w.meas()
        assert w.why(m)["at"] == Clock.t + 300, w.why(m)
        s, l = w.add(200), w.add(400); r = w.walk()
        assert r[str(s["pid"])] is None and r[str(l["pid"])], r
    check("job que estourou o p90: previsão = agora + 20 % do que já rodou", over)

    def idle():
        w = World(); d = w.add_run(9000, ago=4000, lastCpuAt=Clock.t - 4000); m = w.meas()
        assert w.why(m) is None, w.why(m)
    check("ocioso não conta como rodando", idle)

    def short_running():
        w = World(); w.add_run(100, short=True); m = w.meas()
        assert w.why(m)["at"] == Clock.t + 100, w.why(m)
        f = World(); f.add_run(100, lane="fast"); m2 = f.meas()
        assert f.why(m2) is not None
    check("medição não começa com curto ou rápido rodando", short_running)

    def not_ready():
        def held(w, m):
            x = w.add(9000); w.add_run(3000)
            r = w.walk()
            return (r[str(x["pid"])] or {}).get("code") == "strict"
        w = World(); assert held(w, w.meas()), "controle: sem impedimento segura"
        w = World(); w.g["ext_lock"] = lambda d: "/x" if "medir" in d.get("command", "") else None; w.g["lock_busy"] = lambda p: True
        assert not held(w, w.meas()), "trava externa"
        w = World(); w.g["brake_over"] = lambda *a: True; w.g["brake_state"] = lambda: {"over": True, "cpuOnly": False}
        x = w.add(9000); w.meas(); w.add_run(3000)
        assert w.walk()[str(x["pid"])]["code"] == "brake", "freio: o motivo é o freio"
        w = World(); assert not held(w, w.meas(sched=0)), "sem vaga do Orca"
        w = World(); w.g["disk_low"] = lambda c: True
        x = w.add(100); w.meas(); w.add_run(3000)
        assert w.walk()[str(x["pid"])] is None, "disco"
    check("medição presa por trava, freio, disco ou Orca não segura a fila", not_ready)

    def chain():
        w = World(); m1, m2, m3 = w.meas(), w.meas(), w.meas()
        other = w.add(3000, queuedAt=Clock.t)
        w.run.clear(); w.wait = {str(d["pid"]): d for d in (m1, m2, m3, other)}
        w.step(); assert list(w.run) == [str(m1["pid"])], w.run
        Clock.t += 600; w.step(); assert list(w.run) == [str(m2["pid"])], "a 2ª roda em seguida"
        Clock.t += 600; w.step(); assert list(w.run) == [str(other["pid"])], "depois do limite a fila anda"
        x = w.add(9000); Clock.t += 601; r = w.walk()
        assert r[str(x["pid"])]["code"] == "strict", "passado o tempo, a 3ª reserva de novo: " + str(r)
    check("duas medições seguidas; a 3ª deixa a fila andar um tempo", chain)

    def cause():
        w = World(); a = w.add_run(7200); m = w.meas(); mw = w.why(m)
        txt = w.g["reason"](mw, {"cap": 6})
        assert str(a["pid"]) in txt and a["command"] in txt and "reservada para" in txt, txt
    check("espera prevista acima de strictMaxWaitS diz o job que causa", cause)

    def cores():  # 21/12 12:5x, sem strictAlone: a medição reserva só os núcleos dela; o resto da máquina e a faixa rápida seguem
        w = World(tune={"strictAlone": False})
        for k, v in (("fake-ncpu", 12), ("fake-cpu", 3)): (w.dir / k).write_text(str(v))
        m = w.add_run(600, cmd="lighthouse ci-local 6b09343b", hold=True, holdKey="k"); m["est"]["cpu"] = 2.5; w.put(m)
        a, m2 = w.add(300), w.meas(cmd="lighthouse ci-local outro")
        r = w.g["admit_walk"]([str(m2["pid"]), str(a["pid"])], lambda p: False, list(w.run.values()), me_pid=str(a["pid"]))[0]
        assert r[str(a["pid"])] is None, ("pesado que cabe fora dos núcleos dela entra", r)
        assert r[str(m2["pid"])] == {"code": "strict", "pid": m["pid"]}, ("uma medição por vez", r)
        assert w.g["meas_cores"](m) == 3 and w.g["meas_cores"](dict(m, cpuNow=3.4)) == 4
        for p in (str(a["pid"]), str(m2["pid"])): w.wait.pop(p); (Path(w.g["JOBS"]) / f"{p}.json").unlink()
        w.finish(m); (w.dir / "fake-cpu").write_text("11.5")  # máquina cheia: a medição que espera reserva os núcleos já
        for _ in range(4): x = w.add_run(3000, ago=60); x["est"]["cpu"] = 2.75; x["cpuNow"] = 2.75; w.put(x)  # o mínimo garantido já roda
        m3, b = w.meas(cmd="lighthouse ci-local 3"), w.add(300)
        r = w.g["admit_walk"]([str(m3["pid"]), str(b["pid"])], lambda p: False, list(w.run.values()), me_pid=str(b["pid"]))[0]
        assert r[str(m3["pid"])]["code"] in ("cpu", "cap") and r[str(b["pid"])]["code"] == "starve" and r[str(b["pid"])].get("meas"), r
        assert w.g["starve_hold"]({"pid": 1, "lane": "fast"}) is None, "a faixa rápida segue fora dos núcleos da medição"
    check("sem strictAlone: medição reserva só os núcleos dela, uma por vez; a faixa rápida segue", cores)

    def hold_label():
        w = World(); w.add_run(3000)
        h = w.meas(cmd="lighthouse ci-local 318ab597e80c", hold=True, holdKey="k")
        x = w.add(9000)
        r = w.walk()
        assert r[str(h["pid"])].get("at") and r[str(x["pid"])]["code"] == "strict", r
    check("hold 'lighthouse ci-local <sha>' é medição", hold_label)

    def old_keys():
        w = World(tune={"strictWaitS": 5, "strictDrainS": 5}); m = w.meas(); assert w.why(m) is None
        for k in ("strictWaitS", "strictDrainS"): assert k not in w.g["TUNE_DEF"]
    check("chave antiga no native.json é ignorada sem erro", old_keys)

    def pace():  # job que escreve n/total: o fim previsto vem do ritmo dele, sem o preparo; data, caminho e outro total não enganam
        w = World(); g, t0 = w.g, Clock.t; d = w.add_run(600, ago=1800); pc = None
        for n, at in ((1, 0), (2, 60), (11, 600)): pc = g["pace_step"](pc, f"\x1b[1A\x1b[2K[{n}/90] [chromium] a.e2e.ts:63:3\nlote 2/3\n", t0 + at)
        assert (pc["total"], pc["n0"], pc["n"]) == (90, 1, 11), pc
        assert g["pace_step"](None, "21/12/2026 src/3/90 v1.2/10.5 9/3", t0) is None
        d["pace"] = pc
        assert g["pace_left"](d, t0 + 600) == 79 * 60, g["pace_left"](d, t0 + 600)
        assert g["pred_end"](d, t0 + 600) == t0 + 600 + 79 * 60
        assert g["pace_left"]({**d, "startedAt": t0 + 400}, t0 + 600) is None, "antes de paceAfterS o ritmo ainda não vale"
        (Path(g["OUT"]) / f"{d['pid']}.out").write_text("[12/90] x\n")
        assert g["pace_read"](str(d["pid"]), pc, t0 + 660)["n"] == 12
    check("previsão pelo ritmo do próprio job", pace)

    def honest():  # sem ritmo: a faixa é a do erro real das estimativas, só com as que duraram mais do que o job já rodou; nunca 0 falso
        w = World(); g = w.g
        Path(g["HIST"]).write_text("".join(json.dumps({"t": Clock.t, "k": f"job {i}", "rc": 0, "durationS": 100 * i, "est": {"durationS": 1000, "samples": 4}}) + "\n" for i in range(1, 101)))
        q = w.add(600); r = w.add_run(600, ago=1500); old = w.add_run(600, ago=60000)
        assert g["eta_left"](q, Clock.t)[:3] == (600, 3000, 5400), g["eta_left"](q, Clock.t)  # razões de 0,1 a 10 sobre 600 s
        lo, mid, hi, by = g["eta_left"](r, Clock.t)
        assert by == "histórico" and 0 < lo < mid < hi <= 4500, (lo, mid, hi)
        assert g["eta_left"](old, Clock.t) is None
        g["is_wrapper"] = g["alive"] = lambda p: True
        out = io.StringIO()
        with contextlib.redirect_stdout(out): g["op_ls"]("--json")
        js = {j["pid"]: j for j in json.loads(out.getvalue())["jobs"]}
        assert js[r["pid"]]["etaS"] == mid and js[r["pid"]]["etaRangeS"] == [lo, hi] and js[old["pid"]]["etaS"] is None, js[r["pid"]]
        assert js[q["pid"]]["durRangeS"] == [600, 5400], js[q["pid"]]
    check("previsão sem ritmo é uma faixa honesta", honest)

    def ls():
        w = World(); w.add_run(3000); m = w.meas(); x = w.add(9000)
        w.walk()
        w.g["is_wrapper"] = lambda p: True; w.g["alive"] = lambda p: True
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf): w.g["op_ls"]("--json")
        js = {j["pid"]: j for j in json.loads(buf.getvalue())["jobs"]}
        assert js[m["pid"]]["reason"].startswith("medição reservada para ") and js[m["pid"]]["etaS"] == 3000, js[m["pid"]]
        assert js[x["pid"]]["reason"].startswith("espera a medição de "), js[x["pid"]]
    check("ls mostra a reserva e quem espera", ls)

def sim():
    old = Path(sys.argv[2]).resolve()
    rows = [json.loads(l) for l in (NEW.parent / "history-sample.jsonl").read_text().splitlines() if l.strip()]
    def one(script, seed, n_meas, prio=0.0, prio_known=0.75):
        Clock.t = float(int(Clock.t) + 10 ** 6); rng = random.Random(seed); w = World(script)
        w.g["publish"] = w.g["log_decision"] = lambda *a, **k: None  # só E/S; não decide nada
        def fill():
            while sum(not w.g["is_strict"](d) for d in w.wait.values()) < 8:
                r = rng.choice(rows); base = min(r["durationS"], 5400)
                pr = rng.random() < prio
                w.add(base * rng.uniform(0.6, 1.5), p90=base * 1.4, known=rng.random() < (prio_known if pr else 0.75), mem=r["memMB"], priority=pr)
        def tick(): fill(); w.step(); Clock.t += 60
        for _ in range(120): tick()
        ms = [w.meas() for _ in range(n_meas)]; t0 = Clock.t
        while Clock.t - t0 < 6 * 3600: tick()
        starts = {d["pid"]: t for t, d in w.log}
        waits = [(starts.get(m["pid"], t0 + 6 * 3600) - t0) / 60 for m in ms]
        done = [d for t, d in w.log if t >= t0 and not w.g["is_strict"](d)]
        return max(waits), len(done), sum(min(d["dur"], t0 + 6 * 3600 - d["startedAt"]) for d in done) / 3600
    SEEDS = 10
    for label, n_meas, prio, known in (("", 1, 0, 0.75), ("", 2, 0, 0.75), (" 70% --priority", 1, 0.7, 0.75), (" 70% --priority sem histórico", 1, 0.7, 0)):
        for name, script in (("antiga", old), ("nova", NEW)):
            res = [one(script, s, n_meas, prio, known) for s in range(SEEDS)]
            waits = sorted(r[0] for r in res)
            print(f"{n_meas} medição(ões){label} regra {name}: espera da última min mediana={statistics.median(waits):.0f} p90={waits[int(SEEDS * 0.9) - 1]:.0f} máx={waits[-1]:.0f} | "
                  f"outros em 6 h: jobs iniciados={statistics.mean(r[1] for r in res):.1f} job-hora={statistics.mean(r[2] for r in res):.1f}")

if __name__ == "__main__":
    if SIM: sim()
    else:
        tests()
        sys.exit(1 if FAILED else 0)
