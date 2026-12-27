"""O par no outro host acompanha o job que o enviou, sem rede (24/12/2026): cancel e stop param os dois; origem morta para o par;
queda da conexão não para nenhum. O `ssh` falso roda o lado do Mac aqui, com estado próprio.
Uso: python3 mac-par.py [caminho do vps-heavy]"""
import json, os, shutil, signal, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:900]}"), flush=True)
    if not cond: FAILED.append(name)
def until(f, s):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(0.2)
    return False
def live(pid):
    try: return open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split()[0] != "Z"
    except OSError: return False

FAKE_SSH = r'''#!/usr/bin/env python3
import os, signal, subprocess, sys, threading
if "mac-fake" not in sys.argv: sys.exit(255)
last = sys.argv[-1]
kind = "prep" if "dockerWait" in last else "pair" if "heavy --pair" in last else "job" if "--moved-from" in last else "outro"
open(os.environ["MARK"] + "/ssh.log", "a").write(f"{os.getpid()} {kind}\n")
if kind == "prep" and os.path.exists(os.environ["MARK"] + "/slow-prep"): os.execvp("sleep", ["sleep", "90"])
if os.path.exists(os.environ["MARK"] + "/down") and kind == "pair": sys.exit(255)
if os.path.exists(os.environ["MARK"] + "/refused") and kind == "job": sys.exit(255)
if last.startswith("python3 -c "): os.execvp("bash", ["bash", "-c", last])
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"]}
p = subprocess.Popen(["bash", "-c", last], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
def pump(src, dst):
    try:
        while (b := os.read(src, 65536)): os.write(dst, b)
    except OSError: pass
    if dst not in (1, 2):
        try: os.close(dst)
        except OSError: pass
for a in ((0, p.stdin.fileno()), (p.stdout.fileno(), 1), (p.stderr.fileno(), 2)): threading.Thread(target=pump, args=a, daemon=True).start()
for s in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT): signal.signal(s, lambda *_: os._exit(255))
sys.exit(p.wait())
'''

def main(t):
    home, state, mac, mark = t / "home", t / "home/.cache/vps-heavy", t / "mac-state", t / "mark"
    bin_, repo = home / ".local/bin", home / "orca/workspaces/app/site"
    for d in (bin_, state / "config", state / "jobs", mac / "config", home / "roots", mark, repo): d.mkdir(parents=True, exist_ok=True)
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    (bin_ / "ssh").write_text(FAKE_SSH); (bin_ / "ssh").chmod(0o755)
    (bin_ / "orca").write_text("#!/usr/bin/env bash\n[ \"$2\" = lease ] || exit 0\necho '{\"id\":\"j1\",\"status\":\"waiting\"}'\nexec sleep 300\n"); (bin_ / "orca").chmod(0o755)
    tune = {"unknownGapS": 0, "maxCpuPerCore": 1000}
    (state / "config/native.json").write_text(json.dumps({"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macProbeGapS": 1, "connectTimeoutS": 10, "macMoveAll": False,
        "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"), "macLocks": [str(t / "sem-trava")], "tune": tune}))
    (mac / "config/native.json").write_text(json.dumps({"tune": {**tune, "pairGraceS": 6}}))
    (repo / "roda.sh").write_text('#!/usr/bin/env bash\necho $$ > "$MARK/pid"; echo comeca\nfor i in $(seq ${GATE_S:-60}); do sleep 1; done\necho termina; touch "$MARK/done"; exit ${RC:-7}\n'); (repo / "roda.sh").chmod(0o755)
    for c in (["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-qm", "base"], ["remote", "add", "origin", "https://example.invalid/time/site.git"]): subprocess.run([*GIT, "-C", repo, *c], check=True)
    subprocess.run(["git", "clone", "-q", repo, home / "roots/site"], check=True)
    subprocess.run(["git", "-C", home / "roots/site", "remote", "set-url", "origin", "https://example.invalid/time/site.git"], check=True)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac),
           "MARK": str(mark), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_UNKNOWN_GAP_S": "0", "VPS_HEAVY_NATIVE": "1"}
    menv = {**env, "HEAVY_STATE_DIR": str(mac), "VPS_HEAVY_NATIVE": "0"}
    job = lambda pid: json.loads(f.read_text()) if (f := state / f"jobs/{pid}.json").exists() else {}
    pairs = lambda: [json.loads(f.read_text()) for f in (mac / "jobs").glob("*.json")] if (mac / "jobs").exists() else []
    ssh = lambda kind: [int(l.split()[0]) for l in (mark / "ssh.log").read_text().splitlines() if l.endswith(kind)] if (mark / "ssh.log").exists() else []
    cli = lambda *a: subprocess.run([str(SCRIPT), *a], capture_output=True, text=True, timeout=120, env=env)
    def send(gate_s=60, up=True, rc=7, keep=("slow-prep", "refused", "down"), **req):  # a ida da fila, com o pedido que a passada grava
        for f in mark.iterdir():
            if f.name not in keep: f.unlink()
        w = subprocess.Popen([str(SCRIPT), "--no-dedupe", "./roda.sh"], cwd=repo, stdout=open(t / "out", "wb"), stderr=open(t / "err", "wb"), env={**env, "GATE_S": str(gate_s), "RC": str(rc)}, start_new_session=True)
        until(lambda: job(w.pid).get("status") == "waiting", 20)
        (state / "move").mkdir(exist_ok=True)
        (state / f"move/{w.pid}.new").write_text(json.dumps({"peer": "mac", "alias": "mac-fake", "hostname": "mac", "cwd": str(repo), "auto": True, **req}))
        (state / f"move/{w.pid}.new").rename(state / f"move/{w.pid}")
        if up and not until(lambda: (mark / "pid").exists() and (mark / "pid").read_text().strip(), 40): ok("o par começou no outro host", False, ((t / "err").read_text(), pairs()))
        return w, int((mark / "pid").read_text()) if up and (mark / "pid").exists() else 0
    err = lambda: (t / "err").read_text()

    for cmd in ("cancel", "stop"):
        w, cmdpid = send()
        r = cli(cmd, str(w.pid)); gone = not live(cmdpid) and not pairs()  # sem esperar: a resposta só sai depois da parada
        ok(f"{cmd}: par rodando para, com a parada confirmada", r.returncode == 0 and "aqui e em mac" in r.stdout and gone and w.wait(10) == 143, (r, gone, err()))
    w, cmdpid = send(); (mark / "down").touch()
    for p in ssh("job"): os.kill(p, signal.SIGKILL)
    r = cli("cancel", str(w.pid))
    ok("sem resposta do outro host, cancel não diz que parou o par", r.returncode != 0 and "não confirmou" in r.stderr, r)
    ok("e o par para sozinho no prazo, porque a origem morreu", until(lambda: not live(cmdpid) and not pairs(), 40), pairs())
    (mark / "down").unlink()

    (mac / "config/max-jobs").write_text("1\n")
    hog = subprocess.Popen([str(SCRIPT), "--no-dedupe", "sleep", "300"], env=menv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    until(lambda: any(d["status"] == "running" for d in pairs()), 20)
    for cmd in ("cancel", "stop"):
        w, _ = send(up=False)
        waits = until(lambda: any(d["status"] == "waiting" and d.get("pair") for d in pairs()), 30)
        r = cli(cmd, str(w.pid))
        ok(f"{cmd}: par esperando sai da fila de lá, e o vizinho de lá segue", waits and r.returncode == 0 and [d["pid"] for d in pairs()] == [hog.pid] and w.wait(10) == 143, (waits, r, pairs(), err()))
    os.killpg(hog.pid, signal.SIGKILL); until(lambda: not live(hog.pid), 5); (mac / "config/max-jobs").unlink()
    for f in (mac / "jobs").glob("*"): f.unlink()

    (mark / "slow-prep").touch()
    for cmd in ("cancel", "stop"):
        w, _ = send(up=False, mirror=True)
        prep = until(lambda: ssh("prep"), 60); held = [f for f in state.glob("mirror-*-s*.lock")]
        r = cli(cmd, str(w.pid)); w.wait(15)
        ok(f"{cmd} no preparo: o preparo do outro host é cortado", prep and r.returncode == 0 and until(lambda: not live(ssh("prep")[0]), 10) and not ssh("job"), (r, prep, err()))
        ok("e o espelho fica livre", held and all(subprocess.run(["flock", "-n", f, "true"]).returncode == 0 for f in held), held)
    (mark / "slow-prep").unlink()

    for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGKILL):
        w, cmdpid = send()
        os.kill(w.pid, sig); w.wait(60)
        ok(f"origem morta por {sig.name}: o par termina sozinho", cmdpid and until(lambda: not live(cmdpid) and not pairs(), 30) and not (mark / "done").exists(), (pairs(), err()))

    w, cmdpid = send(15)
    os.kill(ssh("job")[0], signal.SIGKILL)
    time.sleep(8)  # mais que o prazo do par: só o sinal da origem o mantém
    ok("queda da conexão: os dois seguem vivos", live(cmdpid) and w.poll() is None, (w.poll(), err()))
    rc = w.wait(60)
    ok("e o job daqui devolve o código e a saída de lá, sem rodar de novo", rc == 7 and (t / "out").read_text().endswith("comeca\ntermina\n") and "saída completa" in err() and len(ssh("job")) == 1, (rc, (t / "out").read_text(), err()))

    w, _ = send(1, rc=255); rc = w.wait(60)
    ok("comando que sai com 255 não é queda: não roda de novo nem repete a saída", rc == 255 and (t / "out").read_text() == "comeca\ntermina\n", (rc, (t / "out").read_text(), err()))
    back = lambda: job(w.pid).get("status") == "waiting" and job(w.pid).get("macBack")  # voltou à fila daqui
    w, cmdpid = send(); time.sleep(12); (mark / "down").touch(); os.kill(ssh("job")[0], signal.SIGKILL)
    alone = until(lambda: not live(cmdpid) and not pairs(), 40); held = job(w.pid).get("status") == "moved"; (mark / "down").unlink()
    ok("host mudo além do prazo: o par para, e o job volta à fila daqui em vez de sair como cancelado", alone and held and until(back, 40), (alone, held, job(w.pid), err()))
    cli("cancel", str(w.pid)); w.wait(20)
    for f in ("refused", "down"): (mark / f).touch()
    w, _ = send(up=False)
    ok("host que nunca conectou: o job volta logo à fila daqui", until(lambda: ssh("job"), 20) and until(back, 20), (job(w.pid), err()))
    cli("cancel", str(w.pid)); w.wait(20)

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-par-"))
    try: main(t)
    finally:
        subprocess.run(["pkill", "-f", f"{t}"], capture_output=True)
        shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
