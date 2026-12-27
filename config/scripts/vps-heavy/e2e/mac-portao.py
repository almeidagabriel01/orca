"""Portão final movido ao Mac pelo dono (18/12/2026), sem rede: o `ssh` falso roda o lado do Mac aqui, numa sessão própria,
repassando entrada e saída (cair o ssh = EOF e pipe quebrado lá, como no ssh de verdade).
Uso: python3 mac-portao.py [caminho do vps-heavy]"""
import json, os, runpy, shutil, signal, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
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
import os, signal, subprocess, sys, threading
if "mac-fake" not in sys.argv: sys.exit(255)
last = sys.argv[-1]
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
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_, mark = home / ".local/bin", t / "mark"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac, mark): d.mkdir(parents=True, exist_ok=True)
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    (bin_ / "ssh").write_text(FAKE_SSH); (bin_ / "ssh").chmod(0o755)
    (bin_ / "orca").write_text("#!/usr/bin/env bash\n[ \"$2\" = lease ] || exit 0\necho '{\"id\":\"j1\",\"status\":\"waiting\"}'\nexec sleep 120\n")
    (bin_ / "orca").chmod(0o755)
    (bin_ / "npm").write_text('#!/usr/bin/env bash\necho "npm $*"\n[ "$2" = resumo ] && git rev-parse HEAD > "$MARK/sha"\nexit 0\n')
    (bin_ / "npm").chmod(0o755)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac),
           "MARK": str(mark), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_UNKNOWN_GAP_S": "0", "VPS_HEAVY_NATIVE": "1"}
    os.environ.update(env)
    repo = home / "orca/workspaces/app/site-entrega"
    (repo / "web").mkdir(parents=True); (repo / "scripts").mkdir()
    (repo / "web/.dev.vars.example").write_text("X=1\n"); (repo / ".gitignore").write_text("web/.dev.vars\n")
    (repo / "scripts/supabase-local.sh").write_text('#!/usr/bin/env bash\ntouch "$MARK/started"; echo $$ > "$MARK/pid"\nsleep ${GATE_S:-0}\necho fim; echo fim >&2\ntouch "$MARK/done"\n')
    (repo / "scripts/supabase-local.sh").chmod(0o755)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", "git@example.invalid:time/site.git"], check=True)
    subprocess.run(["git", "clone", "-q", str(repo), str(home / "roots/site")], check=True)  # clone de trabalho do "Mac": fica no commit base
    subprocess.run(["git", "-C", home / "roots/site", "remote", "set-url", "origin", "https://example.invalid/time/site.git"], check=True)
    (repo / "web/novo.txt").write_text("sem push\n")
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "local, sem push"], check=True)
    head = subprocess.run(["git", "-C", repo, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macRoots": [str(home / "roots")],
              "macMirrorRoot": str(t / "mirrors"), "macLocks": [str(t / "sem-trava")], "macDockerWaitS": 5, "macMoveRepos": ["time/site"],
              "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000}}
    (state / "config/native.json").write_text(json.dumps(native))
    gate = (f"set -euo pipefail\ncd {repo}\ntrap \"rm -f {repo}/web/.dev.vars\" EXIT\ncp web/.dev.vars.example web/.dev.vars\ncd web\n"
            "CLOUDFLARE_ENV=staging npm run build -- --mode staging\nnpm run resumo\n../scripts/supabase-local.sh run -- npx playwright test --reporter=line\n")
    argv = ["bash", "-lc", gate]
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))
    conf = s["native_conf"]()
    job = {"cwd": str(repo), "argv": argv, "command": " ".join(argv), "sha": head, "est": {"samples": 3, "durationS": 20}}

    why = []; src = s["mac_source"](conf, argv, job, why, explicit=True)
    ok("move-host do dono: portão do repo liberado passa (why vazio)", src and why == [], why)
    why = []; s["mac_source"](conf, argv, {**job, "est": {}}, why)
    ok("envio automático do mesmo portão também passa", why == [], why)
    solta = ["bash", "-c", "npm test && npm run deploy"]; d = {**job, "argv": solta, "command": " ".join(solta), "est": {}}
    for repos, want in ((conf["macMoveRepos"], True), ([], False)): why = []; ok(f"publicação: só o dono, em repo liberado, manda sair ({want})", bool(s["mac_source"]({**conf, "macMoveRepos": repos}, solta, d, why, explicit=True)) == want, why)

    # espelho no commit gravado do job, mesmo com o HEAD daqui à frente e a árvore suja
    old = subprocess.run(["git", "-C", repo, "rev-parse", "HEAD~0"], capture_output=True, text=True).stdout.strip()
    (repo / "web/depois.txt").write_text("depois\n"); subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True)
    subprocess.run([*GIT, "-C", repo, "commit", "-qm", "depois do pedido"], check=True); (repo / "web/sujo.txt").write_text("sujo\n")
    m = s["mac_mirror"](conf, s["mac_source"](conf, argv, {**job, "sha": old}, [], explicit=True))
    mdir = m and m["target"]["cwd"]
    mh = mdir and subprocess.run(["git", "-C", mdir, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    ok("espelho no sha gravado (commit sem push), sem o commit e a sujeira de depois",
       mh == old and (Path(mdir) / "web/novo.txt").exists() and not (Path(mdir) / "web/depois.txt").exists() and not (Path(mdir) / "web/sujo.txt").exists(), mh)
    ok("argv do espelho: cd e trap apontam para o espelho", m and repo.as_posix() not in m["target"]["argv"][2] and f"cd {mdir}\n" in m["target"]["argv"][2], m and m["target"].get("argv"))
    ok("nenhuma ref temporária ficou no repo", not subprocess.run(["git", "-C", repo, "for-each-ref", "refs/vh-heavy"], capture_output=True, text=True).stdout)
    os.close(m["lock"])
    subprocess.run(["git", "-C", repo, "reset", "-q", "--hard", old], check=True); (repo / "web/sujo.txt").unlink()

    def moved(gate_s):
        for f in mark.iterdir(): f.unlink()
        out, err = open(t / "out", "wb"), open(t / "err", "wb")
        w = subprocess.Popen([str(SCRIPT), "--no-dedupe", *argv], cwd=repo, stdout=out, stderr=err, env={**env, "GATE_S": str(gate_s)}, start_new_session=True)
        until(lambda: (state / f"jobs/{w.pid}.json").exists(), 15); time.sleep(1)
        r = subprocess.run([str(SCRIPT), "move-host", str(w.pid), "mac"], capture_output=True, text=True, timeout=120)
        return w, r
    w, r = moved(0)
    rc = w.wait(60)
    sha = (mark / "sha").read_text().strip() if (mark / "sha").exists() else ""
    ok("move-host leva o portão ao Mac e devolve código 0", "movido" in r.stdout and rc == 0, (r.stdout, r.stderr, (t / "err").read_text()))
    ok("no Mac o portão rodou no commit do job (sem push)", sha == old, sha)

    for how in ("SIGHUP no grupo (terminal/Orca fechou)", "SIGTERM no wrapper", "SIGKILL no wrapper"):
        w, r = moved(6)
        rcs = lambda: [json.loads(f.read_text()) for f in (mac / "out").glob("*.rc")] if (mac / "out").exists() else []
        before = sum(x.get("rc") == 0 for x in rcs())
        until(lambda: (mark / "started").exists(), 30)
        if how.startswith("SIGHUP"): os.killpg(w.pid, signal.SIGHUP)
        else: os.kill(w.pid, signal.SIGTERM if "TERM" in how else signal.SIGKILL)
        w.wait(30)
        if "KILL" in how:
            until(lambda: (mark / "pid").exists(), 10)
            live = os.path.realpath(os.readlink(f"/proc/{int((mark / 'pid').read_text())}/cwd") + "/..")  # espelho do job que segue rodando
            m2 = s["mac_mirror"](conf, src)
            ok("wrapper caído: novo preparo não mexe no espelho do job vivo", m2 is None or not os.path.realpath(m2["target"]["cwd"]).startswith(live), (live, m2))
            if m2: os.close(m2["lock"])
        ok(f"{how}: o job do Mac sobrevive e termina", (mark / "started").exists() and until(lambda: (mark / "done").exists(), 20), (t / "err").read_text())
        ok(f"{how}: resultado fica gravado no Mac", until(lambda: sum(x.get("rc") == 0 for x in rcs()) > before, 15), rcs())  # o .rc vem logo depois do fim do comando
        for f in (mac / "out").glob("*.rc"): f.unlink()

    w, r = moved(30)
    until(lambda: (mark / "started").exists(), 30)
    st = subprocess.run([str(SCRIPT), "stop", str(w.pid)], capture_output=True, text=True, timeout=60)
    rc = w.wait(30)
    pid = int((mark / "pid").read_text())
    gone = until(lambda: subprocess.run(["kill", "-0", str(pid)], capture_output=True).returncode != 0, 15)
    ok("stop do dono para o job do Mac", "parado" in st.stdout and gone and not (mark / "done").exists() and rc == 143, (st.stdout, st.stderr, rc))

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-portao-"))
    try: main(t)
    finally:
        subprocess.run(["pkill", "-f", f"{t}"], capture_output=True)
        shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
