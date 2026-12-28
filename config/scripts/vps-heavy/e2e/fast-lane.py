"""Blindagem da faixa --lane fast: rebaixa padrões pesados, histórico longo, estouro de fastMaxS e pressão/sobrecarga.
Uso: python3 fast-lane.py [caminho do vps-heavy]"""
import json, os, shutil, signal, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED = []

class Clock:
    t = time.time()
    def __getattr__(self, k): return getattr(time, k)
    def time(self): return Clock.t

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:300]}", flush=True)

def main(t: Path):
    state = t / "state"; (state / "config").mkdir(parents=True)
    (state / "fake-mem").write_text("24000")
    (state / "fake-cpu").write_text("0.5")
    (state / "fake-ncpu").write_text("8")
    (state / "fake-total-mb").write_text("24028")
    os.environ.update(HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="0")
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    g["time"] = Clock()

    def rebaixa_padrao_pesado():
        heavy_cmds = [
            ["docker", "exec", "app", "php", "artisan", "test"],
            ["vendor/bin/phpunit"],
            ["pnpm", "playwright", "test"],
            ["pnpm", "check:changed"],
            ["pnpm", "vitest", "run"],
            ["bash", "scripts/portao.sh"],
            ["pnpm", "ci:local"],
        ]
        for idx, argv in enumerate(heavy_cmds, 5000):
            g["enqueue"](idx, int(Clock.t), "/tmp", " ".join(argv), "", argv, None, {"lane": "fast"})
            d = g["load"](idx)
            assert d["lane"] is None and d.get("demotedFromFast"), f"deveria rebaixar {argv}: {d}"
            assert str(idx) in g["read_order"](), f"rebaixado deve entrar na ordem pesada: {argv}"

        # comandos realmente rápidos permanecem na faixa rápida
        for idx, argv in enumerate([["pnpm", "vitest", "run", "src/foo.test.ts"], ["git", "status"]], 5100):
            g["enqueue"](idx, int(Clock.t), "/tmp", " ".join(argv), "", argv, None, {"lane": "fast"})
            d = g["load"](idx)
            assert d["lane"] == "fast" and not d.get("demotedFromFast"), f"não deveria rebaixar {argv}: {d}"
            assert str(idx) not in g["read_order"](), f"rápido não entra na ordem pesada: {argv}"
    def opcao_nao_e_arquivo():
        n, key = g["file_count"], g["family_key"]
        for cmd, want in (("npx vitest run --config config/v.config.ts src/a.test.ts", 1), ("npx vitest run src/a.test.ts --config=config/v.config.ts", 1), ("bunx vitest run -c v.mts a.test.ts", 1),
                          ("node scripts/run-vitest.mjs run --config v.config.ts --maxWorkers=2 a.test.ts", 1), ("NODE_OPTIONS=--import=./x.mjs npx vitest run --reporter ./r.ts --exclude b.test.ts a.test.ts", 1),
                          ("npx jest --config jest.config.js --runTestsByPath a.test.js", 1), ("npx vitest run -c v.ts a.test.ts b.test.ts", 2), ("npx jest --findRelatedTests a.ts b.ts c.ts", 3),
                          ("node --test a.test.mjs b.test.mjs", 2), ("bun run scripts/run-vitest.ts a.test.ts", 1), ("bun run test a.test.ts", 1), ("npx vitest run --config v.config.ts", 0), ("npx vitest run --config", 0), ("npx vitest run --bail a.test.ts", 1)):
            assert n(cmd) == want, (cmd, n(cmd), want)
        assert key("npx vitest run -c v.ts a.test.ts") != key("npx vitest run -c v.ts b.test.ts"), "um teste só tem a família dele, não a das listas"
        assert key("npx vitest run -c v.ts a.test.ts b.test.ts") == key("npx vitest run -c v.ts c.test.ts d.test.ts e.test.ts") == "npx vitest run -c v.ts <files>", "listas seguem juntas"
        assert key("npx vitest run a.test.ts  b.test.ts --bail 1") == "npx vitest run <files> --bail 1"
        assert g["parts_of"]({"argv": ["e2e", "a.ts b.ts", "c.ts d.ts", "--config", "x.ts"]}) == 2 and g["parts_of"]({"argv": ["e2e", "a.ts b.ts", "c.ts", "--config=x.ts"]}) == 2, "a config não é mais uma parte"
        for idx, (cmd, lane) in enumerate((("npx vitest run --config config/v.config.ts src/a.test.ts", "fast"), ("node scripts/run-vitest.mjs run --config v.config.ts a.test.ts", "fast"),
                                           ("npx vitest run -c v.config.ts a.test.ts b.test.ts", None), ("npx vitest run --config v.config.ts", None)), 5150):
            argv = cmd.split(); g["enqueue"](idx, int(Clock.t), "/tmp", cmd, "", argv, None, {"lane": "fast"}); d = g["load"](idx)
            assert d["lane"] == lane, (cmd, d["lane"], d.get("demotedFromFast"))
    check("--config, outras opções com caminho e o script executado não contam como arquivo de teste", opcao_nao_e_arquivo)
    check("--lane fast rebaixa padrões pesados/suítes e mantém comandos rápidos/vitest de 1 arquivo", rebaixa_padrao_pesado)

    def rebaixa_historico_longo():
        # grava histórico com p50 = 300s (> fastMaxS 120s)
        cmd = "python3 scripts/custom-sync.py"
        row = {"t": int(Clock.t - 100), "familyVersion": 1, "k": g["family_key"](cmd), "proj": "tmp",
               "memMB": 400, "cpu": 0.5, "durationS": 300, "rc": 0, "pss": True, "hw": [8, 24028]}
        Path(g["HIST"]).write_text(json.dumps(row) + "\n")
        g["enqueue"](5200, int(Clock.t), "/tmp", cmd, "", cmd.split(), None, {"lane": "fast"})
        d = g["load"](5200)
        assert d["lane"] is None and "fastMaxS" in (d.get("demotedFromFast") or ""), d
        assert "5200" in g["read_order"]()
    check("--lane fast rebaixa comando cujo histórico p50 > fastMaxS", rebaixa_historico_longo)

    def reclassifica_estouro_runtime():
        d = {"pid": 5300, "status": "running", "lane": "fast", "command": "echo slow",
             "cwd": "/tmp", "startedAt": int(Clock.t - 30), "est": {"memMB": 200, "cpu": 0.5, "durationS": 30, "samples": 1}}
        assert g["is_fast"](d) and not g["holds_slot"](d)
        d["startedAt"] = int(Clock.t - 150)  # > fastMaxS (120s)
        assert not g["is_fast"](d), "rápido acima de fastMaxS deve virar pesado"
        assert g["holds_slot"](d), "reclassificado deve contar no teto de pesados"
    check("job --lane fast rodando há mais de fastMaxS vira pesado e conta no teto", reclassifica_estouro_runtime)

    def pressao_e_sobrecarga_travam_fast():
        # limpa estado anterior
        for f in Path(g["JOBS"]).glob("*.json"): f.unlink()
        g["write_order"]([])
        me = str(os.getpid())
        g["alive"] = lambda p: str(p) in (me, "6001")
        g["is_wrapper"] = lambda p: str(p) in (me, "6001")
        g["save_job"]({"pid": int(me), "status": "waiting", "lane": "fast", "command": "git status",
                       "cwd": "/tmp", "queuedAt": int(Clock.t), "sched": 2,
                       "est": {"memMB": 100, "cpu": 0.2, "durationS": 5, "samples": 2}})
        # Pressão alta (CPU PSI 55 >= 50) com os 8 núcleos ocupados e 0 rápidos rodando: permite 1 rápido leve
        (state / "fake-brake.json").write_text(json.dumps({"cpu": 55, "load": 1.5, "ioSome": 2})); (state / "fake-cpu").write_text("8")
        assert g["tick"](me) == "first", "com pressão alta e 0 rápidos rodando, permite 1 rápido leve"
        # Agora já tem 1 rápido rodando -> 2º rápido fica bloqueado
        g["save_job"]({"pid": 6001, "status": "running", "lane": "fast", "slot": 1, "command": "git diff",
                       "cwd": "/tmp", "startedAt": int(Clock.t - 10), "lastCpuAt": int(Clock.t)})
        assert g["tick"](me) == "wait", "com pressão alta e 1 rápido já rodando, 2º rápido deve esperar"
        assert g["load"](me)["lastWait"] == "pressure", g["load"](me)
        assert g["load"](me)["fastWait"]["code"] == "pressure", "o ls mostra a pressão, não a ordem dos pesados"
        (state / "fake-cpu").write_text("5"); (state / "fake-brake.json").write_text(json.dumps({"cpu": 5, "load": 0.5, "ioSome": 25}))
        assert g["fast_pressure"]() == [], "IO PSI com núcleo livre não segura a faixa rápida"
        (state / "fake-brake.json").write_text(json.dumps({"cpu": 55, "load": 1.5, "ioSome": 2}))  # PSI alta sem falta de núcleo (job em leque já limitado): a rápida anda
        assert g["fast_pressure"]() == [] and g["tick"](me) == "first", "núcleo livre: PSI de CPU não segura a faixa rápida"
        g["save_job"]({**g["load"](me), "status": "waiting"}); (state / "fake-cpu").write_text("8")
        # Sobrecarga crítica (load/core 3.5 >= 3.0 + IO PSI 20 >= 15): 0 rápidos permitidos mesmo com 0 rodando
        Path(f"{g['JOBS']}/6001.json").unlink()
        (state / "fake-brake.json").write_text(json.dumps({"cpu": 70, "load": 3.5, "ioSome": 20}))
        assert g["tick"](me) == "wait", "em sobrecarga crítica, nem 1 rápido deve entrar"
        assert g["load"](me)["lastWait"] == "overload", g["load"](me)
    check("pressão alta limita --lane fast a no máximo 1; sobrecarga crítica trava 100%", pressao_e_sobrecarga_travam_fast)

    def porta_da_sobrecarga():  # 22/12/2026, 09:55 a 10:14: 1 job em leque, carga 5,5/núcleo só de CPU, e o bun install --priority de 1 min parado
        for f in Path(g["JOBS"]).glob("*.json"): f.unlink()
        now = int(Clock.t); base = {"cwd": "/tmp", "sched": 2, "queuedAt": now, "lastCpuAt": now}
        def sinais(brake=None, **kw):
            sig = {"cpu": 90, "load": 5.5, "ioSome": 1, "io": 0, "memFull": 0, "latMs": 30, "swapIO": 0, "availMB": 24000, **kw}
            (state / "fake-brake.json").write_text(json.dumps(sig)); Path(g["BRAKE_STATE"]).write_text(json.dumps({"ts": Clock.t, "over": False, "signals": sig, **(brake or {})}))
        (state / "fake-cpu").write_text("8")
        leque = {**base, "pid": os.getpid(), "status": "running", "command": "node testar-mudou.mjs", "startedAt": now - 1800, "cpuNow": 7.73, "est": {"memMB": 1883, "cpu": 3.65, "durationS": 585, "samples": 0}}
        w = lambda pid, dur, n=3, **kw: {**base, "pid": pid, "status": "waiting", "command": f"cmd {pid}", "est": {"memMB": 600, "cpu": 1.0, "durationS": dur, "samples": n}, **kw}
        jobs = [w(7301, 900), w(7302, 40), w(7303, 40), w(7304, 900, priority=True), w(7305, 900, priority=True)]
        for j in jobs: g["save_job"](j)
        def walk(run): r, _ = g["admit_walk"]([str(j["pid"]) for j in jobs], lambda _p: False, run); return [p for p, x in r.items() if x is None]
        sinais(); assert walk([leque]) == ["7302", "7304"], ("1 curto e o 1º prioritário; comum e 2ºs esperam", walk([leque]))
        assert walk([{**leque, "cpuNow": 3.0, "cpuCap": 3.0}]) == ["7302", "7304"], "culpado já com cota: igual"
        assert walk([leque, {**w(7302, 40), "status": "running", "startedAt": now}]) == ["7304"], "um curto por vez"
        assert walk([leque, {**w(7304, 900, priority=True), "status": "running", "startedAt": now}]) == ["7302"], "um prioritário por vez"
        assert walk([]) == [] and walk([{**leque, "cpuNow": 2.0}]) == [], "carga de fora da fila: a trava total continua"
        assert walk([{**leque, "pid": os.getpid() + i} for i in range(3)]) == [], "3 jobs passando da parte: trava total"
        for why, brake, kw in (("disco", None, {"ioSome": 20}), ("carga extrema", None, {"load": 6.4}), ("latência", None, {"latMs": 2000}), ("memória travada", None, {"memFull": 40}), ("freio de memória", {"over": True, "cpuOnly": False}, {})):
            sinais(brake, **kw); assert walk([leque]) == [], f"travamento de verdade ({why}): ninguém entra"
        for share, io, want in ((0.02, 20, ["7302", "7304"]), (0.8, 20, []), (0.02, 65, [])):  # disco de fora não fecha a porta; da fila, ou muito alto, fecha
            Path(g["SLOW"]).write_text(json.dumps({"ioShare": share, "ts": Clock.t})); sinais(ioSome=io); assert walk([leque]) == want, ("disco", share, io, walk([leque]))
        Path(g["SLOW"]).unlink()
        sinais(); Path(g["BRAKE_STATE"]).unlink(); assert walk([leque]) == [], "sem medida fresca: fechado"
        sinais(); (state / "config" / "native.json").write_text(json.dumps({"tune": {"screenRx": "("}}))
        try: assert walk([leque]) == ["7302", "7304"], "a porta não depende do screenRx"
        finally: (state / "config" / "native.json").unlink()
        tela, g["screen_job"] = g["screen_job"], lambda d: True  # 28/12/2026, 07:49 a 08:17: o culpado era teste de tela com 10 processos, e um git log de 5 s esperou 1188 s
        try: sinais(load=4.3, cpu=81); assert walk([{**leque, "group": "e2e", "cpuNow": 7.8}]) == ["7302", "7304"], "culpado que é teste de tela: a porta é a mesma"
        finally: g["screen_job"] = tela
        solo = {**leque, "exclusive": True}; sinais(); assert g["crit_door"]({**w(7305, 40), "lane": "fast", "est": {"cpu": 1.0, "memMB": 300, "durationS": 40, "samples": 0}}, [solo]) == "", "ao lado do exclusivo, só o que comprovadamente não pesa"
        sinais(); g["save_job"](w(7302, 40, est={"memMB": 90000, "cpu": 1.0, "durationS": 40, "samples": 3})); assert "7302" not in walk([leque]), "não cabe na memória: espera"
        for f in Path(g["JOBS"]).glob("*.json"): f.unlink()
        me = str(os.getpid()); g["alive"] = g["is_wrapper"] = lambda p: str(p) in (me, "7201")
        g["save_job"]({**leque, "pid": 7201}); g["save_job"]({**w(int(me), 12), "lane": "fast"})
        assert g["tick"](me) == "first", "faixa rápida: um curto entra"
        tela, g["screen_job"] = g["screen_job"], lambda d: True
        try: g["save_job"]({**g["load"](me), "status": "waiting"}); assert g["tick"](me) == "first", "e ao lado de teste de tela também"
        finally: g["screen_job"] = tela
        (state / "config" / "native.json").write_text(json.dumps({"tune": {"critDoorLoadPerCore": 0}}))
        try: g["save_job"]({**g["load"](me), "status": "waiting"}); assert g["tick"](me) == "wait", "0 desliga"
        finally: (state / "config" / "native.json").unlink()
    check("sobrecarga de CPU de 1 job da fila: entram 1 curto e 1 --priority; travamento de verdade barra todos", porta_da_sobrecarga)

    def cabeca_presa_nao_segura():
        for f in Path(g["JOBS"]).glob("*.json"): f.unlink()
        me = str(os.getpid())
        g["alive"] = lambda p: str(p) in (me, "6100")
        g["is_wrapper"] = lambda p: str(p) in (me, "6100")
        (state / "fake-brake.json").write_text(json.dumps({"cpu": 5, "load": 0.5, "ioSome": 2})); (state / "fake-cpu").write_text("1")
        base = {"status": "waiting", "lane": "fast", "command": "git status", "cwd": "/tmp", "sched": 2, "est": {"memMB": 100, "cpu": 0.2, "durationS": 5, "samples": 2}}
        g["save_job"]({**base, "pid": 6100, "queuedAt": int(Clock.t) - 60, "lastWait": "order"})
        g["save_job"]({**base, "pid": int(me), "queuedAt": int(Clock.t)})
        assert g["tick"](me) == "wait" and g["load"](me)["lastWait"] == "order", "atrás de outro rápido que pode entrar: espera a vez"
        g["save_job"]({**g["load"](6100), "lastWait": "docker-exec"})
        assert g["tick"](me) == "first", "o da frente espera só o docker exec dele: não segura os de trás"
    check("rápido da frente preso por motivo só dele não segura a faixa rápida", cabeca_presa_nao_segura)

    def reserva_nao_segura_vaga_livre():  # 21/12 14:11: biome && tsc (não é de 1 processo) esperou 6 min a reserva com as 3 vagas rápidas livres
        for f in Path(g["JOBS"]).glob("*.json"): f.unlink()
        me = str(os.getpid())
        g["alive"] = lambda p: str(p) in (me, "7100")
        g["is_wrapper"] = lambda p: str(p) == me
        Path(g["STARVE"]).write_text(json.dumps({"code": "starve", "pid": 7100, "waitS": 467, "ts": Clock.t}))
        g["save_job"]({"pid": int(me), "status": "waiting", "lane": "fast", "command": "bunx biome format x && bunx tsc", "cwd": "/tmp", "sched": 2,
                       "queuedAt": int(Clock.t), "est": {"memMB": 100, "cpu": 0.5, "durationS": 45, "samples": 3}})
        assert g["tick"](me) == "first", "vaga rápida livre: a reserva do 1º pesado não segura"
        g["save_job"]({**g["load"](me), "status": "waiting", "lastWait": None})
        g["fast_slots"] = lambda: 0
        g["tick"](me)
        rows = [json.loads(l) for l in Path(g["DECISIONS"]).read_text().splitlines()]
        r = next(x for x in reversed(rows) if x["code"] == "starve")
        assert r["pid"] == int(me) and r["by"] == 7100, ("a linha da decisão é do job que espera; o da reserva vai em by", r)
        Path(g["STARVE"]).unlink()
    check("reserva do 1º pesado não segura vaga rápida livre; decisão com o pid certo", reserva_nao_segura_vaga_livre)

def run_now_na_faixa_rapida():  # processos reais: o que vale é o job começar, não a mensagem
    t = Path(tempfile.mkdtemp()); q = t / "s"; (q / "config").mkdir(parents=True); procs = []
    (q / "config/max-jobs").write_text("1"); (q / "config/fast-slots").write_text("1")  # 1 pesada e 1 rápida, ambas ocupadas
    (q / "config/native.json").write_text(json.dumps({"brake": {"enabled": False, "cgroup": False}, "tune": {"sessionMaxWaiting": 0, "autoMax": False, "minRun": 1}}))
    for k, v in (("fake-mem", 30000), ("fake-cpu", 1), ("fake-ncpu", 12), ("fake-total-mb", 48000)): (q / k).write_text(str(v))
    env = {**os.environ, "HEAVY_STATE_DIR": str(q), "VPS_HEAVY_NATIVE": "0", "VPS_HEAVY_UNKNOWN_GAP_S": "0"}
    def start(*args):
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", *args], cwd=t, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True); procs.append(p); return p
    def status(p):
        try: return json.loads((q / "jobs" / f"{p.pid}.json").read_text())["status"]
        except (OSError, ValueError, KeyError): return None
    def until(p, want):
        end = time.time() + 20
        while status(p) != want:
            assert time.time() < end, f"job {p.args[-1]}: {status(p)}, esperado {want}"
            time.sleep(0.2)
    def runnow(*args): return subprocess.run([str(SCRIPT), "run-now", *args], env=env, capture_output=True, text=True)
    try:
        heavy = start("sleep", "60"); until(heavy, "running")
        first = start("--lane", "fast", "sleep", "61"); until(first, "running")
        a, b, c = (start("--lane", "fast", "sleep", n) for n in ("62", "63", "64"))
        for p in (a, b, c): until(p, "waiting")
        r = runnow(str(c.pid), "--extra"); assert r.returncode == 0, r.stderr
        until(c, "running"); assert status(a) == status(b) == "waiting", "o --extra não abre vaga para os outros"
        r = runnow(str(b.pid)); assert r.returncode == 0, r.stderr
        time.sleep(1.5); assert status(b) == "waiting", "sem --extra não fura a vaga cheia"
        os.killpg(first.pid, signal.SIGKILL); first.wait()
        until(b, "running"); assert status(c) == "running", "o extra não ocupa a vaga rápida"
        assert status(a) == "waiting", "sem --extra vai para a frente da faixa rápida"
        assert runnow(str(heavy.pid)).returncode != 0, "job rodando não é job esperando"
    finally:
        for p in procs:
            try: os.killpg(p.pid, signal.SIGKILL)
            except OSError: pass
            p.wait()
        shutil.rmtree(t, ignore_errors=True)

with tempfile.TemporaryDirectory() as d: main(Path(d))
check("run-now vale para job da faixa rápida, com e sem --extra", run_now_na_faixa_rapida)
sys.exit(1 if FAILED else 0)
