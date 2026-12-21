"""Espelho no Mac sem depender do clone de lá (21/12/2026): trava do simulador ocupada, projeto sem clone, commit que o
clone só tem numa ref remota (o fetch de refs/* quebrava no APFS: "migrate to reftables") e número de espelhos pelo Mac.
Sem rede: o `ssh` falso roda o lado do Mac aqui. Uso: python3 mac-espelho.py [caminho do vps-heavy]"""
import fcntl, json, os, runpy, subprocess, sys, tempfile
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:800]}"), flush=True)
    if not cond: FAILED.append(name)
FAKE_SSH = r'''#!/usr/bin/env python3
import os, subprocess, sys
if "mac-fake" not in sys.argv: sys.exit(255)
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"]}
sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env=env).returncode)
'''
def commit(repo, name):
    (repo / name).write_text(name + "\n")
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", name], check=True)
    return subprocess.run(["git", "-C", repo, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()

def main(t):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_ = home / ".local/bin"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac / "config"): d.mkdir(parents=True, exist_ok=True)
    for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (mac / k).write_text(str(v))
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    (bin_ / "ssh").write_text(FAKE_SSH); (bin_ / "ssh").chmod(0o755)
    env = {"HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac), "VPS_HEAVY_NATIVE": "1"}
    os.environ.update(env)
    origin = t / "origin.git"; subprocess.run(["git", "init", "-q", "--bare", str(origin)], check=True)
    repo = home / "orca/workspaces/app/loja"; repo.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", str(origin)], check=True)
    base = commit(repo, "base")
    clone = home / "roots/loja"
    subprocess.run(["git", "clone", "-q", str(repo), str(clone)], check=True)
    subprocess.run(["git", "-C", clone, "remote", "set-url", "origin", str(origin)], check=True)
    x = commit(repo, "x")  # o clone do Mac só tem este commit numa ref remota (fetch sem merge)
    subprocess.run(["git", "-C", clone, "fetch", "-q", str(repo), "main:refs/remotes/origin/main"], check=True)
    head = commit(repo, "y")
    lock = t / "mac-sim-lock"; lock.write_text("")
    native = {"orca": "/bin/false", "macExistsTtlS": 0, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"),
              "macLocks": [str(lock)], "macMoveRepos": ["origin"], "tune": {"simUseRx": "zz-nunca-casa"}}
    (state / "config/native.json").write_text(json.dumps(native))
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))
    conf = s["native_conf"]()
    argv = ["bash", "-c", "cat y"]
    job = {"cwd": str(repo), "argv": argv, "command": " ".join(argv), "sha": head, "est": {"samples": 3, "durationS": 600}}
    def mirror(conf=conf, argv=argv, job=job):
        why = []; src = s["mac_source"](conf, argv, {**job, "argv": argv, "command": " ".join(argv)}, why, explicit=True)
        if not src: return None, why
        m = s["mac_mirror"](conf, src)
        if m: os.close(m["lock"])
        return m and m["target"]["cwd"], s["PREP_WHY"][0]
    rev = lambda d: subprocess.run(["git", "-C", d, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()

    d, why = mirror()
    ok("commit só na ref remota do clone: o espelho busca pelo sha e fica no commit do job", d and rev(d) == head and Path(d, "y").exists(), why)
    ok("número de espelhos medido no Mac", (json.loads((state / "mac-setup.json").read_text()).get("_auto") or {}).get("keep", 0) >= 1, (state / "mac-setup.json").read_text())

    refs_before = subprocess.run(["git", "-C", clone, "for-each-ref"], capture_output=True, text=True).stdout
    subprocess.run(["rm", "-rf", str(t / "mirrors")]); (state / "mac-setup.json").unlink()
    subprocess.run(["git", "-C", repo, "push", "-q", str(origin), "main"], check=True)
    with open(lock) as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        d, why = mirror()
        ok("trava do simulador ocupada, job sem simulador: espelho sai do origin e do bundle", d and rev(d) == head, why)
        ok("o clone travado ficou intocado", subprocess.run(["git", "-C", clone, "for-each-ref"], capture_output=True, text=True).stdout == refs_before)
        d, why = mirror(conf={**conf, "macLockRx": "cat"})
        ok("job que usa o simulador espera a trava", d is None and "trava ocupada" in why, why)

    subprocess.run(["rm", "-rf", str(clone), str(t / "mirrors")]); (state / "mac-setup.json").unlink()
    d, why = mirror()
    ok("projeto sem clone no Mac: espelho do bundle daqui", d and rev(d) == head and Path(d, "y").exists(), why)
    # 501 commits à frente da base e o Mac sem acesso ao origin: a base não chega lá, a VPS manda o bundle inteiro
    subprocess.run(["git", "-C", repo, "update-ref", "refs/remotes/origin/main", head], check=True)
    subprocess.run(["bash", "-c", "for i in $(seq 501); do git -c user.email=t@t -c user.name=t commit -q --allow-empty -m c$i; done"], cwd=repo, check=True)
    far = rev(repo); (t / "origin.git").rename(t / "origin-off.git")
    subprocess.run(["rm", "-rf", str(t / "mirrors")]); (state / "mac-setup.json").unlink()
    d, why = mirror(job={**job, "sha": far})
    ok("Mac sem acesso ao origin e base longe: bundle inteiro, espelho no commit do job", d and rev(d) == far, why)
    why = []; s["mac_source"]({**conf, "macNoClone": False}, argv, job, why, explicit=True)
    ok("macNoClone desligado: sem clone fica", why == ["projeto sem clone no Mac"], why)

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-espelho-"))
    try: main(t)
    finally: subprocess.run(["rm", "-rf", str(t)])
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
