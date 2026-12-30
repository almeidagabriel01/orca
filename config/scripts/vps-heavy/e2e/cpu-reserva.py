"""CPU na subida de job sem histórico: reserva, palpite do histórico e teto do mínimo garantido (só para quem não tem histórico).
Uso: python3 cpu-reserva.py [caminho do vps-heavy]   (o script antigo falha no caso real). Sem carga, sem rede, sem tocar a fila real."""
import json, os, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED = []

class Clock:  # relógio falso
    t = 1_800_000_000.0
    def __getattr__(self, k): return getattr(time, k)
    def time(self): return Clock.t

def load_script(state, platform=None):
    os.environ.update(HEAVY_STATE_DIR=state, VPS_HEAVY_NATIVE="0")
    os.environ.pop("VPS_HEAVY_UNKNOWN_GAP_S", None)
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    real = sys.platform
    if platform: sys.platform = platform
    try: exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    finally: sys.platform = real
    for n in ("sim_sweep", "reap_gate", "overrun_pass"): g[n] = lambda *a, **k: None
    g["outside_jobs"] = lambda *a, **k: []
    g["time"] = Clock()
    return g

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:300]}", flush=True)

class Box:
    def __init__(self, t, name, ncpu=12, mb=49152, platform=None, native=None):
        self.state = t / name; (self.state / "config").mkdir(parents=True)
        (self.state / "config/native.json").write_text(json.dumps({"brake": {"countOutside": False, "shortBypass": False}, "tune": {"simUseRx": "zz-nunca-casa", "procsPerJob": 1, "endToEndGroupRx": "", **(native or {})}}))
        (self.state / "config/max-jobs").write_text("99")
        for k, v in (("fake-mem", 40000), ("fake-ncpu", ncpu), ("fake-total-mb", mb)): (self.state / k).write_text(str(v))
        Clock.t = 1_800_000_000.0
        self.g = load_script(str(self.state), platform); self.ncpu = ncpu; self.pid = 1000
    def fake(self, **kw):
        for k, v in kw.items(): (self.state / k).write_text(str(v))
    def psi(self, v): (self.state / "fake-brake.json").write_text(json.dumps({"availMB": 30000, "memTotalMB": 49152, "cpu": v}))
    def job(self, status="running", cpu=None, samples=0, cpuNow=0.0, started=None, **kw):
        self.pid += 1; now = Clock.t
        j = {"pid": self.pid, "status": status, "command": f"bash e2e-{self.pid}.sh", "cwd": "/tmp/x", "sched": 2, "queuedAt": now - 5, "startedAt": started, "slot": self.pid % 99 + 1,
             "rssMB": 500, "cpuNow": cpuNow, "cpuS": 0.0, **kw}
        j["est"] = {"memMB": 800, "cpu": self.g.get("unknown_cpu", lambda: 1.0)() if cpu is None else cpu, "durationS": 300, "samples": samples, "trusted": samples}
        if status == "running": j["startedAt"] = now - 600 if started is None else started
        (Path(self.g["JOBS"]) / f"{j['pid']}.json").write_text(json.dumps(j))
        return j
    def walk(self, run, wait):
        return self.g["admit_walk"]([str(j["pid"]) for j in wait], lambda p: False, run)[0]
    def load(self, n, **kw): return [self.job(cpuNow=kw.pop("now", 1.3), **kw) for _ in range(n)]

def real_history(b, n=100):  # o que os jobs que entraram sem histórico usaram nesta máquina: mediana 0,6, p75 1,1, p90 1,9
    vals = [0.6] * (n // 2) + [1.1] * (n // 4) + [1.9] * (n * 15 // 100) + [2.5] * (n - n // 2 - n // 4 - n * 15 // 100)
    rows = [{"t": 1, "k": f"k{i}", "cpu": v, "durationS": 400, "rc": 0, "hw": [b.ncpu, 49152], "est": {"samples": 0}} for i, v in enumerate(vals)]
    Path(b.g["HIST"]).write_text("".join(json.dumps(r) + "\n" for r in rows))
def storm(b, running, waiting, demand, ticks=6, dt=20, psi=True):
    """Todo job quer `demand` núcleos (sobe em 60 s); a CPU se reparte quando passa da máquina. Devolve (demanda de pico em núcleos, quantos entraram)."""
    run, wait, peak, ncpu = list(running), list(waiting), 0.0, b.ncpu
    ramp = lambda j: min(1.0, (Clock.t - j["startedAt"]) / 60)
    for _ in range(ticks):
        tot = sum(demand * ramp(j) for j in run)
        share = min(1.0, ncpu / tot) if tot else 1.0
        for j in run: j["cpuNow"] = round(demand * ramp(j) * share, 2); j["cpuS"] += j["cpuNow"] * dt
        b.fake(**{"fake-cpu": round(min(ncpu, tot), 2)})
        if psi: b.psi(min(100, max(0, 100 * (tot / ncpu - 0.7) / 0.4)))
        peak = max(peak, tot)
        b.g["running_jobs"] = lambda: run
        b.g["slow_pass"](Clock.t)
        w = b.walk(run, wait)
        for j in [j for j in wait if w.get(str(j["pid"])) is None]:
            wait.remove(j); j.update(status="running", startedAt=Clock.t, cpuNow=0.0); run.append(j)
        Clock.t += dt
    return max(peak, sum(demand for _ in run)), len(run) - len(running)  # o pico conta quem entrou no último passo

def main(t):
    def real_case():
        b = Box(t, "real"); real_history(b)
        run, wait = b.load(2, samples=0), [b.job("waiting", startedAt=None) for _ in range(6)]
        peak, entered = storm(b, run, wait, demand=2.0)
        print(f"  pico {peak:g} de {b.ncpu}, entraram {entered}"); assert peak <= 1.1 * b.ncpu, f"demanda {peak:g} de {b.ncpu} núcleos ({entered} entraram)"
    check("caso real: seis e2e sem histórico, a cada 20 s, não levam a máquina a mais de 1,1x a CPU", real_case)

    def alone():
        b = Box(t, "alone"); b.fake(**{"fake-cpu": 12}); b.psi(100)
        w = b.job("waiting", startedAt=None)
        assert b.walk([], [w])[str(w["pid"])] is None, "um job sozinho sempre entra"
    check("um job sozinho entra mesmo com CPU cheia e PSI 100", alone)

    def light():
        b = Box(t, "light"); run = b.load(8, samples=5, cpu=0.3, now=0.3); b.fake(**{"fake-cpu": 2.4}); b.psi(10)
        wait = [b.job("waiting", cpu=0.3, samples=5, startedAt=None) for _ in range(3)]
        w = b.walk(run, wait)
        assert all(w[str(j["pid"])] is None for j in wait), w
        assert b.g["capacity"](run)["cpuReserved"] == 0
    check("jobs conhecidos e leves entram todos", light)

    def scales():
        b = Box(t, "scales"); big = b.job("waiting", cpu=11, samples=5, startedAt=None); two = b.job("waiting", cpu=11, samples=0, startedAt=None)
        assert b.walk([], [big, two])[str(big["pid"])] is None
        run = [b.job(cpu=11, samples=0, cpuNow=2.0, started=Clock.t - 10)]; b.fake(**{"fake-cpu": 2.0})
        w = b.walk(run, [two])[str(two["pid"])]
        assert w and w["code"] == "cpu" and 8.0 <= w["reserved"] <= 9.0, w  # o que o 1º ainda vai tomar já está reservado
    check("job que escala com os núcleos: o 1º entra e a subida dele fica reservada", scales)

    def reserve_once():
        b = Box(t, "once"); run = [b.job(cpu=3.0, samples=0, cpuNow=1.0, started=Clock.t - 10)]; b.fake(**{"fake-cpu": 1.0})
        c = b.g["capacity"](run)
        assert 1.8 <= c["cpuReserved"] <= 2.0 and c["cpuBusy"] == 1.0, c  # esperado 3,0 − já usa 1,0; o usado conta uma vez só (no medido)
        Clock.t += 300
        assert b.g["capacity"](run)["cpuReserved"] == 0, "passou cpuRampS: só vale o medido"
    check("reserva = esperado − o que já usa, sem dobrar, e some depois da subida", reserve_once)

    def outside():
        b = Box(t, "outside"); run = [b.job(cpuNow=0.3, started=Clock.t - 900)]; b.fake(**{"fake-cpu": 12}); b.psi(95)
        wait = [b.job("waiting", startedAt=None) for _ in range(5)]
        for _ in range(8): b.g["slow_pass"](Clock.t); Clock.t += 20
        b.g["running_jobs"] = lambda: run
        assert not b.g["slow_state"](), "carga de fora (a fila usa pouco da CPU) não liga a lentidão"
        w = b.walk(run, wait)
        assert all(x and x["code"] == "cpu" for x in w.values()), w  # o mínimo só vale com folga real
        b.fake(**{"fake-cpu": 6}); w = b.walk(run, wait)
        assert w[str(wait[0]["pid"])] is None and sum(x is None for x in w.values()) <= 6, w  # com folga, entra o que cabe
    check("CPU cheia por carga de fora: nem o mínimo garantido entra; com folga, entra o que cabe", outside)

    def prio():
        b = Box(t, "prio"); run = b.load(5, now=2.0); b.fake(**{"fake-cpu": 10}); b.psi(10)
        top, other = b.job("waiting", startedAt=None, priority=True), b.job("waiting", startedAt=None)
        w = b.walk(run, [top, other])
        assert w[str(top["pid"])] is None and w[str(other["pid"])] is not None, w  # prioridade só ordena: a CPU que sobra vai ao 1º
    check("prioridade só ordena; a CPU reservada vale para todos", prio)

    def machines():
        for ncpu, mb in ((4, 8192), (12, 49152), (32, 131072)):
            b = Box(t, f"m{ncpu}", ncpu, mb); real_history(b)
            run, wait = b.load(max(1, ncpu // 3), samples=0), [b.job("waiting", startedAt=None) for _ in range(ncpu)]
            peak, entered = storm(b, run, wait, demand=2.0, ticks=8)
            assert peak <= 1.1 * ncpu, f"{ncpu} CPUs: demanda {peak:g}"
            assert entered >= 1 or ncpu < 6, f"{ncpu} CPUs: ninguém entrou"
            assert b.walk([], [b.job("waiting", startedAt=None)])
    check("máquinas de 4, 12 e 32 CPUs: teto proporcional e a fila anda", machines)

    def mac():
        b = Box(t, "mac", 8, 16384, platform="darwin")
        g = b.g; g["mac_in_use"] = lambda: False; g["mem_avail_mb"] = lambda: 30000
        assert g["tune"]("cpuRampS") == 0 and g["tune"]("guaranteeCpuPerCore") == 0
        run = [b.job(cpu=3.0, samples=0, cpuNow=0.1, started=Clock.t - 5)]
        c = g["capacity"](run)
        assert c["cpuReserved"] == 0 and not c["hardCpu"], c  # regras do Mac ficam como eram
    check("Mac: sem reserva nem teto duro (regras do Mac não mudam)", mac)

    def known():
        b = Box(t, "known"); real_history(b)
        # job COM histórico: o garantido ignora a carga de fora, mas não passa da CPU que a própria fila precisa
        run = [b.job(cpu=0.46, samples=3, cpuNow=2.0) for _ in range(3)]; b.fake(**{"fake-cpu": 12}); b.psi(60)
        w = b.job("waiting", cpu=0.46, samples=3, startedAt=None)
        assert b.walk(run, [w])[str(w["pid"])]["code"] == "cpu", "CPU real cheia: nem o garantido entra"
        b.fake(**{"fake-cpu": 6})
        assert b.walk(run, [w])[str(w["pid"])] is None, "a fila precisa de 6,5 de 12 e há folga real: entra"
        run = [b.job(cpu=4.0, samples=3, cpuNow=1.0) for _ in range(3)]  # medido baixo pela disputa; a necessidade é 4 cada
        r = b.walk(run, [w])[str(w["pid"])]
        assert r and r["code"] == "cpu", r
    check("job com histórico: entra com folga real; sensível conta a CPU que a fila precisa, não a medida", known)

    def real_queue():
        b = Box(t, "queue"); run = [b.job(cpu=2.0, samples=3, cpuNow=2.0, command="npm run build")]; b.fake(**{"fake-cpu": 4}); b.psi(0)
        w = b.job("waiting", cpu=1.0, samples=3, startedAt=None, command="npm run lint")
        assert b.walk(run, [w])[str(w["pid"])] is None, "folga real: entra"
        b.fake(**{"fake-load": 30, "fake-cpu": 12}); b.psi(100)  # carga 30 em 12 (a noite real), PSI alta e CPU cheia: fila de CPU real
        r = b.walk(run, [w])[str(w["pid"])]; assert r and r["code"] == "cpu" and r.get("queued"), r
        b.fake(**{"fake-cpu": 4})  # carga e PSI de um job em leque já limitado, com 8 núcleos livres: a fila não segura
        assert b.walk(run, [w])[str(w["pid"])] is None, "fila de CPU sem falta de CPU não segura"
        b.fake(**{"fake-load": 2})
        # sensível rodando (e2e): o medido baixo engana; a soma das necessidades (4 + 3×2,5 + 1 > 12) segura
        run = [b.job(cpu=4.0, samples=3, cpuNow=1.0, command="npx playwright test")] + [b.job(cpu=2.5, samples=3, cpuNow=1.0, command="npm run build") for _ in range(3)]
        r = b.walk(run, [w])[str(w["pid"])]; assert r and r["code"] == "cpu" and r.get("sensitive"), r
        run = [b.job(cpu=4.0, samples=3, cpuNow=1.0, command="npm run x")] + run[1:]
        assert b.walk(run, [w])[str(w["pid"])] is None, "sem sensível, a CPU real (4 de 12) decide"
    check("fila de CPU real (carga e PSI) e job sensível rodando seguram qualquer pesado", real_queue)

    def kin():
        b = Box(t, "kin"); g = b.g
        rows = [{"t": i, "k": f"bash -lc echo {i}\nnpx playwright test", "proj": "a", "cwd": "/w/p/a", "cpu": c, "durationS": d, "rc": 1, "hw": [12, 49152], "familyVersion": 1}
                for i, (c, d) in enumerate(((0.9, 8000), (3.2, 4800), (1.5, 6500)))]
        Path(g["HIST"]).write_text("".join(json.dumps(r) + "\n" for r in rows))
        e = g["estimate"]({"command": "bash -lc echo novo\nnpx playwright test", "cwd": "/w/p/a", "argv": []})
        assert e["samples"] == 0 and e["cpu"] == 3.2 and e["p50S"] == 6500 and e["sensitive"], e  # mesmo script na mesma pasta: CPU e ritmo dele
    check("sem histórico: a família parecida (mesma pasta e script) dá CPU e ritmo", kin)

    def unknown():
        b = Box(t, "unk"); g = b.g
        assert g["unknown_cpu"]() == 1.0, "sem histórico: o palpite"
        rows = [{"t": 1, "k": f"k{i}", "cpu": 2.0, "durationS": 400, "rc": 0, "hw": [12, 49152], "est": {"samples": 0}} for i in range(40)]
        rows += [{"t": 2, "k": "curto", "cpu": 9.0, "durationS": 30, "rc": 0, "hw": [12, 49152], "est": {"samples": 0}},
                 {"t": 3, "k": "conhecido", "cpu": 9.0, "durationS": 900, "rc": 0, "hw": [12, 49152], "est": {"samples": 4}}]
        Path(g["HIST"]).write_text("".join(json.dumps(r) + "\n" for r in rows))
        assert g["unknown_cpu"]() == 2.0, g["unknown_cpu"]()  # curto e conhecido não entram; 40 amostras pesam mais que o palpite
        Path(g["HIST"]).write_text("".join(json.dumps(r) + "\n" for r in rows[:2]))
        assert g["unknown_cpu"]() == 1.0, g["unknown_cpu"]()  # 2 amostras de 20: o palpite pesa mais
    check("CPU esperada de job desconhecido vem do histórico desta máquina", unknown)

    def unknown_short():
        b = Box(t, "unk-short", native={"procsPerJob": 0}); g = b.g
        rows = [{"t": i, "k": f"k{i}", "cpu": cpu, "durationS": dur, "rc": 0, "hw": [12, 49152], "est": {"samples": 0}}
                for i, (cpu, dur) in enumerate([(3.0, 400)] * 40 + [(0.8, 60)] * 40)]
        Path(g["HIST"]).write_text("".join(json.dumps(r) + "\n" for r in rows))
        e = g["family_est"]({"command": "novo", "cwd": "/w/p/a"}, [], [{"durationS": 60}])
        assert e["cpu"] == 0.8 and g["unknown_cpu"]() == 3.0, e
        Path(g["HIST"]).write_text("".join(json.dumps(r) + "\n" for r in rows[:40] + rows[40:42]))
        assert g["unknown_cpu"](short=True) == 3.0, "sem amostras suficientes, mantém o palpite conservador"
        b.fake(**{"fake-cpu": 5.8, "fake-ncpu": 8}); b.psi(0)
        run = [b.job(cpu=2, samples=5, cpuNow=2), b.job(cpu=2, samples=5, cpuNow=2)]
        w = b.job("waiting", cpu=e["cpu"], samples=0)
        assert b.walk(run, [w])[str(w["pid"])] is None
    check("desconhecido curto aprende de curtos e entra com CPU livre", unknown_short)

    def procs():  # 12 núcleos, 3 processos por comando: orçamento de 9 processos, teto de jobs pela memória (12)
        b = Box(t, "procs", native={"procsPerJob": 0}); g = b.g; (b.state / "config/max-jobs").unlink()
        g["ceiling_state"] = lambda change=None: {"base": 12, "bonus": 0}; b.fake(**{"fake-cpu": 6}); b.psi(10)
        fan = lambda: b.job(cpu=3.0, samples=5, cpuNow=3.0, command="bash -c node --test")
        lint = lambda: b.job(cpu=1.0, samples=5, cpuNow=1.0, command="npx eslint src")
        tsc = lambda: b.job("waiting", startedAt=None, command="npx tsc --noEmit")  # sem histórico: o palpite (1 núcleo)
        run = [fan(), lint(), lint(), lint()]; w = tsc(); g["running_jobs"] = lambda: run
        assert b.walk(run, [w])[str(w["pid"])] is None, "1 em leque + 3 lint ocupam 6 de 9: o 4º pesado (tsc) entra"
        assert g["slots_now"]() == 9, ("o Orca vê 4 rodando + 6 núcleos livres, até o teto de 9", g["slots_now"]())
        run[:] = [fan(), fan(), fan()]
        for p_ in (1001, 1002, 1003, 1004): Path(g["JOBS"], f"{p_}.json").unlink(missing_ok=True)
        assert b.walk(run, [w])[str(w["pid"])] is None, "9 de 9 processos pelas estimativas, mas 6 núcleos usados: o tsc entra"
        b.fake(**{"fake-cpu": 11.5}); r = b.walk(run, [w])[str(w["pid"])]
        assert r and r["code"] == "cap" and (r["procs"], r["need"], r["budget"]) == (9, 1, 9), ("3 em leque enchem os 9 processos e a CPU", r)
        assert "9 de 9" in g["missing"](r, {"cap": 9}), g["missing"](r, {"cap": 9})
        assert g["slots_now"]() == 3, ("CPU cheia: o Orca não concede mais que o script", g["slots_now"]())
        assert g["computed"]()["minJobs"] == 3, ("piso do Orca = os pesados que sempre cabem", g["computed"]()["minJobs"])
        b.fake(**{"fake-cpu": 6})
        big = b.job("waiting", startedAt=None, cpu=3.0, samples=5)
        assert b.walk(run[:2], [big])[str(big["pid"])] is None, "2 em leque + 1 em leque = 9: cabe"
        (b.state / "config/max-jobs").write_text("5")
        assert b.walk(run, [w])[str(w["pid"])] is None, "teto fixo do dono: só conta jobs"
    check("teto conta processos: o tsc entra ao lado de 1 em leque; 3 em leque enchem; o Orca vê o mesmo teto", procs)

    def tonight():  # 20/12 22:42: 2 em leque presos na cota, "máquina lenta" pela PSI, 6,7 de 12 núcleos usados, tsc, eslint, vitest e e2e esperando
        b = Box(t, "tonight", native={"procsPerJob": 0}); g = b.g; (b.state / "config/max-jobs").unlink()
        g["ceiling_state"] = lambda change=None: {"base": 12, "bonus": 0}; b.fake(**{"fake-cpu": 6.7, "fake-load": 30}); b.psi(90)
        run = [b.job(cpu=3.0, samples=5, cpuNow=3.0, cpuCap=3.0, command="bash -c node --test") for _ in range(2)]
        g["save"](g["SLOW"], json.dumps({"on": True, "ts": Clock.t, "ratio": 0.4, "psi": 90}))
        vit = b.job("waiting", startedAt=None, cpu=1.0, samples=5, command="npx vitest run --maxWorkers=2")
        e2e = b.job("waiting", startedAt=None, cpu=1.5, samples=5, command="npx playwright test e2e/lote.spec.ts")
        w = b.walk(run, [vit, e2e])
        assert w[str(vit["pid"])] is None and w[str(e2e["pid"])] is None, ("lenta pela PSI, mas com 5 núcleos livres: entram", w)
        b.fake(**{"fake-cpu": 11.5}); r = b.walk(run, [vit])[str(vit["pid"])]
        assert r and r["code"] in ("slow", "cpu"), ("CPU perto do total: segura", r)
        (b.state / "config/native.json").write_text(json.dumps({"tune": {"procsPerJob": 0, "slowCpuMax": 8, "simUseRx": "zz"}, "brake": {"countOutside": False, "shortBypass": False}}))
        b.fake(**{"fake-cpu": 7.5}); r = b.walk(run, [vit])[str(vit["pid"])]; assert r and r["code"] in ("slow", "cpu"), ("slowCpuMax editável", r)
        for cmd in ("npx tsc --noEmit; echo TSC_EXIT=$?; npx eslint src/a.tsx", "bash -c cd web && pnpm exec tsc -p . > /tmp/o 2>&1", "npx expo lint",
                    "npx oxlint src && npx oxfmt --check src", "npx prettier --check .", "./node_modules/.bin/eslint src | tail -5"):
            assert g["one_proc"](cmd), cmd
        for cmd in ("npx vitest run", "pnpm test", "npx tsc && npm run build", "bash /tmp/tudo.sh", "npx eslint . && npx playwright test", "echo oi"):
            assert not g["one_proc"](cmd), cmd
        (b.state / "fake-est.json").write_text(json.dumps({"tsc": {"samples": 5, "durationS": 600, "cpu": 1.0, "memMB": 900}}))
        g["enqueue"](4242, Clock.t, "/tmp/x", "npx tsc --noEmit", "", ["npx", "tsc", "--noEmit"])
        d = g["load"](4242); assert d["lane"] == "fast" and d["oneProc"] and not d.get("demotedFromFast"), ("tsc de 10 min vai à rápida sem depender de histórico", d)
        d.update(status="running", startedAt=Clock.t - 900); assert g["is_fast"](d), "1 processo não vira pesado por passar de fastMaxS"
        g["enqueue"](4243, Clock.t, "/tmp/x", "npx vitest run", "", ["npx", "vitest", "run"]); assert g["load"](4243).get("lane") is None
    check("caso de 20/12: lentidão pela PSI de jobs na cota não segura com CPU livre; tsc/eslint na faixa rápida", tonight)

    def ls_cache():  # `ls --json` repete a saída de há menos de lsCacheS segundos sem abrir o python
        b = Box(t, "lscache"); env = {**os.environ, "HEAVY_STATE_DIR": str(b.state), "VPS_HEAVY_NATIVE": "0"}
        run_ = lambda: subprocess.run([str(SCRIPT), "ls", "--json"], capture_output=True, text=True, env=env, timeout=60)
        r = run_(); assert r.returncode == 0 and json.loads(r.stdout)["version"] == 2, r.stderr[-300:]
        assert (b.state / "ls.json.ttl").read_text() == "0", "teste sem a chave: sem cache"
        (b.state / "config/native.json").write_text(json.dumps({"tune": {"lsCacheS": 30}}))
        first = run_().stdout; (b.state / "ls.json").write_text(first.replace('"version": 2', '"version": 2, "cached": true'))
        t0 = time.time(); hit = run_(); dt = time.time() - t0
        assert hit.returncode == 0 and json.loads(hit.stdout).get("cached") and dt < 0.3, ("2ª chamada sai do cache", dt, hit.stdout[:80])
        (b.state / "ls.json.ttl").write_text("0"); assert not json.loads(run_().stdout).get("cached"), "lsCacheS 0 desliga"
        assert subprocess.run([str(SCRIPT), "ls"], capture_output=True, text=True, env=env, timeout=60).stdout.startswith("vagas:"), "ls de texto não usa o cache"
    check("ls --json: cache de lsCacheS segundos, desligado com 0", ls_cache)

    def starve():  # 21/12 00:02: e2e 752051 é o 1º há 103 min; CPU em 9,5 de 12; menores entram na frente e ele nunca cabe
        b = Box(t, "starve", native={"procsPerJob": 0}); g = b.g; (b.state / "config/max-jobs").unlink()
        g["ceiling_state"] = lambda change=None: {"base": 12, "bonus": 0}; b.fake(**{"fake-cpu": 9.5}); b.psi(10)
        run = [b.job(cpu=3.0, samples=5, cpuNow=3.0, command="bash -c node --test") for _ in range(2)] + [b.job(cpu=1.0, samples=5, cpuNow=1.0)]
        g["running_jobs"] = lambda: run; g["alive"] = lambda p: True
        for j in run[1:]: j["est"]["p90S"] = 9000  # só o 1º está para acabar
        head = b.job("waiting", startedAt=None, cpu=3.0, samples=5, command="bash scripts/portao-site.sh", queuedAt=Clock.t - 103 * 60)
        v5 = b.job("waiting", startedAt=None, cpu=3.0, samples=5, command="/tmp/cx/v5.sh")
        tsc = b.job("waiting", startedAt=None, cpu=1.0, samples=5, command="npx tsc --noEmit; npx eslint src", lane="fast", oneProc=True)
        w = g["admit_walk"]([str(head["pid"]), str(v5["pid"]), str(tsc["pid"])], lambda p: False, run, me_pid=str(v5["pid"]))[0]
        assert w[str(head["pid"])]["code"] in ("cpu", "cap"), w
        assert w[str(v5["pid"])] == {"code": "starve", "pid": head["pid"], "waitS": 103 * 60, "limitS": 300}, ("pesado novo não passa à frente", w)
        assert w[str(tsc["pid"])] is None, "1 processo segue"
        assert "reservada para o job" in g["reason"](w[str(v5["pid"])], {"cap": 9}) and g["missing"](w[str(v5["pid"])], {"cap": 9})
        light = b.job("waiting", startedAt=None, cpu=1.0, samples=5, command="/tmp/cx/v6.sh")
        assert b.walk(run, [head, light])[str(light["pid"])] is None, "cabe ao lado dele na hora prevista: não o atrasa"
        def put(j, **kw): j.update(kw); (Path(g["JOBS"]) / f"{j['pid']}.json").write_text(json.dumps(j)); return b.walk(run, [head, light])[str(light["pid"])]
        long = dict(light["est"], durationS=7200, p90S=7200); assert put(light, est=long) is None, "longo, mas cabe ao lado"
        assert put(light, exclusive=True)["code"] == "starve", "exclusivo cabe na conta, mas nada roda ao lado dele"
        put(light, exclusive=False, group="g"); put(head, group="g"); assert put(light)["code"] == "starve", "do mesmo grupo: nunca rodam juntos"
        put(light, group="e2e"); put(head, group="e2e"); g["e2e_max"] = lambda *a: 2; assert put(light) is None, "o grupo e2e aceita dois agora: não atrasa"
        g["e2e_max"] = lambda *a: 1; assert put(light)["code"] == "starve", "só um e2e por vez: segura"
        put(light, group="g"); put(head, group="outro"); assert put(light) is None, "de outro grupo segue"
        v4 = b.job("waiting", startedAt=None, cpu=3.0, samples=5, command="/tmp/cx/v4.sh", lane="fast")
        assert g["starve_hold"](v4)["pid"] == head["pid"] and g["starve_hold"](tsc) is None, "rápida de vários processos espera; a de 1 processo não"
        run.pop(); b.fake(**{"fake-cpu": 8.5})  # um job terminou: os 3 núcleos do 1º sobram
        w = b.walk(run, [head, v5]); assert w[str(head["pid"])] is None, ("o 1º entra", w)
        young = b.job("waiting", startedAt=None, cpu=3.0, samples=5, queuedAt=Clock.t - 60); b.fake(**{"fake-cpu": 9.5}); run.append(b.job(cpu=1.0, samples=5, cpuNow=1.0))
        w = b.walk(run, [young, light]); assert w[str(young["pid"])]["code"] in ("cpu", "cap") and w[str(light["pid"])] is None, ("espera curta (1 min, limite 5): sem reserva", w)
        (b.state / "config/native.json").write_text(json.dumps({"tune": {"procsPerJob": 0, "starveS": 30, "simUseRx": "zz"}, "brake": {"countOutside": False, "shortBypass": False}}))
        b.fake(**{"fake-cpu": 10.5}); assert b.walk(run, [young, v5])[str(v5["pid"])]["code"] == "starve", "starveS editável"
        (b.state / "config/native.json").write_text(json.dumps({"tune": {"procsPerJob": 0, "starveS": 30, "prioReserveMaxS": 0, "simUseRx": "zz"}, "brake": {"countOutside": False, "shortBypass": False}}))
        assert b.walk(run, [young, light])[str(light["pid"])]["code"] == "starve", "prioReserveMaxS 0 desliga a janela, não a reserva do 1º da fila"
        g["alive"] = lambda p: str(p) != str(head["pid"]); assert g["starve_hold"](v4) is None, "reserva de job que morreu não segura"
    check("caso de 21/12: o 1º da fila que espera mais que a duração dele reserva a vaga; 1 processo segue", starve)

    def old_rules():  # regra de antes do teto por processos (sem "v") ou de antes da data de corte não vale mais
        b = Box(t, "rules"); g = b.g; now = Clock.t
        base = {"kind": "pair", "classes": ["docker", "playwright"], "why": "x", "hits": 2, "last": now - 60, "hw": [12, 49152]}
        Path(g["RULES"]).write_text(json.dumps({"rules": [dict(base, id="velha", first=now - 3600), dict(base, id="antes-do-corte", first=now - 7200, v=2),
                                                          dict(base, id="nova", first=now - 600, v=2)]}))
        (b.state / "config/native.json").write_text(json.dumps({"tune": {"histCutoffTs": now - 3600}}))
        assert [r["id"] for r in g["rules_live"](now)] == ["nova"], g["rules_live"](now)
        g["rules_learn"]({"factor": "cpu-fila", "hw": [12, 49152], "t": now, "psi": {"cpu": 80}, "heavy": 3})
        assert {r["id"]: r.get("v") for r in json.loads(Path(g["RULES"]).read_text())["rules"]} == {"nova": 2, "load-12c": 3}, "regra nova grava a versão"
    check("regra aprendida antes do teto por processos ou da data de corte não vale mais", old_rules)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d: main(Path(d))
    sys.exit(1 if FAILED else 0)
