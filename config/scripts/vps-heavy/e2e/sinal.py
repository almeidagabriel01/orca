"""Sinal no wrapper com o job rodando: todos os processos do job terminam, e só então a vaga é solta.
Uso: python3 sinal.py [caminho do vps-heavy] [regex dos casos]"""
import json, os, re, shlex, shutil, signal, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED, GRACE, LINUX = [], 3, sys.platform == "linux"

def running(pid):  # zumbi não conta
    r = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    return bool(r) and not r.startswith("Z")
def until(fn, s=20):
    end = time.time() + s
    while time.time() < end:
        if v := fn(): return v
        time.sleep(0.05)
    raise AssertionError(f"não aconteceu em {s} s")

class Job:
    def __init__(self, body, names, scope, tune=None, flags=(), extra=None, nohup=False, dedupe=False):
        self.t = Path(tempfile.mkdtemp(prefix="sinal-")); q = self.t / "state"; (q / "config").mkdir(parents=True); self.q = q
        (q / "config/max-jobs").write_text("6")
        (q / "config/native.json").write_text(json.dumps({"brake": {"enabled": scope, "cgroup": scope}, "tune": {"unknownGapS": 0, "autoMax": False, "reapEveryS": 0, "stopGraceS": GRACE, **(tune or {})}}))
        (self.t / "job.sh").write_text("#!/usr/bin/env bash\nexport D=" + shlex.quote(str(self.t)) + "\n" + body); self.err = open(self.t / "err", "w+")
        self.env = {**{k: v for k, v in os.environ.items() if not k.startswith("VH_")}, "HEAVY_STATE_DIR": str(q), "VPS_HEAVY_NATIVE": "0", "HOME": str(self.t), "PATH": f"{self.t}/bin:{os.environ['PATH']}", **(extra or {})}
        (self.t / "bin").mkdir(); (self.t / "bin/ps").write_text('#!/bin/sh\n[ ! -e "$HOME/lento" ] || sleep "$(cat "$HOME/lento")"\nexec /bin/ps "$@"\n'); (self.t / "bin/ps").chmod(0o755)
        self.p = subprocess.Popen([str(SCRIPT), *([] if dedupe else ["--no-dedupe"]), *flags, "bash", str(self.t / "job.sh")], cwd=self.t, env=self.env, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=self.err, start_new_session=True, preexec_fn=lambda: signal.signal(signal.SIGHUP, signal.SIG_IGN if nohup else signal.SIG_DFL))
        try: self.pids = {n: int(until(lambda: (self.t / n).exists() and (self.t / n).read_text().strip())) for n in names}
        except AssertionError: said = (self.t / "err").read_text()[-300:]; self.close(); raise AssertionError("o job não começou: " + said)
    def alive(self): return sorted(n for n, p in self.pids.items() if running(p))
    def held(self): return (self.q / f"jobs/{self.p.pid}.json").exists()
    def finish(self, limit=15):  # (código, s); a vaga nunca solta com processo vivo
        t0 = time.time()
        while self.p.poll() is None:
            if time.time() - t0 > limit: raise AssertionError(f"o wrapper não saiu em {limit} s; vivos: {self.alive()}")
            free = not self.held(); left = self.alive() if free else []
            assert not left, f"vaga solta com {left} vivos"
            time.sleep(0.02)
        left = self.alive(); assert not left, f"o wrapper saiu e {left} seguem vivos"
        return self.p.returncode, time.time() - t0
    def cli(self, *a): return subprocess.run([str(SCRIPT), *a], env=self.env, capture_output=True, text=True, timeout=60, cwd=self.t)
    def close(self):
        for p in [*getattr(self, "pids", {}).values(), self.p.pid]:
            try: os.kill(p, signal.SIGKILL)
            except OSError: pass
        self.p.wait(); self.err.close(); shutil.rmtree(self.t, ignore_errors=True)

def check(name, fn):
    if len(sys.argv) > 2 and not re.search(sys.argv[2], name): return
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:400]}", flush=True)
def case(name, body, names, then, scopes=(True, False), **kw):
    for scope in scopes:
        if scope and not SCOPES: continue
        def go():
            j = Job(body, names, scope, **kw)
            try: then(j, scope)
            finally: j.close()
        check(name + (" (com escopo)" if scope else " (sem escopo, como no macOS)"), go)
SCOPES = LINUX and shutil.which("systemd-run") and subprocess.run(["systemd-run", "--user", "--scope", "--quiet", "--collect", "true"], stdin=subprocess.DEVNULL, capture_output=True,
                                                                   env={**os.environ, "XDG_RUNTIME_DIR": os.environ.get("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")}).returncode == 0

put = lambda n: f"echo $$ > $D/{n}.t; mv $D/{n}.t $D/{n}; "
nap = "while :; do sleep 0.2; done"
sub = lambda n, body: f"bash -c {shlex.quote(put(n) + body)}"
SETSID = "python3 -c 'import os,sys; os.setsid(); os.execvp(sys.argv[1], sys.argv[1:])' "
LONE = "python3 -c 'import os,sys; os.fork() and os._exit(0); os.setsid(); os.execvp(sys.argv[1], sys.argv[1:])' "  # órfão em outra sessão
sig = lambda n: (lambda j, _s: (j.p.send_signal(n), 0)[1])

def family(j, _s):  # o relato: o primeiro processo morre e os outros seguem
    j.p.send_signal(signal.SIGTERM); rc, s = j.finish(); assert rc == 143 and s < GRACE, (rc, s)
def main():
    grand = sub("filho", sub("neto", nap) + " & " + nap)
    for n in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        def by(j, _s, n=n): j.p.send_signal(n); rc, s = j.finish(); assert rc == 128 + n, rc
        case(f"{n.name}: filho e neto terminam antes de a vaga soltar", put("lider") + "trap - INT\n" + grand + " & wait", ["lider", "filho", "neto"], by)
    case("neto em outra sessão termina junto", put("lider") + sub("filho", SETSID + sub("neto", nap) + " & " + nap) + " & wait", ["lider", "filho", "neto"], family)
    def lone(j, scope):
        if not scope: until(lambda: "cpuS" in json.loads((j.q / f"jobs/{j.p.pid}.json").read_text())); time.sleep(0.3)  # sem escopo, só o que uma amostra viu preso ao job
        family(j, scope)
    case("órfão em outra sessão termina junto", put("lider") + LONE + sub("orfao", nap) + "\n" + nap, ["lider", "orfao"], lone, (True,))
    case("órfão visto por uma amostra termina junto", put("lider") + sub("filho", SETSID + sub("neto", nap) + " & sleep 4; exit 0") + "\n" + put("solto") + nap, ["lider", "filho", "neto", "solto"], lone)
    def stubborn(j, _s): j.p.send_signal(signal.SIGTERM); rc, s = j.finish(); assert rc == 143 and s >= GRACE - 0.3, (rc, s)
    case("líder e neto que ignoram o SIGTERM são forçados depois do prazo", "trap '' TERM\n" + put("lider") + sub("filho", nap) + " & " + nap, ["lider", "filho"], stubborn)
    def child_deaf(j, _s): j.p.send_signal(signal.SIGTERM); rc, s = j.finish(); assert rc == 143 and s >= GRACE - 0.3, (rc, s)
    case("neto que ignora o SIGTERM: a vaga espera por ele", put("lider") + sub("filho", "trap '' TERM; " + sub("neto", "trap '' TERM; " + nap) + " & " + nap) + " & wait", ["lider", "filho", "neto"], child_deaf)
    def cleans(j, _s):
        j.p.send_signal(signal.SIGTERM); rc, _ = j.finish(); assert rc == 7 and (j.t / "limpo").exists(), rc
    case("líder que limpa no SIGTERM termina a limpeza, e o código é o dele", "trap 'sleep 1.5; touch $D/limpo; exit 7' TERM\n" + put("lider") + sub("filho", nap), ["lider", "filho"], cleans)
    def twice(j, _s): j.p.send_signal(signal.SIGTERM); time.sleep(0.6); j.p.send_signal(signal.SIGHUP); rc, _ = j.finish(); assert rc == 7 and (j.t / "limpo").exists(), rc
    case("um segundo sinal não corta a limpeza do líder", "trap 'bash -c \"sleep 1.5; touch $D/limpo\"; exit 7' TERM\ntrap : HUP\n" + put("lider") + sub("filho", nap), ["lider", "filho"], twice)
    def ctrl_c(j, _s): j.p.send_signal(signal.SIGINT); rc, _ = j.finish(); assert rc == 130 and not (j.t / "proximo").exists(), rc
    case("SIGINT: o script não segue para o próximo comando", put("lider") + sub("filho", "exec sleep 60") + "\ntouch $D/proximo", ["lider", "filho"], ctrl_c)
    case("processo do job que só cita o serviço no texto termina", put("lider") + sub("filho", ": GradleDaemon; " + nap) + " & wait", ["lider", "filho"], family, (False,))
    def int_clean(j, _s): j.p.send_signal(signal.SIGINT); rc, _ = j.finish(); assert rc == 130 and (j.t / "limpo").exists(), rc
    case("SIGINT: a limpeza de um filho não é cortada quando o líder sai", put("lider") + "python3 -c 'import os,signal,sys,time; signal.signal(2, lambda *a: (time.sleep(1), open(os.environ[\"D\"]+\"/limpo\",\"w\"), os._exit(0))); open(os.environ[\"D\"]+\"/filho\",\"w\").write(str(os.getpid())); time.sleep(60)' & wait", ["lider", "filho"], int_clean)
    def nohup(j, _s): j.p.send_signal(signal.SIGHUP); time.sleep(1); assert j.p.poll() is None and j.alive() == ["filho", "lider"], j.alive(); family(j, _s)
    case("nohup: o SIGHUP segue ignorado", put("lider") + sub("filho", nap) + " & wait", ["lider", "filho"], nohup, (False,), nohup=True)
    def shared(j, _s): rc = (j.p.send_signal(signal.SIGTERM), j.p.wait(15))[1]; assert rc == 143 and j.alive() == ["servico"], (rc, j.alive())
    case("serviço que outro job pode usar (adb, Gradle) fica", put("lider") + LONE + "bash -c " + shlex.quote("exec -a java bash -c " + shlex.quote(put("servico") + nap) + " GradleDaemon") + "\n" + nap, ["lider", "servico"], shared, (True,))
    sampled = lambda j: until(lambda: "cpuS" in json.loads((j.q / f"jobs/{j.p.pid}.json").read_text()))
    def quick(j, _s):  # o segundo sinal chega com a lista de processos ainda sendo lida
        (j.t / "lento").write_text("0.5"); j.p.send_signal(signal.SIGTERM); time.sleep(0.1); j.p.send_signal(signal.SIGTERM); time.sleep(0.1); j.p.send_signal(signal.SIGHUP); rc, _ = j.finish(); assert rc == 143, rc
    case("sinais colados: nenhum processo fica", put("lider") + grand + " & wait", ["lider", "filho", "neto"], quick)
    def slow(j, _s): (j.t / "lento").write_text("7"); j.p.send_signal(signal.SIGTERM); until(lambda: not j.alive(), 45); assert j.held(), "vaga solta antes"; (j.t / "lento").unlink(); rc, _ = j.finish(60); assert rc == 143, rc
    case("ps lento: os processos do job seguem reconhecidos", put("lider") + sub("filho", nap) + " & wait", ["lider", "filho"], slow, (False,))
    def late(j, _s):  # a amostra seguinte ao sinal ainda usa a lista de antes de `novo` nascer
        sampled(j); snap = next(j.q.rglob("snap.json")); os.utime(snap, (time.time() + 60,) * 2); (j.t / "vai").touch()
        j.pids["novo"] = int(until(lambda: (j.t / "novo").exists() and (j.t / "novo").read_text().strip())); j.p.send_signal(signal.SIGTERM); rc, _ = j.finish(30); assert rc == 7, rc
    case("processo novo que só o sinal viu não é esquecido", "trap 'sleep 7; exit 7' TERM\n" + put("lider") + "until [ -e $D/vai ]; do sleep 0.1; done\n" + sub("novo", "trap '' TERM; " + nap) + " & wait; wait", ["lider"], late, (False,), tune={"stopGraceS": 10})
    def moving(j, _s):
        (j.q / "move").mkdir(exist_ok=True); (j.q / f"move/{j.p.pid}").write_text(json.dumps({"peer": "nenhum", "alias": "nenhum.invalid", "hostname": "nenhum", "cwd": "/nada"})); j.p.send_signal(signal.SIGTERM); rc, _ = j.finish(); assert rc == 143, rc
        assert (j.t / "vezes").read_text() == "x", "rodou de novo"
    case("sinal durante a mudança de host encerra o job", "printf x >> $D/vezes\n" + put("lider") + sub("filho", nap) + " & wait", ["lider", "filho"], moving)
    def after(j, _s):  # o líder já saiu e um filho segura a saída
        sampled(j); until(lambda: not running(j.pids["lider"])); time.sleep(0.5); assert j.p.poll() is None, "o wrapper já saiu"
        j.p.send_signal(signal.SIGTERM); j.finish()
    case("sinal logo depois de o líder sair: a vaga espera o filho", put("lider") + sub("filho", "trap '' TERM; " + nap) + " &\nsleep 4", ["lider", "filho"], after, dedupe=True)
    def stopped(j, _s): os.kill(j.pids["filho"], signal.SIGSTOP); time.sleep(0.2); family(j, _s)
    case("filho parado por SIGSTOP recebe o sinal e sai", put("lider") + sub("filho", nap) + " & wait", ["lider", "filho"], stopped)
    def paused(j, _s):
        until(lambda: "cpuS" in json.loads((j.q / f"jobs/{j.p.pid}.json").read_text())); r = j.cli("pause", str(j.p.pid)); assert r.returncode == 0, r.stderr; family(j, _s)
    case("job pausado pela fila sai", put("lider") + sub("filho", nap) + " & wait", ["lider", "filho"], paused)
    def stop(j, _s): r = j.cli("stop", str(j.p.pid)); assert r.returncode == 0, r.stderr; rc, _ = j.finish(); assert rc == 143, rc
    case("stop: a vaga também espera o neto que ignora o SIGTERM", put("lider") + sub("filho", "trap '' TERM; " + nap) + " & wait", ["lider", "filho"], lambda j, s: stop_watch(j))
    case("stop: o órfão em outra sessão termina junto", put("lider") + LONE + sub("orfao", nap) + "\n" + nap, ["lider", "orfao"], stop, (True,))
    def early(j, _s):  # o comando morre antes de o wrapper olhar o escopo dele
        c = subprocess.Popen([str(SCRIPT), "stop", str(j.p.pid)], env=j.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try: until(lambda: not running(j.pids["lider"])); os.kill(j.p.pid, signal.SIGCONT); rc, _ = j.finish(); assert rc == 143, rc
        finally: c.wait()
    case("stop logo no começo: o órfão em outra sessão termina junto", "kill -STOP $PPID\n" + put("lider") + LONE + sub("orfao", nap) + "\n" + nap, ["lider", "orfao"], early, (True,))
    def daemon(j, _s): rc = until(lambda: j.p.poll() is not None and [j.p.returncode]); assert rc == [0] and j.alive() == ["fica"], (rc, j.alive())
    case("sem sinal, o processo que o job deixa em segundo plano segue vivo", LONE + sub("fica", nap) + " > /dev/null 2>&1\nuntil [ -e $D/fica ]; do sleep 0.1; done; sleep 0.5", ["fica"], daemon)
    case("--exclusive: o sinal encerra tudo do mesmo jeito", put("lider") + grand + " & wait", ["lider", "filho", "neto"], family, (False,), flags=("--exclusive",))
    # job que veio de outro host: a entrada é o ssh, e o sinal chega por ela
    away = dict(flags=("--moved-from", "origem"), extra={"VH_PAIR": "origem/x:1:1:auto"})
    def said_stop(j, _s): j.p.stdin.write(b"stop\n"); j.p.stdin.flush(); rc, _ = j.finish(); assert rc == 143, rc
    case("vindo de outro host: o stop de lá espera o neto que ignora o SIGTERM", put("lider") + sub("filho", "trap '' TERM; " + nap) + " & wait", ["lider", "filho"], said_stop, **away)
    def cut(j, _s): j.p.stdin.close(); rc, _ = j.finish(40); assert rc == 143, rc  # SIGKILL no wrapper de lá fecha a entrada
    case("vindo de outro host: o wrapper de lá morreu, e tudo termina aqui", put("lider") + grand + " & wait", ["lider", "filho", "neto"], cut, (False,), **away)
def stop_watch(j):
    c = subprocess.Popen([str(SCRIPT), "stop", str(j.p.pid)], env=j.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try: rc, _ = j.finish(); assert rc == 143, rc
    finally: c.wait()

def swallowed():  # o sinal chega enquanto o Python solta um objeto (open(...).read() sem with): a exceção do tratador some ali, e o job em espera seguia na fila
    t = Path(tempfile.mkdtemp(prefix="sinal-")); q = t / "state"; (q / "config").mkdir(parents=True); (t / "py").mkdir(); p = None
    (q / "config/max-jobs").write_text("1"); (q / "config/native.json").write_text(json.dumps({"brake": {"enabled": False, "cgroup": False}, "tune": {"unknownGapS": 0, "autoMax": False, "reapEveryS": 0}}))
    (t / "py/sitecustomize.py").write_text("""import os, signal, time
class Solto:
    def __del__(self): os.kill(os.getpid(), signal.SIGTERM); time.monotonic()
def sleep(s, real=time.sleep):
    if os.path.exists(os.environ["HOME"] + "/ja"): os.remove(os.environ["HOME"] + "/ja"); Solto()
    real(s)
time.sleep = sleep
""")
    env = {**{k: v for k, v in os.environ.items() if not k.startswith("VH_")}, "HEAVY_STATE_DIR": str(q), "VPS_HEAVY_NATIVE": "0", "HOME": str(t)}
    run = lambda extra, *c: subprocess.Popen([str(SCRIPT), "--no-dedupe", "--group", "g", *c], cwd=t, env={**env, **extra}, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    status = lambda p: json.loads((q / f"jobs/{p.pid}.json").read_text())["status"] if (q / f"jobs/{p.pid}.json").exists() else ""
    first = run({}, "sleep", "60")
    try:
        until(lambda: status(first) == "running"); p = run({"PYTHONPATH": str(t / "py")}, "sleep", "61"); until(lambda: status(p) == "waiting")
        (t / "ja").write_text(""); assert p.wait(15) == 143 and not (t / "ja").exists() and not (q / f"jobs/{p.pid}.json").exists(), p.returncode
    finally:
        for x in filter(None, (p, first)): x.terminate() if x is first else x.kill(); x.wait()
        shutil.rmtree(t, ignore_errors=True)

if __name__ == "__main__":
    main()
    check("job em espera: o sinal que o Python engole também encerra", swallowed)
    print(f"falhas: {len(FAILED)}"); sys.exit(bool(FAILED))
