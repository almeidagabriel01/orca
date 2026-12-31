"""Job movido leva as variáveis do pedido, ou fica na VPS; segredo e valor nunca saem. Sem rede: o `ssh` falso roda o lado do
Mac aqui mesmo, com o ambiente vazio como num ssh de verdade. Uso: python3 mac-env.py [caminho do vps-heavy]"""
import json, os, runpy, shutil, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
SECRET = "segredo-que-nunca-sai-55102"
FAILED, CHILDREN = [], []

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:500]}", flush=True)

def main(t):
    home, state, inner, repo = t / "home", t / "home/.cache/vps-heavy", t / "inner", t / "home/repo"
    bin_, log = home / ".local/bin", t / "ssh.log"
    for d in (bin_, state / "config", inner / "config", home / "roots"): d.mkdir(parents=True)
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (inner / k).write_text(str(v))
    (bin_ / "ssh").write_text(f"""#!/usr/bin/env bash
[[ " $* " == *" mac-fake "* ]] || exit 255
echo "$*" >> {log}
exec env -i HOME={home} PATH=/usr/local/bin:/usr/bin:/bin SHELL=/bin/bash LANG=C.UTF-8 VPS_HEAVY_NATIVE=0 HEAVY_STATE_DIR={inner} bash -c "${{!#}}"
""")
    (bin_ / "orca").write_text("""#!/usr/bin/env bash
[ "$2" = lease ] || exit 0
echo '{"id":"j1","status":"waiting"}'
exec sleep 60
""")
    for tool in ("ssh", "orca"): (bin_ / tool).chmod(0o755)
    base = {"HOME": str(home), "PATH": f"{bin_}:/usr/local/bin:/usr/bin:/bin", "SHELL": "/bin/bash", "LANG": "C.UTF-8",
            "HEAVY_STATE_DIR": str(state), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_UNKNOWN_GAP_S": "0", "VPS_HEAVY_NATIVE": "1"}
    (state / "fake-base-env.json").write_text(json.dumps(base))  # o ambiente de quem chamou, sem o que o pedido exporta
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    (repo / "check.sh").write_text(f'[ "$HEAVY_STATE_DIR" = {inner} ] && onde=mac || onde=vps\n[ $onde = vps ] && [ "$APP_MODE" = longo ] && sleep 15\necho "test onde=$onde modo=${{APP_MODE-vazio}} token=${{API_TOKEN+presente}}"\n')
    (repo / "cita.sh").write_text("# o lighthouse roda em outro lugar\nsh check.sh\n")
    for cmd in (["add", "-A"], ["commit", "-qm", "base"], ["remote", "add", "origin", "https://example.invalid/orca/ambiente.git"]):
        subprocess.run([*GIT, "-C", str(repo), *cmd], check=True)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"),
              "macLocks": [], "macProbeGapS": 1, "macPrepRetryS": 1, "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-sem-cliente"}}
    (state / "config/native.json").write_text(json.dumps(native))

    def run(**extra):
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", "sh", "check.sh"], cwd=repo, env={**base, **extra}, stdin=subprocess.DEVNULL,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        CHILDREN.append(p)
        return p
    def moved(**extra):  # a fila do Orca nunca dá a vaga: só o Mac pode rodar
        p = run(**extra)
        out, err = p.communicate(timeout=60)
        return p.returncode, out.decode(), err.decode()
    def stays(name, **extra):  # fica esperando aqui, com o motivo pelo nome e sem o valor
        p, row = run(**extra), None
        until = time.monotonic() + 30
        while time.monotonic() < until:
            try: row = json.loads((state / "jobs" / f"{p.pid}.json").read_text())
            except (OSError, ValueError): row = None
            if row and name in (row.get("macWhy") or ""): break
            time.sleep(.2)
        p.terminate(); out, err = p.communicate(timeout=20)
        assert row and name in (row.get("macWhy") or "") and not out, (name, row and row.get("macWhy"), out, err.decode()[-300:])
        return row["macWhy"]

    def travels():
        rc, out, err = moved(APP_MODE="dois", SHARD="1 de 2", COREPACK_ENABLE_AUTO_PIN="0", GIT_EDITOR="true")  # as duas do shell do agente, em todo comando
        assert (rc, out) == (0, "test onde=mac modo=dois token=\n"), (rc, out, err[-600:])
    check("a variável do pedido chega ao comando no Mac", travels)

    def without_it():
        rc, out, err = moved()
        assert (rc, out) == (0, "test onde=mac modo=vazio token=\n"), (rc, out, err[-600:])
    check("sem variável do pedido vai ao Mac como antes", without_it)

    def agent_settings():  # o `env` do settings.json do agente e as do Orca: de sessão, não seguram nem entram na chave
        rc, out, err = moved(APP_MODE="quatro", CLAUDE_CODE_MAX_OUTPUT_TOKENS="64000", CLAUDE_CODE_USE_POWERSHELL_TOOL="0")
        assert (rc, out) == (0, "test onde=mac modo=quatro token=\n"), (rc, out, err[-600:])
        s = runpy.run_path(str(SCRIPT))
        session = {"CLAUDE_CODE_MAX_OUTPUT_TOKENS": "64000", "CLAUDE_CODE_USE_POWERSHELL_TOOL": "0", "ORCA_AGENT_HOOK_ENV": "/x/hook.env",
                   "ORCA_AGENT_HOOK_TRANSPORT": "http", "ORCA_AGENT_HOOK_VERSION": "1", "ORCA_AGENT_PANE": "2"}
        assert s["request_env"]({**base, **session}, base) == ({}, None)
        assert s["env_digest"]({**base, **{k: v for k, v in session.items() if k.startswith("ORCA_")}}) == s["env_digest"](base), "entrou na chave de comando igual"
        assert s["env_digest"]({**base, "CLAUDE_CODE_MAX_OUTPUT_TOKENS": "100"}) != s["env_digest"]({**base, "CLAUDE_CODE_MAX_OUTPUT_TOKENS": "999"}), "valor diferente, pedido diferente"
        for name in ("ORCA_BACKGROUND_LAUNCH", "ORCA_USER_DATA_PATH", "APP_MAX_OUTPUT_TOKENS", "ANTHROPIC_API_KEY"):  # mudam o teste, ou são segredo
            other = {**base, name: "outro" if name in base else "1"}
            assert s["env_digest"](other) != s["env_digest"](base), name
        assert s["request_env"]({**base, "APP_MAX_OUTPUT_TOKENS": "5"}, base) == ({"APP_MAX_OUTPUT_TOKENS": "5"}, None)  # número curto não é segredo
        assert s["request_env"]({**base, "ANTHROPIC_API_KEY": "abcdef"}, base)[1] == "ANTHROPIC_API_KEY"
    check("variável do agente e do Orca não segura o job; a do teste e o segredo seguem valendo", agent_settings)

    def antigravity_session():  # variáveis de sessão/runtime do Antigravity não viajam nem seguram o job
        agy = {
            "ANTIGRAVITY_CONVERSATION_ID": "76acc552-2d12-472e-b3f4-e8c279c11806",
            "ANTIGRAVITY_ROOT_CONVERSATION_ID": "11acc552-2d12-472e-b3f4-e8c279c11806",
            "ANTIGRAVITY_TRAJECTORY_ID": "22acc552-2d12-472e-b3f4-e8c279c11806",
            "ANTIGRAVITY_SESSION_ID": "33acc552-2d12-472e-b3f4-e8c279c11806",
            "ANTIGRAVITY_CSRF_TOKEN": "csrf-secret-99887766554433221100",
            "ANTIGRAVITY_LS_ADDRESS": "127.0.0.1:41999",
            "ANTIGRAVITY_LS_VERSION": "1.2.3",
            "ANTIGRAVITY_APP_DATA_DIR": "/home/user/.config/orca/agy-sessions/b6ec5a60395f297ad5ea7f397bbe0c9e",
            "ANTIGRAVITY_PROJECT_ID": "proj-a1b2c3d4e5f6a7b8c9d0e1f2",
            "ANTIGRAVITY_SOURCE_METADATA": '{"origin":"orca"}',
            "ANTIGRAVITY_AGENT": "1",
            "ANTIGRAVITY_AGENTAPI_EXE": "/opt/agy/agentapi",
            "ORCA_AGY_LOGIN_DEFAULT": "1",
            "AGY_CLI_DISABLE_AUTO_UPDATE": "1",
            "AGY_UNIFIED_LOGIN": "1",
        }
        s = runpy.run_path(str(SCRIPT))
        assert s["request_env"]({**base, **agy}, base) == ({}, None), s["request_env"]({**base, **agy}, base)
        assert s["env_digest"]({**base, **agy}) == s["env_digest"](base), "sessão do Antigravity mudou a chave"
        for name, val in (("AGY_LLM_GATEWAY_API_KEY", SECRET), ("AGY_LLM_GATEWAY_URL", "https://gw.example.com"),
                          ("ANTIGRAVITY_API_KEY", SECRET), ("ORCA_AGY_TOKEN", SECRET)):
            assert s["request_env"]({**base, name: val}, base)[1] == name, name
            assert s["env_digest"]({**base, name: val}) != s["env_digest"](base), name
        assert s["request_env"]({**base, "ANTIGRAVITY_TEST_MODE": "fast"}, base) == ({"ANTIGRAVITY_TEST_MODE": "fast"}, None)
        assert s["env_digest"]({**base, "ANTIGRAVITY_TEST_MODE": "fast"}) != s["env_digest"](base)
        rc, out, err = moved(APP_MODE="agy", **agy)
        assert (rc, out) == (0, "test onde=mac modo=agy token=\n"), (rc, out, err[-600:])
        assert "csrf-secret-99887766554433221100" not in log.read_text()
        why = stays("AGY_LLM_GATEWAY_API_KEY", AGY_LLM_GATEWAY_API_KEY=SECRET)
        assert SECRET not in why, why
    check("sessão do Antigravity vai ao Mac sem vazar; segredo e variável do pedido seguem protegidos", antigravity_session)

    def cites_measure():  # entra como comum aqui, mas não sai daqui
        p, row = subprocess.Popen([str(SCRIPT), "--no-dedupe", "sh", "cita.sh"], cwd=repo, env=base, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True), {}
        CHILDREN.append(p)
        until = time.monotonic() + 30
        while time.monotonic() < until and not (row or {}).get("macWhy"):
            try: row = json.loads((state / "jobs" / f"{p.pid}.json").read_text())
            except (OSError, ValueError): pass
            time.sleep(.2)
        p.terminate(); out, _ = p.communicate(timeout=20)
        assert row.get("loose") and "cita medição" in (row.get("macWhy") or "") and not out, (row.get("macWhy"), out)
    check("script que só cita a medição não vai ao Mac", cites_measure)

    def secret():
        why = stays("API_TOKEN", API_TOKEN=SECRET)
        assert SECRET not in why, why
    check("segredo segura o job aqui, com o nome da variável", secret)

    def local_things():
        (t / "g").write_bytes(b"x" * (21 << 20)); stays("macFolderMaxMB", FIXTURES_DIR=str(t / "home/fx")) if (t / "home/fx").mkdir() is None and (t / "g").rename(t / "home/fx/g") else None
        stays("PGHOST", PGHOST="banco-interno")
        stays("RUN_ID", RUN_ID="a1b2c3d4e5f6a7b8c9d0e1f2")
        stays("CONTA", CONTA="550e8400-e29b-41d4-a716-446655440000")
        stays("API_ALVO", API_ALVO="10.0.0.5:8080")
        for name in ("ADMIN_PW", "LOGIN_OTP", "SEED_PHRASE", "MNEMONIC", "BEARER", "APP_JWT"): stays(name, **{name: "abc 123"})
    check("caminho, serviço e valor com cara de chave seguram aqui", local_things)

    def by_value():  # quem decide é o valor: o de mentira evidente vai, mesmo com nome de chave; pasta que existe aqui não é chave
        s = runpy.run_path(str(SCRIPT)); held = lambda k, v: s["request_env"]({**base, k: v}, base)[1] == k
        dated = t / "home/entrega-final-2026-12-25"; dated.mkdir()
        for k, v in (("ANTHROPIC_API_KEY", "fake"), ("API_TOKEN", "fake-token"), ("API_KEY", "dummy_key_for_build"), ("APP_SECRET", "placeholder"), ("GH_TOKEN", "ghp_" + "0" * 36), ("L", str(dated)), ("SAIDA", f"{dated}/rodada-1.log")): assert not held(k, v), k
        for v in ("fakeA8s9kQ2mZ7", "fake-A8s9kQ2mZ7xW4", "Test1234prod", "sk-" + "live-fake-" + "9f8E7d6C5b4A3x2W1v", "test", "teste123", "local", "changeme", "example", "xxxx", "admin", "fake-correct-horse-battery", "fake:senha", "https://fake.example/x", "fake 1", "FakeNews2026!", "0" * 12, "a" * 24 + "Zk3Lm9Qw2Xr7", "0" * 63 + "1", "a8K2" + "0" * 20 + "m9Q4z7X1c5V3b8N6k2J4w"):
            assert held("API_KEY", v) and held("DB_PASSWORD", v), len(v)
        for k, v in (("L", f"{dated}/a1b2c3d4e5f6a7b8c9d0e1f2"), ("RUN_ID", "a1b2c3d4e5f6a7b8c9d0e1f2"), ("API_TOKEN", str(dated)), ("L", "/nao/existe/entrega-final-2026-12-25"), ("API_HOST", "fake-api"), ("DB_HOST", "fake.local"), ("DATABASE_HOST", "dummy"), ("REDIS_URL", "dummy"), ("APP_AUTH", "minha-senha-forte-" + "0" * 20)): assert held(k, v), k
        assert not held("DB_PASSWORD", "fake"); word, old = "a1b2c3d4e5f6a7b8c9d0e1f2", os.getcwd(); (t / "home" / word).mkdir(); os.chdir(t / "home")
        try: assert held("RUN_ID", word), "código solto igual a uma pasta daqui"
        finally: os.chdir(old)
        rc, out, err = moved(API_TOKEN="fake"); assert (rc, out) == (0, "test onde=mac modo=vazio token=presente\n"), (rc, out, err[-600:])
    check("valor de mentira e pasta que existe vão ao Mac; chave, senha fraca e valor desconhecido ficam", by_value)

    def folder_lists():  # PATH e lista de pastas nunca seguram: o que é da worktree vira o do espelho, o que cabe vai junto, o resto cai
        far = t / "home/ferramentas"; far.mkdir(); (far / "so-daqui").write_text("#!/bin/sh\necho levada\n"); (far / "so-daqui").chmod(0o755)
        prof = t / "home/.config/orca/claude-profiles/profile-1/home"; rm_guard = prof / "rm-guard/a1b2c3d4e5f6"; rm_guard.mkdir(parents=True); (rm_guard / "rm").write_text("#!/bin/sh\nexec /bin/rm \"$@\"\n"); (rm_guard / "rm").chmod(0o755)
        linux = t / "home/linux"; linux.mkdir(); (linux / "so-linux").write_bytes(b"\x7fELF"); (linux / "so-linux").chmod(0o755)
        locked = t / "home/preso"; locked.mkdir(); (locked / ".env").write_text("X=1\n"); (locked / "x").write_text("#!/bin/sh\n"); (locked / "x").chmod(0o755)
        (repo / "bin").mkdir(); (repo / "bin/da-arvore").write_text("#!/bin/sh\necho arvore\n"); (repo / "bin/da-arvore").chmod(0o755)
        node = t / "home/.local/share/fnm/node-versions/v24.24.0/installation/bin"; node.mkdir(parents=True); (node / "node").write_text("#!/bin/sh\necho daqui\n"); (node / "node").chmod(0o755)
        (repo / "check.sh").write_text((repo / "check.sh").read_text() + 'rm -f /tmp/vh-rm-guard-nao-existe; da-arvore; so-daqui; echo "$NODE_PATH"; echo "$PATH"\n[ -z "$FALHA" ] || exit 3\n')
        for cmd in (["add", "-A"], ["commit", "-qm", "pastas"]): subprocess.run([*GIT, "-C", str(repo), *cmd], check=True)  # commitado: o script cita a pasta de estado, e mudado ela iria junto
        real = os.environ["PATH"]
        try:
            many = ":".join(map(str, (rm_guard, repo / "bin", far, linux, locked, node)))
            rc, out, err = moved(PATH=f"{many}:{base['PATH']}", NODE_PATH=f"{repo}/bin:/nao/existe"); lines = out.split("\n")
            assert rc == 0 and "onde=mac" in lines[0] and lines[1:3] == ["arvore", "levada"] and "/mirrors/" in lines[3] and str(repo) not in lines[3] and "rm-guard" not in lines[4] and "claude-profiles" not in lines[4], (rc, out, err[-900:])
            rc, out, err = moved(PATH=f"{base['PATH']}:{far}"); line = out.split("\n")[-2]; assert "levada" in out and line.startswith("/usr") and line.endswith("/ferramentas"), (rc, out, err[-900:])
            shutil.move(node.parents[2], t / "guardado"); wrong = t / "home/apps/node/v24.24.0/bin"; wrong.mkdir(parents=True); shutil.copy(t / "guardado/v24.24.0/installation/bin/node", wrong / "node"); (state / "mac-tools.json").unlink(missing_ok=True)
            p = run(PATH=f"{wrong}:{base['PATH']}", FALHA="1"); until = time.monotonic() + 40
            while time.monotonic() < until and "node 24" not in (state / "brake.log").read_text() and p.poll() is None: time.sleep(.2)
            seen = json.loads((state / "jobs" / f"{p.pid}.json").read_text()) if p.poll() is None else {}; time.sleep(1); p.terminate(); err = p.communicate(timeout=20)[1].decode()
            assert "node 24: o pedido fixa" in err and "repetindo aqui" in err, (seen, err[-900:])
            shutil.move(t / "guardado", node.parents[2])
            s = runpy.run_path(str(SCRIPT)); ask = lambda **x: s["request_env"]({**base, **x}, base)
            assert ask(PATH=f"/usr/bin:{base['PATH']}") == ({}, None) and ask(PATH=f"{rm_guard}:{base['PATH']}") == ({}, None) and ask(PATH=f"{rm_guard}:{far}:{base['PATH']}") == ({"PATH": str(far)}, None) and ask(PATH=f"{prof}:{base['PATH']}") == ({"PATH": str(prof)}, None) and ask(PATH=f"{far}:{base['PATH']}:{node}") == ({"PATH": f"{far}::{node}"}, None) and ask(PATH=f"{bin_}:{node}:{base['PATH']}") == ({"PATH": str(node)}, None) and ask(PATH=f"{base['PATH']}:{far}") == ({"PATH": f":{far}"}, None) and ask(PATH=f"{node}:{base['PATH']}") == ({"PATH": str(node)}, None) and ask(NODE_PATH=f"{far}:/x/nao-existe")[1] is None
            assert ask(APP_DIRS=f"{far}:nao-e-pasta-a1b2c3d4e5f6a7b8c9d0")[1] == "APP_DIRS" and ask(APP_TOKEN=f"{far}:/x")[1] == "APP_TOKEN"
        finally: subprocess.run([*GIT, "-C", str(repo), "reset", "-q", "--hard", "HEAD~1"], check=True); os.environ["PATH"] = real
    check("PATH e lista de pastas são traduzidos e nunca seguram o job", folder_lists)

    def no_leak():
        assert "heavy" in log.read_text()
        rc, out, err = moved(APP_MODE="modo-unico-771")
        assert rc == 0 and "modo=modo-unico-771" in out and "onde=mac" in out, (rc, out, err[-600:])
        assert "modo-unico-771" not in log.read_text() and SECRET not in log.read_text(), "valor na linha de comando do ssh"
        where = [str(p) for d in (state, inner) for p in d.rglob("*") if p.is_file() and SECRET.encode() in p.read_bytes()]
        state_text = [str(p) for d in (state, inner) for p in d.rglob("*") if p.is_file() and p.suffix in (".json", ".jsonl", ".log") and p.name != "fake-base-env.json" and b"modo-unico-771" in p.read_bytes()]
        procs = [v['args'][:200] for w in where if w.endswith('snap.json') for v in json.loads(Path(w).read_text()).values() if SECRET in v['args']]
        assert not where, (where, procs)  # snap.json é o ps da máquina: mostra o processo
        assert all("/out/" in x for x in state_text), state_text  # só a saída do próprio comando
    check("valor não vai na linha de comando, no log nem no estado", no_leak)

    def old_mac():
        old = t / "old-heavy"
        old.write_text(SCRIPT.read_text().replace("--env-stdin", "--sem-isso"))
        old.chmod(0o755)
        (bin_ / "heavy").unlink(); os.symlink(old, bin_ / "heavy")
        p, err = run(APP_MODE="tres"), b""
        until = time.monotonic() + 40
        while time.monotonic() < until and p.poll() is None and not (state / "jobs" / f"{p.pid}.json").exists(): time.sleep(.2)
        time.sleep(8)  # tempo de o Mac tentar, recusar e a fila recomeçar aqui
        p.terminate(); out, err = p.communicate(timeout=20)
        (bin_ / "heavy").unlink(); os.symlink(SCRIPT, bin_ / "heavy")
        assert b"onde=mac" not in out and b"script antigo" in err, (out, err.decode()[-600:])
        assert not (state / "mac-bad.json").exists(), (state / "mac-bad.json").read_text()
    check("Mac com o script antigo: o job volta sem rodar lá e sem ser marcado como ruim", old_mac)

    def old_mac_running():  # move-host do dono com o job rodando: o Mac antigo não serve, e o job recomeça aqui
        old = t / "old-heavy"
        (bin_ / "heavy").unlink(); os.symlink(old, bin_ / "heavy")
        try:
            p = run(APP_MODE="longo", VPS_HEAVY_NATIVE="0")
            row, until = state / "jobs" / f"{p.pid}.json", time.monotonic() + 30
            while time.monotonic() < until and not (row.exists() and json.loads(row.read_text()).get("status") == "running"): time.sleep(.2)
            m = subprocess.run([str(SCRIPT), "move-host", str(p.pid), "mac"], cwd=repo, env={**base, "VPS_HEAVY_NATIVE": "0"}, capture_output=True, text=True, timeout=60)
            out, err = p.communicate(timeout=60)
            assert p.returncode == 0 and b"onde=vps" in out and b"script antigo" in err, (p.returncode, m.stderr[-200:], out, err.decode()[-500:])
        finally: (bin_ / "heavy").unlink(); os.symlink(SCRIPT, bin_ / "heavy")
    check("move-host com o Mac antigo não encerra o job que rodava", old_mac_running)

    def base_is_the_caller():  # sem o arquivo de teste: o ambiente de quem chamou é o do agente, ou o do processo pai
        s = runpy.run_path(str(SCRIPT))
        s["base_env"].__globals__["SD"] = None
        child = subprocess.Popen(["sleep", "20"], env={"APP_MODE": "agente"})
        CHILDREN.append(child)
        time.sleep(.3)
        assert s["base_env"]({"asker": {"pid": child.pid}}) == {"APP_MODE": "agente"}
        g = s["env_to_send"].__globals__; known = Path(g["Q"]) / "base-env.json"; known.unlink(missing_ok=True)
        ask = lambda: (g["SENT"].clear(), s["env_to_send"]({"asker": None, "pid": os.getpid()}))[1]  # setsid, timer: o pai pode já ter as variáveis do pedido
        got = ask(); assert got[0] == {} and "sem agente" in (got[1] or ""), got
        s["known_env"](dict(os.environ)); os.environ["APP_MODE"] = "sem-pai"
        try: got = ask()
        finally: del os.environ["APP_MODE"]
        assert got == ({"APP_MODE": "sem-pai"}, None) and os.environ["PATH"] not in known.read_text(), got  # compara com o último agente visto; nenhum valor gravado
    check("a base é o ambiente do agente; sem agente, vale o último visto", base_is_the_caller)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="vh-mac-env-") as directory:
        try: main(Path(directory))
        finally:
            for child in CHILDREN:
                if child.poll() is None: child.kill()
    sys.exit(1 if FAILED else 0)
