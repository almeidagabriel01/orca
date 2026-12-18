"""Simulação antigo x novo: chegadas e custos do history.jsonl real (só leitura), admissão REAL do script, CPU repartida entre os jobs.
Uso: python3 sim-cpu.py <history.jsonl> <vps-heavy> [--seeds 4] [--hours 72] [--compress 1] [--demand 1.0] [--ncpu 12] [--gb 47]
Modelo (não prova o efeito na máquina): cada job quer `cpu`×demand núcleos (sobe em 45 s) e tem `cpu`×duração de trabalho.
Sem --outside: passando da máquina, todos recebem a mesma fração; PSI(some) ≈ 100×(demanda/núcleos − 0,7)/0,4.
Com --outside (a VPS real): CI no system.slice (nível CIlo..CIhi, troca a cada 10 min, desligado com --ci-off), agentes e app no user.slice em nice 0,
a fila no user.slice em nice 10 (peso 110 contra 1024); com --qweight W, fila em slice de peso W contra agentes e app (100 cada). O system.slice e o user.slice têm o mesmo peso: cada um tem pelo menos a metade se pedir.
A fila recebe o que sobra; pedindo mais do que recebe, perde --thrash (eficiência 1/(1+thrash×(pedido/recebido−1))). PSI = 100×(1 − núcleos/demanda).
A ordem de chegada passa pelo cost_slot do script (como no enqueue real). Tempo total = soma de (fim − chegada) de cada tarefa.
Estado em pasta temporária; nunca toca a fila real."""
import argparse, collections, json, math, os, random, statistics, sys, tempfile, types
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("history"); ap.add_argument("script")
ap.add_argument("--seeds", type=int, default=4); ap.add_argument("--hours", type=float, default=72); ap.add_argument("--compress", type=float, default=1.0)
ap.add_argument("--demand", type=float, default=1.0); ap.add_argument("--ncpu", type=int, default=12); ap.add_argument("--gb", type=float, default=47); ap.add_argument("--dt", type=int, default=15)
ap.add_argument("--tune", default="{}")
ap.add_argument("--spike", type=float, default=0.0, help="fração dos jobs cujo custo real é spikex vezes o do histórico (família de custo variável, estimativa errada)")
ap.add_argument("--thrash", type=float, default=0.0, help="perda de trabalho útil com a máquina acima da CPU: eficiência = 1/(1+thrash×(demanda/núcleos−1)) (E/S, troca de contexto, timeout e repetição de e2e)")
ap.add_argument("--spikex", type=float, default=5.0)
ap.add_argument("--outside", action="store_true", help="carga de fora da VPS real (CI, agentes, app) e a divisão por slice e nice")
ap.add_argument("--ci", default="5,6.5", help="núcleos do CI: mínimo,máximo"); ap.add_argument("--ci-off", type=float, default=0.2, help="fração das janelas sem CI")
ap.add_argument("--agents", default="3,5", help="núcleos dos agentes: mínimo,máximo"); ap.add_argument("--app", type=float, default=1.0)
ap.add_argument("--qweight", type=float, default=0, help="cpu delegado ao user@: peso do vpsheavy.slice contra agentes e app (100 cada); 0 = nice 10 sem cpu delegado")
A = ap.parse_args()
RAMP, ROWS = 45.0, []
for l in open(A.history):
    try: r = json.loads(l)
    except ValueError: continue
    if not r.get("kind") and r.get("k") and r.get("queuedAt") and r.get("durationS", 0) > 0 and r.get("cpu") is not None: ROWS.append(r)
ROWS.sort(key=lambda r: r["queuedAt"])
T1 = max(r["queuedAt"] for r in ROWS); T0 = T1 - A.hours * 3600

def run_once(seed):
    rnd = random.Random(seed)
    state = Path(tempfile.mkdtemp(prefix="simcpu-")); (state / "config").mkdir()
    (state / "history.jsonl").write_text(Path(A.history).read_text())
    (state / "config/native.json").write_text(json.dumps({"brake": {"shortBypass": False, "countOutside": False}, "tune": {"simUseRx": "zz-nunca-casa", **json.loads(A.tune)}}))
    for k, v in (("fake-ncpu", A.ncpu), ("fake-total-mb", int(A.gb * 1024))): (state / k).write_text(str(v))
    os.environ.update(HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="0"); os.environ.pop("VPS_HEAVY_UNKNOWN_GAP_S", None)
    g = {"__name__": "lib", "__file__": A.script}
    exec(compile(Path(A.script).read_text(), A.script, "exec"), g)
    clock = [float(T0)]
    g["time"] = types.SimpleNamespace(time=lambda: clock[0], sleep=lambda s: None, strftime=__import__("time").strftime, localtime=__import__("time").localtime)
    for n in ("sim_sweep", "reap_gate", "overrun_pass"): g[n] = lambda *a, **k: None
    g["outside_jobs"] = lambda *a, **k: []; g["on_lock"] = lambda d: False
    hist = collections.defaultdict(list)  # chave da família -> linhas anteriores (estimativa como no replay.py)
    for r in ROWS:
        if r["queuedAt"] < T0: hist[g["family_key"](r["k"])].append(r)
    pend = [r for r in ROWS if T0 <= r["queuedAt"] < T1 and rnd.random() < 0.9]
    jobs, arrive = {}, []
    fam_cpu = collections.defaultdict(list)
    for r in ROWS:
        if r["queuedAt"] < T0: fam_cpu[r["k"]].append(r["cpu"])
    def want(r):  # o que o job pede sem disputa: o p90 da CPU recebida pela mesma chave (a recebida encolhe com a disputa)
        v = sorted(fam_cpu.get(r["k"], []) + [r["cpu"]]); return v[int(0.9 * (len(v) - 1))] if A.outside else r["cpu"]
    for i, r in enumerate(pend):
        pid = str(i + 1); at = T0 + (r["queuedAt"] - T0) / A.compress + rnd.uniform(-120, 120)
        arrive.append((max(T0, at), pid, r))
        mult = rnd.uniform(0.8, 1.25) * A.demand * (A.spikex if rnd.random() < A.spike else 1.0)
        jobs[pid] = {"pid": int(pid), "status": "waiting", "sched": g["SCHED"], "command": r["k"], "cwd": "/" + (r.get("proj") or ""), "argv": [], "queuedAt": at,
                     "_cpu": max(0.05, want(r) * mult), "_work": r["cpu"] * r["durationS"], "_mem": min(r["memMB"], int(A.gb * 600)), "_row": r}
    arrive.sort(key=lambda x: x[0])
    g["load"] = lambda p: jobs.get(str(p))
    waiting, run, ai, psi, done, waits, win = [], [], 0, 0.0, 0, [], 0
    tend = T0 + A.hours * 3600 / A.compress  # fim das chegadas: vazão sem a cauda final
    over = {1.0: 0, 1.25: 0}; peak = ticks = 0; util = utilT = 0; dt = A.dt; pidx = {}
    lvl = lambda spec: rnd.uniform(*map(float, spec.split(",")))
    ci = ag = 0.0; turn = []; qover = psisum = qcpu = 0.0
    while ai < len(arrive) or waiting or run:
        while ai < len(arrive) and arrive[ai][0] <= clock[0]:
            _, pid, r = arrive[ai]; ai += 1; d = jobs[pid]
            d["est"] = g["estimate_family"]({"command": r["k"], "cwd": d["cwd"]}, list(hist[g["family_key"](r["k"])]), [])
            waiting.insert(g["cost_slot"](waiting, d["est"]["durationS"]), pid)
        dem = sum(j["_cpu"] * min(1.0, (clock[0] - j["startedAt"]) / RAMP) for j in run)
        if A.outside:
            if int(clock[0] - T0) % 600 < dt: ci, ag = (1.0 if rnd.random() < A.ci_off else lvl(A.ci)), lvl(A.agents)
            u0 = ag + A.app
            ci_got = min(ci, max(A.ncpu / 2, A.ncpu - u0 - dem)); uav = A.ncpu - ci_got
            fair = uav * A.qweight / (A.qweight + 200) if A.qweight else uav * dem * 110 / (dem * 110 + u0 * 1024)
            q_got = min(dem, max(uav - u0, fair)) if dem else 0.0
            busy = ci_got + min(u0, uav - q_got) + q_got
            share = (q_got / dem / (1 + A.thrash * max(0.0, dem / q_got - 1))) if dem else 1.0
            tot = ci + u0 + dem; psi_now = 100 * max(0.0, 1 - A.ncpu / tot)
            qover += dt * (dem > 1.25 * q_got) if run or waiting else 0
        else:
            share = (min(1.0, A.ncpu / dem) if dem else 1.0) / (1 + A.thrash * max(0.0, dem / A.ncpu - 1))
            busy = min(A.ncpu, dem); psi_now = min(100, max(0, 100 * (dem / A.ncpu - 0.7) / 0.4))
        for j in run:
            j["cpuNow"] = round(j["_cpu"] * min(1.0, (clock[0] - j["startedAt"]) / RAMP) * share, 2); j["_work"] -= j["cpuNow"] * dt; j["cpuS"] = j.get("cpuS", 0) + j["cpuNow"] * dt
        qcpu += sum(j["cpuNow"] for j in run) * dt
        psi += (psi_now - psi) * (1 - math.exp(-dt / 10)); psisum += psi * dt
        (state / "fake-cpu").write_text(str(round(busy, 2))); (state / "fake-mem").write_text(str(int(A.gb * 1024) - sum(j["_mem"] for j in run)))
        (state / "fake-brake.json").write_text(json.dumps({"cpu": psi, "availMB": int(A.gb * 1024) - sum(j["_mem"] for j in run), "memTotalMB": int(A.gb * 1024)}))
        peak = max(peak, dem / A.ncpu)
        if waiting: util += min(1.0, dem / A.ncpu) * dt; utilT += dt  # uso da CPU enquanto há fila
        if run or waiting:
            for k in over: over[k] += dt * (dem / A.ncpu > k)
        g["running_jobs"] = lambda: run
        g["slow_pass"](clock[0])
        out = g["admit_walk"](list(waiting), lambda p: False, run=list(run))[0]
        for p in [p for p in waiting if out.get(p, 0) is None]:
            d = jobs[p]; d.update(status="running", startedAt=clock[0], rssMB=d["_mem"], cpuNow=0.0, cpuS=0.0); waiting.remove(p); run.append(d); waits.append(clock[0] - d["queuedAt"])
        clock[0] += dt
        for j in [j for j in run if j["_work"] <= 0]:
            run.remove(j); turn.append(clock[0] - j["queuedAt"]); done += 1; win += clock[0] <= tend; r = dict(j["_row"]); hist[g["family_key"](r["k"])].append(r)
        if not arrive[ai:] and not waiting and not run: break
        if clock[0] - T0 > A.hours * 3600 * 6: break  # nunca esvazia: corta
    span = clock[0] - T0
    waits.sort()
    pct = lambda q: waits[min(len(waits) - 1, int(len(waits) * q))] if waits else 0
    turn.sort()
    return {"sumTurnH": sum(turn) / 3600, "turnMedMin": turn[len(turn) // 2] / 60 if turn else 0, "turnP90Min": turn[int(len(turn) * 0.9)] / 60 if turn else 0,
            "queueOver": qover / span, "qCpuMean": qcpu / span, "psiMean": psisum / span, "peak": peak, "over1": over[1.0] / span, "over125": over[1.25] / span, "waitMed": pct(0.5), "waitP90": pct(0.9), "util": util / max(1, utilT), "perHour": done / (span / 3600), "perHourWin": win / ((tend - T0) / 3600), "makespanH": span / 3600, "jobs": len(pend), "done": done}

res = [run_once(s) for s in range(A.seeds)]
mean = lambda k: statistics.mean(r[k] for r in res)
print(json.dumps({"script": os.path.basename(os.path.dirname(os.path.abspath(A.script))) + "/" + os.path.basename(A.script), "args": vars(A) | {"history": "..."},
                  **{k: round(mean(k), 3) for k in res[0]}, "perSeed": [{k: round(v, 3) for k, v in r.items()} for r in res]}))
