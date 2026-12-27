"""O que o job grava num arquivo levado daqui ao outro host não se perde em silêncio. Sem rede: o `ssh` falso roda o lado do Mac aqui. Uso: python3 mac-grava.py [caminho do vps-heavy]"""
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
    (repo / "check.sh").write_text(f'''if [ "$HEAVY_STATE_DIR" = {inner} ]; then onde=mac; touch {t}/foi; else onde=vps; fi
case "$1" in
  --le) echo "test onde=$onde $(cat "$2")" ;;
  --velho) echo "test onde=$onde"; echo "resultado-$onde" > novo.tmp; touch -t 202001010000 novo.tmp; cp -p novo.tmp "$2"; rm novo.tmp ;;
  --lado) echo "test onde=$onde"; echo "resultado-$onde" > "$2-lado.txt" ;;
  *) echo "test onde=$onde"; echo "resultado-$onde" > "$1" ;;
esac
''')
    for cmd in (["add", "-A"], ["commit", "-qm", "base"], ["remote", "add", "origin", "https://example.invalid/orca/pasta.git"]):
        subprocess.run([*GIT, "-C", str(repo), *cmd], check=True)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"),
              "macCopyMaxKB": 64, "macLocks": [], "macProbeGapS": 1, "macPrepRetryS": 1, "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-sem-cliente"}}
    (state / "config/native.json").write_text(json.dumps(native))

    def run(*argv):
        (t / "foi").unlink(missing_ok=True)
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", "sh", "check.sh", *argv], cwd=repo, env=base, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        CHILDREN.append(p)
        return p
    def done(p):
        out, err = p.communicate(timeout=60)
        return p.returncode, out.decode(), err.decode()
    def writes_in_file():
        f = out_dir / "saida-posicional.txt"; f.write_text("velho\n")
        rc, out, err = done(run(str(f)))
        assert rc == 0 and f.read_text() == "resultado-mac\n" and "rodando de novo" not in err, (rc, out, f.read_text(), err[-700:])
        f = out_dir / "ainda-nao-existe.txt"; rc, out, err = done(run(str(f))); assert rc == 0 and f.read_text() == "resultado-mac\n", (rc, out, err[-700:])
    check("o arquivo citado no comando volta com o resultado do Mac", writes_in_file)
    def again():  # gravou num lugar que ninguém citou: o verde vale, a cópia fica, e da próxima vez nem vai
        rc, out, err = done(run("--lado", str(out_dir / "base"))); assert rc == 0 and "onde=mac" in out and "base-lado.txt" in err and not (out_dir / "base-lado.txt").exists(), (rc, out, err[-700:])
        p, row, until = run("--lado", str(out_dir / "base")), {}, time.monotonic() + 30
        while time.monotonic() < until and "gravou" not in (row.get("macWhy") or ""):
            try: row = json.loads((state / "jobs" / f"{p.pid}.json").read_text())
            except (OSError, ValueError): pass
            time.sleep(.2)
        p.terminate(); done(p)
        assert "gravou" in (row.get("macWhy") or ""), row.get("macWhy")
    check("arquivo que não pode voltar: o verde vale, e o comando não volta a ir", again)
    def by_link():  # citado, mas por um link: não volta, o verde vale, e da próxima vez roda aqui
        os.symlink(out_dir, home / "atalho"); f = home / "atalho/z.txt"; rc, out, err = done(run(str(f))); assert rc == 0 and "onde=mac" in out and "z.txt" in err and not f.exists(), (rc, out, err[-700:])
        bad = json.loads((state / "mac-bad.json").read_text()); assert any("z.txt" in json.dumps(v, ensure_ascii=False) for v in bad.values()), bad
    check("arquivo citado por um link: não volta, e o comando roda aqui da próxima vez", by_link)
    def old_date():  # o job grava com data antiga (cp -p)
        f = out_dir / "data-antiga.txt"; f.write_text("velho\n")
        rc, out, err = done(run("--velho", str(f)))
        assert rc == 0 and f.read_text() == "resultado-mac\n", (rc, out, f.read_text(), err[-700:])
    check("gravação com data antiga também é vista", old_date)
    def reads():
        f = out_dir / "entrada.txt"; f.write_text("dado\n")
        rc, out, err = done(run("--le", str(f)))
        assert (rc, out) == (0, "test onde=mac dado\n") and f.read_text() == "dado\n", (rc, out, err[-700:])
    check("job que só lê o arquivo levado fica verde no outro host", reads)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="vh-mac-grava-") as directory:
        try: main(Path(directory))
        finally:
            for child in CHILDREN:
                if child.poll() is None: child.kill()
    sys.exit(1 if FAILED else 0)
