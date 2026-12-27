"""Lentidão medida, calma do freio, previsão, aviso de espera e Mac: sem carga, sem rede, sem tocar a fila real.
Uso: python3 lentidao-leve.py [caminho do vps-heavy]   (um teste por item; o script antigo falha em todos)"""
import contextlib, io, json, os, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED = []

class Clock:  # relógio falso: o freio e a lentidão dependem de tempo sustentado
    t = time.time()
    def __getattr__(self, k): return getattr(time, k)
    def time(self): return Clock.t

def load_script(state):
    os.environ.update(HEAVY_STATE_DIR=state, VPS_HEAVY_NATIVE="0")
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    for n in ("sim_sweep", "reap_gate", "overrun_pass", "outside_jobs"): g[n] = (lambda *a, **k: []) if n == "outside_jobs" else (lambda *a, **k: None)
    g["time"] = Clock()
    return g

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:300]}", flush=True)

def job(pid, status="running", cpu=1.7, mem=2000, dur=2000, cpuS=0.0, **kw):
    now = Clock.t
    return {"pid": pid, "status": status, "command": f"npm run job{pid}", "cwd": "/tmp/x", "sched": 2, "queuedAt": now - 60, "startedAt": now - 600, "slot": pid % 10,
            "est": {"memMB": mem, "cpu": cpu, "durationS": dur, "samples": 4, "trusted": 4}, "rssMB": 500, "cpuNow": 0.5, "cpuS": cpuS, **kw}

def main(t):
    state = t / "state"; (state / "config").mkdir(parents=True)
    (state / "config/native.json").write_text(json.dumps({"brake": {"countOutside": False}, "tune": {"flapHoldS": 60, "simUseRx": "zz-nunca-casa", "procsPerJob": 1, "endToEndGroupRx": "", "strictAlone": True}}))
    (state / "fake-mem").write_text("30000"); (state / "fake-cpu").write_text("2"); (state / "fake-ncpu").write_text("12")  # a máquina do teste, não a do runner
    g = load_script(str(state))
    JOBS = Path(g["JOBS"])
    walk = lambda run, wait: g["admit_walk"]([str(j["pid"]) for j in wait], lambda p: False, run)[0]
    def put(*js):
        for j in js: (JOBS / f"{j['pid']}.json").write_text(json.dumps(j))
    def fake_brake(**s): (state / "fake-brake.json").write_text(json.dumps({"availMB": 20000, "memTotalMB": 24000, **s}))
    def with_jobs(*cpus):  # jobs rodando recebendo `cpu` núcleos cada um, medidos pelo slow_pass
        run = [job(100 + i) for i in range(len(cpus))]
        return run
    wait_job = job(900, "waiting", dur=2000, startedAt=None)
    short_job = job(901, "waiting", dur=100, startedAt=None)
    put(wait_job, short_job)

    def slow_on():
        run = [job(100), job(101), job(102)]
        g["running_jobs"] = lambda: run
        fake_brake(cpu=95)
        base = Clock.t
        for step in range(0, 125, 20):  # cada job recebe 0,5 núcleo, quando a família costuma usar 1,7
            Clock.t = base + step
            for j in run: j["cpuS"] = 0.5 * step
            g["slow_pass"](Clock.t)
        Clock.t = base + 125; g["slow_pass"](Clock.t)
        assert g["slow_state"]().get("on"), jload_slow(g)
        assert walk(run, [wait_job])[str(wait_job["pid"])] is None, "lenta, mas com CPU livre (2 de 12): entra"
        (state / "fake-cpu").write_text("11.5")  # CPU perto do total: a lentidão segura
        w = walk(run, [wait_job])[str(wait_job["pid"])]
        assert w and w["code"] == "slow", w
        (state / "fake-cpu").write_text("2")
        assert walk(run[:1], [wait_job])[str(wait_job["pid"])] is None, "mínimo garantido"
        assert walk(run, [short_job])[str(short_job["pid"])] is None, "curto conhecido passa"
        assert "máquina lenta" in g["reason"](w, {"cap": 9}) and g["missing"](w, {"cap": 9})
        for step in range(0, 420, 20):  # recuperou: recebe o normal
            Clock.t = base + 125 + step
            for j in run: j["cpuS"] = 0.5 * 125 + 1.7 * step
            g["slow_pass"](Clock.t)
        assert not g["slow_state"](), "histerese: voltou a admitir"
        assert walk(run, [wait_job])[str(wait_job["pid"])] is None
    check("A lentidão medida segura pesado novo, com mínimo garantido, curto e histerese", slow_on)

    def flap():
        g["running_jobs"] = lambda: [job(100), job(101), job(102)]
        c = {"calm": {"mem": 0, "memFull": 0}, "hot": {"mem": 25, "memFull": 5}}
        for cycle in range(2):
            fake_brake(cpu=10, **c["hot"])
            for _ in range(8): Clock.t += 6; g["brake_pass"]()
            assert g["brake_state"]().get("over"), "ligou"
            fake_brake(cpu=10, **c["calm"])
            for _ in range(14): Clock.t += 6; g["brake_pass"]()
        bs = g["brake_state"]()
        assert not bs.get("over") and bs.get("holdUntil", 0) > Clock.t, bs
        w = walk([job(100), job(101), job(102)], [wait_job])[str(wait_job["pid"])]
        assert w and w["code"] == "settle", w
        Clock.t = bs["holdUntil"] + 1
        assert walk([job(100), job(101), job(102)], [wait_job])[str(wait_job["pid"])] is None, "calma acabou"
    check("A vaivém do freio de memória segura a admissão por uma calma crescente", flap)

    def forecast():
        run = [dict(job(100, mem=3000, dur=1000), light=False, estimate={"memMB": 3000, "samples": 4, "durationS": 1000}),
               dict(job(101, dur=300, startedAt=Clock.t - 900), light=False, estimate={"memMB": 2000, "samples": 4, "durationS": 300})]
        run[0]["startedAt"] = Clock.t - 400
        cap = {"freeMB": 500, "cap": 9}
        w1 = dict(job(900, "waiting"), direct=False, lane=None, estimate={"memMB": 2500, "cpu": 1.0}, wait={"code": "memory", "needMB": 2500, "freeMB": 500})
        w2 = dict(job(901, "waiting"), direct=False, lane=None, estimate={"memMB": 100, "cpu": 1.0}, wait={"code": "brake", "cpuOnly": False})
        w3 = dict(job(902, "waiting"), direct=False, lane=None, estimate={"memMB": 100, "cpu": 1.0}, wait={"code": "memory", "needMB": 100, "freeMB": 0})
        out = g["forecast"]([w1, w2, w3], run, cap, Clock.t)
        assert out["900"][0] == 600 and "101" not in out["900"][1] and "100" in out["900"][1], out  # o 101 passou da estimativa: não conta
        assert out["901"][0] is None and out["901"][1], out  # freio: só a condição
        assert out["902"][0] is None, out  # depende de quem está na frente sem previsão
        assert (state / "ls.out").exists() is False
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf): g["op_ls"]("--json")
        assert json.loads(buf.getvalue())["jobs"] == []
    check("C previsão só com número quando depende de job terminar; senão a condição", forecast)

    def notice():
        d = dict(job(900, "waiting"), queuedAt=Clock.t - 1000)
        put(d)
        w, cap, err = {"code": "memory", "needMB": 3000, "freeMB": 1000}, {"cap": 9}, io.StringIO()
        with contextlib.redirect_stderr(err):
            g["wait_note"](d, w, cap); g["wait_note"](g["load"]("900"), w, cap); time.sleep(0.2)
            assert err.getvalue().count("espera há") == 1, err.getvalue()
            g["wait_note"](g["load"]("900"), {"code": "cap"}, cap)
            g["wait_note"](g["load"]("900"), w, cap); time.sleep(0.2)  # voltou ao 1º motivo: não repete
        assert err.getvalue().count("espera há") == 2 and "Falta" in err.getvalue(), err.getvalue()
        assert g["load"]("900")["notice"]["missing"]
        young = dict(job(903, "waiting"), queuedAt=Clock.t - 60)
        with contextlib.redirect_stderr(err): g["wait_note"](young, w, cap)
        assert err.getvalue().count("espera há") == 2, "antes do prazo não avisa"
    check("G aviso de espera longa uma vez, de novo só se o motivo mudar", notice)

    def reserved():  # medição pronta reserva a janela; a que não pode começar por outro motivo não segura ninguém
        g["running_jobs"] = lambda: []; fake_brake(cpu=10); (state / "brake.json").unlink(missing_ok=True)
        big = job(900, "waiting", startedAt=None)
        def see(run=None, **kw):
            m = dict(job(905, "waiting", startedAt=None), command="node perf/medir.mjs", **kw)
            put(big, m); return walk([job(100)] if run is None else run, [big, m])["900"]
        w = see(); assert w and w.get("meas") == 905, w
        assert see(sched=0) is None, "sem a vaga do Orca ela não pode começar"
        g["ext_lock"], old = lambda d: "/x" if d["pid"] == 905 else None, g["ext_lock"]; g["lock_busy"], oldb = lambda p: True, g["lock_busy"]
        assert see() is None, "trava externa ocupada"
        g["ext_lock"], g["lock_busy"] = old, oldb
        g["brake_over"], oldo = lambda *a: True, g["brake_over"]
        assert not (see() or {}).get("meas"), "freio ligado"
        g["brake_over"] = oldo; (JOBS / "905.json").unlink()
    check("medição reservada não para a fila quando ela mesma não pode começar", reserved)

    def floor_settle():
        put(wait_job); g["brake_state"], old = lambda: {"over": False, "holdUntil": Clock.t + 300, "flaps": 3, "ts": Clock.t}, g["brake_state"]
        g["outside_jobs"] = lambda *a, **k: [{"cpu": 90, "rssMB": 3000}] * 3
        conf = g["brake_conf"]; g["brake_conf"] = lambda *a: {**(conf(*a) or {}), "countOutside": True}
        assert walk([], [wait_job])["900"] is None, "nada da fila rodando: calma não segura"
        g["brake_conf"], g["brake_state"] = conf, old; g["outside_jobs"] = lambda *a, **k: []
    check("calma não segura quando nada da fila roda", floor_settle)

    def no_ratio():
        assert "máquina lenta" in g["reason"]({"code": "slow", "ratio": None, "psi": 90, "n": 2, "min": 2}, {"cap": 9})
        g["save"](g["SLOW"], json.dumps({"on": True, "ratio": 0.3, "ts": 0})); g["running_jobs"] = lambda: []
        g["slow_pass"](Clock.t); assert jload_slow(g)["ratio"] is None and g["slow_factor"]() == 1.0, ("medida velha expira", jload_slow(g))
        g["save"](g["SLOW"], json.dumps({"on": True, "ratio": 0.3, "ratioAt": Clock.t - 60, "ts": 0}))
        g["slow_pass"](Clock.t); assert jload_slow(g)["ratio"] == 0.3, ("dentro da janela a última razão vale", jload_slow(g))
    check("ls não quebra sem razão medida", no_ratio)

    def mac_slow():  # Mac sem PSI: carga por núcleo vira PSI; ritmo dos conhecidos liga a lentidão sem PSI alta
        (state / "fake-ncpu").write_text("10")
        for load, want in ((5, 0), (16, 60), (14, 40), (30, 100)):
            (state / "fake-load").write_text(str(load)); assert g["cpu_psi"]() == want, (load, g["cpu_psi"]())
        (state / "fake-load").write_text("5"); g["LINUX"] = False
        run = [job(100, startedAt=Clock.t - 4000, est={"memMB": 2000, "cpu": 1.7, "durationS": 2000, "p50S": 2000, "samples": 4, "trusted": 4}),
               job(101, startedAt=Clock.t - 4000, est={"memMB": 2000, "cpu": 1.7, "durationS": 2000, "p50S": 2000, "samples": 4, "trusted": 4})]
        g["running_jobs"] = lambda: run; g["save"](g["SLOW"], "{}")
        for _ in range(8): Clock.t += 20; g["slow_pass"](Clock.t)
        assert g["slow_state"]().get("on"), jload_slow(g)
        g["LINUX"] = True; (state / "fake-load").unlink(); (state / "fake-ncpu").write_text("12"); g["save"](g["SLOW"], "{}")
    check("Mac: carga por núcleo como PSI e ritmo lento ligam a lentidão", mac_slow)

    def mac():
        home = t / "machome"; (home / ".local/bin").mkdir(parents=True); (home / "locks").mkdir()
        heavy = home / ".local/bin/heavy"
        heavy.write_text("#!/bin/sh\necho '{\"brake\": {\"over\": false}, \"capacity\": {\"freeMB\": 9000}}'\n"); heavy.chmod(0o755)
        def ssh(conf, alias, code, arg, data, timeout):
            return subprocess.run([sys.executable, "-c", code, json.dumps(arg)], input=data, capture_output=True, env={**os.environ, "HOME": str(home)})
        g["mac_ssh"] = ssh
        g["MAC_SIM_RX"] = r"qemu-system-x86_64 -avd zz"  # a VPS de verdade tem outros processos; só o falso casa
        conf = {"macLocks": [str(home / "locks/none"), str(home / "locks/dir")], "macCheckTimeoutS": 20, "macCheck": True, "macClientCpuPct": g["NATIVE_DEF"]["macClientCpuPct"]}
        def ready(c, _alias, mb, cpu=0, sim=True): return g["mac_ready"](c, "mac", {"pid": 1, "command": "x", "argv": ["x"], "cwd": str(t), "est": {"samples": 1, "memMB": mb, "cpu": cpu, "durationS": 1}, "mac": {"sim": sim, "docker": False}})
        assert ready(conf, "mac", 1000) == [], ready(conf, "mac", 1000)
        (home / "locks/dir").mkdir()
        assert any("trava" in b for b in ready(conf, "mac", 1000)), "trava em uso"
        assert ready(conf, "mac", 1000, sim=False) == [], "a trava só barra quem usa simulador"
        (home / "locks/dir").rmdir()
        assert any("memória" in b for b in ready(conf, "mac", 20000))
        heavy.write_text("#!/bin/sh\necho '{\"brake\": {\"over\": true}, \"capacity\": {\"freeMB\": 9000}}'\n")
        assert "freio ligado" in ready(conf, "mac", 1000)
        heavy.write_text("#!/bin/sh\necho '{\"brake\": {\"over\": false}, \"capacity\": {\"freeMB\": 9000}}'\n")
        sim = subprocess.Popen(["bash", "-c", "exec -a 'qemu-system-x86_64 -avd zz' sleep 30"])
        try:
            time.sleep(0.3)
            assert any("simulador" in b for b in ready(conf, "mac", 1000)), "emulador ativo"
        finally: sim.kill(); sim.wait()
        old_tune = g["tune"]; g["tune"] = lambda k: "simctl-zz" if k == "simUseRx" else old_tune(k)  # cliente só conta usando CPU: órfão parado não barra
        idle = subprocess.Popen(["bash", "-c", "exec -a 'simctl-zz io recordVideo' sleep 30"])
        spin = None
        try:
            time.sleep(3)  # % de CPU de vida inteira: o início do bash passa de 1% nos primeiros décimos com a máquina carregada
            assert ready(conf, "mac", 1000) == [], "cliente parado"
            spin = subprocess.Popen(["bash", "-c", "exec -a 'simctl-zz spawn' python3 -c 'while 1: pass'"]); time.sleep(1.5)
            assert any("simulador" in b for b in ready(conf, "mac", 1000)), "cliente usando CPU"
        finally:
            for p in (idle, spin):
                if p: p.kill(); p.wait()
            g["tune"] = old_tune
        heavy.write_text("#!/bin/sh\necho '{\"brake\": {\"over\": false}, \"capacity\": {\"freeMB\": 9000, \"cpuBusy\": 5, \"maxCpu\": 6}}'\n")
        assert ready(conf, "mac", 1000, 0.5) == [] and "CPU: precisa de" in str(ready(conf, "mac", 1000, 2)), "CPU do Mac, mesmo sem job na fila de lá"
        assert ready(dict(conf, macCheck=False), "mac", 1000) == []
    check("E Mac: trava, simulador, freio e memória barram", mac)

    def defaults():
        assert g["TUNE_DEF"]["maxCpuPerCore"] == 1.0 and g["BRAKE_DEF"]["cpuSoft"] is False
    check("padrões novos: maxCpuPerCore 1,0 e cpuSoft desligado", defaults)

def jload_slow(g): return g["jload"](g["SLOW"], {})

with tempfile.TemporaryDirectory() as d: main(Path(d))
sys.exit(1 if FAILED else 0)
