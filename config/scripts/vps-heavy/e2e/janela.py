"""Janela dos exclusivos: desligada por padrão; ligada, o exclusivo espera fora dela sem segurar ninguém, `run-now` passa e o
mesmo exclusivo no mesmo commit não roda duas vezes. Sem rede, cgroup ou carga real. Uso: python3 janela.py [vps-heavy]"""
import json, os, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED, CHILDREN = [], []

def wait_for(predicate):
    until = time.monotonic() + 30
    while not predicate():
        if time.monotonic() > until: raise TimeoutError("condição não chegou")
        time.sleep(.1)

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:400]}", flush=True)

def main(root):
    state, repo, tools = root / "state", root / "repo", root / "bin"
    for d in (state / "config", repo, tools): d.mkdir(parents=True)
    hour = time.localtime().tm_hour
    OPEN, CLOSED, OFF = (hour, (hour + 2) % 24), ((hour + 3) % 24, (hour + 5) % 24), (0, 0)
    def window(hours=None, **tune):
        t = {"unknownGapS": 0, "sessionMaxWaiting": 0, "exclusiveMaxWaitS": 86400, **tune}
        if hours: t.update(exclusiveFromH=hours[0], exclusiveToH=hours[1])
        (state / "config/native.json").write_text(json.dumps({"offload": False, "brake": {"enabled": False}, "tune": t}))
    (state / "config/max-jobs").write_text("1")
    for name, value in (("fake-mem", 30000), ("fake-cpu", 1), ("fake-total-mb", 32000), ("fake-ncpu", 12)): (state / name).write_text(str(value))
    (tools / "suite").write_text(f'#!/bin/sh\necho x >> {root}/runs\necho "suite $(cat {repo}/a.ts)"\nexit "$(cat {repo}/rc)"\n')
    (tools / "suite").chmod(0o700)
    (repo / "a.ts").write_text("1"); (repo / "rc").write_text("0")
    def git(*a): subprocess.run(["git", "-C", str(repo), "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", *a], check=True, capture_output=True)
    git("init", "-q"); git("add", "-A"); git("commit", "-qm", "um")
    env = {"PATH": f"{tools}:{os.environ['PATH']}", "HOME": str(root), "LANG": "C.UTF-8", "HEAVY_STATE_DIR": str(state), "VPS_HEAVY_NATIVE": "0", "ORCA_BACKGROUND_LAUNCH": "1"}
    runs = lambda: len((root / "runs").read_text().split()) if (root / "runs").exists() else 0
    def launch(*args):
        p = subprocess.Popen([str(SCRIPT), *args], cwd=repo, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        CHILDREN.append(p)
        return p
    def done(p):
        out, err = p.communicate(timeout=40)
        return p.returncode, out.decode(), err.decode()
    def row(p):
        try: return json.loads((state / "jobs" / f"{p.pid}.json").read_text())
        except (OSError, ValueError): return {}
    def listed(p):
        got = json.loads(subprocess.run([str(SCRIPT), "ls", "--json"], capture_output=True, text=True, env=env, check=True).stdout)["jobs"]
        return next(j for j in got if j["pid"] == p.pid)

    def off():
        window()
        assert done(launch("--exclusive", "suite", "desligada"))[:2] == (0, "suite 1\n")
    check("desligada por padrão: o exclusivo roda na hora", off)

    def closed():
        window(CLOSED, waitS=2)
        x = launch("--exclusive", "suite", "fechada"); wait_for(lambda: row(x).get("status") == "waiting")
        before = runs()
        assert done(launch("suite", "comum"))[:2] == (0, "suite 1\n") and runs() == before + 1, "o comum não pode esperar o exclusivo da janela"
        time.sleep(4)  # passou o prazo de espera (2 s): a janela não conta nele
        assert x.poll() is None and runs() == before + 1, (x.poll(), runs())
        j = listed(x)
        hhmm = f"{CLOSED[0]:02d}:00"
        assert j["wait"]["code"] == "window" and hhmm in j["reason"] and j["etaS"] > 3600, (j["wait"], j["reason"], j["etaS"])
        assert hhmm in subprocess.run([str(SCRIPT), "ls"], capture_output=True, text=True, env=env, check=True).stdout
        subprocess.run([str(SCRIPT), "run-now", str(x.pid)], env=env, check=True)
        assert done(x)[:2] == (0, "suite 1\n") and runs() == before + 2
    check("fora da janela: espera sem segurar ninguém, o ls diz a hora e o run-now passa", closed)

    def once():
        window(OPEN)
        before = runs()
        first = done(launch("--exclusive", "suite", "uma-vez"))
        second = done(launch("--exclusive", "suite", "uma-vez"))
        assert first[:2] == second[:2] == (0, "suite 1\n") and runs() == before + 1 and "não roda de novo" in second[2], (first, second, runs())
        assert done(launch("--exclusive", "--no-dedupe", "suite", "uma-vez"))[0] == 0 and runs() == before + 2, "--no-dedupe roda"
        (repo / "a.ts").write_text("2"); git("commit", "-qam", "dois")
        assert done(launch("--exclusive", "suite", "uma-vez"))[:2] == (0, "suite 2\n") and runs() == before + 3, "commit novo roda"
    check("mesmo exclusivo no mesmo commit roda uma vez", once)

    def failed_too():
        (repo / "rc").write_text("3"); git("commit", "-qam", "falha")
        before = runs()
        assert done(launch("--exclusive", "suite", "falha"))[0] == 3
        rc, out, err = done(launch("--exclusive", "suite", "falha"))
        assert rc == 3 and runs() == before + 1 and "não roda de novo" in err, (rc, runs(), err)
        (repo / "rc").write_text("0"); git("commit", "-qam", "volta")
    check("a falha também vale para o commit: para repetir, --no-dedupe", failed_too)

    def queued_elsewhere():  # outra worktree do mesmo commit: espera a janela e não roda de novo quando ela abre
        other = root / "outra"
        git("worktree", "add", "-q", "--detach", str(other))
        window(CLOSED)
        before = runs()
        a = launch("--exclusive", "suite", "duas-pastas")
        b = subprocess.Popen([str(SCRIPT), "--exclusive", "suite", "duas-pastas"], cwd=other, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        CHILDREN.append(b)
        wait_for(lambda: row(a).get("status") == "waiting" and row(b).get("status") == "waiting")
        window(OPEN)
        ra, rb = done(a), done(b)
        assert ra[0] == rb[0] == 0 and runs() == before + 1, (ra, rb, runs())
    check("dois pedidos do mesmo commit em pastas diferentes rodam uma vez", queued_elsewhere)

    def commit_moves():  # o código mudou enquanto esperava: a chave é a de quando roda
        window(CLOSED)
        before = runs()
        x = launch("--exclusive", "suite", "anda"); wait_for(lambda: row(x).get("status") == "waiting")
        (repo / "a.ts").write_text("9"); git("commit", "-qam", "andou")
        window(OPEN)
        assert done(x)[:2] == (0, "suite 9\n")
        git("revert", "--no-edit", "HEAD"); git("reset", "-q", "--soft", "HEAD~1"); git("reset", "-q", "--hard", "HEAD~1")  # volta ao commit de antes
        old = done(launch("--exclusive", "suite", "anda"))
        assert "não roda de novo" not in old[2] and runs() == before + 2, (old, runs())
    check("commit que mudou na espera não leva o resultado para o anterior", commit_moves)

    def outside_script():
        window(OPEN)
        script = root / "medir.sh"
        script.write_text("echo um\n")
        assert done(launch("--exclusive", "bash", str(script)))[1] == "um\n"
        script.write_text("echo dois\n")
        assert done(launch("--exclusive", "bash", str(script)))[1] == "dois\n"
    check("script de fora reescrito roda de novo", outside_script)

    def interrupted():  # quem trata o sinal e sai 1 não grava falha no commit
        window(OPEN)
        (tools / "trata").write_text(f"#!/bin/sh\ntrap 'exit 1' TERM\necho x >> {root}/runs\nfor i in $(seq 40); do sleep 0.2; done\necho inteiro\n"); (tools / "trata").chmod(0o700)
        before = runs()
        x = launch("--exclusive", "trata"); wait_for(lambda: runs() == before + 1)
        x.terminate(); done(x)
        r = done(launch("--exclusive", "trata"))
        assert r[1] == "inteiro\n" and runs() == before + 2, (r, runs())
    check("parado no meio não vale para o commit", interrupted)

    FAR = 3600  # o padrão: a janela CLOSED abre em mais de 2 h
    def refused(r):
        rc, out, err = r
        hours = f"das {CLOSED[0]:02d}:00 às {CLOSED[1]:02d}:00"
        assert rc == 78 and not out and "não rodou" in err and hours in err and "automação" in err and "--no-window" in err, r
    def far_away():
        window(CLOSED, exclusiveMaxWaitS=FAR)
        before = runs()
        refused(done(launch("--exclusive", "suite", "longe")))
        assert runs() == before and not list((state / "jobs").glob("*.json")), "não pode entrar na fila"
        rc, out, err = done(launch("--exclusive", "--no-window", "suite", "longe"))
        assert rc == 0 and runs() == before + 1, (rc, out, err)
        again = done(launch("--exclusive", "suite", "longe"))  # já rodou neste commit: devolve, sem recusar nem rodar
        assert again[0] == 0 and "não roda de novo" in again[2] and runs() == before + 1, again
    check("longe da janela sai na hora com código próprio; --no-window roda; o do commit é devolvido", far_away)

    def near():  # a janela abre na próxima hora cheia: menos que o limite, espera como antes
        t = time.localtime()
        if t.tm_min == 59 and t.tm_sec > 45: time.sleep(61 - t.tm_sec)  # longe da virada da hora
        h = time.localtime().tm_hour
        window(((h + 1) % 24, (h + 2) % 24), exclusiveMaxWaitS=FAR)
        x = launch("--exclusive", "suite", "perto"); wait_for(lambda: row(x).get("status") == "waiting")
        time.sleep(2)
        assert x.poll() is None, x.poll()
        x.terminate(); done(x)
    check("perto da janela espera", near)

    def closes_while_waiting():  # pedido dentro da janela, que fecha antes de ele começar
        window(OPEN)
        busy = launch("--no-dedupe", "sleep", "20"); wait_for(lambda: row(busy).get("status") == "running")
        (state / "fake-mem").write_text("200")  # sem memória para o exclusivo: fica na fila
        x = launch("--exclusive", "suite", "fechou"); wait_for(lambda: row(x).get("status") == "waiting")
        before = runs()
        window(CLOSED, exclusiveMaxWaitS=FAR)
        refused(done(x))
        assert runs() == before
        busy.terminate(); done(busy); (state / "fake-mem").write_text("30000")
    check("a janela fecha na espera: sai com o mesmo código", closes_while_waiting)

    def inner_refusal():  # script que chama a fila por dentro e recebe 78 não grava isso como resultado do commit
        window(OPEN)
        (tools / "por-dentro").write_text(f"#!/bin/sh\necho x >> {root}/runs\nexit 78\n"); (tools / "por-dentro").chmod(0o700)
        before = runs()
        assert done(launch("--exclusive", "por-dentro"))[0] == 78 and done(launch("--exclusive", "por-dentro"))[0] == 78 and runs() == before + 2
    check("o código de recusa nunca vira resultado guardado", inner_refusal)

    def urgent_twin():  # o urgente não fica preso atrás de um pedido igual que espera a janela
        window(CLOSED)
        before = runs()
        a = launch("--exclusive", "suite", "urgente"); wait_for(lambda: row(a).get("status") == "waiting")
        rc, out, err = done(launch("--exclusive", "--no-window", "suite", "urgente"))
        assert rc == 0 and "igual ao job" not in err and runs() == before + 1, (rc, out, err)
        a.terminate(); done(a)
    check("--no-window não espera o pedido igual que está na fila", urgent_twin)

    def joins_running():  # igual a um que já roda: recebe o resultado dele, mesmo com a janela já fechada
        (tools / "lenta").write_text(f"#!/bin/sh\necho x >> {root}/runs\nsleep 6\necho lenta\n"); (tools / "lenta").chmod(0o700)
        window(OPEN)
        before = runs()
        a = launch("--exclusive", "lenta"); wait_for(lambda: row(a).get("dkeyRun") and runs() == before + 1)
        window(CLOSED, exclusiveMaxWaitS=FAR)
        b = launch("--exclusive", "lenta")
        rb, ra = done(b), done(a)
        assert ra[:2] == rb[:2] == (0, "lenta\n") and runs() == before + 1, (ra, rb, runs())
    check("igual a um que roda entra junto, sem recusa", joins_running)

    def night():  # janela que vira a meia-noite
        sys.argv = [str(SCRIPT)]
        os.environ.update(HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="0")
        import runpy
        s = runpy.run_path(str(SCRIPT))
        window((22, 6))
        at = lambda h, m=0: time.mktime((2026, 6, 10, h, m, 0, 0, 0, -1))
        job = {"exclusive": True}
        assert s["window_at"](job, at(23)) is None and s["window_at"](job, at(5, 59)) is None
        assert s["window_at"](job, at(6)) == at(22) and s["window_at"](job, at(21, 59)) == at(22)
        assert s["window_at"]({}, at(12)) is None and s["window_at"]({"exclusive": True, "now": True}, at(12)) is None
    check("janela que vira a meia-noite", night)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="vh-janela-") as directory:
        try: main(Path(directory))
        finally:
            for child in CHILDREN:
                if child.poll() is None: child.kill()
    sys.exit(1 if FAILED else 0)
