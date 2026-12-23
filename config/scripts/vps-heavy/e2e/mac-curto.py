"""Job curto vai ao Mac quando termina antes lá; falha de preparo mostra o erro real e segura novas tentativas.
Sem rede: o `ssh` falso roda o lado do Mac aqui, com o estado do "Mac" em outra pasta.
Uso: python3 mac-curto.py [caminho do vps-heavy]"""
import json, os, re, runpy, shutil, subprocess, sys, tempfile, time
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:800]}"), flush=True)
    if not cond: FAILED.append(name)
def section(fn):
    t0 = time.time()
    try: fn(); print(f"  {fn.__name__}: {time.time() - t0:.0f}s", flush=True)
    except Exception as e: ok(fn.__name__, False, f"{type(e).__name__}: {e}")

FAKE_SSH = r'''#!/usr/bin/env python3
import os, subprocess, sys
if "mac-fake" not in sys.argv: sys.exit(255)
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"], "NO_MAC": "1"}
sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env=env).returncode)
'''
FAKE_BUN = r'''#!/usr/bin/env bash
if [ "$1" = install ]; then
  echo "bun install v1.4.4 (abc)"
  [ -e "$BUN_OK" ] && { sleep 2; exit 0; }
  echo "Downloading Chrome"; echo 'error: postinstall script from "puppeteer" exited with 1'; echo "2 packages installed"; exit 1
fi
'''
FAKE_GIT = r'''#!/usr/bin/env bash
case " $* " in *" checkout -qf "*)
  echo x >> "$GIT_FAIL.n"; n=$(cat "$GIT_FAIL" 2>/dev/null || echo 0)
  if [ "$n" -gt 0 ]; then echo $((n - 1)) > "$GIT_FAIL"; echo "fatal: unable to write new index file" >&2; exit 128; fi;;
esac
exec "$REAL_GIT" "$@"
'''

def main(t, part):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_ = home / ".local/bin"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac / "config", mac / "jobs"): d.mkdir(parents=True, exist_ok=True)
    for d in (state, mac):
        for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (d / k).write_text(str(v))
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    for name, body in (("ssh", FAKE_SSH), ("bun", FAKE_BUN), ("git", FAKE_GIT), ("npx", '#!/usr/bin/env bash\necho "rodou $PWD"; [ -z "$NO_MAC" ]\n'),
                       ("orca", "#!/usr/bin/env bash\n[ \"$2\" = lease ] || exit 0\necho '{\"id\":\"j1\",\"status\":\"running\"}'\nexec sleep 120\n")):
        (bin_ / name).write_text(body); (bin_ / name).chmod(0o755)
    bun_ok = t / "bun-ok"
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac),
           "BUN_OK": str(bun_ok), "GIT_FAIL": str(t / "git-fail"), "REAL_GIT": shutil.which("git"), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_NATIVE": "1"}
    os.environ.update(env)
    (home / ".bash_profile").write_text(f'export PATH="{bin_}:$PATH"\n')
    repo = home / "orca/workspaces/app/caixinha"; repo.mkdir(parents=True)
    (repo / "bun.lock").write_text("1\n"); (repo / "package.json").write_text("{}\n")
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", "git@example.invalid:time/caixinha.git"], check=True)
    subprocess.run(["git", "clone", "-q", str(repo), str(home / "roots/caixinha")], check=True)
    subprocess.run(["git", "-C", home / "roots/caixinha", "remote", "set-url", "origin", "https://example.invalid/time/caixinha.git"], check=True)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macRoots": [str(home / "roots")],
              "macMirrorRoot": str(t / "mirrors"), "macLocks": [], "macPrepRetryS": 60, "macCheckTimeoutS": 60, "macProbeGapS": 0,
              "macBackCheckS": 1, "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-nunca-casa"},
              "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}
    (mac / "config/native.json").write_text(json.dumps({"nativeQueue": False, "brake": {"enabled": False}}))
    (state / "config/native.json").write_text(json.dumps(native))
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))["mac_move"].__globals__  # as funções leem estes globais (o run_path devolve uma cópia)
    conf, now = s["native_conf"](), time.time()

    def job(dur=30, argv=("npx", "vitest", "run", "a.test.ts"), **kw):
        d = {"pid": 4242, "status": "waiting", "lane": "fast", "cwd": str(repo), "argv": list(argv), "command": " ".join(argv), "lastWait": "pressure",
             "queuedAt": now, "est": {"samples": 3, "durationS": dur, "memMB": 500, "cpu": 1}, **kw}
        (state / "jobs/4242.json").write_text(json.dumps(d)); return d
    def running(left): return {"pid": 5151, "status": "running", "lane": "fast", "oneProc": True, "slot": 1, "startedAt": time.time() - 600 + left, "command": "tsc", "cwd": str(repo),
                               "est": {"samples": 3, "durationS": 600, "p90S": 600, "memMB": 500, "cpu": 1}, "lastCpuAt": time.time(), "cpuNow": 1}
    move = lambda **kw: s["mac_move"]("4242", conf, **kw)
    s["fast_pressure"], s["fast_waiters"] = (lambda: ["CPU PSI 74%"]), (lambda: ["4242"])
    ends = lambda *left: s.__setitem__("running_jobs", lambda: [running(x) for x in left])
    setup = state / "mac-setup.json"
    src = lambda: s["mac_source"](conf, job(600)["argv"], job(600))
    fails = lambda: json.loads((state / "mac-fail.json").read_text()) if (state / "mac-fail.json").exists() else {}
    ls = lambda: subprocess.run([str(SCRIPT), "ls"], capture_output=True, text=True, env=env).stdout

    def espelho_quente():
        ends(100); job()
        req, why = move()
        ok("espelho frio e job de segundos: fica", req is None and "termina antes aqui" in (why or ""), (req, why))
        bun_ok.write_text(""); x = src(); t0 = time.time()
        m = s["mac_mirror"](conf, x); os.close(m["lock"]); total = time.time() - t0
        entry = json.loads(setup.read_text())[f"{src()['key']}/s0"]
        ok("a instalação não entra no custo do espelho quente", entry["s"] <= total - 2 + 1, (entry, total))

    def quem_vai():
        ends(300); job()
        req, why = move()
        ok("faixa rápida cheia, espelho quente: o job de 30 s vai ao Mac", req and "termina antes no Mac" in req["why"], (req, why))
        job(lastWait="order"); ok("atrás de outro rápido: também vai", move()[0])
        job(); s["fast_waiters"] = lambda: ["7001", "4242"]
        (state / "jobs/7001.json").write_text(json.dumps({**job(200), "pid": 7001})); job(); ends(1)
        ok("a vaga sai já, mas há um de 200 s na frente: vai", move()[0])
        s["fast_waiters"] = lambda: ["4242"]; (state / "jobs/7001.json").unlink()

    def quem_fica():
        def fica(name, want):  # want: trecho do motivo; None: nem é candidato
            req, why = move(); ok(name, req is None and (why is None if want is None else want in (why or "")), (req, why))
        old = setup.read_text(); warm = json.loads(old); warm[f"{src()['key']}/s0"]["s"] = 60; setup.write_text(json.dumps(warm))  # folga de 40 s: máquina lenta não muda o resultado
        job(); ends(20)
        req, why = move(); setup.write_text(old); ok("a vaga rápida sai antes do preparo: fica", req is None and "termina antes aqui" in (why or ""), (req, why))
        s["fast_pressure"] = lambda: []; ends(300); s["fast_slots"] = lambda: 2; job(lastWait="order")
        fica("VPS com vaga rápida: fica", "termina antes aqui")
        s["fast_pressure"] = lambda: ["CPU"]
        job(lastWait=None); fica("ainda não esperou: fica", None); ok("acabou de entrar: fica", move(fresh=True) == (None, None))
        job(priority=True); fica("prioridade: fica", None)
        job(exclusive=True); fica("exclusivo: fica", None)
        job(argv=("npx", "vitest", "run", "/tmp/x.test.ts")); fica("cita /tmp: fica", "depende de /tmp/x.test.ts")
        job(argv=("sh", "-c", "npx vitest run a.test.ts && npm run deploy")); fica("macDeny: fica", "macDeny")
        job(); (mac / "fake-mem").write_text("100"); fica("Mac sem memória: fica", "Mac sem folga"); (mac / "fake-mem").write_text("200000")
        (state / "jobs/7002.json").write_text(json.dumps({**job(), "pid": 7002, "lane": None, "macGo": True})); (state / "order").write_text("7002\n")
        fica("um pesado vai ao Mac agora: o curto espera", "um pesado está indo ao Mac")
        (state / "jobs/7002.json").unlink(); (state / "order").write_text("")
        ends(100); lock = s["try_lock"](f"{state}/mirror-{src()['key']}-s0.lock"); job()
        fica("o único espelho quente está em uso: conta como frio e fica", "termina antes aqui")
        os.close(lock); ok("espelho livre de novo: vai", move()[0])

    def preparo_que_falha():
        (state / "jobs/4242.json").unlink(missing_ok=True); bun_ok.unlink(missing_ok=True); (repo / "bun.lock").write_text("2\n")
        real = 'error: postinstall script from "puppeteer" exited with 1'
        ok("falha de preparo: sem espelho", s["mac_mirror"](conf, src()) is None)
        ok("o motivo é a linha de erro real, não a 1ª da saída", s["PREP_WHY"][0] == f"instalação falhou: bun install --frozen-lockfile: {real}", s["PREP_WHY"][0])
        rows = [json.loads(l) for l in (state / "decisions.jsonl").read_text().splitlines()] if (state / "decisions.jsonl").exists() else []
        ok("decisions.jsonl guarda o erro", any(r["code"] == "mac-prep" and real in r["why"] for r in rows), rows)
        (state / "jobs/4242.json").unlink(missing_ok=True)
        ok("uma falha só não vira aviso no ls", "falhou" not in ls(), ls())
        s["mac_mirror"](conf, src()); (state / "jobs/4242.json").unlink(missing_ok=True)
        line = next((l for l in ls().splitlines() if "caixinha" in l), "")
        ok("falha repetida: uma linha no ls com repositório, quantas, desde quando e o erro", "falhou 2 vezes desde" in line and real in line, ls())
        at = s["prep_retry"](conf, src()["url"])[0]
        ok("a espera cresce: 60 s, depois 120 s", 110 < at - time.time() <= 120, at - time.time())
        ends(9000); job(600, lane=None, lastWait="cpu"); s["vps_start"] = lambda *_: time.time() + 9000
        req, why = move(); ok("durante a espera nenhum job tenta de novo, e diz por quê", req is None and "preparo no Mac falhou" in (why or ""), (req, why))
        bun_ok.write_text("")
        m = s["mac_mirror"](conf, src()); os.close(m["lock"]); (state / "jobs/4242.json").unlink(missing_ok=True)
        ok("preparo passou: a linha some", fails() == {} and "falhou" not in ls(), ls())

    def npm_e_git():
        e = s["prep_error"]
        ok("npm: pula o aviso do log completo", e("npm error code 1\nnpm error command failed\nnpm error A complete log of this run can be found in: /x\ninstalação falhou: npm ci").endswith("npm error command failed"))
        ok("git: mensagem inteira", e("git fetch: faltam\nfatal: sem acesso") == "git fetch: faltam / fatal: sem acesso")

    def checkout_que_falha():
        bun_ok.write_text(""); left, calls = t / "git-fail", t / "git-fail.n"
        def prep(n):
            (state / "jobs/4242.json").unlink(missing_ok=True); left.write_text(str(n)); calls.write_text(""); s["PREP_WHY"][0] = ""
            t0, m = time.time(), s["mac_mirror"](conf, src())
            if m: os.close(m["lock"])
            return m, len(calls.read_text().split()), time.time() - t0
        m, n, took = prep(1)
        ok("checkout falha uma vez: espera 1 s, repete e o preparo passa", m and n == 2 and took >= 1 and fails() == {}, (m, n, took, s["PREP_WHY"]))
        m, n, _ = prep(9); why = s["PREP_WHY"][0]
        ok("checkout falha duas vezes: para na 2ª, com o erro real e o disco livre", m is None and n == 2 and re.fullmatch(r"git checkout: fatal: unable to write new index file \(disco livre: \d+\.\d GB\)", why), (m, n, why))
        m, n, _ = prep(0); ok("checkout normal: uma vez só", m and n == 1, (m, n, s["PREP_WHY"]))

    def ponta_a_ponta():  # o Mac reprova (NO_MAC), a VPS confere: um teste que só falha lá não volta vermelho a quem pediu
        (state / "jobs/4242.json").unlink(missing_ok=True); (state / "config/fast-slots").write_text("1")
        bun_ok.write_text(""); os.close(s["mac_mirror"](conf, src())["lock"]); (state / "jobs/4242.json").unlink()
        (state / "fake-est.json").write_text(json.dumps({"sleep": {"durationS": 60, "memMB": 100, "cpu": 1}, "vitest": {"durationS": 30, "memMB": 100, "cpu": 1}}))
        for k, v in (("fake-cpu", 64), ("fake-load", 141), ("fake-brake.json", '{"cpu": 60, "load": 2.2, "availMB": 200000}')): (state / k).write_text(str(v))  # pressão: 1 rápido por vez
        hold = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--lane", "fast", "sleep", "20"], cwd=repo, env=env, stderr=subprocess.DEVNULL, start_new_session=True)
        try:
            end = time.time() + 20
            while time.time() < end and '"running"' not in ((state / f"jobs/{hold.pid}.json").read_text() if (state / f"jobs/{hold.pid}.json").exists() else ""): time.sleep(0.2)
            r = subprocess.run([str(SCRIPT), "--no-dedupe", "--lane", "fast", "npx", "vitest", "run", "a.test.ts"], cwd=repo, env=env, capture_output=True, text=True, timeout=90)
            ok("vai sozinho ao Mac, falha lá, confere na VPS e devolve o resultado daqui", r.returncode == 0 and f"rodou {t}/mirrors" in r.stdout and f"rodou {repo}" in r.stdout and "conferindo na VPS" in r.stderr, (r.returncode, r.stdout, r.stderr))
        finally:
            if hold.poll() is None: hold.terminate()

    for f in {"escolha": (espelho_quente, quem_vai, quem_fica), "preparo": (npm_e_git, preparo_que_falha, checkout_que_falha), "ponta": (ponta_a_ponta,)}[part]: section(f)

if __name__ == "__main__":
    if len(sys.argv) < 3:  # as partes são independentes: rodam juntas, cada uma com o estado dela
        ps = [subprocess.Popen([sys.executable, __file__, str(SCRIPT), x]) for x in ("escolha", "preparo", "ponta")]
        sys.exit(max(p.wait() for p in ps))
    t = Path(tempfile.mkdtemp(prefix="vh-curto-"))
    try: main(t, sys.argv[2])
    finally:
        subprocess.run(["pkill", "-f", f"{t}"], capture_output=True)
        subprocess.run(["rm", "-rf", str(t)])
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
