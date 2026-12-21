"""E2E que espera só a vaga do grupo e2e vai sozinho ao Mac livre (21/12/2026: o 2297129 esperou 1 h com o Mac vazio).
Sem rede: o `ssh` falso roda o lado do Mac aqui, com o estado do "Mac" em outra pasta.
Uso: python3 mac-grupo.py [caminho do vps-heavy]"""
import fcntl, json, os, runpy, subprocess, sys, tempfile, time
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:800]}"), flush=True)
    if not cond: FAILED.append(name)
def until(f, s):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(0.2)
    return False

FAKE_SSH = r'''#!/usr/bin/env python3
import os, subprocess, sys
if "mac-fake" not in sys.argv: sys.exit(255)
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"]}
sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env=env).returncode)
'''

def main(t):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_, mark = home / ".local/bin", t / "mark"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac / "config", mark): d.mkdir(parents=True, exist_ok=True)
    for d in (state, mac):
        for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (d / k).write_text(str(v))
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    (bin_ / "ssh").write_text(FAKE_SSH); (bin_ / "ssh").chmod(0o755)
    (bin_ / "orca").write_text("#!/usr/bin/env bash\n[ \"$2\" = lease ] || exit 0\necho '{\"id\":\"j'$$'\",\"status\":\"waiting\"}'\n"
                               "echo '{\"id\":\"j'$$'\",\"status\":\"running\"}'\nexec sleep 120\n")
    (bin_ / "orca").chmod(0o755)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac),
           "MARK": str(mark), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_NATIVE": "1"}
    os.environ.update(env)
    repo = home / "orca/workspaces/app/caixinha"
    (repo / "scripts").mkdir(parents=True)
    (repo / "scripts/e2e.sh").write_text('#!/usr/bin/env bash\npwd > "$MARK/pwd"\n')
    (repo / "scripts/e2e.sh").chmod(0o755)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", "git@example.invalid:time/caixinha.git"], check=True)
    subprocess.run(["git", "clone", "-q", str(repo), str(home / "roots/caixinha")], check=True)
    subprocess.run(["git", "-C", home / "roots/caixinha", "remote", "set-url", "origin", "https://example.invalid/time/caixinha.git"], check=True)
    lock = t / "mac-sim-lock"; lock.write_text("")
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macRoots": [str(home / "roots")],
              "macMirrorRoot": str(t / "mirrors"), "macLocks": [str(lock)], "macMoveRepos": ["time/caixinha"], "macPrepRetryS": 1,
              "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-nunca-casa"},
              "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}
    def conf_set(**kw): (state / "config/native.json").write_text(json.dumps({**native, **kw}))
    conf_set()
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))

    def job(argv, **kw):  # job esperando só a vaga do grupo e2e (direto no estado, para o mac_move)
        d = {"pid": 4242, "status": "waiting", "cwd": str(repo), "argv": argv, "command": " ".join(argv), "lastWait": "group",
             "queuedAt": time.time(), "est": {"samples": 3, "durationS": 600, "memMB": 500, "cpu": 1}, **kw}
        (state / "jobs/4242.json").write_text(json.dumps(d))
    gm = lambda **kw: s["mac_move"]("4242", {**s["native_conf"](), **kw})
    job(["bash", "-c", "scripts/e2e.sh"])
    req, why = gm()
    ok("repo em macMoveRepos, Mac livre: pede o move-host pelo espelho", req and req["mirror"] and req["auto"] and why is None, (req, why))
    ok("macMoveGroups vazio desliga", gm(macMoveGroups=[]) == (None, None))
    ok("repo fora de macMoveRepos: fica, com o motivo", gm(macMoveRepos=[]) == (None, "repositório fora de macMoveRepos"))
    job(["bash", "/tmp/cx/p604.sh"], group="e2e")
    ok("comando com arquivo de /tmp da VPS: fica", gm() == (None, "depende de /tmp/cx/p604.sh, que só existe na VPS"), gm())
    (bin_ / "docker").write_text('#!/usr/bin/env bash\n[ "$1" = info ] && echo 8589934592\n[ "$1" = stats ] && printf "5.5GiB / 7.8GiB\\n512MiB / 7.8GiB\\n"\nexit 0\n')
    (bin_ / "docker").chmod(0o755)  # VM do Docker do Mac: 8 GB, 6 GB em uso
    job(["bash", "-c", "scripts/e2e.sh supabase"], est={"samples": 3, "durationS": 600, "memMB": 9200, "cpu": 1})
    req, why = gm()
    ok("job com Supabase maior que a memória livre do Docker do Mac: fica, com o motivo", req is None and "memória do Docker do Mac: o job usa 9.0 GB, livre 2.0 GB de 8.0 GB" in (why or ""), why)
    job(["bash", "-c", "scripts/e2e.sh supabase"], est={"samples": 3, "durationS": 600, "memMB": 1500, "cpu": 1})
    ok("job com Supabase que cabe no Docker do Mac: vai", gm()[0] is not None, gm())
    (bin_ / "docker").unlink()
    job(["bash", "-c", "scripts/e2e.sh"], lastWait="order")
    ok("espera que não é de recurso (a vez na ordem): nada", gm() == (None, None))
    job(["bash", "-c", "scripts/e2e.sh"], lastWait="cpu")
    ok("espera CPU, mas a vaga do Orca ainda é pedida: o planejador do Orca escolhe", s["mac_move"]("4242", s["native_conf"](), False) == (None, None))
    ok("espera CPU e macMoveAll desligado: nada", gm(macMoveAll=False) == (None, None))
    job(["bash", "-c", "scripts/e2e.sh"])
    with open(lock) as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        req, why = gm()
    ok("trava do simulador no Mac: fica, com o motivo", req is None and why.startswith("Mac sem folga: trava "), why)
    (mac / "jobs").mkdir(exist_ok=True)
    (state / "jobs/4242.json").unlink()

    # de ponta a ponta: um e2e roda na VPS; o segundo espera só a vaga do grupo e vai sozinho ao Mac
    holder = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--group", "e2e", "--", "sleep", "60"], cwd=repo, env=env,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        ok("o 1º e2e roda na VPS", until(lambda: (json.loads((state / f"jobs/{holder.pid}.json").read_text()) if (state / f"jobs/{holder.pid}.json").exists() else {}).get("status") == "running", 30))
        conf_set(macMoveRepos=[])  # primeiro fora da lista: espera e o ls diz o motivo
        w = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--", "bash", "-c", "scripts/e2e.sh"], cwd=repo, env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        ls = lambda: {j["pid"]: j for j in json.loads(subprocess.run([str(SCRIPT), "ls", "--json"], capture_output=True, text=True, env=env).stdout)["jobs"]}
        seen = until(lambda: "não vai ao Mac: repositório fora de macMoveRepos" in (ls().get(w.pid, {}).get("reason") or ""), 30)
        ok("ls mostra por que não vai ao Mac", seen, ls().get(w.pid))
        conf_set()
        rc = w.wait(90)
        pwd = (mark / "pwd").read_text().strip() if (mark / "pwd").exists() else ""
        ok("na lista: vai sozinho ao Mac, roda no espelho e devolve 0", rc == 0 and pwd.startswith(str(t / "mirrors")), (rc, pwd, w.stderr.read().decode()[-600:]))
        ok("o 1º e2e segue na VPS", holder.poll() is None)
    finally:
        if holder.poll() is None: holder.kill()

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-grupo-"))
    try: main(t)
    finally:
        subprocess.run(["pkill", "-f", f"{t}"], capture_output=True)
        subprocess.run(["rm", "-rf", str(t)])
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
