"""Alívio da lentidão: pesado mais novo vai a nice 19 com lentidão sustentada, volta ao fim. Processos reais (sleep), relógio falso, estado temporário.
Uso: python3 alivio.py [caminho do vps-heavy]"""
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

def spawn(age, **kw):  # wrapper falso: bash com um sleep filho, os dois em nice 10 como o cg_wrap faz
    p = subprocess.Popen(["bash", "-c", "sleep 60 & wait"], preexec_fn=lambda: os.setpriority(os.PRIO_PROCESS, 0, 10)); PROCS.append(p)
    return {"pid": p.pid, "status": "running", "command": f"npm run j{p.pid}", "cwd": "/tmp/x", "startedAt": Clock.t - age, "est": {"durationS": 2000, "samples": 4, "sensitive": False}, **kw}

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

    SENS = {"est": {"durationS": 2000, "samples": 4, "sensitive": True}}
    def turn(run, relieved=(), crit=(), passes=1):  # quem está aliviado depois de tantas voltas, com a lentidão (ou a sobrecarga crítica) já velha
        calls.clear(); os.setpriority = sp; g["running_jobs"] = lambda: run; g["critical_overload"] = lambda sig=None: list(crit)
        for j in run: (Path(g["JOBS"]) / f"{j['pid']}.json").write_text(json.dumps(j))
        RF.write_text(json.dumps({**{str(j["pid"]): {"at": Clock.t - 9000, "nice": 10} for j in relieved}, "_critSince": Clock.t - 9000}))
        for _ in range(passes): Clock.t += 1000; g["slow_relief"](Clock.t, {} if crit else {"on": True, "since": Clock.t - 9000})
        return {int(p) for p in rel() if p != "_critSince"}
    ids = lambda *js: {j["pid"] for j in js}

    def top_kept():  # os comuns não sensíveis já aliviados; sobram um comum sensível mais antigo e um --priority novo
        a, b, c, sens, top = spawn(500), spawn(400), spawn(350), spawn(300, **SENS), spawn(50, priority=True)
        extra = spawn(20)
        assert turn([a, b, c, sens, top, extra]) == ids(extra), "caso comum: o comum não sensível mais novo"
        assert turn([a, b, sens, top, spawn(600, priority=True), spawn(700, priority=True)], [a, b]) == ids(a, b, sens), "o comum sensível cede, nunca o prioritário"
        g["prio_for"], old = (lambda cwd: "alvo" if cwd == "/tmp/alvo" else None), g["prio_for"]
        try: assert turn([a, sens, spawn(10, cwd="/tmp/alvo"), spawn(700, cwd="/tmp/alvo")], [a]) == ids(a, sens), "projeto com prioridade também"
        finally: g["prio_for"] = old
        assert turn([a, sens, top], [a], crit=["carga"]) == ids(a, sens), "na sobrecarga crítica, a mesma ordem"
    check("comum sensível cede antes do prioritário mais novo", top_kept)

    def only_tops():
        a, t1, t2, t3 = spawn(900), spawn(300, priority=True), spawn(200, priority=True), spawn(100, priority=True)
        assert turn([a, t1, t2, t3], [a], passes=3) == ids(a), "lentidão, comum já aliviado: prioritário ficaria no mesmo peso dele"
        assert turn([a, t1, t2, t3], [a], crit=["carga"]) == ids(a, t3), "crítica: a máquina vem antes, o mais novo cede"
        assert turn([a, t1, t2, t3], [a], crit=["carga"], passes=9) == ids(a, t2, t3), "crítica: um sempre fica inteiro"
        assert turn([t1, t2, t3], passes=9) == ids(t3), "só prioritários: o mais novo cede aos outros, no máximo metade"
        ts = spawn(50, priority=True, **SENS); assert turn([t1, t2, ts]) == ids(t2), "entre prioritários, o sensível fica"
    check("todos os comuns já aliviados ou só prioritários: menor dano", only_tops)

    def given_back():
        a, t1, t2 = spawn(5), spawn(300, priority=True), spawn(200, priority=True)
        now = turn([t1, t2, a], [t2]); assert t2["pid"] not in now and (t2["pid"], 10) in calls, "chegou um comum: o peso do prioritário volta"
        assert turn([t1, t2, a], [t2], crit=["carga"]) == ids(a), "na crítica também, e o comum cede no lugar"
    check("prioritário aliviado recebe o peso de volta quando chega um comum", given_back)

with tempfile.TemporaryDirectory() as d:
    try: main(Path(d))
    finally:
        for p in PROCS:
            try: subprocess.run(["pkill", "-P", str(p.pid)]); p.kill(); p.wait()
            except OSError: pass
sys.exit(1 if FAILED else 0)
