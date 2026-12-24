"""Pasta citada em `--root` vai junto ao outro host; o que o job grava na pasta levada daqui não se perde em
silêncio. Sem rede: o `ssh` falso roda o lado do Mac aqui. Uso: python3 mac-pasta.py [caminho do vps-heavy]"""
import json, os, subprocess, sys, tempfile, time
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED, CHILDREN = [], []

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:500]}", flush=True)

def tool(path, body):
    path.write_text("#!/usr/bin/env bash\n" + body); path.chmod(0o755)

def main(t):
    home, state, inner, repo = t / "home", t / "home/.cache/vps-heavy", t / "inner", t / "home/repo"
    bin_, out_dir = home / ".local/bin", home / "fora"
    for d in (bin_, state / "config", inner / "config", home / "roots", out_dir): d.mkdir(parents=True)
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (inner / k).write_text(str(v))
    tool(bin_ / "ssh", f"""[[ " $* " == *" mac-fake "* ]] || exit 255
exec env -i HOME={home} PATH=/usr/local/bin:/usr/bin:/bin SHELL=/bin/bash LANG=C.UTF-8 VPS_HEAVY_NATIVE=0 HEAVY_STATE_DIR={inner} bash -c "${{!#}}"
""")
    tool(bin_ / "orca", f"""[ "$2" = lease ] || exit 0
echo '{{"id":"j1","status":"waiting"}}'
for i in $(seq 300); do [ -e {t}/foi ] && {{ echo '{{"id":"j1","status":"running"}}'; break; }}; sleep .2; done  # a vaga daqui só sai depois de o job ter ido
exec sleep 60
""")
    base = {"HOME": str(home), "PATH": f"{bin_}:/usr/local/bin:/usr/bin:/bin", "SHELL": "/bin/bash", "LANG": "C.UTF-8",
            "HEAVY_STATE_DIR": str(state), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_UNKNOWN_GAP_S": "0", "VPS_HEAVY_NATIVE": "1"}
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    (repo / "libs").mkdir(); (repo / "libs/l.txt").write_text("da-worktree\n")
    (repo / "check.sh").write_text(f'''if [ "$HEAVY_STATE_DIR" = {inner} ]; then onde=mac; touch {t}/foi; else onde=vps; fi
case "$1" in
  --root) echo "test onde=$onde $(cat "$2/vitest.config.mjs" | grep -c {repo}) $(cat "$2/dado.txt") $(cat "$2/libs/l.txt" 2>/dev/null)"
          if [ -e "$2/grava" ]; then echo "resultado-$onde" > "$2/saida.txt"; fi ;;
esac
''')
    for cmd in (["add", "-A"], ["commit", "-qm", "base"], ["remote", "add", "origin", "https://example.invalid/orca/pasta.git"]):
        subprocess.run([*GIT, "-C", str(repo), *cmd], check=True)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"),
              "macCopyMaxKB": 64, "macLocks": [], "macProbeGapS": 1, "macPrepRetryS": 1, "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-sem-cliente"}}
    (state / "config/native.json").write_text(json.dumps(native))

    def folder(name, **files):
        d = out_dir / name; d.mkdir()
        (d / "vitest.config.mjs").write_text(f"export default {{ test: {{ dir: '{repo}' }} }};\n")
        (d / "dado.txt").write_text(f"{name}\n")
        for k, v in files.items(): (d / k).write_text(v)
        return d
    def run(*argv):
        (t / "foi").unlink(missing_ok=True)
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", "sh", "check.sh", *argv], cwd=repo, env=base, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        CHILDREN.append(p)
        return p
    def done(p):
        out, err = p.communicate(timeout=60)
        return p.returncode, out.decode(), err.decode()
    def stays(word, *argv):
        p, row, until = run(*argv), {}, time.monotonic() + 30
        while time.monotonic() < until and word not in (row.get("macWhy") or ""):
            try: row = json.loads((state / "jobs" / f"{p.pid}.json").read_text())
            except (OSError, ValueError): pass
            time.sleep(.2)
        p.terminate(); rc, out, err = done(p)
        assert word in (row.get("macWhy") or "") and not out, (word, row.get("macWhy"), out, err[-400:])

    def travels():
        d = folder("raiz"); os.symlink(repo / "libs", d / "libs")  # link para dentro da worktree vale o do espelho
        rc, out, err = done(run("--root", str(d)))
        assert (rc, out) == (0, "test onde=mac 0 raiz da-worktree\n"), (rc, out, err[-700:])
    check("pasta pequena de --root vai junto, com caminhos e links trocados", travels)
    check("pasta com segredo fica", lambda: stays("segredo", "--root", str(folder("seg", **{".env": "X=1\n"}))))
    check("pasta grande fica", lambda: stays("macCopyMaxKB", "--root", str(folder("grande", **{"g.bin": "x" * 100_000}))))
    check("pasta com config que cita outro caminho daqui fica", lambda: stays("cita", "--root", str(folder("cita", **{"vite.config.ts": f"const x = '{home}/outro';\n"}))))
    def nested():
        d = folder("fundo"); (d / "sub/.ssh").mkdir(parents=True); (d / "sub/.ssh/work_key").write_text("x\n")
        stays("credenciais", "--root", str(d))
        for name in ("service-account.json", "prod.env", "secrets.yaml"):
            stays("segredo", "--root", str(folder("n-" + name.split(".")[0], **{name: "x\n"})))
    check("credencial em subpasta ou com outro nome segura a pasta", nested)
    check("arquivo de teste que grava fora da pasta segura a pasta", lambda: stays("cita", "--root", str(folder("escreve", **{"a.test.ts": "writeFileSync('/tmp/resultado-vh.json', '')\n"}))))
    def odd_files():
        d = folder("raros", **{"run.sh": f"cat {home}/outro\n", "so-leitura.json": "{}\n"}); (d / "so-leitura.json").chmod(0o444); os.symlink(repo / "libs", d / "libs")
        rc, out, err = done(run("--root", str(d)))
        assert (rc, out) == (0, "test onde=mac 0 raros da-worktree\n"), (rc, out, err[-700:])
    check("arquivo só de leitura e script solto não impedem a ida", odd_files)
    def relative_link():
        d = folder("relativo"); os.symlink("../../repo/libs", d / "libs")
        stays("link relativo", "--root", str(d))
    check("link relativo para fora da pasta segura", relative_link)
    def writes_in_folder():
        d = folder("grava-pasta", grava="")
        rc, out, err = done(run("--root", str(d)))
        assert rc == 0 and "onde=vps" in out and (d / "saida.txt").read_text() == "resultado-vps\n", (rc, out, err[-700:])
        stays("grava", "--root", str(d))  # da próxima vez nem vai
    check("job que grava na pasta levada roda aqui de novo, e o arquivo aparece", writes_in_folder)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="vh-mac-pasta-") as directory:
        try: main(Path(directory))
        finally:
            for child in CHILDREN:
                if child.poll() is None: child.kill()
    sys.exit(1 if FAILED else 0)
