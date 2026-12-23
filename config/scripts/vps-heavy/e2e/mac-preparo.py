"""Preparo do espelho no Mac que segurava jobs com a VPS vazia (23/12/2026): VPS com vaga fica com o job, preparo largado quando ela
abre, prazo pela estimativa, commits no pacote daqui, um download por repositório, `ls` com o tempo e fim do processo do lado do Mac.
Sem rede: o `ssh` falso roda o lado do Mac aqui. Uso: python3 mac-preparo.py [caminho do vps-heavy [parte]]; sem parte, todas juntas."""
import json, os, runpy, shutil, signal, subprocess, sys, tempfile, time
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
PARTS = ("pacote", "prazo", "livre", "abriu", "presa"); SLOW = 25
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:700]}"), flush=True)
    if not cond: FAILED.append(name)
def until(f, s):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(0.2)
    return False
FAKE_SSH = r'''#!/usr/bin/env python3
import os, subprocess, sys
if "mac-fake" not in sys.argv: sys.exit(255)
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"], "NO_MAC": "1"}
sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env=env, start_new_session=True).returncode)
'''
# lado do Mac: conta as buscas no origin e, com o arquivo `slow`, demora em toda busca
FAKE_GIT = r'''#!/usr/bin/env bash
if [ -n "$NO_MAC" ]; then case " $* " in *" fetch "*)
  case " $* " in *" origin "*) echo x >> "$T/origin.n";; esac
  if [ -e "$T/slow" ]; then echo $$ >> "$T/slow.pid"; sleep SLOW_S; fi;;
esac; fi
exec "$REAL_GIT" "$@"
'''.replace("SLOW_S", str(SLOW))
# fila do Orca: dá o Mac a quem pode ir; com `so-mac`, não dá vaga na VPS
FAKE_ORCA = r'''#!/usr/bin/env bash
[ "$2" = lease ] || exit 0
case " $* " in *" --mac-capable "*) echo '{"id":"j'$$'","status":"running","host":"mac"}';;
*) if [ -e "$T/so-mac" ]; then echo '{"id":"j'$$'","status":"waiting"}'; else echo '{"id":"j'$$'","status":"running","host":"vps"}'; fi;; esac
exec sleep 120
'''

def main(t, part):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_ = home / ".local/bin"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac / "config", mac / "jobs"): d.mkdir(parents=True, exist_ok=True)
    for d in (state, mac):
        for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000), ("fake-load", 1),
                     ("fake-brake.json", '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":200000,"swapIO":0,"swapPct":0}')): (d / k).write_text(str(v))
    (state / "fake-est.json").write_text(json.dumps({"vitest": {"durationS": 600, "memMB": 500, "cpu": 1}}))
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    for name, body in (("ssh", FAKE_SSH), ("git", FAKE_GIT), ("orca", FAKE_ORCA), ("npx", '#!/usr/bin/env bash\necho "rodou $PWD"\n')):
        (bin_ / name).write_text(body); (bin_ / name).chmod(0o755)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac), "T": str(t),
           "REAL_GIT": shutil.which("git"), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_NATIVE": "1", "VPS_HEAVY_UNKNOWN_GAP_S": "20"}
    env.pop("NO_MAC", None); os.environ.update(env)
    git = lambda *a: subprocess.run([*GIT, *map(str, a)], check=True, capture_output=True, text=True).stdout.strip()
    origin, repo, clone = t / "origin.git", home / "orca/workspaces/app/loja", home / "roots/loja"
    git("init", "-q", "--bare", origin); repo.mkdir(parents=True); git("init", "-q", "-b", "main", repo); git("-C", repo, "remote", "add", "origin", origin)
    def commit(name, text="x\n"): (repo / name).write_text(text); git("-C", repo, "add", "-A"); git("-C", repo, "commit", "-qm", name); return git("-C", repo, "rev-parse", "HEAD")
    commit("a.test.ts"); git("clone", "-q", repo, clone); git("-C", clone, "remote", "set-url", "origin", origin)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"),
              "macLocks": [], "macPrepRetryS": 3, "macProbeGapS": 0, "macCheckTimeoutS": 60, "macMoveAll": False,
              "tune": {"maxCpuPerCore": 1000, "simUseRx": "zz-nunca-casa", "warnS": 0}, "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}
    (state / "config/native.json").write_text(json.dumps(native)); (mac / "config/native.json").write_text(json.dumps({"nativeQueue": False, "brake": {"enabled": False}}))
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))["mac_source"].__globals__; conf = s["native_conf"]()
    argv = ["npx", "vitest", "run", "a.test.ts"]
    src = lambda: s["mac_source"](conf, argv, {"cwd": str(repo), "argv": argv, "command": " ".join(argv), "est": {"samples": 3, "durationS": 600}})
    def mirror(x=None):
        m = s["mac_mirror"](conf, x or src())
        if m: os.close(m["lock"])
        return m and m["target"]["cwd"], s["PREP_WHY"][0]
    fetches = lambda: (t / "origin.n").read_text().count("x") if (t / "origin.n").exists() else 0
    setup = state / "mac-setup.json"
    def prep_took(n):  # tempo do preparo anterior, fixo: a estimativa não depende da carga da máquina
        st = json.loads(setup.read_text())
        for k in st:
            if "/s" in k: st[k]["s"] = n
        setup.write_text(json.dumps(st))
    def slow_alive(): return [p for p in (t / "slow.pid").read_text().split() if os.path.exists(f"/proc/{p}")] if (t / "slow.pid").exists() else []
    procs = []
    def job(*pre, cmd=argv):
        out = open(t / f"out{len(procs)}", "w+"); p = subprocess.Popen([str(SCRIPT), "--no-dedupe", *pre, *cmd], cwd=repo, env=env, stdout=out, stderr=out); procs.append(p); return p, out
    said = lambda o: Path(o.name).read_text()
    ls = lambda: json.loads(subprocess.run([str(SCRIPT), "ls", "--json"], env=env, capture_output=True, text=True).stdout)["jobs"]
    row = lambda p: next((j for j in ls() if j["pid"] == p.pid), {})

    def pacote():
        for i in range(16): commit(f"g{i}", os.urandom(1 << 20).hex())  # 16 MB: com 2, um disco rápido lê em menos de 5 ms e o tempo arredonda para 0
        git("-C", repo, "checkout", "-q", "--detach"); subprocess.run(["bash", "-c", "for i in $(seq 510); do echo \"commit refs/heads/main\ncommitter e <e@e> $i +0000\ndata 1\nc\"; [ $i = 1 ] && echo \"from $(git rev-parse HEAD)\"; echo; done | git fast-import --quiet --force"], cwd=repo, check=True)
        git("-C", repo, "checkout", "-q", "main"); git("-C", repo, "push", "-q", "origin", "main")  # push atualiza refs/remotes/origin/main
        d, why = mirror()
        ok("mais de 500 commits faltando: vão no pacote daqui, sem buscar no origin", d and fetches() == 0 and git("-C", d, "rev-parse", "HEAD") == git("-C", repo, "rev-parse", "HEAD"), (d, why, fetches()))
        prep_took(1); x = src(); ok("o que o espelho já recebeu não conta como falta", x["missB"] == 0 and x["getS"] == 0, (x.get("missB"), x.get("getS")))
        net = json.loads(setup.read_text()).get("_net", {}); ok("a velocidade do envio é medida", net.get("vps", 0) > 0, net)
        big = commit("novo", os.urandom(6 << 20).hex()); st = json.loads(setup.read_text()); st["_net"] = {"vps": 1 << 20}; setup.write_text(json.dumps(st))
        before = x["setupS"]; x = src(); ok("a estimativa soma o que falta baixar", x["getS"] >= 5 and x["setupS"] >= before + 5, (before, x["setupS"], x["getS"]))
        lk = s["try_lock"](f"{state}/mirror-{x['key']}-get.lock"); d, why = mirror(x); os.close(lk)
        ok("outro job já baixa os mesmos commits: este fica na VPS, sem contar falha", d is None and "já baixa" in why and s["prep_fails"]() == {}, (d, why))
        d, why = mirror(); lk = s["try_lock"](f"{state}/mirror-{x['key']}-s0.lock"); st = json.loads(setup.read_text()); st["_auto"] = {"keep": 3}; setup.write_text(json.dumps(st))
        d2, why = mirror(); os.close(lk)
        ok("o segundo espelho pega os commits do primeiro, sem origin", d2 and d2 != d and git("-C", d2, "rev-parse", "HEAD") == big and fetches() == 0, (d, d2, why, fetches()))
        shutil.rmtree(Path(d).parent); shutil.rmtree(Path(d2).parent); commit("mais"); d, why = mirror()
        ok("os espelhos sumiram: a VPS manda tudo de novo", d and git("-C", d, "rev-parse", "HEAD") == git("-C", repo, "rev-parse", "HEAD"), why)

    def prazo():
        mirror(); prep_took(2); commit("b"); (t / "slow").write_text(""); t0 = time.time(); d, why = mirror(); took = time.time() - t0
        ok("preparo que passa de 3 vezes a estimativa é cortado, muito antes de macPrepTimeoutS", d is None and 5 <= took <= 14 and "passou de 6s (estimativa 2s)" in why, (took, why))
        ok("o lado do Mac termina junto", (t / "slow.pid").exists() and until(lambda: not slow_alive(), 5), slow_alive())
        ok("o corte conta como falha do repositório", len(s["prep_fails"]()) == 1, s["prep_fails"]())
        (t / "slow").unlink(); prep_took(20); d, why = mirror(); ok("o preparo seguinte passa: nada ficou travado no espelho", d, why)

    def livre():
        commit("b"); (t / "slow").write_text(""); t0 = time.time(); p, o = job()
        ok("VPS com vaga: o job comum roda aqui, sem preparar o Mac", until(lambda: p.poll() is not None, SLOW - 5) and f"rodou {repo}" in said(o) and not (t / "slow.pid").exists(), (time.time() - t0, said(o)))
        (t / "slow").unlink(); (t / "so-mac").write_text(""); p, o = job()
        ok("VPS cabe, mas a fila do Orca não dá a vaga daqui: aí vai ao Mac", until(lambda: p.poll() is not None, 60) and f"rodou {t}/mirrors" in said(o), said(o))

    def abriu():
        commit("b"); (t / "slow").write_text(""); k, _ = job(cmd=["sleep", "60"]); until(lambda: row(k).get("status") == "running", 10)
        (state / "fake-mem").write_text("100"); p, o = job()
        ok("VPS cheia: prepara o Mac", until(lambda: (t / "slow.pid").exists(), 15), said(o))
        q, o2 = job("--priority", cmd=["npx", "outro", "vitest"]); until(lambda: row(q).get("reason"), 8); a = row(p)
        ok("o ls diz há quanto tempo prepara", "preparando o Mac há " in (a.get("reason") or "") and a["wait"]["code"] == "mac-prep", a.get("reason"))
        (state / "fake-mem").write_text("200000"); t0 = time.time()
        ok("a VPS abriu vaga: larga o preparo e roda aqui", until(lambda: p.poll() is not None, 14) and f"rodou {repo}" in said(o), (time.time() - t0, said(o)))
        ok("cortar o ssh encerra o git do lado do Mac", until(lambda: not slow_alive(), 5), slow_alive())
        ok("largar o preparo não conta como falha", s["prep_fails"]() == {}, s["prep_fails"]())
        ok("o outro job também rodou", until(lambda: q.poll() is not None, 10), said(o2))

    def presa():  # sem histórico, o job que prepara o Mac parecia "subindo" e segurava o seguinte
        commit("b"); (state / "fake-est.json").write_text("{}"); (t / "so-mac").write_text(""); (t / "slow").write_text(""); p, o = job()
        until(lambda: (t / "slow.pid").exists(), 20); q, o2 = job("--priority", cmd=["sh", "-c", "echo aqui; exit 0"])
        until(lambda: (row(q).get("wait") or {}).get("code") == "orca", 8); a = row(q); ok("no ls, quem prepara o Mac não aparece como job subindo que segura o próximo", (a.get("wait") or {}).get("code") == "orca", (a.get("wait"), a.get("reason"), row(p).get("wait")))
        kids = subprocess.run(["pgrep", "-P", str(p.pid), "-f", "mac-fake"], capture_output=True, text=True).stdout.split()
        for k in kids: os.kill(int(k), signal.SIGKILL)
        ok("ssh morto por fora: o git do lado do Mac também termina", kids and until(lambda: not slow_alive(), 5), (kids, slow_alive()))

    try: {"pacote": pacote, "prazo": prazo, "livre": livre, "abriu": abriu, "presa": presa}[part]()
    except Exception as e: ok(part, False, f"{type(e).__name__}: {e}")
    finally:
        for p in procs:
            if p.poll() is None: p.terminate()
        for p in procs:
            try: p.wait(8)
            except subprocess.TimeoutExpired: p.kill()
        for p in slow_alive():
            try: os.kill(int(p), signal.SIGKILL)
            except OSError: pass

if __name__ == "__main__":
    if len(sys.argv) < 3:  # as partes são independentes: rodam juntas, cada uma com o estado dela
        ps = [subprocess.Popen([sys.executable, __file__, str(SCRIPT), x]) for x in PARTS]
        sys.exit(max(p.wait() for p in ps))
    t = Path(tempfile.mkdtemp(prefix="vh-prep-"))
    try: main(t, sys.argv[2])
    finally: os.chdir("/"); shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else f"OK {sys.argv[2]}"); sys.exit(1 if FAILED else 0)
