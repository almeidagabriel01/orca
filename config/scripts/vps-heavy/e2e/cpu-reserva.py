"""CPU na subida: reserva, palpite do histórico, teto duro do mínimo garantido e PSI sem jobs conhecidos.
Uso: python3 cpu-reserva.py [caminho do vps-heavy]   (o script antigo falha no caso real). Sem carga, sem rede, sem tocar a fila real."""
import json, os, sys, tempfile, time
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
        (self.state / "config/native.json").write_text(json.dumps({"brake": {"countOutside": False, "shortBypass": False}, "tune": {"simUseRx": "zz-nunca-casa", **(native or {})}}))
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
        b = Box(t, "scales"); big = b.job("waiting", cpu=11, samples=5, startedAt=None); two = b.job("waiting", cpu=11, samples=5, startedAt=None)
        assert b.walk([], [big, two])[str(big["pid"])] is None
        run = [b.job(cpu=11, samples=5, cpuNow=2.0, started=Clock.t - 10)]; b.fake(**{"fake-cpu": 2.0})
        w = b.walk(run, [two])[str(two["pid"])]
        assert w and w["code"] == "cpu" and w["reserved"] == 9.0, w  # o que o 1º ainda vai tomar já está reservado
    check("job que escala com os núcleos: o 1º entra e a subida dele fica reservada", scales)

    def reserve_once():
        b = Box(t, "once"); run = [b.job(cpu=3.0, samples=5, cpuNow=1.0, started=Clock.t - 10)]; b.fake(**{"fake-cpu": 1.0})
        c = b.g["capacity"](run)
        assert c["cpuReserved"] == 2.0 and c["cpuBusy"] == 1.0, c  # esperado 3,0 − já usa 1,0; o usado conta uma vez só (no medido)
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
        assert w[str(wait[0]["pid"])] is None, "o mínimo garantido segue entrando com a CPU cheia por fora"
        assert sum(x is None for x in w.values()) <= 3, w  # mas o teto duro limita
    check("CPU cheia por carga de fora: mínimo garantido entra, o teto duro limita", outside)

    def psi_few():
        b = Box(t, "psifew"); b.fake(**{"fake-cpu": 11}); b.psi(95)
        run = b.load(1, now=3.0); wait = [b.job("waiting", startedAt=None)]
        b.g["running_jobs"] = lambda: run
        for _ in range(8): b.g["slow_pass"](Clock.t); Clock.t += 20
        assert b.walk(run, wait)[str(wait[0]["pid"])] is None, "1 job rodando: mínimo garantido passa"
        run = b.load(4, now=2.7); b.g["running_jobs"] = lambda: run
        for _ in range(8): b.g["slow_pass"](Clock.t); Clock.t += 20
        assert b.g["slow_state"]().get("on"), "PSI alto e fila usando a CPU: liga mesmo sem jobs conhecidos"
        w = b.walk(run, wait)[str(wait[0]["pid"])]
        assert w and w["code"] == "slow", w
        assert "CPU disputada" in b.g["reason"](w, {"cap": 9}) and b.g["missing"](w, {"cap": 9})
        b.psi(20)
        for _ in range(10): b.g["slow_pass"](Clock.t); Clock.t += 20
        assert not b.g["slow_state"]().get("on"), "histerese: PSI baixo por slowReleaseS solta"
    check("PSI alto com jobs desconhecidos segura o novo e solta com histerese", psi_few)

    def psi_hys():
        b = Box(t, "hys"); run = b.load(4, now=2.7); b.fake(**{"fake-cpu": 11}); b.psi(95); b.g["running_jobs"] = lambda: run
        for _ in range(8): b.g["slow_pass"](Clock.t); Clock.t += 20
        assert b.g["slow_state"]().get("on")
        b.psi(70)  # entre slowPsiOk (60) e slowPsi (80): não liga e não solta
        for _ in range(10): b.g["slow_pass"](Clock.t); Clock.t += 20
        assert b.g["slow_state"]().get("on"), "faixa do meio mantém ligado"
    check("a faixa entre os limiares de PSI não liga e desliga toda hora", psi_hys)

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
        run = [b.job(cpu=3.0, samples=5, cpuNow=0.1, started=Clock.t - 5)]
        c = g["capacity"](run)
        assert c["cpuReserved"] == 0 and not c["hardCpu"], c  # regras do Mac ficam como eram
    check("Mac: sem reserva nem teto duro (regras do Mac não mudam)", mac)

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

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d: main(Path(d))
    sys.exit(1 if FAILED else 0)
