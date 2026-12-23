"""Exclusivo rodando: nada pesado nem simulador entra, por nenhum caminho. Exclusivo esperando: não fica atrás de jobs novos para sempre.
Uso: python3 exclusivo.py [caminho do vps-heavy]"""
import json, os, subprocess, sys, tempfile
from pathlib import Path
import reserva
from reserva import Clock, World, check

SIM = "xcrun simctl boot A && bash fotos.sh"
def world(**kw):
    w = World(tune={"simUseRx": r"\bsimctl\b"}, **kw); w.g["is_wrapper"] = w.g["alive"] = lambda p: True
    w.g["calm_holds"] = lambda d: False
    return w
def excl(w, ago=60, **kw):  # a suíte roda em contêiner: a árvore dela quase não gasta CPU
    return w.add_run(1800, known=False, mem=283, exclusive=True, cmd="npm run suite", ago=ago, **kw)
def est(d, **kw): d["est"].update(kw); return d
def add(w, *a, cpu=0.5, **kw): d = est(w.job(*a, **kw), cpu=cpu); w.wait[str(d["pid"])] = d; w.put(d); return d
def held(w, d, by): r = w.why(d); assert r and r["code"] == "exclusive" and r.get("pid") == by["pid"], r

def tests():
    def sem_historico():
        w = world(); x = excl(w); held(w, add(w, 300, known=False, mem=800), x)
    check("job sem histórico (palpite de 300 s) não passa como pequeno", sem_historico)

    def simulador():
        for known in (False, True):
            w = world(); x = excl(w); held(w, add(w, 60, known=known, cmd=SIM), x)
    check("simulador não entra, nem com histórico curto", simulador)

    def pesado_conhecido():
        for kw in ({"cpu": 4}, {"mem": 8000}):
            w = world(); x = excl(w); held(w, add(w, 120, **kw), x)
    check("curto conhecido, mas com 4 núcleos ou 8 GB, não entra", pesado_conhecido)

    def leve():
        w = world(); excl(w); d = add(w, 20); assert w.why(d) is None, w.why(d)
    check("leve com histórico confiável entra", leve)

    def ocioso():
        w = world(); x = excl(w, ago=3000, lastCpuAt=Clock.t - 2000)
        held(w, add(w, 3600, known=False, mem=9000), x)
    check("exclusivo sem CPU na árvore há mais de idleS segue valendo", ocioso)

    def porta():
        w = world(); x = excl(w); w.g["critical_overload"] = lambda: "carga"; w.g["crit_door"] = lambda *a: "priority"
        held(w, add(w, 3600, priority=True), x)
    check("a porta da sobrecarga (--priority) não fura", porta)

    def outro_exclusivo():
        w = world(); x = excl(w, ago=3000, lastCpuAt=Clock.t - 2000); held(w, add(w, 600, exclusive=True), x)
    check("dois exclusivos não rodam juntos", outro_exclusivo)

    def transbordo():
        w = world(); x = excl(w); held(w, add(w, 60, known=False, lane="fast"), x)
    check("faixa rápida cheia: o que transborda para os pesados espera", transbordo)

    def mesma_volta():
        w = world(); x = add(w, 1800, exclusive=True, known=False); d = add(w, 300, known=False)
        r = w.walk(); assert r[str(x["pid"])] is None, r
        assert r[str(d["pid"])] == {"code": "exclusive", "pid": x["pid"]}, r
    check("quem vem atrás do exclusivo que começa agora espera", mesma_volta)

    def rapida():
        w = world(); x = excl(w); sim = add(w, 20, lane="fast", cmd=SIM); fast = add(w, 20, lane="fast")
        w.g["fast_waiters"] = lambda: [str(sim["pid"]), str(fast["pid"])]
        assert w.g["tick"](str(sim["pid"])) == "wait"; assert w.g["load"](sim["pid"])["fastWait"] == {"code": "exclusive", "pid": x["pid"]}
        assert w.g["tick"](str(fast["pid"])) == "first", "a faixa rápida comum continua entrando"
    check("faixa rápida: simulador espera e não segura os outros rápidos", rapida)

    def acabou():
        w = world(); x = excl(w); d = add(w, 300, known=False); held(w, d, x); w.finish(x); assert w.why(d) is None, w.why(d)
    check("exclusivo terminou: a fila anda", acabou)

    def fome():
        w = world(); c = w.dir / "fake-cpu"; c.write_text("62"); w.add_run(7200, ago=60)
        x = add(w, 1800, exclusive=True, known=False, cpu=4); est(x, p50S=300); w.put(x); d = add(w, 60, cpu=1)
        r = w.walk(); assert r[str(x["pid"])]["code"] == "exclusive" and r[str(d["pid"])] is None, ("antes do limite o pequeno passa", r)
        Clock.t += 301; r = w.walk(); assert r[str(d["pid"])] and r[str(d["pid"])]["code"] == "starve" and r[str(d["pid"])]["pid"] == x["pid"], r
        c.write_text("1"); r = w.walk(); assert r[str(x["pid"])] is None, r
    check("exclusivo esperando CPU: os pequenos passam até o limite dele, depois param", fome)

    def por_dentro():
        t = Path(tempfile.mkdtemp()); (t / "config").mkdir(); (t / "config/native.json").write_text(json.dumps({"brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}))
        for k, v in (("fake-mem", 60000), ("fake-cpu", 1), ("fake-ncpu", 16), ("fake-total-mb", 64000)): (t / k).write_text(str(v))
        v = str(reserva.SCRIPT); env = {**os.environ, "HEAVY_STATE_DIR": str(t), "VPS_HEAVY_NATIVE": "0"}
        p = subprocess.run([v, "--exclusive", "sh", "-c", f"{v} --no-dedupe sh -c 'echo de dentro'"], env=env, capture_output=True, text=True, timeout=40)
        assert p.returncode == 0 and "de dentro" in p.stdout, (p.returncode, p.stdout, p.stderr[-300:])
    check("job chamado de dentro do exclusivo não trava os dois", por_dentro)

    def mac():
        home = Path(tempfile.mkdtemp()); b = home / ".local/bin"; b.mkdir(parents=True)
        def bad(jobs):
            (b / "heavy").write_text("#!/bin/sh\ncat <<'X'\n" + json.dumps({"jobs": jobs, "capacity": {}}) + "\nX\n"); (b / "heavy").chmod(0o755)
            q = {"locks": [], "rx": r"(?!x)x", "client": None, "clientPct": 5, "need": 0}
            p = subprocess.run([sys.executable, "-c", world().g["MAC_READY"]], input=json.dumps(q), env={**os.environ, "HOME": str(home)}, capture_output=True, text=True)
            return json.loads(p.stdout)["bad"]
        assert any("exclusivo" in x for x in bad([{"status": "running", "exclusive": True}]))
        assert not any("exclusivo" in x for x in bad([{"status": "running", "exclusive": False}]))
    check("a VPS não manda job para o Mac com exclusivo lá", mac)

if __name__ == "__main__": tests(); sys.exit(1 if reserva.FAILED else 0)
