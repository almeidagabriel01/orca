"""Caso de lentidão: fator provável e linha em slow-cases.jsonl, sem carga e sem tocar a fila real.
Uso: python3 caso-lento.py [caminho do vps-heavy]"""
import json, os, sys, tempfile, time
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

def main(t):
    state = t / "state"; (state / "config").mkdir(parents=True)
    (state / "config/native.json").write_text("{}")
    os.environ.update(HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="0")
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    g["time"] = Clock()
    g["hardware"] = lambda: (12, 24000)
    (state / "fake-brake.json").write_text(json.dumps({"cpu": 90, "load": 1.5, "availMB": 20000, "memTotalMB": 24000}))
    def job(pid):
        return {"pid": pid, "status": "running", "command": f"npm run job{pid}", "cwd": "/tmp/x", "startedAt": Clock.t - 600, "cpuNow": 3.0,
                "est": {"memMB": 2000, "cpu": 3.0, "durationS": 1000, "p50S": 1000, "samples": 4, "trusted": 4}}
    run = [job(100 + i) for i in range(6)]  # 6 x 3 = 18 núcleos pedidos em 12
    g["running_jobs"] = lambda: run
    def outside(cpu): g["outside_totals"] = lambda: {"agente/orca": {"cpu": cpu, "rssMB": 100}}
    def lines(): return [json.loads(l) for l in (Path(g["Q"]) / "slow-cases.jsonl").read_text().splitlines()]

    def fila():
        outside(50)
        c = g["slow_case"](Clock.t, 0.4, 90)
        assert c["factor"] == "cpu-fila" and c["queueNeed"] == 18 and c["heavy"] == 6 and len(c["jobs"]) == 6, c
        assert lines()[-1] == json.loads(json.dumps(c)), "linha gravada"
    check("fila pede 18 em 12 núcleos: cpu-fila e linha gravada", fila)

    def fora():
        outside(3000)
        c = g["slow_case"](Clock.t, 0.4, 90)
        assert c["factor"] == "cpu-fora" and len(lines()) == 2, c
    check("CPU de fora alta: cpu-fora", fora)

with tempfile.TemporaryDirectory() as d: main(Path(d))
sys.exit(1 if FAILED else 0)
