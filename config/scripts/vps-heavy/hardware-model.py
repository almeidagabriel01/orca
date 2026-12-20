#!/usr/bin/env python3
# Roda as contas e a admissão REAIS do vps-heavy em máquinas inventadas e imprime JSON (teste vps-heavy-hardware).
# uso: HEAVY_STATE_DIR=<pasta vazia> hardware-model.py grid|sim|swap
import importlib.machinery, importlib.util, json, os, shutil, sys, time, types

HERE = os.path.dirname(os.path.abspath(__file__))
SD = os.environ["HEAVY_STATE_DIR"]  # obrigatório: nunca toca a fila real
os.makedirs(f"{SD}/config", exist_ok=True)
shutil.copy(f"{HERE}/history-sample.jsonl", f"{SD}/history.jsonl")
json.dump({"brake": {"enabled": False, "shortBypass": False}}, open(f"{SD}/config/native.json", "w"))
sys.dont_write_bytecode = True
loader = importlib.machinery.SourceFileLoader("vh", f"{HERE}/vps-heavy")
vh = importlib.util.module_from_spec(importlib.util.spec_from_loader("vh", loader))
loader.exec_module(vh)
FIVE = [(4, 8192), (8, 24028), (12, 49152), (16, 65536), (32, 131072)]

def machine(cpus, mb):
    for name, value in (("fake-ncpu", cpus), ("fake-total-mb", mb), ("fake-disk-gb", 312)):
        open(f"{SD}/{name}", "w").write(str(value))

def values(cpus, mb):
    machine(cpus, mb)
    v = vh.computed()
    return {**v, "slots": vh.learned_slots(cpus, mb), "fastSlots": vh.fast_slots()}

def grid():
    cpus = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 256]
    ram = [2, 4, 8, 16, 23, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 1024]
    return [values(c, 24028 if g == 24 else g * 1024) for c in cpus for g in ram]

def simulate(cpus, mb):  # fila de jobs do histórico pela admissão real, em passos de 30 s
    machine(cpus, mb)
    for f in (vh.CEILING,):
        vh.rm(f)
    clock = [1_000_000.0]
    vh.time = types.SimpleNamespace(time=lambda: clock[0], sleep=time.sleep, strftime=time.strftime, localtime=time.localtime)
    vh.on_lock = lambda d: False
    rows = [json.loads(l) for l in open(f"{SD}/history.jsonl")][::2]
    jobs = {}
    for i, r in enumerate(rows):
        pid = str(i + 1)
        jobs[pid] = {"pid": int(pid), "status": "waiting", "sched": vh.SCHED, "queuedAt": clock[0], "command": f"job{pid}", "cwd": "", "argv": [],
                     "est": {"memMB": min(r["memMB"], 5000), "cpu": r["cpu"], "durationS": r["durationS"], "samples": 5}}
    vh.load = lambda p: jobs.get(str(p))
    waiting, run = list(jobs), []
    peak_mem = peak_n = stalled = busy_ticks = ticks = 0
    while waiting or run:
        open(f"{SD}/fake-mem", "w").write(str(mb - sum(d["est"]["memMB"] for d in run)))
        open(f"{SD}/fake-cpu", "w").write(str(sum(d["est"]["cpu"] for d in run)))
        out, c = vh.admit_walk(waiting, lambda p: False, run=list(run))
        for p in [p for p in waiting if out[p] is None]:
            d = jobs[p]
            d.update(status="running", startedAt=clock[0], rssMB=d["est"]["memMB"], cpuNow=d["est"]["cpu"])  # medido já na CPU esperada: a reserva da subida não entra
            waiting.remove(p)
            run.append(d)
        used_mem, used_cpu = sum(d["est"]["memMB"] for d in run), sum(d["est"]["cpu"] for d in run)
        peak_mem, peak_n = max(peak_mem, used_mem), max(peak_n, len(run))
        if waiting:
            busy_ticks += 1
            # sobra memória (com a margem) e CPU para o próximo da fila e ele não entrou
            nxt = jobs[waiting[0]]["est"]
            procs = sum(vh.job_procs(d) for d in run) + vh.job_procs(jobs[waiting[0]], nxt["cpu"])  # o teto conta processos
            stalled += nxt["memMB"] <= mb - used_mem - c["marginMB"] and used_cpu + nxt["cpu"] <= c["maxCpu"] and (not c["procs"] or procs <= c["procs"])
        ticks += 1
        clock[0] += 30
        run = [d for d in run if d["startedAt"] + d["est"]["durationS"] > clock[0]]
        assert ticks < 100_000, "fila parada"
    return {"cpus": cpus, "mb": mb, "peakMemMB": peak_mem, "peakJobs": peak_n, "makespanS": ticks * 30,
            "stalledShare": stalled / max(1, busy_ticks)}

def swap():  # troca de máquina com o histórico antigo, sem mexer em arquivo de config
    out = []
    for cpus, mb in [(8, 24028), (16, 65536), (8, 24028), (4, 8192)]:
        machine(cpus, mb)
        out.append({"first": vh.max_jobs(), "learned": vh.learned_slots(cpus, mb), "budget": vh.proc_budget()})
    machine(16, 65536)
    scales = vh.estimate_family({"command": "x"}, [{"k": "x", "memMB": 1000, "cpu": 6, "durationS": 60, "rc": 0}])
    fixed = vh.estimate_family({"command": "x"}, [{"k": "x", "memMB": 1000, "cpu": 1, "durationS": 60, "rc": 0}])
    combo = {"w": 1.0, "last": time.time()}
    combo_big = vh.combo_weight(combo, vh.brake_conf(True), combo["last"])
    # histerese: o cálculo novo só vale quando se repete
    machine(8, 24028)
    before = vh.ceiling_state()["base"]  # a histerese é do aprendido; o orçamento de processos não muda com o histórico
    open(f"{SD}/history.jsonl", "w").write(json.dumps({"memMB": 1000, "cpu": 0.2, "durationS": 10 ** 7}) + "\n")
    json.dump({"brake": {"enabled": False}, "tune": {"slotRecalcS": 0, "slotPriorN": 0}}, open(f"{SD}/config/native.json", "w"))
    vh._TUNE[0] = None
    first, second = vh.ceiling_state()["base"], vh.ceiling_state()["base"]
    # depois da troca, 20 execuções novas e mais pesadas mandam no teto; 19 ainda misturam
    json.dump({"brake": {"enabled": False}}, open(f"{SD}/config/native.json", "w"))
    vh._TUNE[0] = None
    old = [json.dumps({"memMB": 500, "cpu": 0.2, "durationS": 1000}) for _ in range(100)]
    new = json.dumps({"memMB": 8000, "cpu": 0.2, "durationS": 1000, "hw": [16, 65536]})
    learned = []
    for count in (19, 20):
        open(f"{SD}/history.jsonl", "w").write("\n".join(old + [new] * count) + "\n")
        learned.append(vh.learned_slots(16, 65536))
    # ceiling.json cortado ou de versão antiga conta como vazio
    machine(8, 24028)
    broken = []
    for text in ('{"base": 5}', '{"hw": [8, 24028], "base": 5}', '[1]', '{"hw"', '{"hw": null}'):
        open(vh.CEILING, "w").write(text)
        broken.append(vh.max_jobs() == min(vh.learned_slots(8, 24028), vh.proc_budget()))
    return {"newRows": learned, "broken": broken, "changes": out, "scales": scales, "fixed": fixed, "comboBig": combo_big,
            "hysteresis": [before, first, second]}

print(json.dumps({"grid": grid, "sim": lambda: [simulate(*m) for m in FIVE], "swap": swap}[sys.argv[1]]()))
