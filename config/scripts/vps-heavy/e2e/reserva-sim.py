"""Reconciliador da reserva com systemctl/docker simulados e relógio falso: sem sudo, sem carga. Uso: python3 reserva-sim.py [caminho do vps-heavy]"""
import json, os, runpy, subprocess, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPT = sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "vps-heavy")
cpus = [int(c) for c in range(os.cpu_count() or 1) if True]
allowed = []
for l in open("/proc/self/status"):
    if l.startswith("Cpus_allowed_list"):
        for x in l.split(":")[1].strip().split(","):
            a, _, b = x.partition("-"); allowed += range(int(a), int(b or a) + 1)
if len(allowed) < 4: print("SKIP menos de 4 núcleos permitidos"); sys.exit(0)
MYC = ",".join(map(str, allowed[:4]))
res = []
def ok(name, cond): print(("PASS " if cond else "FAIL ") + name, flush=True); res.append(bool(cond))

class Clock:
    t = 1_000_000.0
    def time(self): return Clock.t
    def sleep(self, n): Clock.t += n
    def __getattr__(self, k): return getattr(__import__("time"), k)

with tempfile.TemporaryDirectory() as d:
    d = Path(d); F = d / "fake"; Q = d / "s"
    for p in (F / "cg", F / "containers", F / "units", F / "scopes", Q / "config"): p.mkdir(parents=True)
    (F / "cg" / "cpuset.cpus.effective").write_text(MYC + "\n"); (F / "known").write_text("vhtestA.slice\nvhtestB.slice\n")
    os.environ.update(HEAVY_STATE_DIR=str(Q), VPS_HEAVY_NATIVE="0", FAKE=str(F), VPS_HEAVY_CGFS=str(F / "cg"), VPS_HEAVY_CGROUP_ROOT=str(F / "scopes"),
                      VPS_HEAVY_SYSTEMCTL=str(HERE / "sim/systemctl"), VPS_HEAVY_DOCKER=str(HERE / "sim/docker"))
    (Q / "config/native.json").write_text(json.dumps({"tune": {"measureReserveUnits": "vhtestA.slice vhtestB.slice", "measureReserveCores": MYC, "measureReserveMinCpus": 2,
        "measureReserveIdleS": 3, "measureRx": "fakemeasure", "measureReserveRetryS": 60}}))
    s = runpy.run_path(SCRIPT, run_name="lib"); g = s["reserve_step"].__globals__
    real_time = g["time"]; g["time"] = Clock(); g["alive"] = lambda p: p != -1 and getattr(g["alive"], "dead", None) != p; alive_ok = [True]
    g["alive"] = lambda p: alive_ok[0]; g["is_wrapper"] = lambda p: True
    jobs = Q / "jobs"; jobs.mkdir(exist_ok=True)
    def job(**kv):
        j = {"pid": os.getpid(), "status": "running", "textual": True, "alone": True, "aloneBy": "text", "command": "bash meas.sh", "cwd": str(d), "queuedAt": Clock.t, "startedAt": Clock.t}; j.update(kv)
        (jobs / f"{j['pid']}.json").write_text(json.dumps(j)); return j
    def fresh_ctx(): return {"state": "off", "confined": [], "idle0": None, "t0": Clock.t, "mem": {}, "names": {}, "dirty": set(), "boxprocs": set()}
    def units(): return {u: (F / "units" / u).read_text() if (F / "units" / u).exists() else "" for u in ("vhtestA.slice", "vhtestB.slice")}
    def state(): return json.loads((Q / "reserve.json").read_text())
    def reset():
        for u in (F / "units").glob("*"): u.unlink()
        for n in ("fail-set", "fail-undo", "calls.log"): (F / n).unlink(missing_ok=True)
        (Q / "reserve.json").unlink(missing_ok=True); alive_ok[0] = True
    # 1. dono vivo por mais de 20 min (relógio falso): o daemon nunca desiste
    reset(); job(); ctx = fresh_ctx()
    for _ in range(4): g["reserve_step"](ctx); Clock.t += 2
    ok("sobe e fica active", state()["state"] == "active" and all(v for v in units().values()))
    for _ in range(40): g["reserve_step"](ctx); Clock.t += 30  # 20 min
    ok("dono vivo por 20 min: segue active, heartbeat andando, units confinadas", state()["state"] == "active" and abs(state()["hb"] - (Clock.t - 30)) < 1 and all(units().values()))
    alive_ok[0] = False
    for _ in range(6): g["reserve_step"](ctx); Clock.t += 2
    ok("dono morto: devolve e fica off", state()["state"] == "off" and not any(units().values()))
    # 2. falha no meio do aplicar
    reset(); job(); (F / "fail-set").write_text("vhtestB.slice\n"); ctx = fresh_ctx()
    for _ in range(6): g["reserve_step"](ctx); Clock.t += 2
    ok("falha no meio do aplicar: desfaz tudo e fica failed com o motivo", state()["state"] == "failed" and not any(units().values()) and "vhtestB.slice" in state()["why"])
    ok("failed vira modo exclusivo na leitura dos wrappers", g["reserve_avail"](job())[0] is False and g["reserve_active"]() is None)
    # 3. falha no meio do desfazer
    reset(); job(); ctx = fresh_ctx()
    for _ in range(4): g["reserve_step"](ctx); Clock.t += 2
    (F / "fail-undo").write_text("vhtestA.slice\n"); alive_ok[0] = False
    for _ in range(8): g["reserve_step"](ctx); Clock.t += 2
    ok("falha no desfazer: continua undoing, não conta como ativa", state()["state"] == "undoing" and "vhtestA.slice" in state()["confined"] and g["reserve_active"]() is None)
    (F / "fail-undo").unlink(); g["reserve_step"](ctx); Clock.t += 2; g["reserve_step"](ctx)
    ok("falha some: devolve e fica off", state()["state"] == "off" and not any(units().values()))
    # 4. AllowedCPUs de terceiro
    reset(); job(); (F / "units/vhtestA.slice").write_text("2-3"); ctx = fresh_ctx()
    for _ in range(6): g["reserve_step"](ctx); Clock.t += 2
    ok("AllowedCPUs de outro agente: não reserva, diz o motivo e não toca", state()["state"] == "failed" and "outro agente" in state()["why"] and units()["vhtestA.slice"] == "2-3"
       and "set-property" not in (F / "calls.log").read_text())
    reset(); job(); (F / "units/vhtestA.slice").write_text(MYC); (F / "units/vhtestB.slice").write_text("")  # sobra do próprio daemon (resto = parte do total)
    (Q / "reserve.json").write_text(json.dumps({"state": "active", "confined": ["vhtestA.slice"], "hb": Clock.t - 100}))
    ctx = fresh_ctx(); ctx["confined"], ctx["state"] = ["vhtestA.slice"], "undoing"
    for _ in range(8): g["reserve_step"](ctx); Clock.t += 2
    ok("estado próprio deixado por ele: desfaz e reserva de novo", state()["state"] == "active")
    # 5. dois jobs docker ao mesmo tempo: só o que é provadamente da medição é tocado
    import subprocess as sp
    meas = sp.Popen(["bash", "-c", "exec -a fakemeasure sleep 30"]); third = sp.Popen(["sleep", "31"])
    watch = sp.Popen(["bash", "-c", 'exec -a "docker run --name nmX img" sleep 32'])
    other_watch = sp.Popen(["bash", "-c", 'exec -a "docker run --name nmOther img" sleep 33'])
    procs = [meas, third, watch, other_watch]
    try:
        for cid, p, nm in (("aaaa", meas, "x1"), ("bbbb", third, "x2"), ("cccc", third, "nmX"), ("dddd", third, "nmOther")):
            (F / "scopes" / f"docker-{cid}.scope").mkdir(exist_ok=True)
            (F / "scopes" / f"docker-{cid}.scope" / "cgroup.procs").write_text(str(p.pid) if cid in ("aaaa",) else "")
            (F / "containers" / f"{cid}.name").write_text("/" + nm); (F / "containers" / f"{cid}.cpuset").write_text("")
        (F / "scopes/docker-bbbb.scope/cgroup.procs").write_text(str(third.pid))
        import time as _t; _t.sleep(0.3)
        snap = s["snapshot"]() if False else None
        g["time"] = real_time; snap = s["snapshot"](); g["time"] = Clock()
        hold = {"pid": os.getpid(), "hold": True, "watch": watch.pid}
        ctx = fresh_ctx(); ctx.update(reserved="4", others="5-7")
        pids = [p for p in s["meas_pids"](snap, hold) if p in snap]
        s["reserve_boxes"](ctx, snap, pids, hold)
        log = (F / "docker.log").read_text() if (F / "docker.log").exists() else ""
        ok("contêiner com processo de medição dentro: prende", "--cpuset-cpus 4 aaaa" in log)
        ok("contêiner pelo nome do docker run da árvore vigiada: prende", "--cpuset-cpus 4 cccc" in log)
        ok("contêiner de terceiro (sem processo de medição nem nome da árvore) nunca é tocado", "bbbb" not in log and "dddd" not in log and (F / "containers/bbbb.cpuset").read_text() == "" and (F / "containers/dddd.cpuset").read_text() == "")
    finally:
        for p in procs: p.kill()
    # 6. ls e ls --json em cada estado
    sc = ["python3", SCRIPT]
    env = dict(os.environ)
    for st_, extra in (("off", {}), ("applying", {}), ("active", {"proven": True}), ("active", {"proven": False}), ("undoing", {}), ("failed", {"why": "x já tem AllowedCPUs=2-3 de outro agente"})):
        (Q / "reserve.json").write_text(json.dumps({"state": st_, "owner": 1, "hb": __import__("time").time(), "reserved": "0-1", "others": "2-3", "confined": [], "intruders": [{"pid": 9, "cpu": 0.5, "core": 1, "unit": "u.service", "cmd": "x"}], **extra}))
        a = subprocess.run(sc + ["ls"], capture_output=True, text=True, env=env); b = subprocess.run(sc + ["ls", "--json"], capture_output=True, text=True, env=env)
        try: j = json.loads(b.stdout); fine = a.returncode == 0 and b.returncode == 0 and (j["reserve"] or {}).get("state") == st_
        except Exception: fine = False
        ok(f"ls e ls --json com a reserva em {st_}" + (" sem prova" if extra.get("proven") is False else ""), fine and "Traceback" not in a.stderr + b.stderr)
    (Q / "reserve.json").write_text(json.dumps({"state": "active", "owner": 1, "hb": 1.0}))
    b = subprocess.run(sc + ["ls", "--json"], capture_output=True, text=True, env=env)
    ok("ls --json com heartbeat velho: sem reserva", b.returncode == 0 and json.loads(b.stdout)["reserve"] is None)
sys.exit(0 if all(res) else 1)
