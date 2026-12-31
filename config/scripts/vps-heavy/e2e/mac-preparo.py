"""Preparo do espelho no Mac que segurava jobs com a VPS vazia (23/12/2026): VPS com vaga fica com o job, preparo largado quando ela
abre, prazo pela estimativa, commits no pacote daqui, um download por repositório, `ls` com o tempo e fim do processo do lado do Mac.
Limpeza dos espelhos: teto total, limite por repositório, nunca um em uso, espelho que sumiu e sobra de preparo morto.
Sem rede: o `ssh` falso roda o lado do Mac aqui. Uso: python3 mac-preparo.py [caminho do vps-heavy [parte]]; sem parte, todas juntas."""
import fcntl, json, os, runpy, shutil, signal, socket, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
PARTS = ("pacote", "prazo", "livre", "abriu", "larga", "partes", "presa", "teto", "sobra", "rota"); SLOW = 25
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
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"], "NO_MAC": "1", "PYTHONPATH": os.environ["T"] + "/py"}
slow = os.environ["T"] + "/slow-net"  # bytes por segundo de cada conexão
if "part2" in sys.argv[-1] and os.path.exists(os.environ["T"] + "/sem-parte"): sys.exit("sem disco")
if "part3" in sys.argv[-1] and os.path.exists(cai := os.environ["T"] + "/cai"): os.remove(cai); subprocess.run(["bash", "-c", sys.argv[-1]], env=env, input=os.read(0, 1 << 19)); sys.exit(255)  # a conexão cai no meio
if not os.path.exists(slow) or os.fstat(0).st_size < 1 << 20: sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env=env, start_new_session=True).returncode)
import time
p = subprocess.Popen(["bash", "-c", sys.argv[-1]], env=env, start_new_session=True, stdin=subprocess.PIPE)
while (b := os.read(0, int(open(slow).read()) // 10)): p.stdin.write(b); p.stdin.flush(); time.sleep(.1)
p.stdin.close(); sys.exit(p.wait())
'''
# disco do Mac com tamanho fixo (arquivo `disk`, em MB): o livre cai quando os espelhos crescem
FAKE_DISK = r'''import os, shutil, time, types
def usage(p, real=shutil.disk_usage):
    try: total = int(open(os.environ["T"] + "/disk").read())
    except OSError: return real(p)
    used = sum(int(open(os.path.join(d, "vh-own")).read()) for d, _, n in os.walk(os.environ["T"] + "/mirrors") if "vh-own" in n)
    return types.SimpleNamespace(free=(total - used) << 20)
shutil.disk_usage = usage
def rmtree(p, *a, real=shutil.rmtree, **k):  # arquivo `slow-rm`: apagar demora
    if ".lixo" in str(p) and os.path.exists(os.environ["T"] + "/slow-rm"): time.sleep(5)
    real(p, *a, **k)
shutil.rmtree = rmtree
'''
# lado do Mac: conta as buscas no origin e, com o arquivo `slow`, demora em toda busca
FAKE_GIT = r'''#!/usr/bin/env bash
if [ -n "$NO_MAC" ]; then case " $* " in *" fetch "*)
  case " $* " in *" origin "*) echo x >> "$T/origin.n";; esac
  if [ -e "$T/slow" ]; then echo $$ >> "$T/slow.pid"; sleep SLOW_S; fi;;
esac; fi
exec "$REAL_GIT" "$@"
'''.replace("SLOW_S", str(SLOW))
# fila do Orca: com `so-mac`, não dá vaga
FAKE_ORCA = r'''#!/usr/bin/env bash
[ "$2" = lease ] || exit 0
[ -e "$T/orca-lenta" ] && sleep 4
if [ -e "$T/so-mac" ]; then echo '{"id":"j'$$'","status":"waiting"}'; else echo '{"id":"j'$$'","status":"running"}'; fi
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
    (t / "py").mkdir(); (t / "py/sitecustomize.py").write_text(FAKE_DISK)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac), "T": str(t),
           "REAL_GIT": shutil.which("git"), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_NATIVE": "1", "VPS_HEAVY_UNKNOWN_GAP_S": "20"}
    env.pop("NO_MAC", None); os.environ.update(env)
    git = lambda *a: subprocess.run([*GIT, *map(str, a)], check=True, capture_output=True, text=True).stdout.strip()
    origin, repo, clone = t / "origin.git", home / "orca/workspaces/app/loja", home / "roots/loja"
    git("init", "-q", "--bare", origin); repo.mkdir(parents=True); git("init", "-q", "-b", "main", repo); git("-C", repo, "remote", "add", "origin", origin)
    def commit(name, text="x\n"): (repo / name).write_text(text); git("-C", repo, "add", "-A"); git("-C", repo, "commit", "-qm", name); return git("-C", repo, "rev-parse", "HEAD")
    commit("a.test.ts"); git("clone", "-q", repo, clone); git("-C", clone, "remote", "set-url", "origin", origin)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"),
              "macLocks": [], "macPrepRetryS": 3, "macProbeGapS": 1, "macCheckTimeoutS": 60,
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
            if "/s" in k: st[k]["s"] = st[k]["w"] = n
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
        shutil.rmtree(Path(d).parent); shutil.rmtree(Path(d2).parent); commit("mais"); prep_took(20); d, why = mirror()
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

    def abriu():
        commit("b"); (t / "slow").write_text(""); k, _ = job("--here", cmd=["sleep", "60"]); until(lambda: row(k).get("status") == "running", 10)
        (state / "fake-mem").write_text("100"); p, o = job()
        ok("VPS cheia: prepara o Mac", until(lambda: (t / "slow.pid").exists(), 15), said(o))
        q, o2 = job("--here", "--priority", cmd=["sh", "-c", "echo aqui; exit 0"]); until(lambda: row(q).get("reason"), 8); a = row(p)
        ok("o ls diz há quanto tempo prepara", "preparando o Mac há " in (a.get("reason") or "") and a["wait"]["code"] == "mac-prep", a.get("reason"))
        with open(s["HIST"], "a") as f: f.write(json.dumps({"t": int(time.time()), "kind": "mac-run", "k": "outro", "runS": 60, "vpsS": 600}) + "\n")
        (state / "fake-mem").write_text("200000"); t0 = time.time()
        ok("a VPS abriu vaga no meio do preparo, mas o Mac ainda termina antes: não larga, termina no Mac", until(lambda: p.poll() is not None, SLOW + 40) and f"rodou {t}/mirrors" in said(o) and f"rodou {repo}" not in said(o), (time.time() - t0, said(o)))
        ok("a vaga que abriu aqui é de quem está na fila", until(lambda: q.poll() is not None, 25), (row(q).get("reason"), row(q).get("wait"), row(p).get("wait"), said(o2)))

    def rate(bps, age=0):
        st = json.loads(setup.read_text()) if setup.exists() else {}
        st["_net"] = {"vps": bps, "vpsAt": time.time() - age}; setup.write_text(json.dumps(st))

    def larga():  # a rede é lenta de verdade, e a VPS abre vaga: pelo que este envio mediu, rodar aqui termina antes
        mirror(); prep_took(15); rate(34000); commit("grande", os.urandom(8 << 20).hex()); (t / "slow-net").write_text("50000"); (state / "fake-est.json").write_text(json.dumps({"vitest": {"durationS": 5, "memMB": 500, "cpu": 1}}))
        k, _ = job("--here", cmd=["sleep", "60"]); until(lambda: row(k).get("status") == "running", 10); (state / "fake-mem").write_text("100"); p, o = job()
        going = lambda: subprocess.run(["pgrep", "-f", f"{t}/mirrors"], capture_output=True, text=True).stdout.split()
        ok("VPS cheia: começa a enviar", until(going, 15), said(o)); time.sleep(4); ok("sem vaga aqui, o envio lento segue", going() and p.poll() is None and "larg" not in said(o), said(o))
        (t / "orca-lenta").write_text(""); (state / "fake-mem").write_text("200000"); ok("abriu vaga aqui e o resto do envio demora mais que o job: larga e roda aqui, sem ir de novo enquanto a fila do Orca responde", until(lambda: p.poll() is not None, 25) and f"rodou {repo}" in said(o), said(o))
        ok("largar mata o envio e limpa o parcial no Mac", until(lambda: not going() and not list((t / "mirrors").glob("*/*/*/tmp*")), 5), (going(), list((t / "mirrors").glob("*/*/*"))))
        ok("largar não conta como falha, e o registro diz por quê", s["prep_fails"]() == {} and '"ev": "mac-drop"' in (state / "brake.log").read_text() and "falhou" not in said(o), said(o))
        net = json.loads(setup.read_text())["_net"]["vps"]; ok("a próxima previsão usa a velocidade medida neste envio", 200000 < net < 500000, net)
        (t / "slow-net").write_text("250000"); d, why = mirror(); v = next(v for x, v in json.loads(setup.read_text()).items() if "/s" in x); ok("o preparo seguinte passa, e o tempo do envio não conta como custo fixo do espelho", d and v["s"] >= 5 and v["w"] <= v["s"] - 3, (d, why, v))

    def partes():  # a rota limita cada conexão: o pacote vai em partes, ao mesmo tempo
        mirror(); prep_took(60); rate(34000); body = os.urandom(8 << 20).hex(); commit("grande", body); (t / "slow-net").write_text("300000"); (t / "cai").write_text(""); d, why = mirror(); net = json.loads(setup.read_text())["_net"]["vps"]
        print(f"envio medido: {net} B/s", flush=True)
        ok("cada conexão a 300 KB/s: o envio passa de 3 vezes isso, mesmo com uma que cai no meio", d and net > 900000, (d, why, net))
        ok("o conteúdo chega inteiro, e as partes saem do Mac", d and (Path(d) / "grande").read_text() == body and not (t / "cai").exists() and not list(root.glob("*/*/tmp*")), (d, why))
        ok("a taxa recuperada volta ao envio simples", s["send_count"](8 << 20) == 1)
        rate(34000); (t / "sem-parte").write_text(""); commit("outro", os.urandom(8 << 20).hex()); prep_took(60); t0 = time.time(); d, why = mirror()
        ok("parte que nunca passa: desiste com o motivo, bem antes do prazo", d is None and "envio em partes: sem disco" in why and time.time() - t0 < 60 and until(lambda: not list(root.glob("*/*/tmp*")), 5), (time.time() - t0, why))

    def presa():  # sem histórico, o job que prepara o Mac parecia "subindo" e segurava o seguinte
        commit("b"); (state / "fake-est.json").write_text("{}"); (t / "so-mac").write_text(""); (t / "slow").write_text(""); p, o = job()
        until(lambda: (t / "slow.pid").exists(), 20); q, o2 = job("--here", "--priority", cmd=["sh", "-c", "echo aqui; exit 0"])
        until(lambda: (row(q).get("wait") or {}).get("code") == "orca", 8); a = row(q); ok("no ls, quem prepara o Mac não aparece como job subindo que segura o próximo", (a.get("wait") or {}).get("code") == "orca", (a.get("wait"), a.get("reason"), row(p).get("wait")))
        kids = subprocess.run(["pgrep", "-P", str(p.pid), "-f", "mac-fake"], capture_output=True, text=True).stdout.split()
        for k in kids: os.kill(int(k), signal.SIGKILL)
        ok("ssh morto por fora: o git do lado do Mac também termina", kids and until(lambda: not slow_alive(), 5), (kids, slow_alive()))

    def rota():  # rota longa que perde pacote: o controle comum freia a cada perda, e o envio leva vinte vezes mais
        def count(**settings):
            (state / "config/native.json").write_text(json.dumps({**native, "tune": {**native["tune"], **settings}}))
            return s["send_count"](8 << 20)
        ok("sem medida, envio simples", count() == 1)
        rate(2000000); ok("rota rápida: simples, salvo se forçado", count() == 1 and count(macSplitKBps=-1) == 8)
        rate(34000); ok("rota lenta: partes, salvo se desligado ou abaixo do limiar configurado", count() == 8 and count(macSplitKBps=0) == 1 and count(macSplitKBps=20) == 1)
        net = {}; s["record_send"](net, 34000, 700)
        ok("a instalação não renova a medida", time.time() - net["vpsAt"] >= 700)
        s["record_send"](net, 2000000); s["record_send"](net, 34000, 60)
        ok("preparo que acaba depois não apaga medida mais recente", net["vps"] == 2000000)
        rate(34000, 700); ok("medida velha não vale além da janela", count() == 1 and count(macSplitTtlS=800) == 8)
        ok("pacote pequeno não se divide", s["send_count"](1 << 20) == 1)
        real = shutil.which("ssh", path=env["PATH"].split(":", 1)[1]); cfg = t / "ssh.cfg"; cfg.write_text("Host *\n")
        free, few = t / "cc", t / "cc-sem"; free.write_text("reno cubic bbr\n"); few.write_text("reno cubic\n")
        (bin_ / "ssh").write_text(f'#!/bin/sh\n[ "$1" = -G ] && exec {real} -F {cfg} "$@"\necho "$*" >> {t}/ssh.log\nexit 1\n')
        opts = s["send_opts"]; got = opts("mac-fake", str(free)); ok("com bbr liberado, o envio pede bbr", "ProxyUseFdpass=yes" in got and "bbr" in " ".join(got), got)
        ok("sem bbr nesta máquina: o ssh de sempre", opts("mac-fake", str(few)) == [] and opts("mac-fake", str(t / "nada")) == [])
        for line in ("ProxyJump outro", "ProxyCommand nc %h %p", "BindAddress 127.0.0.9", "BindInterface lo", "AddressFamily inet", "CanonicalizeHostname yes"): cfg.write_text(f"Host *\n  {line}\n"); ok(f"{line.split()[0]} do dono fica como está", opts("mac-fake", str(free)) == [])
        cfg.write_text("Host *\n"); s["send_opts"] = lambda alias: opts(alias, str(free))
        with tempfile.TemporaryFile() as pack: s["prep_ssh"]("mac-fake", {"timeout": 9}, pack, time.time() + 9)
        ok("o envio do preparo usa essa conexão", "ProxyUseFdpass=yes" in (t / "ssh.log").read_text(), (t / "ssh.log").read_text()[:300])
        (t / "job").mkdir(); (t / "job/socket.py").write_text("raise SystemExit(9)\n")
        with socket.create_server(("127.0.0.1", 0)) as srv:
            line = got[-1].split("=", 1)[1].replace("%h", "127.0.0.1").replace("%p", str(srv.getsockname()[1]))  # a linha inteira, com as aspas, como o ssh a entrega ao shell
            for cc, want in (("reno", b"reno"), ("nenhum", None)):
                a, b = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM); rc = subprocess.run(["sh", "-c", "exec " + line.removesuffix("bbr") + cc], stdout=b, stderr=subprocess.DEVNULL, cwd=t / "job", timeout=20).returncode; b.close()
                fds = socket.recv_fds(a, 1, 1)[1]; has = None
                if fds: c = socket.socket(fileno=fds[0]); peer, _ = srv.accept(); c.sendall(b"oi"); has = peer.recv(2) == b"oi" and c.getblocking() and c.getsockopt(socket.IPPROTO_TCP, socket.TCP_CONGESTION, 16).rstrip(b"\0")
                ok(f"o ssh recebe a conexão pronta ({cc}), mesmo com um socket.py na pasta do job", rc == 0 and has and want in (None, has), (rc, has))

    root = t / "mirrors"
    def hold(k): return s["try_lock"](f"{state}/mirror-{k.replace('/', '-')}.lock")
    def many(n):  # n espelhos do repositório, do mais antigo (s0) ao mais novo, parados há horas
        key, locks = src()["key"], []
        for i in range(n):
            d, why = mirror(); st = json.loads(setup.read_text()); st["_auto"] = {"keep": n}; st[f"{key}/s{i}"]["at"] = int(time.time()) - n + i; setup.write_text(json.dumps(st)); locks.append(hold(f"{key}/s{i}"))
            if not d or f"/{key}/s{i}/" not in d + "/": raise RuntimeError(f"espelho {i}: {d} {why}")
        for l in locks: os.close(l)
        settled(); age(key, n); return key
    def age(key, n):
        for i in range(n):
            if (root / key / f"s{i}").exists(): os.utime(root / key / f"s{i}", (time.time() - (9 - i) * 3600,) * 2)
    names = lambda key: sorted(p.name for p in (root / key).iterdir()) if (root / key).exists() else []
    def settled(): return until(lambda: not list((root / ".lixo").glob("*")) and all((g / "vh-own").exists() for g in root.glob("*/*/*/.git") if (g / "index").exists()), 10)

    def teto():
        (state / "config/native.json").write_text(json.dumps({**native, "tune": {**native["tune"], "macMirrorIdleKeep": 0}}))  # teto total isolado do limite de ociosos por repo
        commit("grande.bin", os.urandom(2 << 20).hex()); git("-C", clone, "pull", "-q", repo, "main")
        key = many(5); one = int((root / key / "s0/origin/.git/vh-own").read_text())
        ok("o tamanho conta só o que apagar libera: os objetos ligados ao clone ficam fora", 4 <= one <= 5, one)
        (t / "disk").write_text(str(one * 10)); conf["macMirrorDiskShare"] = 0.3  # teto: 3 espelhos
        (t / "slow-rm").write_text("")
        with open(root / key / "s0/origin/.git/vh-busy") as f:
            fcntl.flock(f, fcntl.LOCK_SH); lk = hold(f"{key}/s1"); d, why = mirror(); os.close(lk)
            ok("passou do teto: sai o usado há mais tempo, nunca o de um job no Mac nem o que um job daqui segura", d and names(key) == ["s0", "s1", "s4"], (names(key), why))
        ok("o job não espera apagar", len(list((root / ".lixo").iterdir())) == 2, names(key))
        mirror(); ok("o que ainda está sendo apagado não encolhe o teto", names(key) == ["s0", "s1", "s4"], names(key)); (t / "slow-rm").unlink(); settled()
        age(key, 5); (t / "disk").write_text(str(one * 7)); mirror()
        ok("o teto não cresce com os espelhos: disco menor, menos espelhos, e o solto sai", names(key) == ["s1", "s4"], names(key))
        live = json.loads(setup.read_text()); ok("a VPS sabe quais sumiram", {k for k, v in live.items() if v.get("gone")} == {f"{key}/s{i}" for i in (0, 2, 3)}, live)
        (t / "disk").unlink(); conf["macMirrorMaxGB"] = 0.001; age(key, 5); mirror(); ok("teto do painel menor que um espelho: fica só o do job", names(key) == ["s4"], names(key))
        ok("o que saiu é apagado do disco sem segurar o job", settled(), list((root / ".lixo").glob("*")))

        conf["macMirrorMaxGB"] = 0; subprocess.run(["cp", "-a", root / key, root / "outrorepo"], check=True); os.utime(root / "outrorepo/s4", (time.time() - 9 * 3600,) * 2)
        lk = hold(f"{key}/s4"); st = json.loads(setup.read_text()); st["_auto"] = {"keep": 2}; setup.write_text(json.dumps(st)); d2, why = mirror(); os.close(lk); settled(); age(key, 5)
        ok("os espelhos vivos ocupados: cria outro, até o limite", len(names(key)) == 2, (names(key), why)); conf["macMirrorKeep"] = 1; d, why = mirror()
        ok("macMirrorKeep vale por repositório: sai o excedente deste e fica o do outro", len(names(key)) == 1 and names("outrorepo") == ["s4"], (names(key), names("outrorepo"), why))
        conf["macMirrorKeep"] = 0; st = json.loads(setup.read_text()); mine = f"{key}/{names(key)[0]}"; st[mine]["stamp"] = "outras dependências"; setup.write_text(json.dumps(st)); d, why = mirror()
        ok("um livre de outras dependências vale mais que recriar um que sumiu", d and f"/{mine}/" in d and len(names(key)) == 1, (d, why, names(key)))
        st = json.loads(setup.read_text()); st = {**{k: v for k, v in st.items() if "/" not in k}, "_auto": {"keep": 2}, **{f"{key}/s{i}": st[mine] for i in (4, 5)}}; setup.write_text(json.dumps(st))
        locks = [hold(f"{key}/s{i}") for i in (4, 5)]; lk, k = s["mirror_slot"](conf, src()); [os.close(x) for x in [*locks, lk] if x is not None]
        ok("no limite do repositório com todos em uso: não cria outro", k is None, k)

    def sobra():
        d, why = mirror(); key = src()["key"]; st = json.loads(setup.read_text()); st["_auto"] = {"keep": 2}; setup.write_text(json.dumps(st)); settled()
        lk = hold(f"{key}/s0"); commit("b"); (t / "slow").write_text(""); x = src()
        p = subprocess.Popen([sys.executable, "-c", f"import runpy,json,sys; s=runpy.run_path({str(SCRIPT)!r})['mac_mirror'].__globals__; s['mac_mirror'](s['native_conf'](), json.loads(sys.argv[1]))", json.dumps(x)], stderr=subprocess.DEVNULL); procs.append(p)
        started = until(lambda: (t / "slow.pid").exists(), 15); os.killpg(os.getpgid(int((t / "slow.pid").read_text().split()[0])), signal.SIGKILL); p.wait(10); (t / "slow").unlink(); os.close(lk)
        half = root / key / "s1"; ok("preparo morto deixa a sobra (.git, tmp e vh-busy)", started and (half / "origin/.git/vh-busy").exists() and not (half / "origin/.git/index").exists() and list(half.glob("tmp*")), names(key))
        other = root / "outrorepo/s0"; other.parent.mkdir(); subprocess.run(["cp", "-a", root / key / "s0", other], check=True); (other / "tmpvelho").mkdir(); (other / "tmpvelho/head.bundle").write_text("x"); then = time.time() - 3600; os.utime(other, (then, then))
        lk = hold(f"{key}/s1"); d, why = mirror(); ok("sobra que um job daqui ainda segura: fica", d and "/s0/" in d and half.exists(), (d, why)); os.close(lk)
        d, why = mirror(); ok("sobra sem dono: sai", d and not half.exists() and names(key) == ["s0"], (names(key), why))
        ok("pacote de preparo morto num espelho bom: sai só ele, e a data do último uso fica", (other / "origin/a.test.ts").exists() and not (other / "tmpvelho").exists() and abs(other.stat().st_mtime - then) < 2, list(other.iterdir()))
        for x in ("travado/s0", "recente/s0"): (root / x / "app/.git").mkdir(parents=True); os.utime(root / x, (then, then))
        os.utime(root / "recente/s0", (time.time() + 60,) * 2); fd = os.open(root / "travado/s0", os.O_RDONLY); fcntl.flock(fd, fcntl.LOCK_EX); mirror()
        ok("preparo que ainda não criou o vh-busy: a trava da pasta e a data do uso seguram", names("travado") == names("recente") == ["s0"], (names("travado"), names("recente"))); os.close(fd)
        mirror(); ok("solta a trava, a sobra sai", names("travado") == [] and names("recente") == ["s0"], (names("travado"), names("recente")))
        st = json.loads(setup.read_text()); x = {**src(), "install": [{"dir": "", "cmd": "true", "stamp": "novo"}], "stamp": "novo"}; st[f"{key}/s0"]["s"] = st[f"{key}/s0"]["w"] = 1; setup.write_text(json.dumps({k: v for k, v in st.items() if k == f"{key}/s0"}))
        lim = lambda k: s["prep_limit"](conf, {**x, "setupS": 1}, k); ok("espelho que vai instalar tem prazo de preparo frio, mesmo com a estimativa de um quente", lim(f"{key}/s0") == lim(f"{key}/s7") == min(conf["macPrepTimeoutS"], 3 * conf["macColdS"]), (lim(f"{key}/s0"), lim(f"{key}/s7")))
        settled(); d, why = mirror(); ok("o espelho limpo continua servindo", d and git("-C", d, "rev-parse", "HEAD") == git("-C", repo, "rev-parse", "HEAD"), why)

    try: {"teto": teto, "sobra": sobra, "pacote": pacote, "prazo": prazo, "livre": livre, "abriu": abriu, "larga": larga, "partes": partes, "presa": presa, "rota": rota}[part]()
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
