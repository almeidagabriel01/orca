"""Simulação antigo x novo: chegadas e custos do history.jsonl real (só leitura), admissão REAL do script, CPU repartida entre os jobs.
Uso: python3 sim-cpu.py <history.jsonl> <vps-heavy> [--seeds 4] [--hours 72] [--compress 1] [--demand 1.0] [--ncpu 12] [--gb 47]
Modelo (não prova o efeito na máquina): cada job quer `cpu`×demand núcleos (sobe em 45 s) e tem `cpu`×duração de trabalho.
Sem --outside: passando da máquina, todos recebem a mesma fração; PSI(some) ≈ 100×(demanda/núcleos − 0,7)/0,4.
Com --outside (a VPS real): CI no system.slice (nível CIlo..CIhi, troca a cada 10 min, desligado com --ci-off), agentes e app no user.slice em nice 0,
a fila no user.slice em nice 10 (peso 110 contra 1024); com --qweight W, fila em slice de peso W contra agentes e app (100 cada). O system.slice e o user.slice têm o mesmo peso: cada um tem pelo menos a metade se pedir.
A fila recebe o que sobra; pedindo mais do que recebe, perde --thrash (eficiência 1/(1+thrash×(pedido/recebido−1))). PSI = 100×(1 − núcleos/demanda).
A ordem de chegada passa pelo cost_slot do script (como no enqueue real). Tempo total = soma de (fim − chegada) de cada tarefa.
Estado em pasta temporária; nunca toca a fila real.
--night FROM,TO (epoch): repete a janela inteira, sem descarte nem jitter, chegada = queuedAt real. Estimativa pelo estimate() do script sobre o histórico com t < chegada.
Trabalho sem disputa = mediana de cpu×durationS das execuções rc 0 anteriores da família (senão projeto+prefixo; senão a própria linha; falha ou corte usa o menor dos dois).
Job sensível a tempo (--sensitive-rx, ou tune sensitiveRx do script) perde mais trabalho útil com a demanda acima dos núcleos (--thrash-sensitive).
Grava fake-cpu, fake-load (carga de 1 min ≈ demanda total; --no-fake-load desliga) e fake-brake.json. overrun_pass roda de verdade; brake_pass não (pausaria pids reais).
--quota: roda também o cpu_cap_pass; o job com cota não toma mais que ela, e quem é liberado passa um passo em "orca" (a espera da vaga do Orca) antes de começar. A média móvel da CPU (cpuAvgS) vale na admissão e na cota.
Não modela: a PSI que a própria cota cria, a faixa rápida, cota que falha. Mudança em cpuFreeCores, admitPsi ou slow* não se prova aqui.
--base N|arquivo: núcleos ocupados por quem é de fora da fila, constantes ou [[epoch, núcleos], ...] em JSON. Linha do histórico com "startedAt" antes de FROM e "simRunning": true já começa rodando."""
import argparse, collections, json, math, os, random, statistics, sys, tempfile, types
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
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
ap.add_argument("--night", default="", help="FROM,TO em epoch: repete a janela real")
ap.add_argument("--focus-pid", type=int, default=2946171, help="pid original (no history) do job em destaque")
ap.add_argument("--focus-work", type=float, default=0, help="fixa o trabalho (núcleo-min) do job em destaque")
ap.add_argument("--sensitive-rx", default=r"e2e|playwright|emulat|maestro|fuma[cç]a|smoke")
ap.add_argument("--thrash-sensitive", type=float, default=0.0, help="perda extra do job sensível: eficiência ×1/(1+x×(demanda total/núcleos−1))")
ap.add_argument("--no-fake-load", action="store_true", help="não grava fake-load (o script antigo troca a PSI de fake-brake.json pela carga)")
ap.add_argument("--table", action="store_true", help="tabela por job da 1ª semente no stderr")
ap.add_argument("--quota", action="store_true"); ap.add_argument("--base", default="0")
A = ap.parse_args()
NIGHT = tuple(map(int, A.night.split(","))) if A.night else None
RAMP, ROWS = 45.0, []
BASE = json.loads(Path(A.base).read_text()) if os.path.exists(A.base) else [[0, float(A.base)]]
for l in open(A.history):
    try: r = json.loads(l)
    except ValueError: continue
    if not r.get("kind") and r.get("k") and r.get("queuedAt") and r.get("durationS", 0) > 0 and r.get("cpu") is not None: ROWS.append(r)
ROWS.sort(key=lambda r: r["queuedAt"])
T1 = max(r["queuedAt"] for r in ROWS); T0 = T1 - A.hours * 3600
if NIGHT: T0, T1 = NIGHT; A.hours, A.compress = (T1 - T0) / 3600, 1.0
RAW = sorted(((json.loads(l).get("t", 0), l) for l in open(A.history) if l.strip().startswith("{")), key=lambda x: x[0]) if NIGHT else []
def hist_before(t): return "".join(l if l.endswith("\n") else l + "\n" for tt, l in RAW if tt < t)
def median(v): v = sorted(v); return v[len(v) // 2] if v else None

def run_once(seed):
    rnd = random.Random(seed)
    state = Path(tempfile.mkdtemp(prefix="simcpu-")); (state / "config").mkdir()
    (state / "history.jsonl").write_text(hist_before(T0) if NIGHT else Path(A.history).read_text())
    (state / "config/native.json").write_text(json.dumps({"brake": {"shortBypass": False, "countOutside": False}, "tune": {"simUseRx": "zz-nunca-casa", **json.loads(A.tune)}}))
    for k, v in (("fake-ncpu", A.ncpu), ("fake-total-mb", int(A.gb * 1024))): (state / k).write_text(str(v))
    os.environ.update(HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="0"); os.environ.pop("VPS_HEAVY_UNKNOWN_GAP_S", None)
    g = {"__name__": "lib", "__file__": A.script}
    exec(compile(Path(A.script).read_text(), A.script, "exec"), g)
    clock = [float(T0)]
    g["time"] = types.SimpleNamespace(time=lambda: clock[0], sleep=lambda s: None, strftime=__import__("time").strftime, localtime=__import__("time").localtime)
    for n in ("sim_sweep", "reap_gate") + (() if NIGHT else ("overrun_pass",)): g[n] = lambda *a, **k: None
    srx = __import__("re").compile(g["tune"]("sensitiveRx") if "sensitiveRx" in g.get("TUNE_DEF", {}) else A.sensitive_rx, __import__("re").I)
    g["outside_jobs"] = lambda *a, **k: []; g["on_lock"] = lambda d: False
    hist = collections.defaultdict(list)  # chave da família -> linhas anteriores (estimativa como no replay.py)
    for r in ROWS:
        if r["queuedAt"] < T0: hist[g["family_key"](r["k"])].append(r)
    ROWS_ON = [r for r in ROWS if NIGHT and r.get("simRunning")]
    pend = [r for r in ROWS if not r.get("simRunning") and T0 <= r["queuedAt"] < T1 and (NIGHT or rnd.random() < 0.9)]
    fkey = __import__("functools").lru_cache(None)(g["family_key"]); fpre = __import__("functools").lru_cache(None)(lambda k: g["family_prefix"](fkey(k)))
    def night_work(r):  # trabalho sem disputa (núcleo-s) e de onde veio
        fk, pre = fkey(r["k"]), (r.get("proj"), fpre(r["k"]))
        prior = [x for x in ROWS if x.get("t", 0) < r["queuedAt"] and x.get("rc") == 0]
        own = r["cpu"] * r["durationS"]
        for src, xs in (("familia", [x for x in prior if fkey(x["k"]) == fk and x.get("proj") == r.get("proj")]),
                        ("projeto+prefixo", [x for x in prior if (x.get("proj"), fpre(x["k"])) == pre])):
            if xs:
                m = median([x["cpu"] * x["durationS"] for x in xs])
                return (min(m, own) if r.get("rc") not in (0, None) else m), src, len(xs)  # falha ou corte fez no máximo o que fez
        return own, "propria", 0
    jobs, arrive = {}, []
    fam_cpu = collections.defaultdict(list)
    for r in ROWS:
        if r["queuedAt"] < T0: fam_cpu[r["k"]].append(r["cpu"])
    def want(r):  # o que o job pede sem disputa: o p90 da CPU recebida pela mesma chave (a recebida encolhe com a disputa)
        v = sorted(fam_cpu.get(r["k"], []) + [r["cpu"]]); return v[int(0.9 * (len(v) - 1))] if A.outside else r["cpu"]
    for i, r in enumerate(pend):
        pid = str(i + 1); at = r["queuedAt"] if NIGHT else T0 + (r["queuedAt"] - T0) / A.compress + rnd.uniform(-120, 120)
        arrive.append((max(T0, at), pid, r))
        mult = A.demand if NIGHT else rnd.uniform(0.8, 1.25) * A.demand * (A.spikex if rnd.random() < A.spike else 1.0)
        work, src, nsrc = night_work(r) if NIGHT else (r["cpu"] * r["durationS"], "propria", 0)
        if NIGHT and A.focus_work and r.get("pid") == A.focus_pid: work, src, nsrc = A.focus_work * 60, "--focus-work", 0
        jobs[pid] = {"pid": int(pid), "status": "waiting", "sched": g["SCHED"], "command": r["k"], "cwd": "/" + (r.get("proj") or ""), "argv": [], "queuedAt": at,
                     "_cpu": max(0.05, want(r) * mult), "_work": work, "_work0": work, "_src": (src, nsrc), "_sens": bool(srx.search(r["k"])), "_mem": min(r["memMB"], int(A.gb * 600)), "_row": r}
    arrive.sort(key=lambda x: x[0])
    for i, r in enumerate(ROWS_ON):
        pid = str(900001 + i); jobs[pid] = {"pid": int(pid), "status": "running", "sched": g["SCHED"], "command": r["k"], "cwd": "/" + (r.get("proj") or ""), "argv": [], "queuedAt": r["queuedAt"], "startedAt": r["startedAt"], "rssMB": r["memMB"],
            "est": r["est"], "cpuNow": r["cpu"], "cpuS": r["cpu"] * (T0 - r["startedAt"]), "_cpu": r["cpu"], "_work": r["cpu"] * r["durationS"], "_work0": r["cpu"] * r["durationS"], "_src": ("propria", 0), "_sens": False, "_mem": r["memMB"], "_row": r}
    g["load"] = lambda p: jobs.get(str(p))
    waiting, run, ai, psi, done, waits, win = [], [j for j in jobs.values() if j["status"] == "running"], 0, 0.0, 0, [], 0
    busy = ew = 0.0
    if A.quota:
        g.update(alive=lambda p: True, is_wrapper=lambda p: True, set_quota=lambda d, cores: True, save_job=lambda d: None, cpu_real=lambda: max(busy, ew), cpu_free=lambda: (A.ncpu - max(busy, ew), A.ncpu - min(busy, ew)), fast_waiters=lambda: [], screen_job=lambda d: "playwright" in d["command"], prio_for=lambda cwd: None)
    tend = T0 + A.hours * 3600 / A.compress  # fim das chegadas: vazão sem a cauda final
    over = {1.0: 0, 1.25: 0}; peak = ticks = 0; util = utilT = 0; dt = A.dt; pidx = {}
    lvl = lambda spec: rnd.uniform(*map(float, spec.split(",")))
    ci = ag = 0.0; turn = []; qover = psisum = qcpu = load1 = loadsum = 0.0; prof = []
    while ai < len(arrive) or waiting or run:
        while ai < len(arrive) and arrive[ai][0] <= clock[0]:
            _, pid, r = arrive[ai]; ai += 1; d = jobs[pid]
            if NIGHT:  # o estimate() do próprio script, sobre o histórico que existia na chegada
                (state / "history.jsonl").write_text(hist_before(clock[0])); d["est"] = g["estimate"]({"command": r["k"], "cwd": d["cwd"]})
                d["_fcpu"] = float((state / "fake-cpu").read_text()) if (state / "fake-cpu").exists() else 0.0
            else: d["est"] = g["estimate_family"]({"command": r["k"], "cwd": d["cwd"]}, list(hist[g["family_key"](r["k"])]), [])
            waiting.insert(g["cost_slot"](waiting, d["est"]["durationS"]), pid)
        ask = lambda j: min(j["_cpu"] * min(1.0, (clock[0] - j["startedAt"]) / RAMP), j.get("cpuCap") or 1e9)
        dem = sum(map(ask, run))
        if A.outside:
            if int(clock[0] - T0) % 600 < dt: ci, ag = (1.0 if rnd.random() < A.ci_off else lvl(A.ci)), lvl(A.agents)
            u0 = ag + A.app
            ci_got = min(ci, max(A.ncpu / 2, A.ncpu - u0 - dem)); uav = A.ncpu - ci_got
            fair = uav * A.qweight / (A.qweight + 200) if A.qweight else uav * dem * 110 / (dem * 110 + u0 * 1024)
            q_got = min(dem, max(uav - u0, fair)) if dem else 0.0
            busy = ci_got + min(u0, uav - q_got) + q_got
            frac, eff = (q_got / dem, 1 / (1 + A.thrash * max(0.0, dem / q_got - 1))) if dem else (1.0, 1.0)
            tot = ci + u0 + dem; psi_now = 100 * max(0.0, 1 - A.ncpu / tot)
            qover += dt * (dem > 1.25 * q_got) if run or waiting else 0
        else:
            tot = dem + next((c for t, c in reversed(BASE) if t <= clock[0]), BASE[0][1])
            frac, eff = (min(1.0, A.ncpu / tot) if tot else 1.0), 1 / (1 + A.thrash * max(0.0, tot / A.ncpu - 1))
            busy = min(A.ncpu, tot); psi_now = min(100, max(0, 100 * (tot / A.ncpu - 0.7) / 0.4))
        ew = busy if clock[0] == T0 else ew + (busy - ew) * (1 - math.exp(-dt / g["tune"]("cpuAvgS")))
        sens = 1 / (1 + A.thrash_sensitive * max(0.0, tot / A.ncpu - 1))
        for j in run:  # modo noite: cpuNow é a CPU recebida; o trabalho útil desce recebido × eficiência
            got = ask(j) * frac; e_ = eff * (sens if j["_sens"] else 1.0)
            j["cpuNow"] = round(got if NIGHT else got * eff, 2); j["_work"] -= got * e_ * dt; j["cpuS"] = j.get("cpuS", 0) + j["cpuNow"] * dt
        qcpu += sum(j["cpuNow"] for j in run) * dt
        psi += (psi_now - psi) * (1 - math.exp(-dt / 10)); psisum += psi * dt
        load1 += (tot - load1) * (1 - math.exp(-dt / 60)); loadsum += load1 * dt; prof.append((clock[0], busy, load1))
        (state / "fake-cpu").write_text(str(round(busy, 2))); (state / "fake-mem").write_text(str(int(A.gb * 1024) - sum(j["_mem"] for j in run)))
        if NIGHT and not A.no_fake_load: (state / "fake-load").write_text(str(round(load1, 2)))
        (state / "fake-brake.json").write_text(json.dumps({"cpu": psi, "load": round(load1 / A.ncpu, 2), "availMB": int(A.gb * 1024) - sum(j["_mem"] for j in run), "memTotalMB": int(A.gb * 1024)}))
        peak = max(peak, dem / A.ncpu)
        if waiting: util += min(1.0, dem / A.ncpu) * dt; utilT += dt  # uso da CPU enquanto há fila
        if run or waiting:
            for k in over: over[k] += dt * (dem / A.ncpu > k)
        g["running_jobs"] = lambda: run
        g["slow_pass"](clock[0])
        if NIGHT: g["read_order"] = lambda: list(waiting); g["overrun_pass"](clock[0])
        if A.quota: g["read_order"] = lambda: list(waiting); g["cpu_cap_pass"](clock[0])
        out = g["admit_walk"](list(waiting), lambda p: False, run=list(run))[0]
        for p in list(waiting):
            d, was, free = jobs[p], jobs[p].get("lastWait"), out.get(p, 0) is None
            if A.quota: d["lastWait"] = "orca" if free else (out.get(p) or {}).get("code", "order")
            if not free or A.quota and was != "orca": continue
            d.update(status="running", startedAt=clock[0], rssMB=d["_mem"], cpuNow=0.0, cpuS=0.0, _fcpuStart=float((state / "fake-cpu").read_text())); waiting.remove(p); run.append(d); waits.append(clock[0] - d["queuedAt"])
        clock[0] += dt
        for j in [j for j in run if j["_work"] <= 0]:
            run.remove(j); j["endAt"] = clock[0]; turn.append(clock[0] - j["queuedAt"]); done += 1; win += clock[0] <= tend; r = dict(j["_row"]); hist[g["family_key"](r["k"])].append(r)
        if not arrive[ai:] and not waiting and not run: break
        if clock[0] - T0 > A.hours * 3600 * 6: break  # nunca esvazia: corta
    span = clock[0] - T0
    night = {}
    if NIGHT:
        hm = lambda t: __import__("time").strftime("%H:%M", __import__("time").localtime(t)) if t else "-"
        rows = []
        for j in sorted(jobs.values(), key=lambda j: j["queuedAt"]):
            r = j["_row"]; end = j.get("endAt")
            rows.append({"pid": j["pid"], "origPid": r.get("pid"), "sens": j["_sens"], "arrive": hm(j["queuedAt"]), "start": hm(j.get("startedAt")), "end": hm(end),
                         "turnMin": round((end - j["queuedAt"]) / 60, 1) if end else None,
                         "waitMin": round((j["startedAt"] - j["queuedAt"]) / 60, 1) if j.get("startedAt") else None, "coreMin": round(j.get("cpuS", 0) / 60, 1), "workMin": round(j["_work0"] / 60, 1), "workSrc": j["_src"],
                         "est": {k: j["est"].get(k) for k in ("cpu", "durationS", "samples")}, "realEst": {k: (r.get("est") or {}).get(k) for k in ("cpu", "durationS", "samples")},
                         "fakeCpuAtArrive": j.get("_fcpu"), "fakeCpuAtStart": j.get("_fcpuStart"), "realTurnMin": round((r["t"] - r["queuedAt"]) / 60, 1), "realCoreMin": round(r["cpu"] * r["durationS"] / 60, 1), "rc": r.get("rc"),
                         "key": r["k"].replace("\n", " ")[:60]})
        ends = [j["endAt"] for j in jobs.values() if j.get("endAt")]
        hours = collections.defaultdict(lambda: [0.0, 0.0, 0])
        for t, b, l in prof:
            h = hours[hm(t - t % 1800)]; h[0] += b; h[1] += l; h[2] += 1
        night = {"focus": next((x for x in rows if x["origPid"] == A.focus_pid), None), "sumTurnMinNight": round(sum(x["turnMin"] or 0 for x in rows), 1),
                 "makespanMin": round((max(ends) - min(j["queuedAt"] for j in jobs.values())) / 60, 1) if ends else None, "unfinished": sum(1 for x in rows if not x["end"]),
                 "workMinSum": round(sum(x["workMin"] for x in rows), 1), "realCoreMinSum": round(sum(x["realCoreMin"] for x in rows), 1),
                 "profile": {k: [round(v[0] / v[2], 1), round(v[1] / v[2], 1)] for k, v in sorted(hours.items())}, "jobs": rows}
    waits.sort()
    pct = lambda q: waits[min(len(waits) - 1, int(len(waits) * q))] if waits else 0
    turn.sort()
    return {"sumTurnH": sum(turn) / 3600, "turnMedMin": turn[len(turn) // 2] / 60 if turn else 0, "turnP90Min": turn[int(len(turn) * 0.9)] / 60 if turn else 0,
            "queueOver": qover / span, "qCpuMean": qcpu / span, "psiMean": psisum / span, "peak": peak, "over1": over[1.0] / span, "over125": over[1.25] / span, "waitMed": pct(0.5), "waitP90": pct(0.9), "util": util / max(1, utilT), "perHour": done / (span / 3600), "perHourWin": win / ((tend - T0) / 3600), "makespanH": span / 3600, "jobs": len(pend), "done": done, "loadMean": loadsum / span, "_night": night}

res = [run_once(s) for s in range(A.seeds)]
nights = [r.pop("_night") for r in res]
mean = lambda k: statistics.mean(r[k] for r in res)
out = {"script": os.path.basename(os.path.dirname(os.path.abspath(A.script))) + "/" + os.path.basename(A.script), "args": vars(A) | {"history": "..."},
       **{k: round(mean(k), 3) for k in res[0]}, "perSeed": [{k: round(v, 3) for k, v in r.items()} for r in res]}
if NIGHT:
    f = [n["focus"] for n in nights if n["focus"]]
    out["night"] = {"focusTurnMin": [x["turnMin"] for x in f], "focusCoreMin": [x["coreMin"] for x in f], "focusWorkMin": f[0]["workMin"] if f else None, "focusWorkSrc": f[0]["workSrc"] if f else None,
                    "sumTurnMin": [n["sumTurnMinNight"] for n in nights], "makespanMin": [n["makespanMin"] for n in nights], "unfinished": [n["unfinished"] for n in nights],
                    "workMinSum": nights[0]["workMinSum"], "realCoreMinSum": nights[0]["realCoreMinSum"], "profileSeed0": nights[0]["profile"], "jobsSeed0": nights[0]["jobs"]}
    if A.table:
        for x in nights[0]["jobs"]:
            print(f"{'*' if x['origPid'] == A.focus_pid else ' '}{'S' if x['sens'] else ' '} {x['arrive']} {x['start']} {x['end']} turn={x['turnMin']} (real {x['realTurnMin']}) core={x['coreMin']} (real {x['realCoreMin']}) work={x['workMin']} {x['workSrc'][0]}/{x['workSrc'][1]} est={x['est']['cpu']}/{x['est']['durationS']}/{x['est']['samples']} real={x['realEst']['cpu']}/{x['realEst']['durationS']}/{x['realEst']['samples']} {x['key'][:40]}", file=sys.stderr)
        print("perfil (média por meia hora: CPU ocupada, carga):", nights[0]["profile"], file=sys.stderr)
print(json.dumps(out))
