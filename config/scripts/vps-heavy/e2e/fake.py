"""E2E sem rede, cgroup ou carga real. Usa só processos filhos deste teste."""
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import time

SCRIPT = Path(__file__).resolve().parents[1] / "vps-heavy"

def write(path, value):
    path.write_text(json.dumps(value))

def read(path):
    return json.loads(path.read_text())

def wait_for(predicate):
    until = time.monotonic() + 15
    while not predicate():
        if time.monotonic() > until: raise TimeoutError(predicate)
        time.sleep(.1)

def test(root, children):
    os.environ.update(HEAVY_STATE_DIR=str(root), VPS_HEAVY_NATIVE="0", ORCA_BACKGROUND_LAUNCH="1")
    os.chdir(root)
    s = runpy.run_path(str(SCRIPT))
    cfg = root / "config"
    jobs = root / "jobs"
    native = {"brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0, "sustainS": 0,
                        "stallSustainS": 0, "relieveS": 0, "resumeGapS": 0, "pauseGapS": 0},
              "tune": {"unknownGapS": 0}, "offload": False}
    write(cfg / "native.json", native)
    write(root / "fake-mem", 8192)
    write(root / "fake-cpu", 99)
    write(root / "fake-est.json", {"curto": {"samples": 4, "memMB": 2400, "durationS": 80}})
    def run(*args, **kw):
        return subprocess.run([SCRIPT, *args], capture_output=True, text=True, timeout=15, **kw)
    def sample(**signals):
        write(root / "fake-brake.json", dict({"cpu": 95, "load": 8, "mem": 0, "memFull": 0, "io": 0,
              "ioSome": 0, "availMB": 8192, "swapIO": 0, "swapPct": 0, "cpuBusy": 8}, **signals))
        state = root / "brake.json"
        if state.exists(): write(state, {**read(state), "ts": time.time() - 5})
        run("brake", "sample", check=True)
        return read(cfg / "brake-state.json")

    assert not sample()["over"]
    assert sample(mem=15)["outside"]
    assert sample(mem=6)["over"]
    assert not sample(mem=2, io=22, cpu=70)["over"]
    assert not (root / "combos.json").exists()
    print("PASS freio sem jobs, CPU, carga e histerese por sinal", flush=True)

    rows = []
    for i in range(9):
        proc = subprocess.Popen(["vps-heavy", "120"], executable="/bin/sleep")
        children.append(proc)
        row = {"pid": proc.pid, "command": f"job{i}", "argv": [f"job{i}"], "cwd": str(root), "status": "running",
               "queuedAt": int(time.time()) - 500, "startedAt": int(time.time()) - 400 + i, "slot": i + 1,
               "cpuNow": 1, "rssMB": 4000 if i == 0 else 300, "writeBps": 5 << 20 if i == 1 else 0,
               "est": {"samples": 3, "durationS": 900, "cpu": 1, "memMB": 300}}
        rows.append(row)
        write(jobs / f"{proc.pid}.json", row)
    run("--no-dedupe", "true", "curto", check=True)
    event = json.loads((root / "history.jsonl").read_text().splitlines()[-1])
    assert event["lane"] == "curta" and event["needMB"] == 2400 and event["pid"]
    write(root / "fake-mem", 3000)
    assert run("--no-dedupe", "true", "curto", env={**os.environ, "VPS_HEAVY_WAIT": "0"}).returncode == 75
    assert json.loads((root / "history.jsonl").read_text().splitlines()[-1])["rc"] == 75
    write(root / "fake-mem", 8192)
    print("PASS faixa curta com teto cheio, memória real e rc 75", flush=True)

    assert sample(mem=15, cpuBusy=50, memTotalMB=64000)["outside"]  # a fila usa pouco da memória e da CPU
    assert not list((root / "paused").glob("*.json"))
    assert sample(mem=15)["paused"][0]["pid"] == rows[0]["pid"]
    assert len(sample(mem=15)["paused"]) == 1
    assert not sample()["paused"]
    assert sample(io=45)["paused"][0]["pid"] == rows[1]["pid"]
    assert not sample()["paused"]
    assert not (root / "combos.json").exists()
    for n in [1, 2]:
        assert sample(latMs=5000)["over"]
        assert sample(latMs=5000)["over"]
        assert read(root / "combos.json")[0]["count"] == n
        assert bool(s["combo_block"]("job0", {r["command"] for r in rows[1:]}, 0, s["brake_conf"](), time.time())) == (n == 2)
        assert not sample()["over"]
    assert "combinação gravada" in run("ls", check=True).stdout
    ls = run("ls", check=True).stdout
    assert "pausou 0" not in ls, ls

    def calm_all():
        for _ in range(12):
            if not sample()["paused"]: return
        raise AssertionError("ainda pausado")
    native["brake"].update(immuneS=0, pauseReliefS=0, maxPausesPerJob=99, stallGapS=0)
    write(cfg / "native.json", native)
    for row in rows[3:]: (jobs / f"{row['pid']}.json").unlink()
    calm_all()
    for m in (root / "pause-meta").glob("*.json"): m.unlink()  # imunidade de antes (immuneS 600)
    assert len(sample(mem=15)["paused"]) == 1
    assert sample(mem=15)["noRelief"]
    assert len(sample(mem=15)["paused"]) == 1  # a pausa não aliviou: não pausa outro
    assert len(sample(mem=15, latMs=5000)["paused"]) == 2  # travamento pausa mesmo assim
    calm_all()
    (jobs / f"{rows[2]['pid']}.json").unlink()
    # 2 jobs da fila (4,3 GB de 12,5 GB usados) e memória travada: a carga é da fila, pausa um
    st = sample(mem=40, memFull=35, availMB=500, memTotalMB=13000)
    assert st["paused"] and not st["outside"], st
    calm_all()
    for row in rows[:2]: (jobs / f"{row['pid']}.json").unlink()
    # fila vazia e freio por carga de fora: o piso deixa 1 job entrar se cabe na memória real
    assert sample(mem=15, memTotalMB=64000)["outside"]
    assert run("--no-dedupe", "sh", "-c", ":", env={**os.environ, "VPS_HEAVY_WAIT": "5"}).returncode == 0
    write(root / "fake-mem", 3000)
    assert run("--no-dedupe", "sh", "-c", ":", env={**os.environ, "VPS_HEAVY_WAIT": "3"}).returncode == 75
    write(root / "fake-mem", 8192)
    calm_all()
    native["brake"].update(immuneS=600, pauseReliefS=60, maxPausesPerJob=3)
    write(cfg / "native.json", native)
    print("PASS sem alívio, travamento, 2 jobs da fila e piso com carga de fora", flush=True)
    print("PASS carga de fora, maior PSS, maior escrita e travamentos distintos", flush=True)

    native["tune"].update(idleS=1, warnS=1)
    write(cfg / "native.json", native)
    write(cfg / "max-jobs", 1)
    sleeper = subprocess.Popen([SCRIPT, "--no-dedupe", "sleep", "12"], stderr=subprocess.PIPE)
    children.append(sleeper)
    path = jobs / f"{sleeper.pid}.json"
    wait_for(lambda: path.exists() and read(path).get("idle"))
    listed = json.loads(run("ls", "--json", check=True).stdout)["jobs"][0]
    assert listed["idle"] and listed["estimatedStartAt"] and listed["estimatedEndAt"]
    assert "segundo plano" in run("--no-dedupe", "true", check=True).stderr
    assert sleeper.poll() is None
    sleeper.terminate()
    sleeper.wait(timeout=5)
    print("PASS ocioso libera vaga, ETA e aviso", flush=True)

    native["tune"].update(idleS=900, warnS=540)
    fake = root / "orca"
    fake.write_text("""#!/bin/sh
[ "$2" = lease ] || exit 0
echo '{"id":"fake","status":"waiting"}'
sleep 2
echo '{"id":"fake","status":"running"}'
exec sleep 30
""")
    fake.chmod(0o700)
    write(cfg / "native.json", {**native, "orca": str(fake)})
    run("--no-dedupe", "true", env={**os.environ, "VPS_HEAVY_NATIVE": "1"}, check=True)
    codes = [json.loads(l)["code"] for l in (root / "decisions.jsonl").read_text().splitlines()]
    assert codes[-2:] == ["orca", "start"], codes
    print("PASS início após a concessão", flush=True)

    tool = root / "npx"
    tool.write_text("#!/bin/sh\nsleep 4\necho done\n")
    tool.chmod(0o700)
    env = {**os.environ, "PATH": str(root) + os.pathsep + os.environ["PATH"]}
    def launch():
        child = subprocess.Popen([SCRIPT, "--", "npx", "tsc", "--noEmit"], env=env, cwd=SCRIPT.parent,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        children.append(child)
        return child
    leader = launch()
    leader_row = jobs / f"{leader.pid}.json"
    wait_for(lambda: leader_row.exists() and read(leader_row).get("dkeyRun"))
    follower = launch()
    for child in (leader, follower):
        out, err = child.communicate(timeout=15)
        assert child.returncode == 0 and out == b"done\n", (out, err)
    events = [json.loads(l) for l in (root / "history.jsonl").read_text().splitlines()][-2:]
    assert sum(x.get("kind") == "dedupe" for x in events) == 1, events
    assert events[0]["dkey"] and events[0]["sha"] and events[0]["dkey"] == events[1]["dkey"] and events[0]["sha"] == events[1]["sha"]
    run("--no-dedupe", "--", "npx", "tsc", "--noEmit", env=env, cwd=SCRIPT.parent, check=True)
    nod = json.loads((root / "history.jsonl").read_text().splitlines()[-1])
    assert nod["dkey"] == events[0]["dkey"] and nod["sha"] == events[0]["sha"], nod
    print("PASS dedupe, saída, SHA e dkey", flush=True)

    (root / "fake-brake.json").unlink(missing_ok=True)
    (root / "brake.json").unlink(missing_ok=True)
    (cfg / "brake-state.json").unlink(missing_ok=True)
    fm = root / "fake-mac"
    fm.mkdir(exist_ok=True)
    (fm / "sysctl").write_text("hw.memsize: 17179869184\nvm.swapusage: total = 4096.00M  used = 1024.00M  free = 3072.00M\n")
    (fm / "vm_stat").write_text("Swapins: 100.\nSwapouts: 100.\n")
    (fm / "memory_pressure").write_text("System-wide memory free percentage: 5%\n")
    run("brake", "sample", check=True)
    if (root / "brake.json").exists():
        write(root / "brake.json", {**read(root / "brake.json"), "ts": time.time() - 5})
    run("brake", "sample", check=True)
    mstate = read(cfg / "brake-state.json")
    assert mstate["over"] and "memória livre" in mstate["why"], mstate
    (fm / "memory_pressure").write_text("System-wide memory free percentage: 60%\n")
    write(root / "brake.json", {**read(root / "brake.json"), "ts": time.time() - 5})
    run("brake", "sample", check=True)
    assert not read(cfg / "brake-state.json")["over"]
    print("PASS freio básico no Mac (memory_pressure + swap)", flush=True)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        children = []
        try:
            test(Path(directory), children)
        finally:
            for child in children:
                if child.poll() is None: child.terminate()
            for child in children: child.wait(timeout=5)
