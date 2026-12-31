"""Script de fora da worktree vai ao outro host só quando roda igual lá: segredo escrito no texto não sai, os caminhos de
dentro dele são trocados, e quem fica diz ao dono como mudar. Sem rede: o `ssh` e o `uv` são falsos e o lado do Mac roda aqui.
Uso: python3 mac-script.py [caminho do vps-heavy]"""
import json, os, re, runpy, shutil, socket, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
KEY = "-".join(("sk", "ant", "api03", "Zk3" * 12))  # montada aqui: não é chave de ninguém
FAILED, CHILDREN = [], []

def check(name, fn):
    if len(sys.argv) > 2 and not re.search(sys.argv[2], name): return
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[-1500:]}", flush=True)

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
exec env -i HOME={home} PATH=/usr/local/bin:/usr/bin:/bin SHELL=/bin/bash LANG=C.UTF-8 VPS_HEAVY_NATIVE=0 ESTADO={state} HEAVY_STATE_DIR={inner} bash -c "${{!#}}" < <(exec tee -a {log} 2>/dev/null)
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
    (repo / ".git/info/exclude").write_text(".solto\nsaida*\n")  # ignorado só nesta máquina
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"), "macMoveRepos": ["orca/roteiro"], "macCopyMaxKB": 1024,
              "macLocks": [], "macProbeGapS": 1, "macPrepRetryS": 1, "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-sem-cliente"}}
    (state / "config/native.json").write_text(json.dumps(native))
    os.environ.clear(); os.environ.update(env); os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))
    g = s["mac_elig"].__globals__

    def why(*argv, extra={}):  # None: vai; senão o motivo de ficar
        g["SENT"].clear(); os.environ.update(extra)
        try: data, reason = s["mac_elig"](s["native_conf"](), list(argv), {"cwd": str(repo), "argv": list(argv), "command": " ".join(argv)})
        finally: [os.environ.pop(k) for k in extra]; os.environ.update(env)
        assert bool(data) != bool(reason), (data, reason)
        return reason
    def script(name, body):
        p = out_dir / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text(body)
        return str(p)
    def run(*argv, **extra):
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", *argv], cwd=repo, env={**env, **extra}, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True)
        CHILDREN.append(p)
        try: out, err = p.communicate(timeout=60)
        except subprocess.TimeoutExpired: p.terminate(); out, err = p.communicate(timeout=20); raise AssertionError(("sem fim em 60 s", out, err[-900:]))
        return p.returncode, out, err

    # ---- segredo escrito no texto
    def goes(*argv, **kw): assert why(*argv, **kw) is None, (argv, why(*argv, **kw))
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
    # ---- o mesmo conteúdo já está no remoto do repositório: não é segredo novo
    def published():
        git = lambda *a: subprocess.run([*GIT, "-C", str(repo), *a], check=True, capture_output=True, text=True).stdout.strip()
        base, other, cmd = git("rev-parse", "HEAD"), t / "publicado.git", ("sh", "check.sh"); text = f"export API_KEY='{KEY}'\n"; late = f"API_KEY='{KEY[:-3]}Qw7'\n"
        def commit(files, parent=base):  # um commit fora da branch do job
            git("read-tree", parent)
            for name, body in files.items():
                blob = subprocess.run([*GIT, "-C", str(repo), "hash-object", "-w", "--stdin"], input=body, check=True, capture_output=True, text=True).stdout.strip(); git("update-index", "--add", "--cacheinfo", f"100644,{blob},{name}")
            sha = git("commit-tree", git("write-tree"), "-p", parent, "-m", "x"); git("read-tree", "HEAD"); return sha
        def copy(name, body):
            p = repo / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text(body); [s[f].cache_clear() for f in ("is_published", "remote_tips") if f in s]; return p
        big = text + "x = 1\n" * 200_000
        old = commit({"src/teste.sh": text, "src/grande.txt": big, "src/dados.json": json.dumps({"apiKey": KEY}), ".dev.vars": text + "A=1\n", "a.env": text + "B=1\n"}); tip = commit({"src/teste.sh": "echo\n"}, commit({"src/teste.sh": text + "\n"}, old))
        mine = commit({"src/so-daqui.sh": text + "# local\n"})
        try:
            git("update-ref", "refs/heads/local", mine); subprocess.run(["git", "init", "-q", "--bare", str(other)], check=True); git("push", "-q", str(other), f"{tip}:refs/heads/main")
            f = copy("copia/a.sh", text); held("só no banco de objetos", *cmd)
            git("fetch", "-q", str(other), "+main:refs/remotes/origin/main")
            f = copy("copia/a.sh", text); goes(*cmd); goes("bash", script("publicado.sh", text)); d = out_dir / "pasta-publicada"; d.mkdir(); (d / "dados.json").write_text(json.dumps({"apiKey": KEY})); goes("npx", "vitest", "run", "--root", str(d))
            f = copy("copia/a.sh", text.replace("Zk3'", "Zk4'")); held("uma letra diferente", *cmd)
            f = copy("copia/a.sh", text + "# local\n"); held("só em commit local", *cmd); f.unlink()
            git("update-ref", "HEAD", mine); f = copy("copia/a.sh", text + "# local\n"); held("só no commit local desta branch", *cmd); f = copy("copia/a.sh", text); goes(*cmd); git("update-ref", "HEAD", base); f.unlink()
            f = copy("copia/grande.txt", big); goes(*cmd); f = copy("copia/grande.txt", big + late); held("fim diferente num arquivo grande", *cmd); f.unlink()
            f = copy("check.sh", text); goes(*cmd); git("checkout", "-q", "--", "check.sh")
            for name, body in ((".dev.vars", text + "A=1\n"), ("copia/.dev.vars", text + "A=1\n"), ("copia/a.env", text + "B=1\n")): f = copy(name, body); held(name, *cmd); f.unlink()
            f = copy("copia/a.sh", text + "# local\n"); git("remote", "add", "vizinho", str(other)); git("update-ref", "refs/remotes/vizinho/x", mine); held("remoto que é uma pasta daqui", *cmd)
            git("remote", "set-url", "vizinho", "git@example.invalid:orca/vizinho.git"); copy("copia/a.sh", text + "# local\n"); goes(*cmd)
            git("remote", "set-url", "--push", "vizinho", str(other)); copy("copia/a.sh", text + "# local\n"); held("push para uma pasta daqui", *cmd); git("remote", "remove", "vizinho")
            git("config", "remote.origin/x.url", str(other)); git("update-ref", "refs/remotes/origin/x/y", mine); copy("copia/a.sh", text + "# local\n"); held("remoto daqui com o nome dentro do outro", *cmd); git("config", "--remove-section", "remote.origin/x"); git("update-ref", "-d", "refs/remotes/origin/x/y")
            copy("copia/a.sh", text); real = shutil.which("git"); tool(t / "ruim/git", f"case \" $* \" in *\" $RUIM \"*) exit 128;; esac\nexec {real} \"$@\"\n")
            for bad in ("hash-object", "cat-file -e", "remote -v", "for-each-ref", "rev-list --first-parent", "ls-tree", "log"):
                copy("copia/a.sh", text); os.environ.update(PATH=f"{t}/ruim:{env['PATH']}", RUIM=bad); held(f"git {bad} com erro", *cmd)
        finally:
            os.environ.update(env); os.environ.pop("RUIM", None); shutil.rmtree(repo / "copia", ignore_errors=True); (repo / ".dev.vars").unlink(missing_ok=True); git("checkout", "-q", "--", "check.sh")
            subprocess.run(["git", "-C", str(repo), "remote", "remove", "vizinho"], capture_output=True); git("update-ref", "HEAD", base)
            for r in ("refs/remotes/origin/main", "refs/heads/local"): git("update-ref", "-d", r)
    check("texto com cara de chave já publicado no remoto vai; outro conteúdo, só local, nome de segredo e erro do git ficam", published)
    def fakes():
        for c in ("GEMINI_API_KEY=fake ANTHROPIC_API_KEY=fake sh check.sh", "DB_PASSWORD=postgres sh check.sh", "TOKEN=$OUTRO sh check.sh", "sh check.sh src/password-reset-token.test.ts",
                  "CACHE_KEY=node-modules sh check.sh", "TOKEN_FILE=agent/arquivo-de-token-numero-1234 sh check.sh", "API_KEY=fake-key-de-teste-0001 sh check.sh"):
            assert why("bash", "-c", c) is None, (c, why("bash", "-c", c))
        for v, real in (
            ("WorkosCursorSessionToken=user_1%3A%3Acursor-secret", False),
            ("WorkosCursorSessionToken=user%3A%3Acursor-secret", False),
            ("apiKey: 'sample-key-idle-1'", False),
            ("TOKEN: 'npm_token_1'", False),
            ("WorkosCursorSessionToken=user_1%3A%3Ak9X2mP4qR7vL", True),
            ("WorkosCursorSessionToken=user_01J8XYZ1234567890%3A%3Acursor-secret", True),
            ("DB_PASSWORD=my-secret-2024", True),
            ("TOKEN=secret-12-34-56-78", True),
            ("TOKEN=secret123", True),
            ("API_KEY=Zk3Zk3%2FZk3Zk3Zk3", True),
        ):
            assert s["key_in"](v) == real, (v, real)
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

    # ---- quem vai: tudo, menos a lista fechada
    def stays(word, *argv, **kw): r = why(*argv, **kw); assert r and re.search(word, r), (argv, word, r)
    sh = lambda c: ("bash", "-c", c)
    def anything():
        for c in ("npm ci && npm test", "npx playwright test e2e/x.spec.ts", "npm run build -- --mode staging && npx vitest run", "scripts/supabase-local.sh run -- bash -c 'cd agent && pytest -q'", "docker run --rm postgres:16 true",
                  "node ferramenta.js", "env -u CI sh check.sh", "sort -u agent/a.txt", "npx eslint e2e && npx tsc", "grep emulator check.sh", f"sh check.sh > {repo}/saida.log", "sh check.sh > /dev/null 2>&1", "git diff --stat; sh check.sh"): goes(*sh(c))
    check("e2e, build, banco próprio, navegador e programa qualquer podem ir", anything)
    def closed_list():
        for word, c in (("publica", "npm test && npm run deploy"), ("publica", "git push origin main"), ("publica", "npx wrangler versions upload"), ("publica", "eas build -p ios"), ("publica", "gh pr merge 12"), ("publica", "psql -h db.example.com -c 'select 1'"),
                        ("publica", "ssh outro-host true"), ("publica", "psql postgresql://db.example.com/x -f a.sql"), ("fica nesta máquina", "npm ci"), ("fica nesta máquina", "cd agent && uv sync"), ("fica nesta máquina", "scripts/supabase-local.sh up && npm test"),
                        ("fica nesta máquina", "docker compose up -d && npx vitest run"), ("muda o git", "npm test && git commit -am x"), ("muda o código", "npx eslint --fix src"), ("muda o código", "npx vitest run -u"), ("Mac não tem", "systemctl --user status x"),
                        ("contêiner daqui", "docker exec banco psql -c 'select 1'"), ("grava em", f"sh check.sh > {home}/outra/x.log"), ("segredo", "grep X .env"), ("segredo", f"cat {home}/.ssh/id_rsa")):
            (repo / ".env").write_text("X=1\n"); (home / ".ssh").mkdir(exist_ok=True); (home / "outra").mkdir(exist_ok=True); stays(word, *sh(c))
        (repo / ".env").unlink()
    check("publicação, produto, código, serviço, segredo e saída sem volta ficam", closed_list)
    def only_installs():  # o que ele faz de útil fica no outro host: o verde não valeria aqui
        ci = f"R={repo}\ncd $R && npm ci --prefer-offline --no-audit\ncd $R/agent && npm ci\n"; (repo / "scripts").mkdir(exist_ok=True); (repo / "scripts/monta.sh").write_text("set -e\nnpm ci\n(cd agent && uv sync)\n"); (repo / "scripts/testa.sh").write_text("npx vitest run\n")
        (repo / "package.json").write_text(json.dumps({"scripts": {"prepara": "npm ci && npx prisma generate", "test": "vitest run", "tudo": "npm ci && npm run test"}}))
        for c in ("npm ci --no-audit && ls -d agent/node_modules || (cd agent && npm ci --no-audit)", "npm ci; echo \"pronto; npm test\"", "npm ci && test -d node_modules/vitest && ls node_modules/.bin/jest", "for d in . agent; do (cd $d && npm ci); done", "npm --prefix agent ci && du -sh agent", "npm i -D vitest",
                  "npx prisma generate", "npm run prepara", "bash scripts/monta.sh", "npm ci && chmod +x scripts/testa.sh", "docker build -t x . && docker images", "cargo build && ls target", "git fetch origin && git log -1", "npm ci && node -v", "scripts/supabase-local.sh run -- npm ci", "npm ci && ./nao-lido", "npx playwright install", "npm ci && git commit -m 'fix vitest'", "git fetch origin; docker run -d --name x img", "docker run --rm -d img"): stays("fica nesta máquina", *sh(c))
        for n, body in (("inst.sh", ci), ("inst-e-ve.sh", ci + "ls -d node_modules && echo 'npm test'\ncat <<X\nnpx vitest run\nX\n"), ("sobe.sh", "docker compose up -d\nsleep 3\n"), ("git.sh", "git stash\ngit checkout main\n"), ("dentro.sh", f"bash {out_dir}/inst.sh\n")): stays("fica nesta máquina", "bash", script(n, body))
        for c in ("npm ci && npm test", "npm ci && npx tsc --noEmit", "npm ci && npm run lint", "[ -d node_modules ] || npm ci; npx vitest run", "npm ci && bash scripts/testa.sh", "npm run tudo", "uv sync && uv run pytest -q", "npm ci && node ferramenta.js", "npm ci && npm run build", "cargo build && cargo test", "ls agent", "node ferramenta.js", "pnpm install && pnpm --filter web test", "npm ci && npm --prefix web test", "npm ci && yarn workspace web test", "npm ci && npm t", "npx jest -t 'can npm install'", "npm ci && make test"): goes(*sh(c))
        goes("bash", script("inst-testa.sh", ci + "run() { \"$@\"; }\nrun npx vitest run\n")); goes("bash", script("sobe-testa.sh", "docker compose up -d\nnpx vitest run\n")); goes("bash", script("cont.sh", "git fetch origin\ndocker run --rm img npm test\n"))
        for f in ("scripts/monta.sh", "scripts/testa.sh", "package.json"): (repo / f).unlink()
        t0 = time.time(); s["only_here"]("pnpm " + "--filter=x " * 40 + "zz", [], str(repo)); assert time.time() - t0 < 1
    check("só instala, liga serviço ou mexe no git, no comando ou num script: fica; se também testa: vai", only_installs)
    def old_results():  # saída de teste velha, fora do .gitignore: não viaja nem pesa na previsão, salvo se o comando a cita
        d = repo / "test-results-velho"; d.mkdir(); (d / "trace.zip").write_bytes(os.urandom(3_000_000)); (repo / "dado-novo.bin").write_bytes(os.urandom(1_000_000))
        src = lambda *c: s["mac_source"](s["native_conf"](), list(c), {"cwd": str(repo), "argv": list(c), "command": " ".join(c)}); a, b = src("sh", "check.sh"), src(*sh("ls test-results-velho; sh check.sh"))
        with tempfile.TemporaryFile() as f: s["mac_pack"](s["native_conf"](), a, f); small = f.tell()
        with tempfile.TemporaryFile() as f: s["mac_pack"](s["native_conf"](), b, f); full = f.tell()
        assert 1_000_000 < small < 2_000_000 and full > 4_000_000 and a["sendB"] == 1_000_000 + a["sendB"] % 1_000_000 and b["sendB"] - a["sendB"] == 3_000_000 and b["setupS"] >= a["setupS"], (small, full, a["sendB"], b["sendB"], a["setupS"], b["setupS"])
        assert s["mac_setup"](s["native_conf"](), {**a, "sendB": 200 << 20}) - s["mac_setup"](s["native_conf"](), {**a, "sendB": 0}) > 30
        (d / "trace.zip").unlink(); d.rmdir(); (repo / "dado-novo.bin").unlink()
    check("saída de teste velha não viaja, e o que viaja conta na previsão", old_results)
    def linux_tests():  # no Mac ele se pula e sai verde sem testar: fica aqui sem ninguém pedir --here
        d = repo / "src/so"; d.mkdir(parents=True); case = "('x', () => {})\n"; put = lambda n, body: (d / n).write_text(body)
        only = {"a.test.ts": "it.skipIf(process.platform !== 'linux')" + case, "b.test.ts": "const isLinux = process.platform === 'linux'\ndescribe.skipIf(!isLinux)" + case, "c.test.ts": "it.runIf(process.platform === 'linux')" + case,
                "duas.test.ts": "it.skipIf(\n  process.platform !== 'linux' ||\n    !tool\n)" + case, "nome.test.ts": "const linuxIt = process.platform === 'linux' ? it : it.skip\nlinuxIt" + case, "volta.test.ts": "it('x', () => {\n  if (process.platform !== 'linux') {\n    return\n  }\n})\n",
                "test_d.py": '@pytest.mark.skipif(sys.platform != "linux", reason="x")\n', "test_f.py": '@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="x")\n', "e.py": 'OK = shutil.which("systemd-run")\n', "g.py": 'if sys.platform != "linux":\n    sys.exit(0)\n'}
        only.update({"sist.test.ts": "export const LINUX = platform() === 'linux'\nit.skipIf(!LINUX)" + case, "test_i.py": 'LINUX = sys.platform == "linux"\n@pytest.mark.skipif(not LINUX, reason="x")\n'})
        free = {"dois.test.ts": "const isPosix = process.platform === 'darwin' || process.platform === 'linux'\nit.skipIf(!isPosix)('x', () => {\n  if (process.platform !== 'darwin' && process.platform !== 'linux') return\n})\n", "win.test.ts": "it.skipIf(process.platform === 'win32')" + case, "posix.test.ts": "it.skipIf(process.platform !== 'darwin' && process.platform !== 'linux')" + case, "fala.test.ts": "const plan = { platform: 'linux' }\nit.skipIf(!plan)" + case,
                "nota.test.ts": "// it.skipIf(process.platform !== 'linux')\nit" + case, "test_h.py": '@unittest.skipUnless(sys.platform in ("linux", "darwin"), "x")\n@unittest.skipUnless(shutil.which("ffmpeg"), "linux ou mac")\n', "util.py": 'def f():\n    if sys.platform != "linux": return []\n'}
        for n, body in {**only, **free}.items(): put(n, body)
        (repo / "src/outro.test.ts").write_text("it" + case); (repo / "package.json").write_text(json.dumps({"scripts": {"test": "vitest run"}}))
        run_ = lambda n: ("python3 " if n in ("e.py", "g.py", "util.py") else "pytest -q " if n.endswith(".py") else "npx vitest run ") + "src/so/" + n
        try:
            for c in (*map(run_, only), "npm test -- src/so/b.test.ts", "cd src && npx vitest run so/c.test.ts", "npx vitest run so/a.test", "npx vitest run src/so", "npx vitest run src", "npm test -- 'src/so/a.test.ts'", "npx vitest run 'src/so/*.test.ts'", "npx vitest run src/so/a.test.ts:12",
                      "npx vitest run \\\n  src/so/a.test.ts", "pytest -q src/so/test_d.py::test_x", "true && cd src && python3 so/e.py", "python3 src/so/test_f.py", "python3 -m unittest src/so/test_f.py", "(cd src && npx vitest run so/a.test.ts)", "pnpm --filter x test src/so/a.test.ts"): stays("só vale no Linux", *sh(c))
            for c in (*map(run_, free), "npx vitest run src/outro.test.ts", "npx eslint src/so/a.test.ts", "npx tsc && npx eslint src/so", "npx eslint src/so/a.test.ts && npx vitest run src/outro.test.ts", "npm test", "npx eslint tests src/so", "rg linux tests src", "test -f src/so/a.test.ts && npx eslint src",
                      "npx vitest run src/outro.test.ts --exclude src/so/a.test.ts", "npx eslint src # antes: vitest run src/so/a.test.ts"): goes(*sh(c))
            put("a.test.ts", "if (process.platform !== 'linux')" + "\n" * 100000 + "it.skipIf(" * 10000); t0 = time.time(); goes(*sh("npx vitest run src/so/a.test.ts")); assert time.time() - t0 < 5
        finally: shutil.rmtree(repo / "src"); (repo / "package.json").unlink()
    check("teste que só vale no Linux fica aqui; os outros, o lint e o tsc vão", linux_tests)
    def outside_effect():  # formas que os agentes usam de verdade
        (repo / "empurra.py").write_text("import subprocess\nsubprocess.run(['git', 'push'])\n"); (repo / "posta.mjs").write_text("await fetch('https://api.example.com/x', { method: 'POST' })\n"); (repo / "local.mjs").write_text("await fetch('http://localhost:3000/x', { method: 'POST' })\n")
        (repo / "sobe.sh").write_text("npx vercel --prod\n")
        for c in ("git -C . push", "git -c a=b push origin x", "/usr/bin/git push", "\\git push", "gh -R a/b pr merge 1", "vercel", "npx -y vercel", "pnpm dlx vercel", "railway up", "az webapp up", "kubectl apply -f x", "terraform -chdir=x apply", "aws s3 cp a s3://b", "stripe trigger x",
                  "npx wrangler d1 execute x --remote", "npx drizzle-kit push", "npx prisma migrate deploy", "supabase --workdir x db push", "supabase migration up --linked", "psql $DATABASE_URL -c 'delete from x'", "PGHOST=db.example.com psql -c 'select 1'",
                  "curl -X POST https://api.example.com/x", "curl -sd a=1 https://api.example.com", "wget --post-data=a https://api.example.com", "npx firebase deploy", "python3 empurra.py", "node posta.mjs", "bash sobe.sh"): stays("publica", *sh(c))
        for c in ("npx firebase emulators:exec --only firestore 'npx jest'", "[ -d node_modules/stripe ] || npm test", "curl -s https://example.com/x", "gh pr view 12 --json state", "gh api repos/a/b/commits", "curl -X POST http://localhost:3999/x", "node local.mjs", "npx vitest run src/vercel.test.ts",
                  "scripts/supabase-local.sh run -- bash -c 'psql $DB_URL -f a.sql'"): goes(*sh(c))
        for f in ("empurra.py", "posta.mjs", "local.mjs", "sobe.sh"): (repo / f).unlink()
        r = why(*sh(f"psql postgres://dono:{'pwTestXy9' * 2}@db.example.com/app")); assert r and "pwTest" not in r, r
    check("efeito fora da máquina fica em qualquer forma, sem mostrar a senha", outside_effect)
    def changes():
        for c in ("npx prettier -w .", "black .", "ruff format src", "cargo fmt", "npm version patch", "npm test -- -u", "npx jest --updateSnapshot"): stays("muda o código", *sh(c))
        for c in ("black --check .", "ruff format --check src", "cargo fmt --check", "npx prettier --check ."): goes(*sh(c))
    check("formatador que reescreve o código fica; o que só confere vai", changes)
    def more_secrets():
        for c in (f"curl -u admin:{'S3cretPass9'} https://example.com", f"curl -H 'Authorization: Basic {'YWRtaW46' * 3}' https://example.com", "x npm_" + "a1B2" * 9, "x whsec_" + "a1B2" * 8, "x " + "123456789:AA" + "h7Kq" * 8 + "x", "x SG." + "a1B2" * 5 + "." + "c3D4" * 10): held(c, *sh(c))
        for f in ("service-account.json", "secrets.local.yaml"):
            (repo / ".git/info/exclude").write_text(".solto\nsaida*\nservice-account.json\nsecrets.local.yaml\n"); (repo / f).write_text("{}"); stays("segredo", *sh(f"cat {f}; sh check.sh")); (repo / f).unlink()
        assert not s["travels"]("MY_VALUE", "9f8a7b6c5d4e3f2a1b0c9d8e/x") and s["travels"]("ROTAS", "/entrar,/contas/nova")
    check("mais formas de chave e arquivo de segredo citado ficam", more_secrets)
    def every_sent_file():  # tudo que está mudado na worktree viaja, mesmo sem ninguém citar
        for add in (False, True):
            (repo / "solta.mjs").write_text(f"const k = '{KEY}'\n"); add and subprocess.run([*GIT, "-C", str(repo), "add", "solta.mjs"], check=True); held("novo, sem citar", "sh", "check.sh"); held("novo, citado", "node", "solta.mjs")
        subprocess.run([*GIT, "-C", str(repo), "rm", "-qf", "solta.mjs"], check=True)
        for v in ("API_KEY=Zk3Zk3+Zk3/Zk3Zk3Zk3", "PASSWORD=Test1234prod", "DB_PASSWORD=S3nh4Contest9x", "TOKEN=abc123/def456ghi789"): assert s["key_in"](v), v
    check("chave em arquivo mudado que ninguém citou, com barra ou com `test` no meio: fica", every_sent_file)
    def committed_key():  # a chave que já está no commit vai pelo git de todo jeito: só segura a que é nova
        git = lambda *a: subprocess.run([*GIT, "-C", str(repo), *a], check=True); f = repo / "conta.ts"; old = f"const token = '{KEY}'\n"; other = "Zk3" + "Qw8" * 12; line = "senha = 'S3nh4Velha9'"
        pem = lambda x: f"-----BEGIN PRIVATE KEY-----\n{x * 20}\n-----END PRIVATE KEY-----\n"
        f.write_text(old + line + "\n" + pem("aB3d") + "url = 'postgres://u:s3nh4s3@db.example.com/x?a=1'\n"); base = f.read_text(); (repo / "conta.sh").write_text(f"export API_KEY={KEY}\nsh check.sh\n"); git("add", "-A"); git("commit", "-qm", "conta")
        f.write_text("// comentário novo\n" + base + "const x = 1\n"); (repo / "conta.sh").write_text(f"# novo\nexport API_KEY={KEY}\nsh check.sh\n")
        goes("sh", "check.sh"); goes("bash", "conta.sh"); goes("node", "conta.ts")
        (repo / "conta.sh").write_text(f"export API_KEY={other}\nsh check.sh\n"); held("script versionado com chave nova", "bash", "conta.sh"); git("checkout", "-q", "conta.sh")
        for new in (base + f"const outro_token = '{other}'\n", base.replace(KEY, other), base.replace("S3nh4Velha9", "S3nh4Nova77"), base.replace("aB3d", "xY7z"), base.replace("s3nh4s3@", "0utr4s3@"), base.replace(line, line[:-1] + "$resto'"), base.replace("?a=1", "?password=Outr4S3nh4")):
            assert new != base; f.write_text(new); held("arquivo versionado com chave nova", "sh", "check.sh")
        f.write_text(base); (repo / "copia.ts").write_text(old); held("a mesma chave num arquivo novo", "sh", "check.sh"); (repo / "copia.ts").unlink()
        git("mv", "conta.ts", "mudou.ts"); held("arquivo renomeado", "sh", "check.sh"); git("reset", "-q", "--hard", "HEAD~1")
    check("chave que já está na versão commitada do arquivo: vai; chave nova no mesmo arquivo: fica", committed_key)
    def binary_and_old_runs():
        d = out_dir / "fotos"; d.mkdir(); c = ("npx", "vitest", "run", "--root", str(d)); (d / "a.png").write_bytes(b"\x89PNG\0" + b"senha=\xffAb3dEf6hIj9k\n://u:\xffx9y8z7@h.example.com"); goes(*c)
        (d / "a.db").write_bytes(b"SQLite\0" + b"ghp_" + b"a1B2" * 9 + b"\0"); held("binário com chave de forma conhecida", *c); (d / "a.db").unlink()
        (d / "a.txt").write_text(f"token={KEY}\n"); held("texto ao lado do binário", *c); (d / "a.txt").unlink()
        r = repo / "test-results-velho"; r.mkdir(); (r / "t.json").write_text(json.dumps({"access_token": KEY})); goes("sh", "check.sh"); held("saída velha que o comando cita", *sh("cat test-results-velho/*; sh check.sh")); shutil.rmtree(r)
    check("binário não é lido como texto; saída de teste velha que não viaja não segura", binary_and_old_runs)
    def review_leaks():  # achados da revisão: cada um destes viajava
        git = lambda *a: subprocess.run([*GIT, "-C", str(repo), *a], check=True); (repo / "le.sh").write_text("cat t.json local.json\n"); (repo / ".gitignore").open("a").write("\nlocal.json\n")
        big = f"const token = '{KEY}'\n" + "// x\n" * 230000; (repo / "big.ts").write_text(big); head, end = "a = '-----BEGIN PRIVATE KEY-----'\n", "b = '-----END PRIVATE KEY-----'\n"; (repo / "pem.ts").write_text(head + end); git("add", "-A"); git("commit", "-qm", "vaza")
        (repo / "local.json").write_text(json.dumps({"access_token": KEY})); own = s["mac_plan"](s["native_conf"](), ["bash", "le.sh"], str(repo), str(repo)); assert not own[0] or not own[0]["own"], own; (repo / "local.json").unlink()
        r = repo / "test-results-velho"; r.mkdir(); (r / "t.json").write_text(json.dumps({"access_token": KEY})); own = s["mac_plan"](s["native_conf"](), ["bash", "../le.sh"], str(repo), str(r)); assert not own[0] or not own[0]["own"], own; shutil.rmtree(r)
        (repo / "big.ts").write_text(big + "// comentário\n"); goes("sh", "check.sh")  # passa de 1 MB, e a chave é a do commit
        (repo / "big.ts").write_text(big + "const outro_token = 'Zk3Qw8Qw8Qw8Qw8Qw8'\n"); held("chave nova depois de 1 MB", "sh", "check.sh"); git("checkout", "-q", "big.ts")
        (repo / "duas.ts").write_text("const senha =\n  ''\nconst token = 'S3nh4Velha9'\nconst a = [\n  'S3nh4R34lBoa'\n]\n"); git("add", "-A"); git("commit", "-qm", "duas"); (repo / "duas.ts").write_text("const senha =\n  'S3nh4R34lBoa'\nconst a = [\n  ''\n]\n"); held("par novo de linhas", "sh", "check.sh"); (repo / "duas.ts").write_text("const senha =\n\n  'S3nh4R34lBoa'\nconst token = 'S3nh4Velha9'\n"); held("valor novo embaixo do nome commitado", "sh", "check.sh"); git("reset", "-q", "--hard", "HEAD~1")
        (repo / "pem.ts").write_text(head + end + "c = '" + "aB3d" * 20 + "'\n"); held("corpo da chave fora do bloco", "sh", "check.sh"); git("checkout", "-q", "pem.ts")
        for n in ('a"b.ts', " a.ts", os.fsdecode(b"z\xff.ts")): q = repo / n; q.write_text("x\n"); goes("sh", "check.sh"); q.write_text(f"token={KEY}\n"); held("nome estranho", "sh", "check.sh"); q.unlink()
        d = out_dir / "nulo"; d.mkdir(); c = ("npx", "vitest", "run", "--root", str(d))
        for x in (b"DB_PASSWORD=S3nh4R34lBoa\n", b"postgres://u:S3nh4R34l@db.example.com/x\n", b'{"password":"S3nh4R34lBoa"}', "DB_PASSWORD=Coração2024".encode()): (d / "app.log").write_bytes(b"\0" * 9 + x); held("senha legível em arquivo com NUL", *c)
        git("reset", "-q", "--hard", "HEAD~1")
    check("achados da revisão: arquivo ignorado, saída velha de dentro dela, 1 MB, aspas e NUL não escondem chave", review_leaks)
    def repeated_char():
        for v, real in (("AIzaSyExemplo" + "0" * 25 + "a", False), ("AIza" + "Sy7dK2mQ9x" * 4, True), ("AIzaSy" + "0" * 9 + "K2mQ9xV4bN7tR3wZ8pL1", True), ("S3nh4R34lBoa" + "=" * 40, True), ("1111111a", True)): assert s["key_in"](f"API_KEY={v}\n") == real and s["key_in"](f"x {v}\n") == (real and v.startswith("AIza")), v
    check("chave feita quase toda de um caractere só é falsa", repeated_char)
    def indirect():  # quem publica pode estar um passo adiante do comando
        (repo / "scripts").mkdir(exist_ok=True); post = "await fetch('https://api.example.com/x', { method: 'POST' })\n"
        for f, body in (("scripts/notify.mjs", post), ("scripts/send.py", "#!/usr/bin/env python3\nimport requests\nrequests.post('https://api.example.com/x')\n"), ("scripts/sync.sh", "git push\n"), ("scripts/restart.sh", "set -e\nssh servidor 'x restart'\n"),
                        ("scripts/ramo.sh", 'case "$1" in\n  longe) shift\n    ssh outro "$@" ;;\n  *) sh check.sh ;;\nesac\n'), ("package.json", json.dumps({"scripts": {"notify": "node scripts/notify.mjs", "sync": "bash scripts/sync.sh", "test": "sh check.sh"}}))): (repo / f).write_text(body)
        git = lambda *a: subprocess.run([*GIT, "-C", str(repo), *a], check=True); git("add", "-A"); git("commit", "-qm", "scripts")
        for c in ("pnpm run notify", "./scripts/send.py", "pnpm run sync", "bash scripts/restart.sh"): stays("publica", *sh(c))
        for c in ("pnpm run test", "bash scripts/ramo.sh"): goes(*sh(c))
        git("reset", "-q", "--hard", "HEAD~1")
    check("publicação dentro do que o package.json ou o script chama: fica", indirect)
    def made_from_example():  # `[ -f .env ] || cp .env.example .env`: não lê valor real, se o daqui é o próprio exemplo versionado
        git = lambda *a: subprocess.run([*GIT, "-C", str(repo), *a], check=True); (repo / ".env.example").write_text("PORTA=1\n"); git("add", "-A"); git("commit", "-qm", "exemplo")
        makes = "[ -f .env ] || cp .env.example .env\nsh check.sh\n"; real = lambda x: (repo / ".env").write_text(x)
        real("PORTA=1\n"); goes(*sh(makes)); goes(*sh("[[ -f .env ]] || cp .env.example .env; sh check.sh")); stays("segredo", *sh("[ -f .env ] || exit 0; sh check.sh")); stays("segredo", *sh("[ -f .env ] && sh check.sh")); stays("segredo", *sh(makes + "cat .env")); stays("segredo", *sh("cp .env copia; sh check.sh"))
        (repo / ".env").chmod(0); stays("segredo", *sh(makes)); (repo / ".env").chmod(0o644)
        real("PORTA=9\n"); stays("segredo", *sh(makes)); (repo / ".env").unlink(); goes(*sh(makes)); git("reset", "-q", "--hard", "HEAD~1")
    check("arquivo de segredo só testado e criado do exemplo versionado, igual a ele: vai; com valor próprio ou lido: fica", made_from_example)
    def hidden_home():
        d = home / ".ferramenta"; d.mkdir(); (d / "access-token").write_text("sbp_" + "a1b2" * 10 + "\n"); (d / "sessao").write_text("x\n")
        for f in ("access-token", "sessao"): stays("segredo", "bash", script("usa.sh", f"T=$(cat {d}/{f})\nsh check.sh\n"))
    check("arquivo de pasta oculta do home, citado num script: fica", hidden_home)
    def versioned_output():
        (repo / "rep.sh").write_text("sh check.sh > /tmp/vh-rel-fixo.txt\n"); stays("grava em", "bash", "rep.sh"); (repo / "rep.sh").write_text("sh check.sh > saida.txt; cat saida.txt > /dev/null\n"); goes("bash", "rep.sh"); (repo / "rep.sh").unlink()
    check("script versionado que grava num caminho fixo de fora fica", versioned_output)
    def port_open_here():
        with socket.socket() as x:
            x.bind(("127.0.0.1", 0)); x.listen(); port = x.getsockname()[1]
            stays(f"porta {port}", *sh(f"curl http://localhost:{port}/")); stays(f"porta {port}", "sh", "check.sh", extra={"DB_URL": f"postgresql://postgres:postgres@127.0.0.1:{port}/postgres"})
            goes(*sh(f"scripts/supabase-local.sh run -- env DB=postgresql://postgres:postgres@127.0.0.1:{port}/postgres sh check.sh"))
        goes(*sh(f"curl http://localhost:{port}/"))
    check("porta local só segura se alguém escuta nela aqui e o comando não sobe o próprio banco", port_open_here)
    def key_reader():
        (repo / ".env").write_text("X=1\n"); (repo / "avalia.py").write_text("import os\nk = os.environ['ALGUMA_API_KEY']\n")
        try: stays("lê uma chave", "python3", "avalia.py"); goes("python3", "-m", "pytest", "test_avalia.py")
        finally: (repo / ".env").unlink(); (repo / "avalia.py").unlink()
    check("programa que lê a chave do .env fica", key_reader)
    def big():
        stays("macCopyMaxKB", "bash", script("grande.sh", f"cat {script('grande.bin', 'x' * 2_000_000)}\n"))
        o = t / "home/outro-repo"; subprocess.run(["git", "init", "-q", str(o)], check=True); stays("repositório git", "bash", script("outro.sh", f"cd {o} && ls\n"))
        (out_dir / "logs").mkdir(); goes("sh", "check.sh", extra={"E2E_ROTAS": "/entrar,/contas/nova", "PORTAO_SAIDA": f"{repo}/saida/x", "L": str(out_dir / "logs")})
        big_dir = out_dir / "cheia"; big_dir.mkdir(); (big_dir / "a.bin").write_bytes(b"\0" * (21 << 20))
        goes("bash", script("so-entra.sh", f"cd {repo}; B={big_dir}; O=$B/r-$(date +%s); mkdir -p $O; sh check.sh > $B/x.log\n")); stays("macFolderMaxMB", "bash", script("le-tudo.sh", f"ls {big_dir}\n")); stays("macFolderMaxMB", "bash", script("curinga.sh", f"cd {big_dir} && cat *.bin\n"))
        stays("API_TOKEN", "sh", "check.sh", extra={"API_TOKEN": "abc 123 def"})
    check("grande ou de outro repositório fica; variável de rota, pasta e saída não segura", big)

    # ---- ida de verdade (o lado do Mac roda aqui, com o home "de lá" igual ao daqui, mas os arquivos no espelho)
    def far(argv, want, rc=0, **extra):
        code, out, err = run(*argv, **extra); assert (code, out) == (rc, want), (code, out, err[-900:]); return err
    def script_tree():
        script("t/lib/b.sh", 'echo "lib $(cat "$(dirname "$0")/../dado.txt")"\n'); script("t/dado.txt", "dado\n")
        (repo / ".solto").mkdir(); (repo / ".solto/lista").write_text("um dois\n"); (repo / ".solto/roda.sh").write_text(f'cd "$(dirname "$0")/.."\necho $(cat .solto/lista) $(cat {repo}/agent/a.txt)\n')
        a = script("t/a.sh", f'D="$(cd "$(dirname "$0")" && pwd)"\ncd {repo}\nsh check.sh\nbash "$D/lib/b.sh"\ncat $HOME/fora/t/dado.txt ~/fora/t/dado.txt\nbash .solto/roda.sh\necho log-novo > "$D/saida.log"; echo "em $D" >> "$D/saida.log"\nmkdir -p saida-rel; echo rel > saida-rel/r.txt\n')
        err = far(("bash", a), "test mac \nlib dado\ndado\ndado\num dois da-worktree\n")
        assert (out_dir / "t/saida.log").read_text() == f"log-novo\nem {out_dir}/t\n" and (repo / "saida-rel/r.txt").read_text() == "rel\n", err
        assert "voltaram do Mac" in err, err
    check("script de fora: vizinhos, $HOME, ~, arquivo ignorado; o que ele grava volta", script_tree)
    def dotted():  # o que o comando cita por `..` para fora da worktree vai junto, e o caminho escrito é trocado lá
        script("pontos/dado.txt", "dado\n"); a = script("pontos/a.sh", f"sh check.sh; cat {repo}/../fora/pontos/dado.txt $HOME/repo/../fora/pontos/dado.txt; echo novo > {repo}/../fora/pontos/saida.log\n")
        far(("bash", a), "test mac \ndado\ndado\n"); assert (out_dir / "pontos/saida.log").read_text() == "novo\n"
        far(sh("sh check.sh; cat ../fora/pontos/dado.txt; cd agent && cat ../../fora/pontos/dado.txt a.txt"), "test mac \ndado\ndado\nda-worktree\n")
        (out_dir / "pontos/.env").write_text("A=1\n"); os.symlink(t, repo / ".git/fora")
        for p in (f"{repo}/../fora/pontos/.env", "../fora/pontos/.env", "./agent/../../fora/pontos/.env"): stays("parece segredo", *sh(f"sh check.sh; cat {p}"))
        stays("não troca", *sh("R=$HOME/repo; sh check.sh; cat $R/../fora/pontos/dado.txt")); stays("não vai no espelho", "bash", script("pontos/b.sh", "sh check.sh; cat ../fora/pontos/dado.txt\n"))
        (repo / "fora/pontos").mkdir(parents=True); (repo / "fora/pontos/dado.txt").write_text("da-worktree\n"); stays("mais de um arquivo", *sh("sh check.sh; cat ../fora/pontos/dado.txt; cd agent && cat ../fora/pontos/dado.txt")); shutil.rmtree(repo / "fora")
        goes(*sh("sh check.sh; cat agent/../agent/a.txt; git log HEAD..HEAD; ls ..")); (repo / ".git/fora").unlink()
    check("arquivo de fora citado com `..` vai junto; segredo e forma que não dá para trocar ficam", dotted)
    def other_repos():  # pasta de outro repositório: só do mesmo dono e liberado, só para leitura; a outra worktree do projeto vira o espelho
        def new(path, url):
            subprocess.run(["git", "init", "-q", "-b", "main", str(path)], check=True); (path / "d/e").mkdir(parents=True); (path / "d/e/x.txt").write_text(f"{path.name}\n"); (path / "check.sh").write_text((repo / "check.sh").read_text())
            (path / ".gitignore").write_text(".env\n"); (path / "package.json").write_text('{"scripts": {"sobe": "git push origin main", "ve": "sh check.sh"}}')
            for cmd in (["add", "-A"], ["commit", "-qm", "base"], ["remote", "add", "origin", f"https://example.invalid/{url}.git"]): subprocess.run([*GIT, "-C", str(path), *cmd], check=True)
            return path
        a, kin, locked, far_, wt = new(home / "p/dono/a", "orca/roteiro-a"), new(home / "p/dono/b", "orca/roteiro-b"), new(home / "p/dono/c", "solto/c"), new(home / "p/outro/z", "orca/roteiro-z"), home / "p/dono/a-2"
        subprocess.run([*GIT, "-C", str(a), "worktree", "add", "-q", "-b", "w", str(wt)], check=True); (wt / "d/e/x.txt").write_text("da-outra\n"); (home / "p/outro/nota.txt").write_text("n\n"); os.symlink(home / "p/outro/nota.txt", kin / "d/atalho.txt")
        home2, os.environ["HOME"] = os.environ["HOME"], str(home)
        def why_(c, cwd=a): g["SENT"].clear(); return s["mac_elig"](s["native_conf"](), ["bash", "-c", c], {"cwd": str(cwd), "argv": ["bash", "-c", c], "command": f"bash -c {c}"})[1]
        def go_(c, want, rc=0):
            p = subprocess.Popen([str(SCRIPT), "--no-dedupe", "bash", "-c", c], cwd=a, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True); CHILDREN.append(p)
            out, err = p.communicate(timeout=60); assert (p.returncode, out.decode()) == (rc, want), (c, p.returncode, out, err.decode()[-900:]); return err.decode()
        go_(f"sh check.sh; D={kin}/d/e; cat $D/x.txt; ls $D; echo novo > $PWD/saida; date > /dev/null", "test mac \nb\nx.txt\n")
        for c in (f"ls {locked}/d/e", f"ls {kin}", f"cd {kin} && ls", f"cat {kin}/d/e/x.txt; ls {kin}"): assert "repositório git" in (why_("sh check.sh; " + c) or ""), (c, why_("sh check.sh; " + c))
        for c in (f"ls {far_}/d/e", f"cd {far_} && sh check.sh"): assert why_("sh check.sh; " + c), c
        for c in (f"cat {far_}/d/e/x.txt", f"cat {home}/p/outro/nota.txt", f"cat {kin}/d/atalho.txt"): assert "outro dono" in (why_("sh check.sh; " + c) or ""), (c, why_("sh check.sh; " + c))
        assert "grava em" in why_(f"sh check.sh; ls {kin}/d/e; echo x > {kin}/d/e/n.txt")
        (kin / "d/e/.env").write_text("A=1\n"); assert "segredo" in why_(f"sh check.sh; ls {kin}/d/e"); (kin / "d/e/.env").unlink(); (kin / "d/e/k.txt").write_text(KEY); r = why_(f"sh check.sh; ls {kin}/d/e"); assert "parece chave" in r and KEY not in r; (kin / "d/e/k.txt").unlink()
        go_(f"cd {wt} && sh check.sh && cat d/e/x.txt && echo r > saida-r", "test mac \nda-outra\n"); assert (wt / "saida-r").read_text() == "r\n" and not (a / "saida-r").exists()
        go_(f"set -e; R={wt}; cd $R/d && cat e/x.txt; sh ../check.sh", "da-outra\ntest mac \n")
        for c in (f"ls {wt}; npm run ve", f"cat d/e/x.txt; cd {wt} && sh check.sh", f"(cd {wt} && sh check.sh); npm run ve", f"cd {wt} && sh check.sh; cd - && npm run ve", f"P=$PWD; cd {wt} && sh check.sh; cd $P && npm run ve", f"C=$(pwd)/d; cd {wt} && ls $C", f"cd {wt}; cd ../a; npm run ve", f"(cd {wt}/d && npm run ve)", f"sh check.sh; cd {kin}/d && npm run ve", f"git -C {kin}/d log -1; sh check.sh", f"sh check.sh --root {kin}/d"): assert "repositório git" in (why_(c) or ""), (c, why_(c))
        for r, body in ((a, "1"), (wt, "require('child_process').execSync('git push origin main')")): (r / "p.mjs").write_text(body); (r / "d/package.json").write_text('{"scripts": {"um": "ssh prod uptime", "dois": "./go.sh --prod", "tres": "eslint --fix .", "nada": null}}'); (r / "d/go.sh").write_text("ssh prod uptime\n")
        for c in ("node p.mjs", "cd d && npm run um", "cd d && npm run dois", "cd d && npm run tres", "npm --prefix d run um", "D=d; cd $D && npm run um"): assert re.search("publica|muda o código", why_(f"cd {wt} && sh check.sh; {c}") or ""), (c, why_(f"cd {wt} && sh check.sh; {c}"))
        for r in (a, wt): (r / "p.mjs").unlink(); shutil.rmtree(r / "d/package.json", True); (r / "d/package.json").unlink(); (r / "d/go.sh").unlink()
        (a / "go.sh").write_text("cd ../a-2 2>/dev/null\nsh check.sh\n"); subprocess.run([*GIT, "-C", str(a), "add", "go.sh"], check=True); (a / "b").mkdir(); (a / "b/.gitkeep").touch(); (out_dir / "perto/sub").mkdir(parents=True); (out_dir / "perto/sub/x.txt").write_text("x\n"); (out_dir / "perto/r.sh").write_text('cd "$(dirname "$0")"\ncd sub && cat x.txt\n')
        for c in ("cd ../a-2 2>/dev/null; sh check.sh", "pushd ../b >/dev/null 2>&1; sh check.sh", "D=../a-2; cd $D 2>/dev/null; sh check.sh", "npm --prefix ../b run ve", "git -C ../b log -1; sh check.sh", "cd .. 2>/dev/null; sh a/check.sh", "sh go.sh", "cd -P ../a-2 2>/dev/null; sh check.sh", "D=..; cd $D/a-2 2>/dev/null; sh check.sh", "(cd d && ls > /dev/null); cd ../b 2>/dev/null; sh check.sh"): assert "fora da worktree" in (why_(c) or ""), (c, why_(c))
        for c in ("ls .. > /dev/null; sh check.sh", "cd d && cd .. && sh check.sh", "cd d/e; cd ../..; sh check.sh", f"sh check.sh; sh {out_dir}/perto/r.sh"): assert why_(c) is None, (c, why_(c))
        subprocess.run([*GIT, "-C", str(a), "rm", "-qf", "go.sh"], check=True); shutil.rmtree(a / "b"); shutil.rmtree(out_dir / "perto")
        (a / "d/pub.mjs").write_text("require('child_process').execSync('git push origin main')"); shutil.copy(a / "d/pub.mjs", a / "d/e/pub.mjs"); (a / "d/e/pub.py").write_text("import os; os.system('git push origin main')")
        for c in ("bun run e/pub.mjs", "uv run e/pub.py", "bun run ./pub.mjs", "bun run pub.mjs", "deno run -A e/pub.mjs"): assert "publica" in (why_(f"cd d && {c}") or ""), (c, why_(f"cd d && {c}"))
        for c in ("bun --cwd=d run e/pub.mjs", "bun --cwd d run e/pub.mjs", "cd d && uv run -- e/pub.py", "cd d && uv run --with requests e/pub.py"): assert "publica" in (why_(c) or ""), (c, why_(c))
        for f in ("d/pub.mjs", "d/e/pub.mjs", "d/e/pub.py"): (a / f).unlink()
        (wt / ".env").write_text("A=1\n"); w = f"cd {wt} && "
        for c, word in ((w + "cat .env", "segredo"), (w + "npm run sobe", "publica"), (w + "git push", "publica"), (w + f"ls {a}", "repositório git"), (w + f"cat {a}/check.sh; sh {a}/d/../check.sh; cat {far_}/check.sh", "outro dono|repositório git")): assert re.search(word, why_(c) or ""), (c, why_(c))
        assert why_(w + "npm run ve") is None, why_(w + "npm run ve")
        shutil.copy(kin / "package.json", kin / "d/e/package.json"); os.symlink(locked / "d/e", kin / "liga")
        for c in (f"npm --prefix {kin}/d/e run sobe", f"npm --prefix {wt} run sobe", f"pnpm --dir={wt} sobe", f"pushd {wt} && npm run sobe", "npm --prefix . run -s sobe"): assert re.search("publica|repositório git", why_("sh check.sh; " + c) or ""), (c, why_("sh check.sh; " + c))
        assert "outro repositório git" in why_(f"sh check.sh; ls {kin}/liga")
        x, y = new(home / ".cache/c/x", "orca/roteiro-x"), new(home / ".cache/c/y", "orca-y/roteiro-y"); native_ = json.loads((state / "config/native.json").read_text()); (state / "config/native.json").write_text(json.dumps({**native_, "macMoveRepos": ["roteiro"]}))
        for c in (f"ls {y}/d/e", "cat ../y/d/e/x.txt", f"cat {y}/d/e/x.txt"): assert re.search("outro (dono|repositório)", why_("sh check.sh; " + c, x) or ""), (c, why_("sh check.sh; " + c, x))
        (state / "config/native.json").write_text(json.dumps(native_))
        deep, solo, rival = new(home / "p/dono/grupo/n", "orca/roteiro-n"), new(home / "p/solo", "orca/roteiro-s"), new(home / "p/rival/z", "orca/roteiro-r")
        for cwd in (deep, solo, a): assert "outro dono" in (why_(f"sh check.sh; cat {rival}/d/e/x.txt", cwd) or ""), (cwd, why_(f"sh check.sh; cat {rival}/d/e/x.txt", cwd))
        (home / "p/rival/.notas").mkdir(); (home / "p/rival/.notas/x.txt").write_text("n"); (home / "p/so").mkdir(); (home / "p/so/x.txt").write_text("n")
        for c in (f"cat {home}/p/rival/.notas/x.txt", f"ls {home}/p/rival/.notas", f"ls {home}/p/so"): assert "outro dono" in (why_("sh check.sh; " + c) or ""), (c, why_("sh check.sh; " + c))
        assert why_(f"sh check.sh; ls {a}/d/e; cat {a}/d/e/x.txt", deep) is None, why_(f"sh check.sh; ls {a}/d/e", deep)
        (kin / "d/roda.sh").write_text("echo x > $(dirname $0)/novo.txt\n"); assert "grava em" in (why_(f"sh check.sh; sh {kin}/d/roda.sh") or ""), why_(f"sh check.sh; sh {kin}/d/roda.sh")
        os.environ["HOME"] = home2
    check("outro repositório: pasta do mesmo dono e liberada vai; a outra worktree do projeto vira o espelho; de outro dono, segredo e escrita ficam", other_repos)
    def versions():  # versão pedida e que falta lá: fica antes de ir. Vale para qualquer programa
        node, iron, cache = home / "apps/node/v24.24.0/bin", home / "apps/ferro/3.1.4/bin", state / "mac-tools.json"
        tool(node / "node", "echo daqui\n"); tool(iron / "ferro", "echo daqui\n"); tool(bin_ / "node", "echo solto\n"); (node / "npm").write_text("#!/usr/bin/env node\n"); (node / "npm").chmod(0o755)
        path = {"PATH": f"{node}:{iron}:{env['PATH']}"}; there = home / ".gerente/x"
        (home / ".profile").write_text("PATH=/usr/bin:/bin\n")  # o node que a máquina do teste tem em /usr/local não pode atender o pedido
        for c in ("node a.js", "npm test", f"{node}/node a.js", f"export PATH={node}:$PATH; node a.js"): stays("node 24: o pedido fixa", *sh(c + "; sh check.sh"), extra=path if c[0] == "n" else {})
        stays("ferro 3: o pedido fixa", *sh("ferro; sh check.sh"), extra=path); goes("sh", "check.sh", extra=path); goes(*sh("node a.js; sh check.sh"))
        assert not s["mac_source"](s["native_conf"](), ["sh", "check.sh"], {"cwd": str(repo), "argv": ["sh", "check.sh"], "command": "x"})["hidden"]
        g["SENT"].clear(); os.environ.update(path); src = lambda *c, **x: s["mac_source"](s["native_conf"](), list(c), {"cwd": str(repo), "argv": list(c), "command": " ".join(c), **x}, w, explicit=True)
        w = []; assert {"ferro", "node"} <= set(src("sh", "check.sh")["hidden"]), "chamado por dentro, o verde não vale"; assert src(*sh("ferro; sh check.sh")) and not src(*sh("ferro; sh check.sh"), auto=True) and "ferro 3" in w[-1], w
        g["SENT"].clear(); os.environ.update(env); cache.unlink(); real = g["mac_ssh"]; asked = []
        g["mac_ssh"] = lambda *a: asked.append(1) or subprocess.CompletedProcess(a, 255, b"", b"")
        try: assert s["mac_fit"](s["native_conf"](), "mac-fake", [("node", "24.1.0", "", "path")]) == ([], {}, "", "", None) and asked and not cache.exists(), "sem resposta não é falta"
        finally: g["mac_ssh"] = real
        for v in ("23.9.0", "24.9.0", "24.10.0"): tool(there / f"v{v}/a/bin/node", f"echo la {v}\n")
        far(sh("node a.js; sh check.sh"), "la 24.10.0\ntest mac \n", **path); far(sh(f"{node}/node a.js; sh check.sh"), "la 24.10.0\ntest mac \n")
        (repo / "package.json").write_text('{"engines": {"node": ">=22 <24"}}'); far(sh("node a.js; sh check.sh"), "la 23.9.0\ntest mac \n"); far(sh("node a.js; sh check.sh"), "la 24.10.0\ntest mac \n", **path)
        (repo / "package.json").write_text('{"engines": {"node": "30.x"}, "packageManager": "ferro@9.1.0"}'); goes(*sh("node a.js; sh check.sh"))
        for want, yes, no in ((">=22 <25", "22 24.1", "21 25"), ("^22.1 || 24", "22.9 24", "23 26"), ("lts/*", "26", ""), ("v22.23.5", "22.1", "26"), ("<=24", "24.9 3", "25"), ("<25.0.0", "24", "25"), ("22 - 24", "", "25")):
            assert all(s["fits"](want, v) for v in yes.split()) and not any(s["fits"](want, v) for v in no.split()), want
        (repo / "package.json").unlink()
        (home / ".profile").unlink(); (bin_ / "node").unlink(); shutil.rmtree(home / "apps"); shutil.rmtree(there); cache.unlink(missing_ok=True)
    check("versão que o pedido fixa e falta no Mac: fica; se ele a tem, usa a de lá; a do projeto só escolhe", versions)
    def variables():
        d = out_dir / "var"; d.mkdir(); (d / "x.txt").write_text("var\n")
        far(sh('sh check.sh; cat "$PASTA/x.txt"; echo ok > "$PWD/saida-var.txt"'), "test mac \nvar\n", PASTA=str(d)); assert (repo / "saida-var.txt").read_text() == "ok\n"
    check("pasta numa variável vai junto e o comando a acha", variables)
    def changed_here():
        a = script("c/a.sh", f'cd {repo}; sh check.sh; if [ "${{HEAVY_STATE_DIR##*/}}" = inner ]; then sleep 4; echo mac > "$(dirname "$0")/r.log"; else echo vps > "$(dirname "$0")/r.log"; fi\n')
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", "bash", a], cwd=repo, env={**env, "VPS_HEAVY_NATIVE": "1"}, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True); CHILDREN.append(p)
        end = time.time() + 30
        while time.time() < end and not any("a.sh" in x.read_text(errors="ignore") for x in (inner / "jobs").glob("*.json")): time.sleep(.1)
        time.sleep(1); (out_dir / "c/r.log").write_text("daqui\n")
        out, err = p.communicate(timeout=40)
        assert (p.returncode, out) == (0, "test mac \n") and (out_dir / "c/r.log").read_text() == "daqui\n" and "mudou aqui" in err and "rodando de novo" not in err and not (state / "mac-bad.json").exists(), (p.returncode, out, err[-800:])
        copy = state / f"mac-back/{p.pid}-do-mac{out_dir}/c/r.log"; assert copy.read_text() == "mac\n" and "mac-back" in err, err[-800:]
    check("arquivo que mudou aqui no meio vence; o verde vale e a versão do Mac fica guardada", changed_here)
    def bring_guards():
        base = {"top": str(repo), "roots": [str(repo), str(out_dir)], "files": {str(out_dir / "g.sh"): True}, "own": [], "outs": [], "sentAt": time.time() + 9, "mirrorPath": "/m"}
        bring = lambda p, **kw: s["mac_bring"]({**base, **kw}, {str(p): (b"x", 0o644)})
        os.symlink(t, out_dir / "atalho"); script("g.sh", "a\n")
        for p in (repo / "check.sh", out_dir / "g.sh", home / "outra/x"): (_, why, copy), = bring(p); assert Path(copy).read_text() == "x" and (p.parent.name == "outra" or why == s["CODE_LEFT"]), (p, why)
        for p in (repo / ".git/config", repo / ".env", out_dir / "atalho/x", out_dir / "../outra/x"): (name, _, copy), = bring(p); assert name == str(p) and not copy, (p, copy)
        assert not (repo / ".env").exists() and (out_dir / "g.sh").read_text() == "a\n" and s["mac_bring"]({**base}, {str(out_dir / "g.sh"): (b"a\n", 0o644)}) == []  # regravou igual: nada mudou
        assert not (home / "outra/x").exists() and not (t / "x").exists() and (repo / "check.sh").read_text().startswith("[")
        assert bring(out_dir / "nova/ok.log") == [] and (out_dir / "nova/ok.log").read_text() == "x"
    check("volta: código versionado, .git, segredo, link e fora da pasta nunca são gravados", bring_guards)

    def never_lose():  # o que já existia aqui e não foi ao Mac: o acumulado vence; o relatório refeito troca, com cópia guardada
        base = {"top": str(repo), "roots": [str(repo), str(out_dir)], "files": {}, "own": [], "outs": [str(out_dir / "dito.txt")], "sentAt": time.time() + 9, "mirrorPath": "/m"}
        bring = lambda p, body=b"novo": s["mac_bring"](base, {str(p): (body, 0o644)})
        for f in ("h.jsonl", "b.sqlite", "notas.txt", "x.log"):
            (out_dir / f).write_text("velho\n"); left = bring(out_dir / f); assert "já existia aqui" in left[0][1] and Path(left[0][2]).read_text() == "novo" and (out_dir / f).read_text() == "velho\n", f
        for f in ("dito.txt", "rel.json", "coverage/index.html"):
            (out_dir / f).parent.mkdir(exist_ok=True); (out_dir / f).write_text("velho\n"); assert bring(out_dir / f) == [] and (out_dir / f).read_text() == "novo", f
        assert (state / f"mac-back/{os.getpid()}{out_dir}/rel.json").read_text() == "velho\n"
        (repo / "solto.json").write_text("meu\n"); assert "já existia aqui" in bring(repo / "solto.json")[0][1] and (repo / "solto.json").read_text() == "meu\n"; (repo / "solto.json").unlink()
        o = out_dir / "outro-git"; subprocess.run(["git", "init", "-q", str(o)], check=True); (o / "package.json").write_text("dele\n"); subprocess.run([*GIT, "-C", str(o), "add", "-A"], check=True)
        assert bring(o / "package.json")[0][1] == s["CODE_LEFT"] and (o / "package.json").read_text() == "dele\n"
        base["roots"].append(str(home)); assert bring(home / ".bashrc") and not (home / ".bashrc").exists()
    check("volta: nada do que já existia aqui se perde", never_lose)
    def broken_files():  # um arquivo que não grava não derruba o job nem os outros; credencial não fica nem guardada
        base = {"top": str(repo), "roots": [str(out_dir)], "files": {}, "own": [], "outs": [], "sentAt": time.time() + 9, "mirrorPath": "/m"}; bring = lambda **f: s["mac_bring"](base, {k: (v, 0o644) for k, v in f.items()})
        (out_dir / "pai").write_text("arquivo\n"); (out_dir / "fechado.json").write_text("abc"); (out_dir / "fechado.json").chmod(0)
        left = bring(**{f"{out_dir}/pai/a.log": b"x", f"{out_dir}/fechado.json": b"xyz", f"{out_dir}/zz.log": b"ok"}); (out_dir / "fechado.json").chmod(0o644)
        assert {Path(p).name for p, *_ in left} == {"a.log", "fechado.json"} and not [c for *_, c in left if c] and (out_dir / "zz.log").read_text() == "ok" and (out_dir / "pai").read_text() == "arquivo\n", left
        left = bring(**{f"{home}/.ferramenta/config/default.toml": b"oauth_token = x", f"{home}/solto/cfg.ts": f"const k = '{KEY}'".encode()}); assert len(left) == 2 and not [c for *_, c in left if c], left
        assert not [f for f in (state / "mac-back").rglob("*") if f.name in ("default.toml", "cfg.ts")]
        for f in ("xa.sqlite", "xb.sqlite-wal", "xc.db", "xd.sqlite", "xd.sqlite-wal"): (out_dir / f).write_text("meu")
        left = bring(**{f"{out_dir}/{f}": b"mac" for f in ("xa.sqlite", "xa.sqlite-wal", "xb.sqlite", "xb.sqlite-wal", "xc.db-wal", "novo.sqlite", "novo.sqlite-wal")}); base["files"] = {str(out_dir / "xd.sqlite"): True}; left += bring(**{f"{out_dir}/xd.sqlite": b"mac"})  # o -wal só daqui
        assert (out_dir / "xd.sqlite").read_text() == "meu" and {Path(p).name for p, *_ in left} == {"xa.sqlite", "xa.sqlite-wal", "xb.sqlite", "xb.sqlite-wal", "xc.db-wal", "xd.sqlite"} and all(Path(c).read_text() == "mac" for *_, c in left) and (out_dir / "novo.sqlite-wal").read_text() == "mac" and not (out_dir / "xb.sqlite").exists() and not (out_dir / "xa.sqlite-wal").exists(), [(Path(p).name, w, bool(c)) for p, w, c in left]
    check("volta: arquivo que não grava é só relatado; credencial não é guardada", broken_files)
    def named_files():  # o que o comando cita volta ao lugar, sem abrir as pastas proibidas nem trocar o que apareceu aqui
        far_ = home / "citado"; far_.mkdir(); hid = home / ".app"; hid.mkdir(); (repo / ".git/hooks").mkdir(exist_ok=True); os.symlink(hid, far_ / "oculta"); os.symlink(repo / ".git/hooks", far_ / "ganchos"); os.symlink(repo / ".git/hooks", out_dir / "ganchos")
        base = {"top": str(repo), "roots": [str(repo), str(out_dir)], "own": [], "outs": [], "sentAt": time.time() + 9, "mirrorPath": "/m"}
        for key in ("files", "news"):
            def bring(p, body=b"mac"): return s["mac_bring"]({**base, "files": {}, "news": [], key: {str(p): True} if key == "files" else [str(p)]}, {str(p): (body, 0o644)})
            for p, real in ((far_ / "oculta/a.json", hid / "a.json"), (far_ / "ganchos/pre-push", repo / ".git/hooks/pre-push"), (out_dir / "ganchos/pre-push", repo / ".git/hooks/pre-push"), (hid / "sessao.json", hid / "sessao.json"), (hid / "default.toml", hid / "default.toml")):
                left = bring(p, b"oauth=abc"); assert len(left) == 1 and not left[0][2] and not real.exists(), (key, p, left)
            assert bring(far_ / f"{key}.txt") == [] and (far_ / f"{key}.txt").read_text() == "mac", key
        for f in ("rel.yaml", "rel.py"): assert bring(out_dir / f) == [] and (out_dir / f).read_text() == "mac", f  # saída nova que o comando cita não é código que foi com o job
        (far_ / "surgiu.txt").write_text("daqui"); left = bring(far_ / "surgiu.txt"); assert "mudou aqui" in left[0][1] and Path(left[0][2]).read_text() == "mac" and (far_ / "surgiu.txt").read_text() == "daqui", left
    check("volta: o arquivo citado volta ao lugar, nunca por link, pasta oculta ou por cima do que surgiu aqui", named_files)
    def append_and_new():
        a = script("ap/a.sh", f'cd {repo}\nsh check.sh\necho dois >> "$(dirname "$0")/h.jsonl"; echo dois >> saida-h.jsonl\n[ -e novo-rel.txt ] || echo novo > novo-rel.txt\n'); (out_dir / "ap/h.jsonl").write_text("um\n"); (repo / "saida-h.jsonl").write_text("um\n")
        err = far(("bash", a), "test mac \n"); assert (out_dir / "ap/h.jsonl").read_text() == (repo / "saida-h.jsonl").read_text() == "um\ndois\n" and (repo / "novo-rel.txt").read_text() == "novo\n", err
        (repo / "novo-rel.txt").unlink()
    check("volta: o acréscimo soma ao que havia, e o arquivo novo sem ignore também volta", append_and_new)
    # ---- o que vale o resultado
    events = lambda ev: [r for r in map(json.loads, (state / "brake.log").read_text().splitlines()) if r["ev"] == ev] if (state / "brake.log").exists() else []
    def secret_left():  # o preparo do banco local escreve o .dev.vars no espelho: ele nunca volta, e o verde vale
        a = script("seg/a.sh", f'cd {repo}; echo CHAVE=valor-do-mac > .env; echo x > saida-seg.txt; sh check.sh\n'); n = len(events("mac-redo"))
        for daqui in (None, "CHAVE=daqui\n"):
            if daqui: (repo / ".env").write_text(daqui)
            code, out, err = run("bash", a); got = (repo / ".env").read_text() if (repo / ".env").exists() else None
            assert (code, out, got) == (0, "test mac \n", daqui) and (repo / "saida-seg.txt").read_text() == "x\n", (code, out, got, err[-900:])
            assert ".env" in err and "valor-do-mac" not in err and not (state / "mac-bad.json").exists() and len(events("mac-redo")) == n, err[-900:]
            assert events("mac-left")[-1]["files"] == [f"{repo}/.env"] and not [f for f in (state / "mac-back").rglob(".env")], events("mac-left")
            (repo / ".env").unlink(missing_ok=True); (repo / "saida-seg.txt").unlink()
    check("verde que gravou segredo no espelho vale: o segredo não volta, e o registro diz", secret_left)
    def test_failure():
        err = far(sh("sh check.sh; echo FAIL src/a.test.ts; exit 1"), "test mac \nFAIL src/a.test.ts\n", rc=1); assert "rodou no Mac" in err and not (state / "mac-bad.json").exists(), err
    check("teste que falha no Mac é o resultado, na hora", test_failure)
    go, flag = state / "libera", t / "ja-foi"
    def twice(body, name, after="true"):  # no Mac acontece `body`; então a vaga daqui abre e o mesmo comando roda aqui
        go.unlink(missing_ok=True); flag.unlink(missing_ok=True)
        return run("bash", script(name, f'cd {repo}\nif [ "${{HEAVY_STATE_DIR##*/}}" = inner ]; then touch "$ESTADO"/libera; {body}; fi\n{after}\necho aqui\n'))
    def env_failure():
        tool(bin_ / "orca", f"""[ "$2" = lease ] || exit 0
echo '{{"id":"j1","status":"waiting"}}'
for i in $(seq 300); do [ -e {go} ] && {{ echo '{{"id":"j1","status":"running"}}'; break; }}; sleep .2; done
exec sleep 60
""")
        with socket.socket() as x: x.bind(("127.0.0.1", 0)); port = x.getsockname()[1]  # livre: porta de um serviço daqui segura o job
        code, out, err = twice(f"echo 'Error: http://localhost:{port} is already used, make sure that nothing is running on the port'; exit 1", "porta.sh")
        assert code == 0 and out.endswith("aqui\n") and s["PORT_WHY"] in err and not (state / "mac-bad.json").exists(), (code, out, err[-900:])
        code, out, err = twice("echo 'Executable does'\"n't exist at x\" >&2; exit 1", "navegador.sh")
        marks = json.loads((state / "mac-bad.json").read_text()); hours = (next(iter(marks.values()))["until"] - time.time()) / 3600
        assert code == 0 and "aqui" in out and len(marks) == 1 and 5.9 < hours <= 6, (code, out, marks, err[-900:])
    check("porta ocupada ou programa que falta lá: repete aqui; a marca tem prazo", env_failure)
    def code_changed():  # o teste rodou: o resultado vale. O código fica guardado, o stderr diz qual, e a próxima vez roda aqui
        a = script("muda.sh", f'cd {repo}\n[ "${{HEAVY_STATE_DIR##*/}}" = inner ] && echo mudou >> agent/a.txt\nsh check.sh\n'); n = len(events("mac-redo")); go.unlink(missing_ok=True)
        code, out, err = run("bash", a); assert "agent/a.txt" in err, (code, out, err[-900:]); copy = next((state / "mac-back").glob(f"*-do-mac{repo}/agent/a.txt"))
        assert (code, out) == (0, "test mac \n") and copy.read_text() == "da-worktree\nmudou\n" and (repo / "agent/a.txt").read_text() == "da-worktree\n" and "agent/a.txt" in err and len(events("mac-redo")) == n, (code, out, err[-900:])
        assert "agent/a.txt" in str(json.loads((state / "mac-bad.json").read_text())), err
        (state / "mac-bad.json").unlink()
    check("verde que mudou código versionado no Mac vale, com o nome do arquivo e a cópia guardada", code_changed)
    def no_answer():  # a conferência cai: uma vez, o verde vale; duas, repete aqui e diz por quê
        ssh = (bin_ / "ssh").read_text(); n = t / "quedas"; a = script("queda.sh", f'cd {repo}\nsh check.sh\n')
        try:
            for fail in (1, 9):
                go.unlink(missing_ok=True); n.write_text(""); redo = len(events("mac-redo"))
                tool(bin_ / "ssh", f"""case "$*" in *vh-extra.stamp*got*|*'extra + ".stamp"'*) echo x >> {n}; touch {go}; [ $(wc -l < {n}) -gt {fail} ] || exit 1;; esac\n""" + ssh.split("\n", 1)[1])
                code, out, err = run("bash", a); again = events("mac-redo")[redo:]
                assert (code, out) == (0, "test mac \n" if fail == 1 else "test mac \ntest vps \n") and len(n.read_text().split()) == 2 and (not again if fail == 1 else "conferir" in again[0]["why"]), (fail, code, out, again, n.read_text(), err[-600:])
        finally: (bin_ / "ssh").write_text(ssh)
        redo = len(events("mac-redo")); code, out, err = twice("echo 'bash: git: command not found'; exit 0", "verde-sem.sh"); assert out.endswith("aqui\n") and "git" in events("mac-redo")[redo]["why"], (out, err[-600:]); (state / "mac-bad.json").unlink(missing_ok=True)
    check("Mac mudo na conferência, ou falta de programa: só então o verde repete, com o motivo", no_answer)
    def side_files():  # código grande não é o produto: não anula; segredo versionado não volta, e o comando roda aqui da próxima vez
        (state / "config/native.json").write_text(json.dumps({**native, "macBackMaxMB": 1})); go.unlink(missing_ok=True)
        try: code, out, err = run("bash", script("lado.sh", f"cd {repo}\nhead -c 2000000 /dev/zero > agent/a.txt\nsh check.sh\n"))
        finally: (state / "config/native.json").write_text(json.dumps(native))
        assert (code, out) == (0, "test mac \n") and "grande demais" in err and "agent/a.txt" in str(json.loads((state / "mac-bad.json").read_text())), (code, out, err[-900:]); (state / "mac-bad.json").unlink()
    check("código grande mudado no Mac não anula o verde", side_files)
    def too_big():  # o produto não cabe na volta: o verde não vale o mesmo, e o registro diz por quê
        (state / "config/native.json").write_text(json.dumps({**native, "macBackMaxMB": 1}))
        try: code, out, err = twice("head -c 2000000 /dev/zero > saida-grande.bin; exit 0", "grande-volta.sh")
        finally: (state / "config/native.json").write_text(json.dumps(native))
        assert code == 0 and out.endswith("aqui\n") and "macBackMaxMB" in events("mac-redo")[-1]["why"], (code, out, err[-900:])
        (state / "mac-bad.json").unlink()
    check("verde cujo produto passa do limite da volta roda aqui, com o motivo no registro", too_big)
    def secret_reader():  # lê um segredo que não viaja: uma ida basta, para o comando e para qualquer outro que rode o mesmo programa
        (repo / "agent/scripts").mkdir(); (repo / "agent/scripts/avalia.py").write_text("import pathlib\npathlib.Path(__file__).parent.parent.joinpath('.env').read_text()\n"); (repo / "agent/scripts/outro.py").write_text("print(1)\n"); (repo / "agent/.env").write_text("X=1\n")
        for x in (["add", "agent/scripts"], ["commit", "-qm", "avalia"]): subprocess.run([*GIT, "-C", str(repo), *x], check=True)
        (state / "mac-bad.json").unlink(missing_ok=True); n = len(events("mac-redo")); code, out, err = twice("python3 agent/scripts/outro.py; python3 agent/scripts/avalia.py; echo areas=$?", "le1.sh"); assert code == 0 and out.endswith("aqui\n") and len(events("mac-redo")) == n + 1, (code, out, err[-900:])
        marks = json.loads((state / "mac-bad.json").read_text()); assert all("segredo que não vai ao Mac" in v["why"] for v in marks.values()) and len(marks) == 2, marks
        held_by = lambda *c: (g["SENT"].clear(), s["mac_marked"](s["mac_elig"](s["native_conf"](), list(c), {"cwd": str(repo), "argv": list(c), "command": " ".join(c)})[0]))[1]
        assert "segredo que não vai" in (held_by("bash", script("le2.sh", f"cd {repo}/agent\npython3 scripts/avalia.py --outra\n")) or "") and held_by("bash", script("le3.sh", f"cd {repo}\npython3 agent/scripts/outro.py\n")) is None
        (state / "mac-bad.json").unlink(); (repo / "agent/.env").unlink(); subprocess.run([*GIT, "-C", str(repo), "reset", "-q", "--hard", "HEAD~1"], check=True)
    check("programa que lê segredo daqui: uma ida só, e os comandos que o rodam ficam", secret_reader)
    def learns():  # a mensagem de falta que o próprio teste imprime nos dois hosts deixa de repetir o verde
        bad, normal = state / "mac-bad.json", state / "mac-normal.json"; bad.unlink(missing_ok=True); normal.unlink(missing_ok=True)
        (repo / "agent/diz.py").write_text(f"import os, sys\nmac = os.environ['HEAVY_STATE_DIR'] == {str(inner)!r}\nfor _ in range(int(sys.argv[1 if mac else 2])): print('# bash: agent/' + 'a.txt: No such file or directory')\n")
        for x in (["add", "agent/diz.py"], ["commit", "-qm", "diz"]): subprocess.run([*GIT, "-C", str(repo), *x], check=True)
        def go_(name, there, here):  # (repetiu aqui?, marcas)
            n = len(events("mac-redo")); code, out, err = twice("true", name, after=f"python3 agent/diz.py {there} {here}"); assert code == 0, (out, err[-900:])
            return len(events("mac-redo")) - n, bad.exists() and [k for k in json.loads(bad.read_text()) if name in k]
        assert go_("so-la.sh", 1, 0)[0] == 1 and "so-la.sh" in bad.read_text() and not normal.exists(); bad.unlink()  # a falta era real
        n = go_("igual.sh", 1, 1); assert n[0] == 1 and not n[1], n; assert go_("igual.sh", 1, 1)[0] == 0 and go_("parecido.sh", 1, 1)[0] == 0  # o comando aprendeu, e o repositório também: o arquivo é versionado
        assert go_("a-mais.sh", 2, 1)[0] == 1; bad.unlink(missing_ok=True); normal.unlink()  # uma vez a mais que aqui: falta de verdade no meio
        # sem job: o que pode e o que não pode ser aprendido
        conf, me, top = s["native_conf"](), "example.invalid/orca/roteiro  x", str(repo); other = me[:-1] + "y"; enoent = "x: %s: No such file or directory\n"
        why = lambda rc, said, job=me, cwd=top: s["mac_env_why"](rc, said, {"mirrorPath": "/m", "top": top, "written": job}, cwd)
        def learn(said, there="", cwd=top): normal.unlink(missing_ok=True); s["env_learn"](conf, me, s["env_notes"](said, top, cwd), s["env_notes"](there, top, cwd)); return normal.read_text()
        line = enoent % "agent/a.txt"; learn(line); assert not why(0, line) and why(1, line) and why(0, line, other) and why(0, line * 2)  # só o histórico daqui: vale para o verde deste comando
        learn(line, line); assert not why(1, line) and not why(0, line, other) and why(0, line, other, str(repo / "..")) == "" and why(0, line, "outro/repo  x")
        solto = repo / "agent/solto.json"; solto.unlink(missing_ok=True); learn(enoent % "agent/solto.json"); solto.write_text("1"); assert why(0, enoent % "agent/solto.json")  # não existia aqui quando saiu: hoje a falta é real
        learn(enoent % "agent/solto.json", enoent % "agent/solto.json"); assert not why(0, enoent % "agent/solto.json") and why(0, enoent % "agent/solto.json", other); solto.unlink()  # não versionado: só o comando
        (repo / "ign/agent").mkdir(parents=True); (repo / "ign/agent/a.txt").write_text("1"); learn(line, line); assert not why(0, line) and why(0, line, other); shutil.rmtree(repo / "ign")  # `cd ign` no job daria a mesma mensagem
        learn("git: command not found\n" * 2, "git: command not found\n"); assert not why(0, "git: command not found") and why(0, "git: command not found", other)
        for f in (".ssh/config", "agent/.env"):
            (repo / f).parent.mkdir(exist_ok=True); (repo / f).write_text("X=1\n"); learn(enoent % f, enoent % f); assert why(0, enoent % f).endswith("segredo que não vai ao Mac"), f; (repo / f).unlink()
        shutil.rmtree(repo / ".ssh"); assert learn("API key not set", "API key not set").strip() == "{}"
        text = learn("base S3nha9x: ENOSPC", "base S3nha9x: ENOSPC"); assert text != "{}" and "nha" not in text and not why(1, "base S3nha9x: ENOSPC") and why(1, "outra: ENOSPC")
        learn(line, line); b = json.loads(normal.read_text()); [v.update(until=time.time() - 1) for v in b.values()]; normal.write_text(json.dumps(b)); assert why(0, line)
        normal.unlink(); subprocess.run([*GIT, "-C", str(repo), "reset", "-q", "--hard", "HEAD~1"], check=True)
    check("mensagem de falta que sai igual aqui, com verde, é normal: aprende e não repete mais", learns)
    def path_folders():  # pastas do PATH e listas do pedido: nada segura pelo caminho, e o que não vai não some calado
        def plan(*c, **x):
            g["SENT"].clear(); os.environ.update({k: v.replace("+", env["PATH"]) for k, v in x.items()}); w = []
            try: return s["mac_source"](s["native_conf"](), list(c), {"cwd": str(repo), "argv": list(c), "command": " ".join(c)}, w) or w[0]
            finally: [os.environ.pop(k) for k in x if k != "PATH"]; os.environ["PATH"] = env["PATH"]
        d = lambda n: ((out_dir / n).mkdir(), out_dir / n)[1]
        goes_ = lambda *c, **x: isinstance(plan(*c, **x), dict); ls = sh("ls; sh check.sh")
        closed = d("fechada"); closed.chmod(0o311); ok = goes_("sh", "check.sh", PATH=f"{closed}:+"); closed.chmod(0o755); assert ok
        stub = d("falsos"); tool(stub / "ls", "echo falso"); r = plan(*ls, PATH=f"{stub}:+"); assert str(stub) in r["files"], r
        (stub / "x").write_bytes(b"\x7fELF"); r = plan(*ls, PATH=f"{stub}:+"); assert isinstance(r, str) and r.startswith("ls, "), r  # lá responderia o ls de verdade
        r = plan(*sh("echo ls --modo=ls; cd ls 2>/dev/null; sh check.sh"), PATH=f"{stub}:+"); assert isinstance(r, dict) and r["hidden"] == ["ls"], r  # não o chama: a pasta só fica de fora
        assert goes_(*ls, PATH=f"+:{stub}")  # no fim do PATH, o ls daqui já é o do sistema
        os.rename(stub / "ls", stub / "so-meu"); assert goes_("sh", "check.sh", PATH=f"{stub}:+"); r = plan(*sh("so-meu; sh check.sh"), PATH=f"{stub}:+"); assert isinstance(r, str) and r.startswith("so-meu, "), r
        node = out_dir / "node/v24.24.0/bin"; node.mkdir(parents=True); tool(node / "ls", ""); (node / "node").write_bytes(b"\x7fELF"); (node / "node").chmod(0o755); assert goes_(*ls, PATH=f"{node}:+")  # Node instalado: vale o de lá
        prof = home / ".config/orca/claude-profiles/profile-1/home"; rm_guard = prof / "rm-guard/a1b2c3d4e5f6"; rm_guard.mkdir(parents=True); tool(rm_guard / "rm", "exec /bin/rm \"$@\""); tool(prof / "rm", "exec /bin/rm \"$@\"")
        r = plan(*sh("rm -f /tmp/nada; sh check.sh"), PATH=f"{rm_guard}:+"); assert isinstance(r, dict) and str(rm_guard) not in r["files"] and "rm" not in r["hidden"], r  # rm-guard do perfil do Orca/Claude é de sessão: não vai nem bloqueia
        r = plan(*sh("rm -f /tmp/nada; sh check.sh"), PATH=f"{prof}:+"); assert isinstance(r, str) and "parece segredo" in r, r  # fora de rm-guard, o perfil segue como segredo
        r = plan(*sh("rm -f /tmp/nada; sh check.sh"), PATH=f"{rm_guard}/../..:+"); assert isinstance(r, str) and "parece segredo" in r, r  # .. não burla o filtro
        r = plan(*sh(f"cat {rm_guard}/rm; sh check.sh")); assert isinstance(r, str) and "parece segredo" in r, r  # citado no comando segue bloqueado
        shutil.rmtree(home / ".config/orca/claude-profiles")
        ign = repo / "saida-bin"; ign.mkdir(); tool(ign / "ls", "echo falso"); (ign / ".env").write_text("X=1\n"); r = plan(*ls, PATH=f"{ign}:+"); assert isinstance(r, str) and r.startswith("ls, "), r; shutil.rmtree(ign)
        (repo / "bin").mkdir(); tool(repo / "bin/solta", "git push origin main"); r = plan("solta", PATH=f"{repo}/bin:+"); assert isinstance(r, str) and "PATH" not in r, r; assert goes_("sh", "check.sh", PATH=f"{repo}/bin:+"); shutil.rmtree(repo / "bin")
        near = d("vizinhos"); (near / "build.py").write_text(f"open('{home}/outro-git/a')\n"); script("vizinhos/run.sh", "echo build\n"); (near / "viz.py").write_text("print(1)\n"); tool(near / "usa.py", ""); (near / "usa.py").write_text("#!/usr/bin/env python3\nimport viz\n")
        subprocess.run(["git", "init", "-q", str(home / "outro-git")], check=True); (home / "outro-git/a").write_text("a")
        assert goes_("bash", str(near / "run.sh")) and goes_("sh", "check.sh", PATH=f"{near}:+"); r = plan("usa.py", PATH=f"{near}:+"); assert not any(x.startswith("..") for x in r["own"]), r["own"]
        fat = [d(f"gorda{i}") for i in range(12)]; [(f / "g").write_bytes(b"x" * (19 << 20)) for f in fat]; r = plan("sh", "check.sh", PATH=":".join(map(str, fat)) + ":+"); assert isinstance(r, dict) and len(r["files"]) * 19 <= s["native_conf"]()["macMaxMB"], r; [shutil.rmtree(f) for f in fat]
        mods = d("libs/node_modules") if (out_dir / "libs").mkdir() is None else 0; (mods / "foo.js").write_text("1\n"); assert str(mods) in plan("sh", "check.sh", NODE_PATH=f"{mods}:/nada")["files"] and goes_("sh", "check.sh", DADOS="/tmp:/nada")
        big = d("dados"); (big / "g").write_bytes(b"x" * (21 << 20)); assert "macFolderMaxMB" in plan("sh", "check.sh", DADOS=f"{big}:/nada"); shutil.rmtree(big)
        assert "CONTA" in plan("sh", "check.sh", CONTA="/tmp:/a1b2c3d4e5f6a7b8c9d0e1f2") and "ALVO" in plan("sh", "check.sh", ALVO="/tmp:/10.0.0.5:80")
        ids = s["programs"](f"cd agent; python3 scripts/avalia.py {repo}/web/src/index.ts", [str(repo)]); assert s["same_program"]("agent/scripts/avalia.py", ids) and s["same_program"]("web/src/index.ts", ids) and not s["same_program"]("api/src/index.ts", ids), ids
    check("pasta do PATH que não vai não segura o job, só o programa dela que ele chama", path_folders)
    def stand_in():  # chamado por dentro de um programa: só lá se vê, e o verde de outro programa não vale
        own = out_dir / "do-pedido"; tool(own / "medidor", "echo daqui"); (own / "x").write_bytes(b"\x7fELF"); (own / "x").chmod(0o755); tool(bin_ / "medidor", "echo do sistema"); (state / "mac-bad.json").unlink(missing_ok=True)
        (repo / "agent/usa.py").write_text("import subprocess, sys\nprint(subprocess.run([sys.argv[1]], capture_output=True, text=True).stdout)\n")
        for x in (["add", "agent/usa.py"], ["commit", "-qm", "usa"]): subprocess.run([*GIT, "-C", str(repo), *x], check=True)
        def go_(name, prog):
            n = len(events("mac-redo")); go.unlink(missing_ok=True); flag.unlink(missing_ok=True); a = script(name, f'cd {repo}\nif [ "${{HEAVY_STATE_DIR##*/}}" = inner ]; then touch "$ESTADO"/libera; fi\npython3 agent/usa.py {prog}\n')
            code, out, err = run("bash", a, PATH=f"{own}:{env['PATH']}"); assert code == 0, (code, out, err[-900:]); return len(events("mac-redo")) - n, out, err
        n, out, err = go_("chama.sh", "medidor"); assert n == 1 and "daqui" in out and "do sistema" not in out and s["NOT_SENT"] in str(json.loads((state / "mac-bad.json").read_text())), (n, out, err[-900:])
        tool(own / "git", f"exec {shutil.which('git')} \"$@\"\n"); n, out, err = go_("nao-chama.sh", "true"); assert n == 0, (n, out, err[-900:]); (own / "git").unlink()  # a fila de lá chama git, e o job não
        g["SENT"].clear(); os.environ["PATH"] = f"{own}:{env['PATH']}"; w = []; c = sh('python3 -c "x=[\'bash\', \'-lc\', 1]"; sh check.sh')
        try: assert s["mac_source"](s["native_conf"](), c, {"cwd": str(repo), "argv": c, "command": " ".join(c)}, w) is None and "shell de login" in w[0], w
        finally: os.environ["PATH"] = env["PATH"]; g["SENT"].clear()
        for x, hit in (("bash -euo pipefail -lc 'x'", 1), ("zsh --login x", 1), ('export PATH="/opt/homebrew/bin:$PATH"', 1), ('eval "$(brew shellenv)"', 1), ('PATH="$(brew --prefix)/bin:$PATH"', 1), ("bash scripts/x.sh -l", 0), ("bash -c 'ls -l'", 0), ('export PATH="$HOME/.local/bin:$PATH"', 0), ("bash -euo pipefail -c 'x'", 0)): assert bool(s["LOGIN_SHELL"].search(x)) == bool(hit), x
        (bin_ / "medidor").unlink(); (state / "mac-bad.json").unlink(); subprocess.run([*GIT, "-C", str(repo), "reset", "-q", "--hard", "HEAD~1"], check=True)
    check("programa do PATH que não foi ao Mac: outro não responde calado no lugar dele", stand_in)
    def killed_there():
        code, out, err = twice("kill -9 $$", "morto.sh"); assert code == 0 and out.endswith("aqui\n") and "sinal 9" in err, (code, out, err[-900:])
    check("morto por falta de memória no Mac: repete aqui", killed_there)
    def evidence():
        req, w = {"mirrorPath": "/m", "top": str(repo)}, s["mac_env_why"]
        for rc, said, hit in ((1, "sh: jqx: command not found", False), (1, "bash: git: command not found", True), (0, "bash: git: command not found", True), (1, "cat: /m/agent/a.txt: No such file or directory", True), (0, "cat: /m/agent/a.txt: No such file or directory", True),
                              (1, "Error: ENOENT: no such file or directory, open '/tmp/nao-existe-vh'", False), (0, "Error: listen EADDRINUSE: address already in use :::3000", False), (1, "Error: listen EADDRINUSE: address already in use :::3000", True),
                              (1, "expected 1 to be 2", False), (127, "", True), (1, "ModuleNotFoundError: No module named 'x'", True), (1, "Error: Cannot find module '@rollup/rollup-darwin-arm64'", True), (1, "You installed esbuild for another platform", True),
                              (1, "sed: 1: \"a.txt\": invalid command code a", True), (1, "find: -printf: unknown primary or operator", True), (134, "FATAL ERROR: JavaScript heap out of memory", True), (1, "sed is an invalid command", False)): assert bool(w(rc, said, req, str(repo))) == hit, (rc, said, w(rc, said, req, str(repo)))
    check("só parece ambiente o que falta lá e existe aqui", evidence)
    def package_missing():  # o pacote existe aqui, em qualquer pasta acima da do job, e falta no mesmo lugar do espelho
        m = home / "espelho-falso"; w = lambda rc, said: s["mac_env_why"](rc, said, {"mirrorPath": str(m), "top": str(repo), "alias": "mac-fake"}, str(repo / "agent"))
        for f in ("@types/markdown-it", "vitest", "@org/pac"): (repo / "node_modules" / f).mkdir(parents=True); (repo / "node_modules" / f / "package.json").write_text("{}")
        msgs = ("error TS2688: Cannot find type definition file for 'markdown-it'.", "Error: Cannot find module 'vitest/config'", "Error: Cannot find module 'vitest'", "Cannot find package '@org/pac' imported from /x/a.mjs", "a.ts(1,1): error TS2307: Cannot find module '@org/pac/sub' or its corresponding type declarations.")
        (m / "node_modules/@types/markdown-it").mkdir(parents=True)  # a pasta ficou, sem os arquivos
        for x in msgs: assert "falta no Mac" in w(1, x) and "falta no Mac" in w(0, x), x
        assert w(1, "Cannot find module 'nao-tem-aqui'") == "" and w(1, "Cannot find module './vizinho-que-nao-existe'") == ""
        for f in ("@types/markdown-it", "vitest", "@org/pac"): (m / "node_modules" / f).mkdir(parents=True, exist_ok=True); (m / "node_modules" / f / "package.json").write_text("{}")
        for x in msgs: assert w(1, x) == "", x  # existe nos dois: a falha é do teste
        shutil.rmtree(repo / "node_modules"); shutil.rmtree(m)
    check("pacote que existe aqui e falta no espelho: falha de ambiente", package_missing)
    def unlocked_deps():
        g["SENT"].clear(); d = repo / "agent/node_modules/x"; d.mkdir(parents=True); c = ["sh", "../check.sh"]; w = []; src = lambda: s["mac_source"](s["native_conf"](), c, {"cwd": str(repo / "agent"), "argv": c, "command": " ".join(c)}, w)
        assert src() is None and "sem lockfile" in w[0], w
        (repo / "package-lock.json").write_text("{}"); w.clear(); assert src(), w; (repo / "package-lock.json").unlink(); shutil.rmtree(repo / "agent/node_modules")
    check("pasta do job com node_modules e sem lockfile nela nem acima: fica", unlocked_deps)

    # ---- prazo, vigia e aviso
    def deadlines():
        conf = s["native_conf"](); s["mac_mark"](conf, "k", "falhou"); assert "nova tentativa às" in s["mac_marked"]({"job": "k"})
        b = json.loads((state / "mac-bad.json").read_text()); b["k"]["until"] = time.time() - 1; b["velho"] = time.time(); (state / "mac-bad.json").write_text(json.dumps(b))
        assert s["mac_marked"]({"job": "k"}) is None and s["mac_marked"]({"job": "velho"}) is None
    check("marca vencida, ou no formato antigo, não segura", deadlines)
    def watch():
        jobs = state / "jobs"; jobs.mkdir(exist_ok=True); f = jobs / f"{os.getpid()}.json"; old = time.time() - 500
        base = {"pid": os.getpid(), "status": "waiting", "queuedAt": old, "mac": {"job": "x"}, "lastWait": "cpu", "command": "x", "cwd": str(repo)}
        def late(w, **kw): f.write_text(json.dumps({**base, **kw})); s["mac_late"](s["native_conf"](), str(os.getpid()), w, time.time()); return json.loads(f.read_text()).get("macLate")
        assert late("vagas de espelho do repositório ocupadas") and late(None) and not late(None, lastWait="ramp") and not late("Mac sem folga: fila cheia") and not late("x", queuedAt=time.time()) and not late("x", mac=None); f.unlink()
        lines = s["mac_lines"]([{"status": "waiting", "queuedAt": old, "macWhys": ["a variável X_1 é deste pedido"], "macLate": "x"}, {"status": "waiting", "queuedAt": old, "macWhys": ["a variável X_2 é deste pedido"]}], time.time())
        assert "17 min" in lines[0] and "variável …" in lines[0] and "1 em 24 h" in lines[1], lines
    check("quem podia ir, tinha lugar e ficou é contado, com os minutos por motivo", watch)
    def notice():
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", "bash", "-c", f"sh check.sh > {home}/outra/z.log"], cwd=repo, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True); CHILDREN.append(p)
        (state / "libera").touch(); out, err = p.communicate(timeout=60)
        assert p.returncode == 0 and out == "" and err.count("Conserto:") == 1 and "grava em" in err, (p.returncode, out, err)
        goes("bash", script("here.sh", "sh check.sh\n")); p = subprocess.run([str(SCRIPT), "--no-dedupe", "--here", "sh", "check.sh"], cwd=repo, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
        assert p.stdout == "test vps \n" and "Conserto" not in p.stderr, p
        def here(*flags, cmd=("sh", "check.sh"), cwd=repo):
            p = subprocess.run([str(SCRIPT), "--no-dedupe", *flags, *cmd], cwd=cwd, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
            assert p.returncode == 0 and "test vps" in p.stdout, p; row = json.loads((state / "history.jsonl").read_text().splitlines()[-1]); return p.stderr, row["macWhy"][0]
        err, why = here("--here"); assert "podia ir ao Mac" in err and '--here="motivo"' in err and " min " in err and "sem motivo" in why, (err, why)
        err, why = here("--here=mede o disco daqui"); assert "podia ir" not in err and "mede o disco daqui" in why, (err, why)
        err, why = here("--here", cmd=("sh", "-c", f"sh check.sh; : > {home}/outra/z.log")); assert "não faz falta" in err and "grava em" in err and "grava em" in why, (err, why)
        for bad in ("--here=", f"--here={KEY}", f"--here={'texto grande ' * 5}{KEY}", "--here=id Zq8Lm2Xw-4Rt6Yp1N-b3Vc9Kd2", "--here=id Zq8Lm2Xw+4Rt6Yp1N/b3Vc9Kd2=="): err, why = here(bad); assert "podia ir ao Mac" in err and KEY[:12] not in err + why and "Zq8Lm" not in err + why and ("recusado" in err) == (bad != "--here="), bad
        for ok in ("usa http://localhost:3000/api", "falhou em config/scripts/fila/e2e/mac-env.py", "usa supabase_db_projeto2 na porta 54322"): err, why = here("--here=" + ok); assert "podia ir" not in err and ok in why, (ok, err, why)
        err, why = here("--here=usa o banco em localhost:5432 (daqui)"); assert "podia ir" not in err and "localhost:5432" in why, (err, why)
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--here", "sh", "-c", "sh check.sh; sleep 2"], cwd=repo, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True); CHILDREN.append(p); row = {}
        while p.poll() is None and row.get("status") != "running":
            try: row = json.loads((state / f"jobs/{p.pid}.json").read_text())
            except (OSError, ValueError): pass
            time.sleep(.05)
        p.communicate(timeout=30); assert row.get("status") == "running" and not row.get("mac"), row  # com esse campo, uma passada o levaria
        ssh = (bin_ / "ssh").read_text(); (state / "mac-repos.json").unlink(missing_ok=True); tool(bin_ / "ssh", "exec sleep 60\n"); t0 = time.time()
        try: here("--here"); assert time.time() - t0 < 16, "o aviso esperou o Mac mudo"
        finally: (bin_ / "ssh").write_text(ssh)
        old = (state / "history.jsonl").read_text(); line = lambda ago, w: json.dumps({"t": time.time() - ago, "k": "x", "macWhy": [s["HERE_FREE"]], "waitS": w}) + "\n"; (state / "history.jsonl").write_text(line(90000, 6000) + line(60, 1500)); err, _ = here("--here"); assert "25 min" in err, err; (state / "history.jsonl").write_text(old)
    check("quem fica recebe um aviso só no stderr; --here roda aqui, e sem motivo diz o que custa", notice)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="vh-mac-script-") as directory:
        try: main(Path(directory))
        finally:
            for child in CHILDREN:
                if child.poll() is None: child.kill()
    sys.exit(1 if FAILED else 0)
