"""Comando que usa um .venv daqui roda no outro host com um ambiente criado lá a partir do lock; sem lock, ou se não instala,
fica. Sem rede: o `ssh` e o `uv` são falsos e o lado do Mac roda aqui. Uso: python3 mac-venv.py [caminho do vps-heavy]"""
import json, os, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED, CHILDREN = [], []

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:500]}", flush=True)

def tool(path, body):
    path.parent.mkdir(parents=True, exist_ok=True); path.write_text("#!/usr/bin/env bash\n" + body); path.chmod(0o755)

def main(t):
    home, state, inner, repo, wt = t / "home", t / "home/.cache/vps-heavy", t / "inner", t / "home/repo", t / "home/wt"
    bin_ = home / ".local/bin"
    for d in (bin_, state / "config", inner / "config", home / "roots"): d.mkdir(parents=True)
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (inner / k).write_text(str(v))
    tool(bin_ / "ssh", f"""[[ " $* " == *" mac-fake "* ]] || exit 255
exec env -i HOME={home} PATH=/usr/local/bin:/usr/bin:/bin SHELL=/bin/bash LANG=C.UTF-8 VPS_HEAVY_NATIVE=0 HEAVY_STATE_DIR={inner} bash -c "${{!#}}"
""")
    tool(bin_ / "orca", """[ "$2" = lease ] || exit 0
echo '{"id":"j1","status":"waiting"}'
exec sleep 60
""")
    tool(bin_ / "uv", f"""echo "$PWD: $*" >> {t}/uv.log
[ -e {t}/uv-falha ] && {{ echo "error: sem wheel para este sistema" >&2; exit 1; }}
if [ "$1" = venv ]; then d="${{@: -1}}"; mkdir -p "$d/bin"; printf '#!/bin/sh\\necho "test ambiente=do-outro-host"\\n' > "$d/bin/pytest"; chmod +x "$d/bin/pytest"; fi
exit 0
""")
    (home / ".bash_profile").write_text(f'export PATH="{bin_}:$PATH"\n')
    base = {"HOME": str(home), "PATH": f"{bin_}:/usr/local/bin:/usr/bin:/bin", "SHELL": "/bin/bash", "LANG": "C.UTF-8",
            "HEAVY_STATE_DIR": str(state), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_UNKNOWN_GAP_S": "0", "VPS_HEAVY_NATIVE": "1"}
    (state / "fake-base-env.json").write_text(json.dumps(base))
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    for d in ("agent", "solto"): (repo / d).mkdir()
    (repo / ".gitignore").write_text(".venv\n")
    (repo / "agent/requirements.lock").write_text("pytest==9.1.1\n")
    (repo / "agent/requirements-dev.txt").write_text("pytest\n")
    (repo / "solto/requirements.txt").write_text("pytest\n")
    for cmd in (["add", "-A"], ["commit", "-qm", "base"], ["remote", "add", "origin", "https://example.invalid/orca/venv.git"], ["worktree", "add", "-q", "-b", "w", str(wt)]):
        subprocess.run([*GIT, "-C", str(repo), *cmd], check=True)
    for d in (repo / "agent", wt / "agent", wt / "solto"):
        tool(d / ".venv/bin/pytest", 'echo "test ambiente=daqui"\n')
        (d / ".venv/pyvenv.cfg").write_text("home = /usr/bin\nversion_info = 3.12.1\n")
        os.symlink("/usr/bin/python3", d / ".venv/bin/python")
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"),
              "macLocks": [], "macProbeGapS": 1, "macPrepRetryS": 1, "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-sem-cliente"}}
    (state / "config/native.json").write_text(json.dumps(native))

    def run(cwd, *argv):
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", *argv], cwd=cwd, env=base, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        CHILDREN.append(p)
        return p
    def moved(cwd, *argv):
        p = run(cwd, *argv); out, err = p.communicate(timeout=60)
        assert (p.returncode, out.decode()) == (0, "test ambiente=do-outro-host\n"), (p.returncode, out, err.decode()[-700:])
    def stays(word, cwd, *argv):
        p, row, until = run(cwd, *argv), {}, time.monotonic() + 30
        while time.monotonic() < until and word not in (row.get("macWhy") or ""):
            try: row = json.loads((state / "jobs" / f"{p.pid}.json").read_text())
            except (OSError, ValueError): pass
            time.sleep(.2)
        p.terminate(); out, err = p.communicate(timeout=20)
        assert word in (row.get("macWhy") or "") and not out, (word, row.get("macWhy"), out, err.decode()[-400:])

    check("venv da pasta, por caminho relativo", lambda: moved(wt / "agent", ".venv/bin/pytest", "-q"))
    def recipe():
        log = (t / "uv.log").read_text()
        assert "venv" in log and "3.12" in log and "-r requirements-dev.txt" in log and "-c requirements.lock" in log, log
    check("o ambiente é criado do lock, com a mesma versão de Python", recipe)
    check("venv do clone principal citado por caminho absoluto numa variável", lambda: moved(wt, "bash", "-c", f"cd agent && P={repo}/agent/.venv/bin; $P/pytest # test"))
    def cached():
        before = len((t / "uv.log").read_text().splitlines())
        moved(wt / "agent", ".venv/bin/pytest", "-x")
        assert len((t / "uv.log").read_text().splitlines()) == before, (t / "uv.log").read_text()
    check("mesmo lock: não instala de novo", cached)
    def dotted():  # `..` que sai da worktree e entra em outra: relativo ou no meio do caminho
        moved(wt / "agent", "../../repo/agent/.venv/bin/pytest", "-q"); moved(wt, "bash", "-c", "cd agent && ../../repo/agent/.venv/bin/pytest -q # test")
        moved(wt, f"{wt}/../repo/agent/.venv/bin/pytest", "-q"); moved(wt, "bash", "-c", "$HOME/wt/../repo/agent/.venv/bin/pytest -q # test")
        stays("não troca", wt, "bash", "-c", "R=$HOME/wt; $R/../repo/agent/.venv/bin/pytest -q # test")
    check("venv do clone principal citado com `..`", dotted)

    check("sem lock versionado fica, com o motivo", lambda: stays("lock", wt / "solto", ".venv/bin/pytest", "-q"))
    def other_reqs():
        (repo / "agent/requirements-dev.txt").write_text("pytest\nrespx\n")
        try: stays("requirements", wt, "bash", "-c", f"cd agent && {repo}/agent/.venv/bin/pytest # test")
        finally: (repo / "agent/requirements-dev.txt").write_text("pytest\n")
    check("venv do clone principal com requirements diferentes fica", other_reqs)
    def committed(name, body):
        (wt / name).write_text(body)
        subprocess.run([*GIT, "-C", str(wt), "add", "-A"], check=True); subprocess.run([*GIT, "-C", str(wt), "commit", "-qm", name], check=True)
    def in_script():  # o espelho não troca caminho dentro de arquivo versionado, e $HOME de lá é outro
        committed("fixo.sh", f"{repo}/agent/.venv/bin/pytest -q # test\n")
        stays("caminho fixo", wt, "bash", "fixo.sh")
        moved(wt, "bash", "-c", "$HOME/repo/agent/.venv/bin/pytest -q # test")
    check("venv do clone principal que o outro host não alcança fica", in_script)
    def mentions():  # citar a pasta não é usar o ambiente; script que cria o próprio não precisa de lock
        committed("lista.sh", "echo test --exclude .venv; .venv/bin/pytest\n")
        moved(wt / "agent", "bash", "-c", "true ./.venv/x; .venv/bin/pytest # test")
        (wt / "solto/cria.sh").write_text("[ -x .venv/bin/pytest ] || uv venv -q .venv\n.venv/bin/pytest # test\n")
        subprocess.run([*GIT, "-C", str(wt), "add", "-A"], check=True); subprocess.run([*GIT, "-C", str(wt), "commit", "-qm", "cria"], check=True)
        moved(wt / "solto", "bash", "cria.sh")
    check("citar .venv sem usar, ou criar o próprio, não exige lock", mentions)
    def included():  # -r de outro arquivo conta: nos requirements comparados e na assinatura
        for base_dir in (repo, wt):
            (base_dir / "agent/base").mkdir(exist_ok=True)
        (repo / "agent/base/r.txt").write_text("respx==1\n"); (wt / "agent/base/r.txt").write_text("respx==2\n")
        for base_dir in (repo, wt): (base_dir / "agent/requirements-dev.txt").write_text("-r base/r.txt\npytest\n")
        subprocess.run([*GIT, "-C", str(wt), "add", "-A"], check=True); subprocess.run([*GIT, "-C", str(wt), "commit", "-qm", "base"], check=True)
        stays("requirements", wt, "bash", "-c", f"cd agent && {repo}/agent/.venv/bin/pytest # test")
    check("arquivo incluído por -r entra na conta dos requirements", included)
    def broken():
        (t / "uv-falha").write_text("")
        (wt / "agent/requirements.lock").write_text("pytest==9.1.1\nrespx==0.23.1\n")
        stays("ambiente Python", wt / "agent", ".venv/bin/pytest", "-q")
        (t / "uv-falha").unlink()
        stays("ambiente Python", wt / "agent", ".venv/bin/pytest", "-k", "x")  # já se sabe que não instala: nem tenta
        assert not (state / "mac-fail.json").exists() or json.loads((state / "mac-fail.json").read_text()) == {}, (state / "mac-fail.json").read_text()
    check("pacote que não instala lá: fica, sem travar o resto do repositório", broken)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="vh-mac-venv-") as directory:
        try: main(Path(directory))
        finally:
            for child in CHILDREN:
                if child.poll() is None: child.kill()
    sys.exit(1 if FAILED else 0)
