"""Congelamento de escopo herdado, move na faixa rápida e vaga rápida ociosa. Relógio falso, script real, estado em pasta temporária.
Uso: python3 correcoes.py [caminho do vps-heavy]"""
import json, os, signal, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from reserva import World, Clock, check, FAILED, SCRIPT  # noqa: E402

def sleeper(): return subprocess.Popen(["vps-heavy", "-c", "sleep 60 & wait"], executable="/bin/bash", start_new_session=True)  # pai = wrapper, filho = comando
def state(pid): return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0]
def fake_cg(n):
    d = Path(tempfile.mkdtemp()) / f"scope{n}"; d.mkdir(); (d / "cgroup.freeze").write_text("0"); return str(d)

def tests():
    def inherited_scope():  # fila dentro de fila: o filho herda o escopo do job de fora, onde também vive o wrapper
        w = World(); outer = fake_cg(1); p = sleeper(); time.sleep(0.3); kid = int(w.g["tree"](str(p.pid))[0])
        w.g["cg_of"] = lambda pid: outer
        d = dict(w.job(60), pid=p.pid, status="running", startedAt=Clock.t, cg=outer); w.put(d)
        try:
            w.g["pause_job"](d, w.g["brake_conf"](True), "teste")
            assert Path(outer, "cgroup.freeze").read_text() == "0", "congelou o escopo que também guarda a fila"
            m = w.g["paused_marker"](p.pid); assert m and m["how"] == "stop" and m["cg"] == "", m
            time.sleep(0.3); assert state(kid) == "T", "o job parou por SIGSTOP na árvore"
            w.g["resume_job"](p.pid, "teste"); time.sleep(0.3); assert state(kid) != "T"
        finally: p.kill(); p.wait()
    check("escopo herdado nunca é congelado: usa SIGSTOP na árvore", inherited_scope)

    def own_scope():
        w = World(); outer, own = fake_cg(1), fake_cg(2); p = sleeper(); time.sleep(0.3); kid = int(w.g["tree"](str(p.pid))[0])
        w.g["cg_of"] = lambda pid: own if pid == kid else outer
        assert w.g["own_cg"](own, os.getpid()) == own
        d = dict(w.job(60), pid=p.pid, status="running", startedAt=Clock.t, cg=own); w.put(d)
        try:
            w.g["pause_job"](d, w.g["brake_conf"](True), "teste")
            assert Path(own, "cgroup.freeze").read_text() == "1" and w.g["paused_marker"](p.pid)["how"] == "cgroup"
        finally: w.g["resume_job"](p.pid, "teste"); p.kill(); p.wait()
        assert Path(own, "cgroup.freeze").read_text() == "0"
    check("escopo próprio do job continua sendo congelado", own_scope)

    def stray():  # rede de segurança: escopo do job congelado por fora, sem marcador desta fila
        w = World(); own = fake_cg(3); Path(own, "cgroup.freeze").write_text("1")
        w.g["thaw_stray"](4242, own)
        assert Path(own, "cgroup.freeze").read_text() == "0"
        assert "escopo congelado" in Path(w.g["Q"], "brake.log").read_text()
        Path(own, "cgroup.freeze").write_text("1"); (Path(w.g["PAUSED"]) / "4242.json").write_text(json.dumps({"how": "cgroup"}))
        w.g["thaw_stray"](4242, own)
        assert Path(own, "cgroup.freeze").read_text() == "1", "com marcador desta fila a pausa é nossa"
    check("escopo congelado por fora, sem marcador, é descongelado e gravado no brake.log", stray)

    def move_fast():
        w = World(); w.g["alive"] = w.g["is_wrapper"] = lambda *a: True
        a, b, c = (w.add(60, lane="fast") for _ in range(3)); Clock.t += 1
        w.g["op_move"](str(c["pid"]), "top")
        assert [p for p in w.g["fast_waiters"]()] == [str(c["pid"]), str(a["pid"]), str(b["pid"])], w.g["fast_waiters"]()
        w.g["op_move"](str(c["pid"]), "bottom"); assert w.g["fast_waiters"]()[-1] == str(c["pid"])
        n = w.add(60, lane="fast"); assert w.g["fast_waiters"]()[-1] == str(n["pid"]), "quem chega depois vai ao fim"
        assert not set(w.g["read_order"]()) & {str(x["pid"]) for x in (a, b, c, n)}, "a ordem pesada não mistura"
    check("move reordena a faixa rápida sem misturá-la na ordem pesada", move_fast)

    def idle_fast():
        w = World(cap=1); w.g["alive"] = w.g["is_wrapper"] = lambda *a: True
        (w.dir / "config/fast-slots").write_text("1"); w.add_run(9000)  # o teto pesado cheio: a vaga rápida cheia não transborda
        r = w.add_run(9000, lane="fast", lastCpuAt=int(Clock.t)); me = w.add(60, lane="fast")
        r1 = w.g["tick"](str(me["pid"])); assert r1 == "wait", f"vaga rápida cheia: {r1}"
        r["lastCpuAt"] = int(Clock.t) - w.g["tune"]("idleS") - 1; w.put(r)
        assert w.g["tick"](str(me["pid"])) == "first", "o rápido ocioso solta a vaga"
        assert list(w.g["fast_slot_range"]())[-1] == 2, "e a trava dele não bloqueia o novo"
        r["lastCpuAt"] = int(Clock.t); w.put(r)
        assert w.g["tick"](str(me["pid"])) == "wait", "voltou a usar CPU: volta a contar"
    check("rápido ocioso deixa de contar na faixa rápida e volta quando usa CPU", idle_fast)

    def stop_reason():  # wrappers de verdade: a linha do histórico diz por que o job parou e quem pediu
        w = World(tune={"unknownGapS": 0}); hist = Path(w.g["HIST"]); heavy = str(SCRIPT)
        (w.dir / "fake-brake.json").write_text("{}")  # nunca a carga da máquina que roda o teste
        def ended(act, cmd="sleep 60", rc=None):
            p = subprocess.Popen([heavy, "--no-dedupe", "--", "bash", "-c", cmd], stderr=subprocess.PIPE, text=True, cwd=w.dir)
            try:
                until = time.monotonic() + 30
                while act and (w.g["load"](p.pid) or {}).get("status") != "running":
                    assert time.monotonic() < until and p.poll() is None, "o job não começou"
                    time.sleep(0.1)
                if act: time.sleep(0.5); act(p.pid)
                err = p.communicate(timeout=30)[1]
            finally: p.kill()
            return [r for r in map(json.loads, hist.read_text().splitlines()) if r["pid"] == p.pid and not r.get("kind")][-1].get("stop"), err
        stop = lambda *extra: lambda pid: subprocess.run([heavy, "stop", str(pid), *extra], check=True, capture_output=True, cwd=w.dir)
        got, err = ended(stop("--reason", "entrega  na frente"))
        assert got["by"] == "stop" and got["why"] == "entrega na frente" and got["who"]["cwd"] == str(w.dir) and got["signal"] == "SIGTERM", got
        assert "job parado: stop: entrega na frente" in err, err
        got, _ = ended(stop()); assert got["by"] == "stop" and "why" not in got and got["who"]["pid"], got
        got, _ = ended(lambda pid: os.kill(pid, signal.SIGTERM)); assert (got["by"], got["signal"], got["to"]) == ("desconhecida", "SIGTERM", "fila"), got
        got, _ = ended(lambda pid: [os.kill(int(k), signal.SIGKILL) for k in w.g["tree"](str(pid)) if w.g["cmdline"](k)[:1] == ["sleep"]]); assert (got["by"], got["signal"], got["to"]) == ("desconhecida", "SIGKILL", "comando"), got
        got, _ = ended(None, "exit 124"); assert got == {"by": "tempo esgotado"}, got
        got, _ = ended(None, "exit 1"); assert got is None, "teste que falhou não foi parado"
        assert w.g["stop_info"]({"pid": 1, "asker": {"pid": 2 ** 30, "start": 0}}, -15)["by"] == "dono morto"
        assert not list((w.dir / "out").glob("*.why")), "o aviso não sobra para outro job com o mesmo pid"
        bad = subprocess.run([heavy, "stop", "1", "--reason"], capture_output=True, text=True); assert bad.returncode == 2 and "--reason" in bad.stderr, bad
    check("o histórico diz por que o job parou, o sinal e quem pediu", stop_reason)

    def empty_args():  # processo com argv[0] vazio: um só na máquina derrubava a fila inteira
        w = World(tune={"outPat": "|vitest"}); g = w.g; p = subprocess.Popen(["", "60"], executable="/bin/sleep"); time.sleep(0.3); pid = str(p.pid)
        try:
            g["queue_ctx"](g["snapshot"]()); g["scan_outside"]()
            snap = g["snapshot"](); assert pid in snap, "o processo aparece no ps"
            up, snap[pid]["ppid"] = snap[pid]["ppid"], "1"  # a suíte pode rodar pela própria fila: sem isto o processo é "de dentro"
            # cache que um job de versão antiga ainda grava, com args vazio no pai de um pesado de fora
            snap[pid]["args"] = ""; snap["999999999"] = {"ppid": pid, "rssKB": 600 << 10, "pcpu": 0.0, "etimeS": 9, "cpuS": 0.0, "args": "node vitest run"}
            Path(g["SNAP"]).write_text(json.dumps(snap)); assert g["snapshot"]()[pid]["args"] == "", "leu o cache"
            assert not g["queue_ctx"](g["snapshot"]())(pid)
            assert any(o["rssMB"] >= 600 for o in g["scan_outside"]()), "o pesado filho do processo sem nome segue contado"
            g["ext_lock"] = lambda d: True; assert g["on_lock"]({"pid": up}) is False
        finally: p.kill(); p.wait()
    check("processo com args vazio (ps ou cache antigo) não derruba a fila", empty_args)

    def latin1_args():  # um job com argumento fora de UTF-8 derrubava todos os outros, que leem o /proc dele
        w = World(); g = {"__name__": "lib", "__file__": str(SCRIPT)}; exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)  # running_jobs de verdade
        p = subprocess.Popen([b"vps-heavy", b"-c", b"sleep 60 & wait", b"relat\xf3rio"], executable="/bin/bash", start_new_session=True); time.sleep(0.3)
        try:
            w.put(dict(w.job(60), pid=p.pid, status="running", startedAt=Clock.t))
            assert [d["pid"] for d in g["running_jobs"]()] == [p.pid]
        finally: os.killpg(p.pid, signal.SIGKILL); p.wait()
    check("job com argumento fora de UTF-8 não derruba a fila", latin1_args)

if __name__ == "__main__":
    tests(); sys.exit(1 if FAILED else 0)
