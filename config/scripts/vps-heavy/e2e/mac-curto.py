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
    for name, body in (("ssh", FAKE_SSH), ("bun", FAKE_BUN), ("git", FAKE_GIT), ("npx", '#!/usr/bin/env bash\necho "rodou $PWD"; case "$*" in *sem-ele*) [ -z "$NO_MAC" ] || exit 127;; esac; [ -z "$NO_MAC" ]\n'),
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
        lock = s["try_lock"](f"{state}/mirror-{x['key']}-s0.lock"); cold = src()["setupS"]; os.close(lock)
        ok("outro espelho do repositório é estimado pelo último criado do zero, não por macColdS", 1 < cold <= total + 1 < conf["macColdS"], (cold, total))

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
        slow = json.loads(old); slow["_cold"] = {src()["key"]: 240}; setup.write_text(json.dumps(slow))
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
        (state / "config/native.json").write_text(json.dumps({**native, "macBackCheckS": 0}))  # nenhuma ida cabe em 2 × 0 s: a que acaba antes da 1ª conferência (5 s) também ensina
        bun_ok.write_text(""); os.close(s["mac_mirror"](conf, src())["lock"]); (state / "jobs/4242.json").unlink()
        (state / "fake-est.json").write_text(json.dumps({"sleep": {"durationS": 60, "memMB": 100, "cpu": 1}, "vitest": {"durationS": 30, "memMB": 100, "cpu": 1}}))
        for k, v in (("fake-cpu", 64), ("fake-load", 141), ("fake-brake.json", '{"cpu": 60, "load": 2.2, "availMB": 200000}')): (state / k).write_text(str(v))  # pressão: 1 rápido por vez
        hold = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--lane", "fast", "sleep", "20"], cwd=repo, env=env, stderr=subprocess.DEVNULL, start_new_session=True)
        try:
            end = time.time() + 20
            while time.time() < end and '"running"' not in ((state / f"jobs/{hold.pid}.json").read_text() if (state / f"jobs/{hold.pid}.json").exists() else ""): time.sleep(0.2)
            r = subprocess.run([str(SCRIPT), "--no-dedupe", "--lane", "fast", "npx", "vitest", "run", "a.test.ts"], cwd=repo, env=env, capture_output=True, text=True, timeout=90)
            ok("vai sozinho ao Mac, falha lá, confere na VPS e devolve o resultado daqui", r.returncode == 0 and f"rodou {t}/mirrors" in r.stdout and f"rodou {repo}" in r.stdout and "conferindo na VPS" in r.stderr, (r.returncode, r.stdout, r.stderr))
            rows = [json.loads(l) for l in (state / "history.jsonl").read_text().splitlines()]
            ok("ida de segundos também ensina a duração no Mac", any(r.get("kind") == "mac-run" and r["rc"] == 1 for r in rows), [r.get("kind") for r in rows])
        finally:
            if hold.poll() is None: hold.terminate()

    def pesado_que_falha():  # a falha de lá pode ser de lá: 127 não pode voltar como resultado final
        (state / "jobs/4242.json").unlink(missing_ok=True); (state / "config/max-jobs").write_text("1"); bun_ok.write_text("")
        os.close(s["mac_mirror"](conf, src())["lock"]); (state / "jobs/4242.json").unlink()
        (state / "fake-est.json").write_text(json.dumps({"sleep": {"durationS": 90, "memMB": 100, "cpu": 1}, "vitest": {"durationS": 130, "memMB": 100, "cpu": 1}}))
        (state / "config/native.json").write_text(json.dumps({**native, "macMoveAll": True, "macPrepRetryS": 1, "tune": {**native["tune"], "shortExtra": 0}, "brake": {**native["brake"], "shortBypass": False}}))
        hold = subprocess.Popen([str(SCRIPT), "--no-dedupe", "sleep", "120"], cwd=repo, env=env, stderr=subprocess.DEVNULL, start_new_session=True)
        try:
            end = time.time() + 20
            while time.time() < end and '"running"' not in ((state / f"jobs/{hold.pid}.json").read_text() if (state / f"jobs/{hold.pid}.json").exists() else ""): time.sleep(0.2)
            ps = [subprocess.Popen([str(SCRIPT), "--no-dedupe", "npx", "vitest", "run", x], cwd=repo, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for x in ("a.test.ts", "sem-ele.test.ts")]
            def there(p): f = state / f"jobs/{p.pid}.json"; return f.exists() and '"moved"' in f.read_text()
            left, end = list(ps), time.time() + 60
            while left and time.time() < end: left = [p for p in left if not there(p) and p.poll() is None]; time.sleep(0.1)
            os.killpg(hold.pid, 15)  # os dois já foram: a vaga daqui abre para a conferência
            for x, p in zip(("falha comum", "código 127"), ps):
                out, err = p.communicate(timeout=80)
                ok(f"pesado que foi ao Mac, {x}: a VPS dá o veredito", p.returncode == 0 and f"rodou {t}/mirrors" in out and f"rodou {repo}" in out, (p.returncode, out, err))
            bad = json.loads((state / "mac-bad.json").read_text()) if (state / "mac-bad.json").exists() else {}
            ok("os dois ficam marcados: não gastam outra ida", len(bad) == 2, bad)
        finally:
            if hold.poll() is None: hold.terminate()

    def recusa_antes():  # o que não pode rodar lá é recusado antes, sem gastar a viagem
        pid = os.getpid()
        def vai(*argv, cwd=repo):
            why = []; d = {**job(600, argv), "pid": pid, "cwd": str(cwd), "lane": None}
            return bool(s["mac_source"](conf, list(argv), d, why, timed=True)) or (why or ["?"])[0]
        teste = ("npx", "vitest", "run", "a.test.ts")
        def com(**kw):
            os.environ.update(kw)
            try: return vai(*teste)
            finally: [os.environ.pop(k) for k in kw]
        ok("sem serviço local: vai", vai(*teste) is True, vai(*teste))
        w = com(TEST_DATABASE_URL="postgres://eu:s3nha@127.0.0.1:5439/x")
        ok("variável aponta para o banco daqui: fica, com o nome e sem o valor", "TEST_DATABASE_URL" in str(w) and "s3nha" not in str(w) and "5439" not in str(w), w)
        ok("host sozinho também", "DB_HOST" in str(com(DB_HOST="localhost")))
        ok("IPv6 também", "CACHE" in str(com(CACHE="redis://[::1]:6379")))
        ok("banco em outra máquina: vai", com(TEST_DATABASE_URL="postgres://eu@db.example.invalid:5432/x") is True)
        ok("proxy local e nome parecido não seguram", com(HTTPS_PROXY="http://127.0.0.1:8080", SITE="https://localhost.example.invalid/") is True)
        os.environ["TEST_REDIS_URL"] = "redis://127.0.0.1:6399"
        ok("tsc não usa serviço: vai", vai("npx", "tsc", "--noEmit") is True, vai("npx", "tsc", "--noEmit"))
        p = subprocess.Popen(["sleep", "30"], env={**os.environ}); del os.environ["TEST_REDIS_URL"]; time.sleep(0.5)
        ok("lido do processo do job, não de quem pergunta", s["local_env"]({"pid": p.pid}) == "TEST_REDIS_URL" or not s["LINUX"], [s["local_env"]({"pid": p.pid}), p.poll()]); p.kill()
        (repo / ".gitignore").write_text("out/\nnode_modules/\n.env\n"); (repo / "sub").mkdir()
        for f in ("out/job.test.sh", "novo.test.sh", "node_modules/x.test.js", ".env", "../vizinha/x.test.sh"): (repo / f).parent.mkdir(exist_ok=True); (repo / f).write_text("true\n")
        ok("script ignorado pelo git: fica", "ignorado pelo git" in str(vai("bash", "out/job.test.sh")), vai("bash", "out/job.test.sh"))
        ok("pelo caminho absoluto também", "ignorado pelo git" in str(vai("bash", f"{repo}/out/job.test.sh")))
        ok("depois de um cd também", "ignorado pelo git" in str(vai("bash", "-c", "cd sub && bash ../out/job.test.sh")))
        ok("caminho relativo para fora da worktree: fica", "fora da worktree" in str(vai("bash", "../vizinha/x.test.sh")), vai("bash", "../vizinha/x.test.sh"))
        ok(".env citado: fica, como segredo", "parece segredo" in str(vai("npx", "vitest", "--env-file", "./.env")), vai("npx", "vitest", "--env-file", "./.env"))
        ok("arquivo novo, fora do .gitignore: vai", vai("bash", "novo.test.sh") is True, vai("bash", "novo.test.sh"))
        ok("node_modules: vai, a instalação de lá cria", vai("node", "node_modules/x.test.js") is True, vai("node", "node_modules/x.test.js"))
        for c in ("npm run test out > out/log.txt", "rm -rf out/ && npm run test", "npx eslint --cache-location out/job.test.sh a.ts"): ok(f"só escreve ou apaga na pasta ignorada: vai ({c})", vai("bash", "-c", c) is True, vai("bash", "-c", c))

    def programa_de_fora():  # o script do job chama um programa que só existe aqui
        pid = os.getpid(); (repo / "agente").mkdir(); (repo / "scripts").mkdir()
        def vai(*argv):
            why = []; d = {**job(600, argv), "pid": pid, "lane": None}
            return bool(s["mac_source"](conf, list(argv), d, why, timed=True)) or (why or ["?"])[0]
        fora = t / "venv"; (fora / "bin").mkdir(parents=True); (fora / "bin/python").write_text("#!/bin/sh\n"); (fora / "bin/python").chmod(0o755)
        (repo / ".gitignore").write_text("agente/.venv\nnode_modules/\n")
        def script(nome, corpo): (repo / f"scripts/{nome}").write_text("#!/usr/bin/env bash\n" + corpo)
        script("tela.sh", 'RAIZ=x\n(\n  cd "$RAIZ/agente"\n  exec env -i A=1 \\\n    .venv/bin/python -m app\n)\nnpx playwright test\n')
        script("fora.sh", 'shift\n"$@"\n')
        cmd = ("scripts/fora.sh", "run", "--", "bash", "-c", "true; exec scripts/tela.sh test")
        ok("o programa também não existe aqui: não é motivo", vai(*cmd) is True, vai(*cmd))
        os.symlink(fora, repo / "agente/.venv")
        w = str(vai(*cmd)); ok("programa ignorado pelo git, chamado por um script do script: fica, com o nome", ".venv/bin/python: um script do job usa e não cria" in w, w)
        w = str(vai("agente/.venv/bin/python", "-m", "pytest", "test")); ok("citado no comando, por dentro de um link: fica", "ignorado pelo git" in w, w)
        ok("o aviso ao enfileirar diz o conserto", "faça o script criar .venv/bin/python" in str(s["mac_stay"](conf, list(cmd), job(600, cmd))), s["mac_stay"](conf, list(cmd), job(600, cmd)))
        script("cria.sh", "cd agente\n[[ -x .venv/bin/python ]] || python3 -m venv .venv\n.venv/bin/python -m pytest test\n")
        ok("o script cria a venv quando falta: vai", vai("bash", "scripts/cria.sh") is True, vai("bash", "scripts/cria.sh"))
        script("cria2.sh", "cd agente\npython3 -m venv .venv\n.venv/bin/pip install -r x.txt\n.venv/bin/python -m pytest test\n")
        ok("o script cria a venv antes de instalar e rodar: vai", vai("bash", "scripts/cria2.sh") is True, vai("bash", "scripts/cria2.sh"))
        (repo / "raiz.sh").write_text("agente/.venv/bin/python -m pytest test\n")
        w = str(vai("bash", "raiz.sh")); ok("script sem pasta no nome também é lido", "usa e não cria" in w, w)
        script("nota.sh", "# usa agente/.venv/bin/python\nnpx vitest run test\n")
        ok("só citado num comentário: vai", vai("bash", "scripts/nota.sh") is True, vai("bash", "scripts/nota.sh"))
        (repo / "agente/.venv").unlink(); (repo / "agente/.venv").mkdir(); (repo / "agente/.venv/pyvenv.cfg").write_text("")
        for d in ("agente/.venv/bin", "agente/bin"): (repo / d).mkdir(); (repo / d / "python").write_text("#!/bin/sh\n"); (repo / d / "python").chmod(0o755)
        (repo / ".gitignore").write_text("agente/.venv/\nagente/bin/\nnode_modules/\n")
        w = str(vai("bash", "raiz.sh")); ok("venv em pasta de verdade, que ninguém cria: fica", "usa e não cria" in w, w)
        ok("a mesma venv, criada pelo script: vai", vai("bash", "scripts/cria2.sh") is True, vai("bash", "scripts/cria2.sh"))
        (repo / "agente/.venv/bin/python").unlink(); (repo / "agente/.venv/bin/python").symlink_to("/bin/sh")
        ok("a venv comum, com o python por link do sistema, criada pelo script: vai", vai("bash", "scripts/cria2.sh") is True, vai("bash", "scripts/cria2.sh"))
        w = str(vai("bash", "raiz.sh")); ok("a mesma, que ninguém cria: fica", "usa e não cria" in w, w)
        script("gera.sh", "make\nagente/bin/python -m pytest test\n"); ok("saída de build que já existe aqui: vai", vai("bash", "scripts/gera.sh") is True, vai("bash", "scripts/gera.sh"))
        subprocess.run(["rm", "-rf", repo / "agente", repo / "raiz.sh"])

    def familia():  # comandos parecidos que só falham no Mac não gastam uma ida cada um
        def vai(arq):
            why = []; a = ["npx", "vitest", "run", "--bail", arq]
            return bool(s["mac_source"](conf, a, {**job(600, a), "lane": None}, why, timed=True)) or (why or ["?"])[0]
        base = s["repo_key"]("git@example.invalid:time/caixinha.git"); bad, hist = state / "mac-bad.json", state / "history.jsonl"
        marca = lambda *arqs: bad.write_text(json.dumps({f"{base}  npx vitest run --bail {a}": time.time() for a in arqs}))
        marca("a.test.ts"); ok("um só comando falhou: o parecido ainda tenta", vai("z.test.ts") is True, vai("z.test.ts"))
        marca(*(f"{x}.test.ts" for x in "ab")); ok("dois diferentes falharam e nenhum passou: fica, com o motivo", "parecidos" in str(vai("z.test.ts")), vai("z.test.ts"))
        hist.write_text(json.dumps({"kind": "mac-run", "rc": 0, "k": "npx vitest run --bail y.test.ts", "proj": "app", "cwd": str(repo.parent / "outra-worktree")}) + "\n")
        ok("um da família já passou lá: vai", vai("z.test.ts") is True, vai("z.test.ts")); hist.unlink()
        fam = lambda feitos, cmd: s["mac_kin_bad"](conf, "r", "", cmd, str(repo)) if bad.write_text(json.dumps({f"r  {x}": time.time() for x in feitos})) else None
        ok("outro script do mesmo gerenciador não é da família", not fam(("pnpm run e2e:a", "pnpm run e2e:b"), "pnpm run lint"))
        ok("outro arquivo do mesmo interpretador não é da família", not fam((".venv/bin/python a.py", ".venv/bin/python b.py"), ".venv/bin/python c.py"))
        ok("outro texto de `bash -c` não é da família", not fam(("bash -c a", "bash -c b"), "bash -c c"))
        ok("o mesmo script com outros arquivos é da família", fam(("scripts/t.sh a", "scripts/t.sh b"), "scripts/t.sh c") is True)
        hist.write_text(json.dumps({"kind": "mac-run", "rc": 0, "k": "scripts/t.sh {playwright,test} d", "proj": "app", "cwd": str(repo)}) + "\n")
        ok("o sucesso do script no Mac conta, com a chave do histórico", not fam(("scripts/t.sh a", "scripts/t.sh b"), "scripts/t.sh c")); bad.unlink(); hist.unlink()

    def motivos():  # a vez de sondar, a previsão sob reserva e o motivo no histórico
        espera = lambda: job(600, lane=None, lastWait="cpu")
        probe, ler = state / "mac-probe.json", lambda: json.loads((state / "jobs/4242.json").read_text())
        s["vps_start"] = lambda *_: time.time() + 9000; bun_ok.write_text(""); com = {**conf, "macProbeGapS": 60}
        job(600, ("sh", "-c", "npx vitest run && npm run deploy"), lane=None, lastWait="cpu")
        probe.unlink(missing_ok=True); s["mac_move"]("4242", com)
        ok("quem não pode ir não gasta a vez de sondar dos outros", not probe.exists())
        espera(); probe.write_text(json.dumps({"t": time.time()})); r = s["mac_move"]("4242", com)
        ok("perdeu a vez: tenta de novo no próximo intervalo, não depois da espera longa", r == (None, None) and s.get("MAC_TURN") == [True])
        probe.unlink(); r = s["mac_move"]("4242", com); ok("a vez é dele: vai", r[0] and s.get("MAC_TURN") == [False] and probe.exists(), r)
        job(600, lane=None, lastWait="ramp")
        for _ in range(3): s["mac_move"]("4242", conf)
        for hora in ("10:15", "10:16"): s["mac_book"]("4242", conf, None, f"termina antes aqui (VPS ~{hora})")
        w = ler()["macWhys"]; ok("cada motivo entra uma vez, sem contar a hora", len(w) == 2 and "ramp" in w[0] and "10:15" in w[1], w)
        ok("o motivo vai na linha do histórico", s["job_facts"](ler())["macWhy"] == w)
        ok("sem espera nem motivo, a linha não ganha campo", "macWhy" not in s["job_facts"]({}))
        s["running_jobs"] = lambda: [running(5)]; s["fast_pressure"] = lambda: []; s["fast_slots"] = lambda: 1; job(lastWait="starve")
        s["starve_hold"] = lambda d, run=None: {"code": "starve", "pid": 7001}; s["vps_start"] = lambda p, now: now + 500 if str(p) == "7001" else now
        ini = s["fast_start"]("4242", time.time()) - time.time()
        ok("rápido preso pela reserva: a previsão é o começo do dono dela, não a primeira vaga", 490 < ini < 510, ini)
        s["fast_slots"] = lambda: 2; ini = s["fast_start"]("4242", time.time()) - time.time()
        ok("com vaga rápida livre, a reserva não conta", ini < 490, ini)
        s["mac_source"] = lambda *a, **k: a[3].append("Mac não respondeu à sonda"); espera(); probe.unlink(missing_ok=True); s["mac_move"]("4242", com)
        ok("Mac fora do ar: a sonda sem resposta também gasta o intervalo", probe.exists())

    def juntos():  # vários a caminho: a folga do Mac desconta quem ainda não chegou
        for f in list((state / "jobs").iterdir()) + list((state / "move").iterdir()): f.unlink()
        s["vps_start"] = lambda *_: time.time() + 9000; bun_ok.write_text(""); book = lambda p, r: s["mac_book"](str(p), conf, *r)
        kids = [subprocess.Popen(["sleep", "60"]) for _ in range(6)]
        try:
            def fila(n, **kw):
                for f in list((state / "jobs").iterdir()) + list((state / "move").iterdir()): f.unlink()
                for k in kids[:n]: (state / f"jobs/{k.pid}.json").write_text(json.dumps({**job(600, lane=None, lastWait="cpu", **kw), "pid": k.pid}))
                (state / "jobs/4242.json").unlink(missing_ok=True); (state / "mac-probe.json").unlink(missing_ok=True)
                return [book(k.pid, s["mac_move"](str(k.pid), conf)) for k in kids[:n]]
            gone = lambda rs: sum(bool(q) for q, _ in rs)
            rs = fila(3); ok("Mac com lugar: os três vão, sem esperar um pelo outro", gone(rs) == 3, rs)
            (mac / "fake-mem").write_text("9999"); free = json.loads(subprocess.run([str(SCRIPT), "ls", "--json"], capture_output=True, text=True, env={**env, "HEAVY_STATE_DIR": str(mac), "VPS_HEAVY_NATIVE": "0"}).stdout)["capacity"]["freeMB"]
            est = {"samples": 3, "durationS": 600, "memMB": int(free / 3.5), "cpu": 1}
            rs = fila(5, est=est); ok("memória para três: vão três, nunca cinco", gone(rs) == 3 and rs[-1][1] == "Mac sem folga: memória baixa", rs)
            (mac / "fake-mem").write_text("200000"); (mac / "config/max-jobs").write_text("2")
            rs = fila(4); ok("duas vagas no Mac: vão dois", gone(rs) == 2 and "fila do Mac cheia" in rs[-1][1], rs)
            (mac / "config/max-jobs").unlink()
            a, b = kids[0].pid, kids[1].pid; fila(0)
            for p in (a, b): (state / f"jobs/{p}.json").write_text(json.dumps({**job(600, lane=None, lastWait="cpu", macWhy="motivo velho"), "pid": p}))
            (state / "jobs/4242.json").unlink(); ra = s["mac_move"](str(a), conf); (state / "mac-probe.json").unlink(); rb = s["mac_move"](str(b), conf)
            ok("os dois contaram antes de marcar: só um vai, o outro refaz a conta", book(a, ra)[0] and book(b, rb)[0] is None, (ra, rb))
            why = lambda p: json.loads((state / f"jobs/{p}.json").read_text())["macWhy"]
            ok("o motivo velho sai do ls: um foi, o outro diz o motivo de agora", why(a) is None and "nesta conferência" in why(b), (why(a), why(b)))
            sim = [{**job(600, ("maestro", "test", "x")), "pid": a}]
            s["tune"] = (lambda t0: lambda k: "maestro" if k == "simUseRx" else t0(k))(s["tune"])
            ok("dois simuladores nunca vão juntos", "simulador" in str(s["mac_ready"](conf, "mac-fake", 1, sim=True, going=sim)))
        finally: [k.kill() for k in kids]

    for f in {"escolha": (espelho_quente, quem_vai, quem_fica), "preparo": (npm_e_git, preparo_que_falha, checkout_que_falha), "ponta": (ponta_a_ponta,), "pesado": (pesado_que_falha,), "ida": (recusa_antes, juntos), "motivo": (programa_de_fora, familia, motivos)}[part]: section(f)

if __name__ == "__main__":
    if len(sys.argv) < 3:  # as partes são independentes: rodam juntas, cada uma com o estado dela
        ps = [subprocess.Popen([sys.executable, __file__, str(SCRIPT), x]) for x in ("escolha", "preparo", "ponta", "pesado", "ida", "motivo")]
        sys.exit(max(p.wait() for p in ps))
    t = Path(tempfile.mkdtemp(prefix="vh-curto-"))
    try: main(t, sys.argv[2])
    finally:
        subprocess.run(["pkill", "-f", f"{t}"], capture_output=True)
        subprocess.run(["rm", "-rf", str(t)])
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
