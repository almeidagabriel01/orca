"""Exclusivo rodando: nada pesado nem simulador entra, por nenhum caminho. Exclusivo esperando: não fica atrás de jobs novos para sempre.
Uso: python3 exclusivo.py [caminho do vps-heavy]"""
import contextlib, io, json, os, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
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

    class Suite:  # um exclusivo de verdade no sample(): ps, contêineres, saída e relógio falsos; uma amostra a cada 5 s
        def __init__(self, linux=True, cg=True, past=(1000, 1200, 900)):
            Clock.t = float(int(time.time()))  # a hora de criação do escopo do contêiner é a de verdade
            self.w = w = world(); g = w.g; self.cg = w.dir / "cg"; self.cg.mkdir(); self.t0 = Clock.t; self.cpu, self.boxes = 0.0, {}
            g["CG_ROOT"] = str(self.cg); self.linux = linux; g["snapshot"] = self.ps; g["mem_kb"] = lambda *a: 1000
            g["own_cg"] = lambda *a: "x" if cg else ""; g["cg_read"] = lambda c: (1, self.cpu) if cg else None; g["thaw_stray"] = lambda *a: None; g["docker_owned"] = lambda: {}
            g["vm_read"] = lambda: {"vm": {"boxes": [{"id": n, "mb": 1, "at": at, "cores": c} for n, (at, c) in self.boxes.items()]}}
            x = self.x = w.job(1800, known=False, exclusive=True, cmd="npm run suite", docker=True); x.update(status="running", startedAt=Clock.t); w.put(x)
            g["running_jobs"] = lambda: [g["load"](x["pid"])]
            Path(g["HIST"]).write_text("".join(json.dumps({"k": g["job_key"](x), "familyVersion": 1, "proj": "x", "rc": 0, "durationS": n, "t": 1}) + "\n" for n in past))
            self.st = {"per": {}, "cpuS": 0.0, "peak": 0, "t": Clock.t, "last": Clock.t}
        def ps(self): return {"70": {"ppid": "1", "rssKB": 1, "pcpu": 0, "etimeS": int(Clock.t - self.t0), "cpuS": self.cpu, "args": "npm run suite"}}
        def box(self, name, cores):  # contêiner no Linux: escopo com cpu.stat
            d = self.cg / f"docker-{name}.scope"; d.mkdir(); self.boxes[name] = [d, cores, 0.0]
        def go(self, secs, tree=0.0, say=0):  # tree: núcleos na árvore; say: escreve uma linha a cada say segundos
            self.w.g["LINUX"] = self.linux  # só na amostra: o resto da fila falsa segue Linux
            for i in range(int(secs // 5)):
                Clock.t += 5; self.cpu += tree * 5
                if self.linux:
                    for b in self.boxes.values(): b[2] += b[1] * 5; (b[0] / "cpu.stat").write_text(f"usage_usec {int(b[2] * 1e6)}\n")
                if say and i % (say // 5) == 0:
                    with open(f"{self.w.g['OUT']}/{self.x['pid']}.out", "a") as f: f.write("passou mais um\n")
                self.w.g["sample"](str(self.x["pid"]), 70, self.st)
            self.w.g["LINUX"] = True
        def stuck(self): return (self.w.g["load"](self.x["pid"]) or {}).get("stuck")
        def holds(self):  # um job pesado sem histórico fica atrás dele?
            d = add(self.w, 300, known=False); self.w.run = {str(self.x["pid"]): self.w.g["load"](self.x["pid"])}; r = self.w.why(d)
            del self.w.wait[str(d["pid"])]; return bool(r and r["code"] == "exclusive")

    def parado():
        s = Suite(); s.go(300, tree=2); assert s.holds(); s.go(840); assert s.holds(), "antes de idleS"
        s.go(120); assert not s.holds() and "sem CPU na árvore nem em contêiner" in s.stuck()["why"], s.stuck()
        s.w.g["running_jobs"] = lambda: [s.w.g["load"](s.x["pid"])]; b = io.StringIO()
        with contextlib.redirect_stdout(b): s.w.g["op_ls"]("")
        assert "não segura mais a fila" in b.getvalue(), b.getvalue()
        s.go(30, tree=1); assert s.holds(), "voltou a trabalhar: volta a barrar"
    check("exclusivo parado de verdade libera a fila, o ls diz, e volta a barrar se voltar a trabalhar", parado)

    def conteiner():
        s = Suite(); s.box("suite", 0.05); s.go(1400); assert s.holds(), ("contêiner lento, dentro do limite", s.stuck())
        s = Suite(); s.box("suite", 2); s.go(6000); assert s.holds(), ("contêiner trabalhando, muito além do limite", s.stuck())
    check("suíte em contêiner, com a árvore ociosa há mais de 15 min, continua barrando", conteiner)

    def lento():
        s = Suite(); s.go(9000, tree=0.01); assert s.holds(), ("pouca CPU, mas constante", s.stuck())
        s = Suite(cg=False); s.go(9000, say=600); assert s.holds(), ("sem CPU visível, mas escreve", s.stuck())
    check("exclusivo lento, mas progredindo, continua barrando", lento)

    def solto():
        s = Suite(cg=False); ps = s.w.g["snapshot"]; free = lambda: Clock.t > s.t0 + 20  # depois de 20 s é adotado pelo init
        s.w.g["snapshot"] = lambda: {**ps(), "71": {"ppid": "1" if free() else "70", "rssKB": 1, "pcpu": 0, "etimeS": int(Clock.t - s.t0), "cpuS": (Clock.t - s.t0) * 0.5, "args": "node servidor"}}
        s.go(4000)
        assert s.holds(), s.stuck()
    check("processo que se soltou da árvore conta como trabalho", solto)

    def limite():
        s = Suite(); s.box("banco", 0.01); s.go(1100); assert s.holds(), "banco do job quase parado: não prova que parou"
        s.go(1200); assert not s.holds() and "limite pelo histórico" in s.stuck()["why"], s.stuck()
        s = Suite(); s.box("alheio", 3); s.x["startedAt"] += 100; s.w.put(s.x); s.go(1100); assert s.holds(), "contêiner de antes do job pode ser dele"
        s.go(1300); assert not s.holds(), "mas não segura para sempre"
        s = Suite(linux=False, cg=False); s.go(1100); assert s.holds(), "Mac: só o silêncio não basta"
        s.go(1200); assert not s.holds(), s.stuck()
        s = Suite(linux=False, cg=False); s.boxes["suite"] = ("2099-01-01T00:00:00Z", 0.5); s.go(6000); assert s.holds(), ("Mac: contêiner trabalhando", s.stuck())
        s = Suite(linux=False, cg=False, past=()); s.go(6000); assert s.holds(), "sem histórico nenhum não há limite"
    check("sem medição completa, libera só depois do limite do histórico", limite)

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
            q = {"locks": [], "rx": r"(?!x)x", "client": None, "clientPct": 5, "going": {"all": 0, "n": 0, "group": {}, "mem": 0, "cpu": 0}, "jobs": [{"pid": "1", "need": 0, "cpu": 0, "group": "", "fast": False, "ports": [], "sim": False, "docker": None}]}
            p = subprocess.run([sys.executable, "-c", world().g["MAC_READY"]], input=json.dumps(q), env={**os.environ, "HOME": str(home)}, capture_output=True, text=True)
            return json.loads(p.stdout)["bad"]["1"]
        assert any("exclusivo" in x for x in bad([{"status": "running", "exclusive": True}]))
        assert not any("exclusivo" in x for x in bad([{"status": "running", "exclusive": False}, {"status": "running", "exclusive": True, "stuck": {"since": 1}}]))
    check("a VPS não manda job para o Mac com exclusivo lá", mac)

    def probe():  # a sonda lê o `ps` do Mac: o texto dos próprios scripts da fila cita simulador e não é um
        home = Path(tempfile.mkdtemp()); g = world().g; py = "/Applications/Xcode.app/Contents/Resources/Python.app/Contents/MacOS/Python"
        def sims(*rows):
            (home / "ps").write_text("#!/bin/sh\ncat <<'X_X'\n" + "\n".join(rows) + "\nX_X\n"); (home / "ps").chmod(0o755)
            q = {"locks": [], "rx": g["MAC_SIM_RX"], "client": g["TUNE_DEF"]["simUseRx"], "clientPct": 1, "going": {"all": 0, "n": 0, "group": {}, "mem": 0, "cpu": 0}, "jobs": [{"pid": "1", "need": 0, "cpu": 0, "group": "", "fast": False, "ports": [], "sim": True, "docker": None}]}
            p = subprocess.run([sys.executable, "-c", g["MAC_READY"]], input=json.dumps(q), env={**os.environ, "HOME": str(home), "PATH": f"{home}:{os.environ['PATH']}"}, capture_output=True, text=True)
            return [x for x in json.loads(p.stdout)["bad"]["1"] if "simulador" in x]
        sent = {k: v for k, v in g.items() if k.startswith("MAC_") and isinstance(v, str) and "\nimport " in v}; assert len(sent) == 5, list(sent)
        for k, v in sent.items():
            for host in (f"{py} -c ", "zsh -c python3 -c '"): assert not sims("  7.5 " + host + v.replace("\n", "\\012") + " simctl gradle connected"), k
        assert not sims(f"  2.0 {py} /Users/x/.local/bin/heavy --moved-from y -- npx detox test")
        assert sims("  2.0 xcodebuild test -scheme X") and sims("  0.0 /opt/android/qemu-system-aarch64 -avd x") and sims(f"  2.0 {py} /Users/x/heavy.py flutter test")
    check("a sonda do Mac não toma processo da própria fila por simulador", probe)

if __name__ == "__main__": tests(); sys.exit(1 if reserva.FAILED else 0)
