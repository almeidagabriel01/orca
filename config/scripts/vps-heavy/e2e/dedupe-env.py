"""Dois pedidos iguais com ambientes diferentes não trocam a saída; o que muda por sessão não separa os iguais.
Sem rede, cgroup ou carga real. Uso: python3 dedupe-env.py [caminho do vps-heavy]"""
import json, os, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
SECRET = "segredo-que-nunca-vai-ao-disco-93417"
FAILED, CHILDREN = [], []

def wait_for(predicate):
    until = time.monotonic() + 20
    while not predicate():
        if time.monotonic() > until: raise TimeoutError("condição não chegou")
        time.sleep(.1)

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:400]}", flush=True)

def main(root):
    state, repo, tools, home = root / "state", root / "repo", root / "bin", root / "home"
    for d in (state / "config", repo, tools, home): d.mkdir(parents=True)
    (state / "config" / "native.json").write_text(json.dumps({"offload": False, "brake": {"enabled": False}, "tune": {"unknownGapS": 0, "sessionMaxWaiting": 0}}))
    (state / "config" / "max-jobs").write_text("9")
    for name, value in (("fake-mem", 30000), ("fake-cpu", 1), ("fake-total-mb", 32000), ("fake-ncpu", 12)):
        (state / name).write_text(str(value))
    (tools / "npx").write_text(f'#!/bin/sh\necho x >> {root}/runs\nsleep 3\necho "saida-$APP_MODE"\n')
    (tools / "npx").chmod(0o700)
    (repo / "a.ts").write_text("1")
    for cmd in (["init", "-q"], ["add", "-A"], ["-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", "commit", "-qm", "e2e"]):
        subprocess.run(["git", "-C", str(repo), *cmd], check=True)
    base = {"PATH": f"{tools}:{os.environ['PATH']}", "HOME": str(home), "LANG": "C.UTF-8",
            "HEAVY_STATE_DIR": str(state), "VPS_HEAVY_NATIVE": "0", "ORCA_BACKGROUND_LAUNCH": "1"}

    def launch(env, *args):
        child = subprocess.Popen([SCRIPT, "--", "npx", "vitest", "run", *args], cwd=repo, env={**base, **env},
                                 stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        CHILDREN.append(child)
        return child
    def done(child):
        out, err = child.communicate(timeout=40)
        return child.returncode, out.decode(), err.decode()
    def running(child):
        row = state / "jobs" / f"{child.pid}.json"
        wait_for(lambda: row.exists() and json.loads(row.read_text()).get("dkeyRun"))
    runs = lambda: len((root / "runs").read_text().split()) if (root / "runs").exists() else 0

    def while_running():
        a = launch({"APP_MODE": "um", "API_TOKEN": SECRET}); running(a)
        b = launch({"APP_MODE": "dois", "API_TOKEN": SECRET})
        ra, rb = done(a), done(b)
        assert ra[:2] == (0, "saida-um\n") and rb[:2] == (0, "saida-dois\n"), (ra, rb)
        assert runs() == 2, runs()
    check("variável diferente, com o primeiro rodando: cada pedido roda e recebe a própria saída", while_running)

    def after_pass():
        before = runs()
        same = done(launch({"APP_MODE": "um", "API_TOKEN": SECRET}))
        assert same[:2] == (0, "saida-um\n") and "reaproveitando" in same[2] and runs() == before, (same, runs())
        other = done(launch({"APP_MODE": "tres", "API_TOKEN": SECRET}))
        assert other[:2] == (0, "saida-tres\n") and runs() == before + 1, (other, runs())
        token = done(launch({"APP_MODE": "um", "API_TOKEN": "outro"}))
        assert "reaproveitando" not in token[2] and runs() == before + 2, (token, runs())
    check("resultado que passou só volta para o mesmo ambiente", after_pass)

    def session(n):  # o que muda entre sessões de agente, terminais e jobs
        scratch = [home / ".claude" / "rm-guard" / f"{n}f00ba4", home / ".config" / "orca" / "claude-profiles" / f"profile-{n}" / "home" / "rm-guard" / f"{n}f00ba4", home / ".codex" / "tmp" / "arg0" / f"codex-arg0{n}"]
        for d in scratch: d.mkdir(parents=True, exist_ok=True)
        return {"APP_MODE": "sessao", "PATH": ":".join([*map(str, scratch), base["PATH"]]), "CLAUDE_CODE_SESSION_ID": n,
                "CLAUDE_CODE_MESSAGING_TOKEN": n, "CLAUDE_PID": n, "ORCA_AGENT_SESSION_ID": n, "ORCA_AGENT_SESSION_SPAWN_TOKEN": n,
                "ORCA_TERMINAL_HANDLE": n, "ORCA_CHAT_SCRATCH_DIR": n, "ORCA_PANE_KEY": n, "INVOCATION_ID": n, "OLDPWD": n, "SHLVL": n,
                "SSH_AUTH_SOCK": n, "VPS_HEAVY_WAIT": "60" + n, "CLAUDE_CONFIG_DIR": f"/conta{n}", "ORCA_CLAUDE_INJECTED_CONFIG_DIR": f"/conta{n}"}
    def session_noise():
        before = runs()
        a = launch({**session("1"), "XDG_RUNTIME_DIR": str(root)}); running(a)
        b = launch(session("2"))
        ra, rb = done(a), done(b)
        assert ra[1] == rb[1] == "saida-sessao\n" and "igual ao job" in rb[2] and runs() == before + 1, (ra, rb, runs())
        later = done(launch(session("3")))
        assert "reaproveitando" in later[2] and runs() == before + 1, (later, runs())
    check("o que muda por sessão não separa pedidos iguais", session_noise)

    def antigravity_session():
        def agy(n):
            return {
                "APP_MODE": "sessao-agy",
                "ANTIGRAVITY_CONVERSATION_ID": f"76acc552-2d12-472e-b3f4-e8c279c1180{n}",
                "ANTIGRAVITY_ROOT_CONVERSATION_ID": f"11acc552-2d12-472e-b3f4-e8c279c1180{n}",
                "ANTIGRAVITY_TRAJECTORY_ID": f"22acc552-2d12-472e-b3f4-e8c279c1180{n}",
                "ANTIGRAVITY_SESSION_ID": f"sess-{n}",
                "ANTIGRAVITY_CSRF_TOKEN": f"csrf-secret-token-{n}-abcdef123456",
                "ANTIGRAVITY_LS_ADDRESS": f"127.0.0.1:4100{n}",
                "ANTIGRAVITY_LS_VERSION": f"1.2.{n}",
                "ANTIGRAVITY_APP_DATA_DIR": f"/tmp/agy-session-{n}",
                "ANTIGRAVITY_PROJECT_ID": f"proj-{n}-a1b2c3d4e5f6a7b8c9d0",
                "ANTIGRAVITY_SOURCE_METADATA": f'{{"source":"orca","n":{n}}}',
                "ANTIGRAVITY_AGENT": "1",
                "ANTIGRAVITY_AGENTAPI_EXE": f"/opt/agy/{n}/agentapi",
                "ORCA_AGY_LOGIN_DEFAULT": f"account-{n}",
                "AGY_CLI_DISABLE_AUTO_UPDATE": str(n),
                "AGY_UNIFIED_LOGIN": str(n),
            }
        before = runs()
        a = launch(agy("1")); running(a)
        b = launch(agy("2"))
        ra, rb = done(a), done(b)
        assert ra[1] == rb[1] == "saida-sessao-agy\n" and "igual ao job" in rb[2] and runs() == before + 1, (ra, rb, runs())
        later = done(launch(agy("3")))
        assert "reaproveitando" in later[2] and runs() == before + 1, (later, runs())
        for name in ("AGY_LLM_GATEWAY_API_KEY", "ANTIGRAVITY_CUSTOM_FLAG"):
            cur = runs()
            r = done(launch({**agy("4"), name: "valor-do-pedido"}))
            assert "reaproveitando" not in r[2] and runs() == cur + 1, (name, r, runs())
    check("variáveis de sessão do Antigravity não separam pedidos iguais; as do pedido separam", antigravity_session)

    def own_config_dir():  # o que o próprio pedido exporta continua separando
        before = runs()
        r = done(launch({**session("4"), "CLAUDE_CONFIG_DIR": "/conta-do-teste"}))
        assert "reaproveitando" not in r[2] and runs() == before + 1, (r, runs())
    check("conta exportada pelo pedido (e não injetada pelo Orca) separa", own_config_dir)

    def real_inputs():  # PATH e um nome do Orca ou da fila que muda o resultado continuam separando
        other = root / "bin2"
        other.mkdir()
        (other / "npx").write_text(f'#!/bin/sh\necho x >> {root}/runs\necho outra-ferramenta\n')
        (other / "npx").chmod(0o700)
        r = done(launch({"APP_MODE": "um", "API_TOKEN": SECRET, "PATH": f"{other}:{base['PATH']}"}))
        assert r[:2] == (0, "outra-ferramenta\n"), r
        for name in ("ORCA_CODEX_CONTRACT_BINARY", "ORCA_CLI_BUILD_COMPILER", "CLAUDE_CODE_USE_BEDROCK", "HEAVY_EXTRA_STATE"):
            before = runs()
            r = done(launch({"APP_MODE": "um", "API_TOKEN": SECRET, name: "1"}))
            assert "reaproveitando" not in r[2] and runs() == before + 1, (name, r, runs())
    check("PATH e variável que muda o resultado separam", real_inputs)

    def no_value_on_disk():
        hit = [str(p) for p in state.rglob("*") if p.is_file() and SECRET.encode() in p.read_bytes()]
        assert (state / "history.jsonl").exists() and not hit, hit
    check("valor de variável não vai a arquivo nenhum do estado", no_value_on_disk)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        try: main(Path(directory))
        finally:
            for child in CHILDREN:
                if child.poll() is None: child.kill()
    sys.exit(1 if FAILED else 0)
