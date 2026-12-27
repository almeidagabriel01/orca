"""E2E sem rede, cgroup ou carga real. Usa só processos filhos deste teste."""
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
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
    write(root / "fake-total-mb", 24028)
    write(root / "fake-ncpu", 8)
    write(root / "fake-est.json", {"curto": {"samples": 4, "memMB": 2400, "durationS": 80},
                                   "conhecido": {"samples": 3, "memMB": 500, "durationS": 600}})
    def run(*args, **kw):
        return subprocess.run([SCRIPT, *args], capture_output=True, text=True, timeout=15, **kw)
    def sample(**signals):
        write(root / "fake-brake.json", dict({"cpu": 95, "load": 1, "mem": 0, "memFull": 0, "io": 0,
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
    # fila vazia e freio por carga de fora: o piso deixa 1 job entrar só com histórico confiável e se cabe na memória real
    assert sample(mem=15, memTotalMB=64000)["outside"]
    assert run("--no-dedupe", "sh", "-c", ":", env={**os.environ, "VPS_HEAVY_WAIT": "3"}).returncode == 75  # sem histórico: espera
    assert run("--no-dedupe", "sh", "-c", ": conhecido", env={**os.environ, "VPS_HEAVY_WAIT": "5"}).returncode == 0
    write(root / "fake-mem", 3000)
    assert run("--no-dedupe", "sh", "-c", ": conhecido", env={**os.environ, "VPS_HEAVY_WAIT": "3"}).returncode == 75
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

    # duplicados: 3 pedidos que só mudam --workers rodam 1 vez e os 3 recebem a mesma saída e o mesmo código;
    # depois, o mesmo pedido reaproveita o resultado que passou; com o código mudado, roda de novo
    assert s["dedupe_argv"](["npx", "playwright", "test", "e2e/sla.spec.ts", "--workers=1"]) == \
        s["dedupe_argv"](["npx", "playwright", "test", "--workers", "3", "e2e/sla.spec.ts", "--reporter", "dot", "--timeout=9"])
    assert s["dedupe_argv"](["vitest", "--reporter", "--run"]) == ["vitest", "--run"]
    rep = root / "rep"
    rep.mkdir()
    subprocess.run(["git", "init", "-q", str(rep)], check=True)
    (rep / "a.ts").write_text("1")
    subprocess.run(["git", "-C", str(rep), "add", "-A"], check=True)
    subprocess.run(["git", "-C", str(rep), "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", "commit", "-qm", "e2e"], check=True)
    bin2 = root / "bin2"
    bin2.mkdir()
    (bin2 / "npx").write_text(f"#!/bin/sh\necho x >> {root}/runs\nsleep 4\necho done-$(cat a.ts)\nexit 0\n")
    (bin2 / "npx").chmod(0o700)
    env2 = {**os.environ, "PATH": str(bin2) + os.pathsep + os.environ["PATH"]}
    def near(workers):
        child = subprocess.Popen([SCRIPT, "--", "npx", "playwright", "test", f"--workers={workers}"], env=env2, cwd=rep,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        children.append(child)
        return child
    runs = lambda: len((root / "runs").read_text().splitlines()) if (root / "runs").exists() else 0
    leader = near(1)
    wait_for(lambda: (jobs / f"{leader.pid}.json").exists() and read(jobs / f"{leader.pid}.json").get("dkeyRun"))
    followers = [near(2), near(3)]
    results = [child.communicate(timeout=20) + (child.returncode,) for child in [leader] + followers]
    assert runs() == 1, runs()
    assert all(out == b"done-1\n" and rc == 0 for out, _, rc in results), results
    assert all(b"igual ao job #" + str(leader.pid).encode() in err for _, err, _ in results[1:]), results
    again = near(4)
    out, err = again.communicate(timeout=20)
    assert again.returncode == 0 and out == b"done-1\n" and b"reaproveitando o resultado" in err and runs() == 1, (out, err, runs())
    events = [json.loads(l) for l in (root / "history.jsonl").read_text().splitlines()]
    assert [e.get("kind") for e in events[-3:]] == ["dedupe", "dedupe", "reuse"] and events[-1]["repeats"] >= 3, events[-3:]
    (rep / "a.ts").write_text("2")
    changed = near(5)
    out, err = changed.communicate(timeout=20)
    assert changed.returncode == 0 and out == b"done-2\n" and runs() == 2, (out, err, runs())
    print("PASS duplicados: 3 pedidos rodam 1 vez, reaproveita o que passou, código novo roda de novo", flush=True)

    # teto por sessão: com 1 esperando, o próximo da mesma sessão espera fora da fila e roda depois
    native["tune"].update(sessionMaxWaiting=1)
    write(cfg / "native.json", native)
    write(cfg / "max-jobs", 1)
    sample()  # freio calmo
    blocker = subprocess.Popen([SCRIPT, "--no-dedupe", "sleep", "6"], stderr=subprocess.PIPE)
    children.append(blocker)
    wait_for(lambda: (jobs / f"{blocker.pid}.json").exists() and read(jobs / f"{blocker.pid}.json").get("status") == "running")
    w1 = subprocess.Popen([SCRIPT, "--no-dedupe", "sleep", "1"], stderr=subprocess.PIPE)
    children.append(w1)
    wait_for(lambda: str(w1.pid) in (root / "order").read_text())
    w2 = subprocess.Popen([SCRIPT, "--no-dedupe", "true"], stderr=subprocess.PIPE)
    children.append(w2)
    time.sleep(3)
    assert str(w2.pid) not in (root / "order").read_text() and w2.poll() is None
    _, err2 = w2.communicate(timeout=30)
    assert w2.returncode == 0 and b"fora da fila" in err2, err2
    assert w1.wait(timeout=30) == 0 and blocker.wait(timeout=30) == 0
    native["tune"].pop("sessionMaxWaiting")
    write(cfg / "native.json", native)
    write(cfg / "max-jobs", 9)
    print("PASS teto de jobs esperando por sessão", flush=True)

    # freio aliviando (sinais abaixo do limiar, esperando relieveS): o motivo aparece, não fica vazio
    native["brake"].update(relieveS=600)
    write(cfg / "native.json", native)
    assert sample(mem=15)["over"]
    st = sample()
    assert st["over"] and st["why"] and "aliviando" in st["why"][0] and "memória" in st["why"][0], st["why"]
    assert "aliviando" in run("ls", check=True).stdout
    native["brake"].update(relieveS=0)
    write(cfg / "native.json", native)
    assert not sample()["over"]
    print("PASS freio aliviando mostra o motivo", flush=True)

    # A: memória real (phys_footprint no Mac; aqui pelo fake-footprint.json) no job, no histórico e fora da fila
    write(cfg / "max-jobs", 9)
    native.update(macLocks=[])
    native["tune"].update(simIdleH=0)
    write(cfg / "native.json", native)
    # emulador solto (pai = init), como o de verdade: um filho deste teste viraria zumbi e pareceria vivo
    subprocess.run(["bash", "-c", "setsid bash -c \"exec -a 'qemu-system-x86_64 -avd t -port 5999' sleep 60\" >/dev/null 2>&1 &"], check=True)
    alive = lambda: subprocess.run(["pgrep", "-f", "^qemu-system-x86_64 -avd t -port 5999"], capture_output=True).returncode == 0
    wait_for(alive)
    emu_pid = int(subprocess.run(["pgrep", "-f", "^qemu-system-x86_64 -avd t -port 5999"], capture_output=True, text=True).stdout.split()[0])
    big = subprocess.Popen([SCRIPT, "--no-dedupe", "sleep", "14"])
    children.append(big)
    row = jobs / f"{big.pid}.json"
    kid = []
    def child():
        kid[:] = subprocess.run(["pgrep", "-P", str(big.pid), "-x", "sleep"], capture_output=True, text=True).stdout.split()
        return kid and row.exists()
    wait_for(child)
    write(root / "fake-footprint.json", {kid[0]: 9000, emu_pid: 7000})
    wait_for(lambda: (read(row).get("rssMB") or 0) >= 9000)
    time.sleep(2.1)
    out = {o["pid"]: o for o in json.loads(run("ls", "--json", check=True).stdout)["outside"]}
    assert out[emu_pid]["rssMB"] == 7000 and "simulador ligado" in out[emu_pid]["command"], out.get(emu_pid)
    big.wait(timeout=20)
    last = json.loads((root / "history.jsonl").read_text().splitlines()[-1])
    assert last["memMB"] >= 9000 and last["real"], last
    (root / "fake-footprint.json").unlink()
    vm = ("Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free: 8907.\nPages wired down: 203147.\n"
          "Pages purgeable: 1340.\nAnonymous pages: 324575.\nPages occupied by compressor: 273039.\n")
    avail = s["mac_parse"]("System-wide memory free percentage: 52%", vm, "hw.memsize: 17179869184\n")[0]
    assert avail == 8519, avail  # o livre do memory_pressure (inativa, comprimível e purgável contam) (desde 21/12/2026)
    s["_TUNE"][1]["macFreeActivity"] = True
    avail = s["mac_parse"]("System-wide memory free percentage: 52%", vm, "hw.memsize: 17179869184\n")[0]
    assert 3000 < avail < 4500, avail  # macFreeActivity: o Monitor de Atividade, 16 GB − 12,3 GB usados
    del s["_TUNE"][1]["macFreeActivity"]
    print("PASS memória real: job, histórico, fora da fila e livre do Mac", flush=True)

    # B: mesma chave com histórico antigo (79 s, 102 s) e o script citado mudou depois: não é confiável (sem faixa curta, sem piso)
    bl = root / "bl"
    bl.mkdir()
    (bl / "a_bancada.py").write_text("cena")
    def bjob(c): return {"command": c, "argv": c.split(), "cwd": str(bl)}
    seq = "Blender -b -P a_bancada.py -- --modo p6 --seq ../seq/p6 --samples 40 --pct 100"
    old = time.time() - 3600
    with open(root / "history.jsonl", "a") as f:
        for c, d in [(seq, 102), (seq, 79)] + [(f"Blender -b -P a_bancada.py -- --modo p6 --frame {n} --out ../t/p6_{n}.png --samples 16 --pct 40", 3) for n in (0, 6, 14, 22)]:
            f.write(json.dumps({"t": int(old), "familyVersion": 1, "k": s["job_key"](bjob(c)), "proj": "bl", "memMB": 1100, "cpu": 0.3,
                                "durationS": d, "rc": 0, "pss": True, "real": True}) + "\n")
    os.utime(bl / "a_bancada.py", (old - 60, old - 60))
    assert s["trusted"](s["estimate"](bjob(seq))) == 2
    os.utime(bl / "a_bancada.py", None)
    e = s["estimate"](bjob(seq))
    assert e["samples"] == 2 and s["trusted"](e) == 0, e
    # parente: --seq novo não herda a duração dos --frame de 3 s (outras opções, outro --samples/--pct)
    p7 = s["estimate"](bjob("Blender -b -P a_bancada.py -- --modo p7 --seq ../seq/p7 --samples 40 --pct 100"))
    assert p7["samples"] == 0 and p7["durationS"] >= 79, p7
    # curta que passou muito da estimativa volta a ser pesada
    est = {"durationS": 90, "samples": 2, "memMB": 1100, "cpu": 0.3}
    assert s["is_short"]({"short": True, "startedAt": time.time() - 10, "est": est})
    assert not s["is_short"]({"short": True, "startedAt": time.time() - 1000, "est": est})
    print("PASS histórico confiável, família por opções de custo e curta que estourou", flush=True)

    # D: emulador fora da fila sem uso há mais que simIdleH: desliga e grava; com cliente usando (maestro), não
    tool = root / "adb"
    tool.write_text('#!/bin/sh\npkill -f "^qemu-system-x86_64 -avd t -port ${2#emulator-}"\n')
    tool.chmod(0o700)
    envp = {**os.environ, "PATH": str(root) + os.pathsep + os.environ["PATH"]}
    native["tune"].update(simIdleH=0.0005, simUseRx="maestro-e2e")  # padrão próprio: um maestro de verdade na máquina seguraria o teste
    write(cfg / "native.json", native)
    use = subprocess.Popen(["bash", "-c", "exec -a 'maestro-e2e test fluxo.yaml' sleep 60"])
    children.append(use)
    def sweep():
        seen = root / "sim-seen.json"
        if seen.exists(): write(seen, {**read(seen), "t": 0})
        run("brake", "sample", env=envp, check=True)
    sweep(); time.sleep(2.5); sweep()
    assert alive(), "desligou com o maestro rodando"
    use.terminate(); use.wait(timeout=5)
    time.sleep(2.5); sweep()
    wait_for(lambda: not alive())
    logged = [json.loads(l) for l in (root / "brake.log").read_text().splitlines() if '"sim-off"' in l]
    assert logged and logged[-1]["pid"] == emu_pid and "5999" in logged[-1]["cmd"], logged
    native["tune"].update(simIdleH=0)
    native["tune"].pop("simUseRx")
    write(cfg / "native.json", native)
    print("PASS emulador sem uso desliga sozinho e grava; em uso fica", flush=True)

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

    # ordem estável: os mesmos jobs esperando a fila do Orca, com a memória livre oscilando, ficam na mesma ordem
    # (antes, cada wrapper que "cabia agora" subia ao topo no seu tick e a ordem mudava a cada poucos segundos)
    hold = root / "orca-hold"
    hold.write_text('#!/bin/sh\n[ "$2" = lease ] || exit 0\necho \'{"id":"h","status":"waiting"}\'\nexec sleep 120\n')
    hold.chmod(0o700)
    write(cfg / "native.json", {**native, "orca": str(hold)})
    write(cfg / "max-jobs", 9)
    envh = {**os.environ, "VPS_HEAVY_NATIVE": "1"}
    for n in range(4):
        before = len(s["read_order"]())
        children.append(subprocess.Popen([SCRIPT, "--no-dedupe", "sleep", str(60 + n)], env=envh,
                                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        wait_for(lambda: len(s["read_order"]()) > before)
    seen = []
    for r in range(10):
        write(root / "fake-mem", 9000 if r % 2 else 1200)
        time.sleep(1.5)
        seen.append(tuple(s["read_order"]()))
    assert len(seen[0]) == 4 and len(set(seen)) == 1, seen
    for c in children[-4:]: c.terminate()
    write(root / "fake-mem", 8192)
    print("PASS ordem estável com memória oscilando (10 rodadas)", flush=True)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        children = []
        try:
            test(Path(directory), children)
        finally:
            for child in children:
                if child.poll() is None: child.terminate()
            for child in children: child.wait(timeout=5)
