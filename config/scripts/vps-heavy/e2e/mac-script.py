"""Script de fora da worktree vai ao outro host só quando roda igual lá: segredo escrito no texto não sai, os caminhos de
dentro dele são trocados, e quem fica diz ao dono como mudar. Sem rede: o `ssh` e o `uv` são falsos e o lado do Mac roda aqui.
Uso: python3 mac-script.py [caminho do vps-heavy]"""
import json, os, runpy, subprocess, sys, tempfile
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
KEY = "-".join(("sk", "ant", "api03", "Zk3" * 12))  # montada aqui: não é chave de ninguém
FAILED, CHILDREN = [], []

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:700]}", flush=True)

def tool(path, body):
    path.parent.mkdir(parents=True, exist_ok=True); path.write_text("#!/usr/bin/env bash\n" + body); path.chmod(0o755)

def main(t):
    home, state, inner, repo, out_dir = t / "home", t / "home/.cache/vps-heavy", t / "inner", t / "home/repo", t / "home/fora"
    bin_, log = home / ".local/bin", t / "ssh.log"
    for d in (bin_, state / "config", inner / "config", home / "roots", out_dir): d.mkdir(parents=True)
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (inner / k).write_text(str(v))
    tool(bin_ / "ssh", f"""[[ " $* " == *" mac-fake "* ]] || exit 255
echo "$*" >> {log}
exec env -i HOME={home} PATH=/usr/local/bin:/usr/bin:/bin SHELL=/bin/bash LANG=C.UTF-8 VPS_HEAVY_NATIVE=0 HEAVY_STATE_DIR={inner} bash -c "${{!#}}" < <(exec tee -a {log} 2>/dev/null)
""")
    tool(bin_ / "orca", """[ "$2" = lease ] || exit 0
echo '{"id":"j1","status":"waiting"}'
exec sleep 60
""")
    env = {"HOME": str(home), "PATH": f"{bin_}:/usr/local/bin:/usr/bin:/bin", "SHELL": "/bin/bash", "LANG": "C.UTF-8",
           "HEAVY_STATE_DIR": str(state), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_UNKNOWN_GAP_S": "0", "VPS_HEAVY_NATIVE": "1"}
    (state / "fake-base-env.json").write_text(json.dumps(env))
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    (repo / "check.sh").write_text(f'[ "$HEAVY_STATE_DIR" = {inner} ] && echo "test mac $*" || echo "test vps $*"\n')
    (repo / "agent").mkdir(); (repo / "agent/a.txt").write_text("da-worktree\n")
    (repo / ".gitignore").write_text(".venv\n.env\n")
    for cmd in (["add", "-A"], ["commit", "-qm", "base"], ["remote", "add", "origin", "https://example.invalid/orca/roteiro.git"]):
        subprocess.run([*GIT, "-C", str(repo), *cmd], check=True)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"), "macMoveRepos": ["orca/roteiro"],
              "macLocks": [], "macProbeGapS": 1, "macPrepRetryS": 1, "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-sem-cliente"}}
    (state / "config/native.json").write_text(json.dumps(native))
    os.environ.clear(); os.environ.update(env); os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))
    g = s["mac_elig"].__globals__

    def why(*argv, extra={}):  # None: vai; senão o motivo de ficar
        g["SENT"].clear(); os.environ.update(extra)
        try: data, reason = s["mac_elig"](s["native_conf"](), list(argv), {"cwd": str(repo), "argv": list(argv), "command": " ".join(argv)})
        finally: [os.environ.pop(k) for k in extra]
        assert bool(data) != bool(reason), (data, reason)
        return reason
    def script(name, body):
        p = out_dir / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text(body)
        return str(p)
    def run(*argv, **extra):
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", *argv], cwd=repo, env={**env, **extra}, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True)
        CHILDREN.append(p)
        out, err = p.communicate(timeout=60)
        return p.returncode, out, err

    # ---- segredo escrito no texto
    def held(text, *argv):
        reason = why(*argv)
        assert reason and "parece chave" in reason and KEY not in reason and "Zk3" not in reason, (text, reason)
    def in_command():
        for c in (f"API_KEY={KEY} sh check.sh", f"curl -H 'Authorization: Bearer {'a1B2' * 8}' x; sh check.sh", f"sh check.sh postgres://dono:{'s3nh4' * 2}@db.example.com/x",
                  f"DB_PASSWORD={'Xy12' * 3} sh check.sh", f"sh check.sh --token {'q9W8' * 6}"): held(c, "bash", "-c", c)
    check("chave no texto do comando: fica, sem repetir o valor", in_command)
    def in_script():
        held("cópia", "bash", script("chave.sh", f"export API_KEY='{KEY}'\nsh check.sh\n"))
        (repo / "novo.sh").write_text(f"export API_KEY={KEY}\nsh check.sh\n")
        try: held("script novo da worktree", "bash", "novo.sh")
        finally: (repo / "novo.sh").unlink()
        d = out_dir / "raiz"; d.mkdir(); (d / "dados.json").write_text(json.dumps({"apiKey": KEY}))
        held("pasta de --root", "npx", "vitest", "run", "--root", str(d))
    check("chave dentro do script ou da pasta que iria junto: fica", in_script)
    def fakes():
        for c in ("GEMINI_API_KEY=fake ANTHROPIC_API_KEY=fake sh check.sh", "DB_PASSWORD=postgres sh check.sh", "TOKEN=$OUTRO sh check.sh", "sh check.sh src/password-reset-token.test.ts",
                  "CACHE_KEY=node-modules sh check.sh", "TOKEN_FILE=agent/arquivo-de-token-numero-1234 sh check.sh", "API_KEY=fake-key-de-teste-0001 sh check.sh"):
            assert why("bash", "-c", c) is None, (c, why("bash", "-c", c))
    check("valor de mentira, variável e nome de arquivo não seguram", fakes)
    def never_sent():
        rc, out, err = run("bash", "-c", "sh check.sh um")
        assert (rc, out) == (0, "test mac um\n") and "check.sh um" in log.read_text(errors="ignore"), (rc, out, err[-500:])  # o registro vê o que sai
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", "bash", "-c", f"API_KEY={KEY} sh check.sh"], cwd=repo, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        CHILDREN.append(p)
        try: p.wait(8)
        except subprocess.TimeoutExpired: p.terminate(); p.wait(20)
        assert KEY not in log.read_text(errors="ignore"), "a chave chegou ao ssh"
    check("a chave não chega ao ssh", never_sent)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="vh-mac-script-") as directory:
        try: main(Path(directory))
        finally:
            for child in CHILDREN:
                if child.poll() is None: child.kill()
    sys.exit(1 if FAILED else 0)
