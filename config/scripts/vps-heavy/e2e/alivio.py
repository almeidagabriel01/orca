"""Alívio da lentidão: pesado mais novo vai a nice 19 com lentidão sustentada, volta ao fim. Processos reais (sleep), relógio falso, estado temporário.
Uso: python3 alivio.py [caminho do vps-heavy]"""
import json, os, subprocess, sys, tempfile, time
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

def spawn(age):  # wrapper falso: bash com um sleep filho, os dois em nice 10 como o cg_wrap faz
    p = subprocess.Popen(["bash", "-c", "sleep 60 & wait"], preexec_fn=lambda: os.setpriority(os.PRIO_PROCESS, 0, 10)); PROCS.append(p)
    return {"pid": p.pid, "status": "running", "command": f"npm run j{p.pid}", "cwd": "/tmp/x", "startedAt": Clock.t - age, "est": {"durationS": 2000, "samples": 4}}

def main(t):
    state = t / "state"; (state / "config").mkdir(parents=True)
    os.environ.update(HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="0")
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    g["time"] = Clock()
    calls = []
    real = os.setpriority
    def sp(which, pid, val):  # sem root o kernel nega baixar o nice: registra a chamada e tenta de verdade
        calls.append((pid, val)); return real(which, pid, val)
    os.setpriority = sp
    nice = lambda j: os.getpriority(os.PRIO_PROCESS, j["pid"])
    def kids(j): return [int(x) for x in g["tree"](j["pid"])]
    RF = Path(g["Q"]) / "relief.json"
    rel = lambda: json.loads(RF.read_text()) if RF.exists() else {}
    jobs = [spawn(300), spawn(200), spawn(100)]  # o último é o mais novo
    time.sleep(0.3)
    for j in jobs: (Path(g["JOBS"]) / f"{j['pid']}.json").write_text(json.dumps(j))
    g["running_jobs"] = lambda: [j for j in jobs if j["status"] == "running"]
    base = Clock.t

    def relieve():
        g["slow_relief"](base + 60, {"on": True, "since": base})
        assert not rel() and all(nice(j) == 10 for j in jobs), "antes de reliefAfterS nada muda"
        Clock.t = base + 130; g["slow_relief"](Clock.t, {"on": True, "since": base})
        assert nice(jobs[2]) == 19 and all(os.getpriority(os.PRIO_PROCESS, k) == 19 for k in kids(jobs[2])), "o mais novo e a árvore dele"
        assert nice(jobs[0]) == nice(jobs[1]) == 10, "os outros ficam"
        assert list(rel()) == [str(jobs[2]["pid"])]
        Clock.t = base + 140; g["slow_relief"](Clock.t, {"on": True, "since": base})
        assert len(rel()) == 1 and nice(jobs[1]) == 10, "um a cada reliefGapS e no máximo metade"
    check("lentidão por 130 s com 3 pesados alivia só o mais novo", relieve)

    def restore():
        calls.clear(); Clock.t = base + 200; g["slow_relief"](Clock.t, {})
        assert rel() == {}, rel()
        assert (jobs[2]["pid"], 10) in calls, "pediu o nice normal de volta"
        assert nice(jobs[0]) == nice(jobs[1]) == 10
    check("lentidão acabou: devolve o peso e limpa o relief.json", restore)

    def single():
        os.setpriority = real
        g["running_jobs"] = lambda: jobs[:1]; calls.clear()
        g["slow_relief"](base + 500, {"on": True, "since": base})
        assert nice(jobs[0]) == 10 and not rel() and not calls, "com 1 pesado nada muda"
    check("com 1 pesado rodando ninguém é aliviado", single)

with tempfile.TemporaryDirectory() as d:
    try: main(Path(d))
    finally:
        for p in PROCS:
            try: subprocess.run(["pkill", "-P", str(p.pid)]); p.kill(); p.wait()
            except OSError: pass
sys.exit(1 if FAILED else 0)
