"""Reserva de CPU do 1º --priority da fila e mínimo garantido da lentidão em núcleos (caso real de 22/12/2026, job 1922800).
Uso: python3 prioridade.py [caminho do vps-heavy]   (o script do PR 108 falha). Sem carga, sem rede, sem tocar a fila real."""
import importlib.util, json, sys, tempfile
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

spec = importlib.util.spec_from_file_location("cpu_reserva", Path(__file__).with_name("cpu-reserva.py"))
lib = importlib.util.module_from_spec(spec); spec.loader.exec_module(lib)
Clock, check = lib.Clock, lib.check

class Box(lib.Box):
    def __init__(self, t, name, platform=None, **tune):
        super().__init__(t, name, platform=platform, native={"procsPerJob": 0, **tune}); (self.state / "config/max-jobs").unlink()
        g = self.g; g["ceiling_state"] = lambda change=None: {"base": 12, "bonus": 0}; g["alive"] = g["is_wrapper"] = lambda p: True
        self.run, self.fast = [], []; g["running_jobs"] = lambda: self.run; self.machine(6)
    def machine(self, cpu, psi=10, **kw): self.fake(**{"fake-cpu": cpu}); (self.state / "fake-brake.json").write_text(json.dumps({"availMB": 30000, "memTotalMB": 49152, "cpu": psi, **kw}))
    def on(self, cpu, left=600, **kw):  # rodando, com `left` s até o p90 da família
        j = self.job(cpu=cpu, samples=5, cpuNow=cpu, started=Clock.t - 600, command=f"npm run x{self.pid}", **kw); j["est"].update(durationS=600 + left, p90S=600 + left); self.run.append(j); return self.put(j)
    def wait(self, cpu, dur=None, **kw):  # dur: duração com histórico confiável; None: sem histórico
        j = self.job("waiting", cpu=cpu, samples=5 if dur else 0, startedAt=None, **{"command": f"npm run y{self.pid}", **kw})
        if dur: j["est"].update(durationS=dur, p90S=dur)
        return self.put(j)
    def prio(self, cpu=4.55, waited=60, **kw): j = self.wait(cpu, priority=True, queuedAt=Clock.t - waited, **kw); j["est"].update(p50S=1265, durationS=12958, sensitive=True); return self.put(j)
    def put(self, j): (Path(self.g["JOBS"]) / f"{j['pid']}.json").write_text(json.dumps(j)); return j
    def go(self, *wait, blocked=()):  # uma volta da fila, sob a trava: grava a janela
        keep = [str(j["pid"]) for j in wait]
        w = self.g["admit_walk"](keep, lambda p: p in {str(j["pid"]) for j in blocked}, self.run, me_pid=keep[-1])[0]
        return [w[p] and w[p]["code"] for p in keep]
    def lane(self, d): h = self.g["prio_hold"](d, self.run) if "prio_hold" in self.g else None; return h and h["code"]
    def log(self): f = Path(self.g["Q"]) / "brake.log"; return f.read_text() if f.exists() else ""

def main(t):
    def replay():  # 12:08:30: 1 job da fila (1 núcleo) e 5,5 de fora; três mais novos, também --priority, sem histórico confiável
        b = Box(t, "replay"); run = b.on(1.0, left=60); b.machine(6.5); p = b.prio(waited=627)
        assert b.go(p) == [None], "sozinho ele cabe em 12 núcleos"
        b.g["cpu_real"] = lambda: 8.6  # média móvel ainda alta: ele espera, e os leves cabem
        new = [b.wait(c, priority=True, queuedAt=Clock.t - 5) for c in (1.13, 1.39, 1.13)]
        r = b.go(p, *new); print("  volta 1:", r)
        assert r == ["cpu", "starve", "starve", "starve"], ("mais novo e mais leve não ultrapassa", r)
        assert "CPU reservada para o job prioritário" in b.g["reason"]({"code": "starve", "pid": p["pid"], "waitS": 1, "prioAt": Clock.t}, {"cap": 9})
        Clock.t += 90; b.g["cpu_real"] = lambda: 7.2
        assert b.go(p, *new)[0] is None, "90 s depois a média caiu e ele entra"
    check("replay de 22/12 12:08: os três mais novos esperam e o 1922800 entra", replay)

    def backfill():
        b = Box(t, "fill"); b.on(3.0, left=600); b.on(3.0, left=3000); b.machine(9); p = b.prio()  # entra quando o 1º terminar, em 600 s
        quick, long, blind = b.wait(1.0, dur=300), b.wait(1.0, dur=2000), b.wait(1.0)
        assert b.go(p, quick) == ["cpu", None], "termina antes da hora dele: preenche"
        assert b.go(p, long) == ["cpu", None], "não termina antes, mas os dois cabem juntos na hora dele"
        assert b.go(p, b.wait(2.0, dur=2000)) == ["cpu", "starve"], "não termina antes e tomaria a CPU que ele junta"
        assert b.go(p, blind)[1] is None and b.go(p, b.wait(2.0))[1] == "starve", "sem histórico não prova que termina antes"
    check("preenchimento: passa quem termina antes da hora dele ou cabe ao lado", backfill)

    def fast_lane():
        b = Box(t, "fast"); b.on(3.0, left=600); b.on(3.0, left=3000); b.machine(9); p = b.prio(); b.go(p)
        rapid = lambda cpu, dur: b.wait(cpu, dur=dur, lane="fast")
        assert b.lane(rapid(2.0, 60)) is None, "rápido curto passa"
        assert b.lane(rapid(2.0, 900)) == "starve", "a faixa rápida não consome a CPU que ele junta"
        Clock.t += 590; b.go(p)
        assert b.lane(rapid(2.0, 60)) == "starve", "perto da hora dele nem o curto passa"
        b.put({**p, "status": "running"}); assert b.lane(rapid(2.0, 900)) is None, "ele entrou: solta"
    check("faixa rápida: só passa o que não atrasa o prioritário", fast_lane)

    def fast_ramp():  # 11:35 a 11:44: cada rápido sem histórico reservava o palpite de um pesado
        b = Box(t, "ramp"); b.machine(5)
        b.run += [b.job(cpu=3.0, samples=0, cpuNow=0.2, started=Clock.t - 2, lane="fast") for _ in range(3)]
        assert b.g["capacity"](b.run)["cpuReserved"] <= 3, b.g["capacity"](b.run)["cpuReserved"]
        assert b.go(b.prio(cpu=3.0)) == [None], "três rápidos ligando não barram o prioritário"
    check("subida da faixa rápida reserva a parte de uma vaga dela, não a de um pesado", fast_ramp)

    def deadline():  # os jobs que ele espera passam da hora e nunca saem
        both = Box(t, "both"); both.on(3.0, left=60); both.on(5.0, left=60); both.machine(9); q, light = both.prio(), both.wait(2.0); Clock.t += 5000
        assert both.go(q, light)[1] is None, "os dois estouraram: na saída deles cabem ele e o leve, ninguém fica preso"
        b = Box(t, "deadline", prioReserveMaxS=1800, starveCeilN=0); b.on(3.0, left=60); b.on(5.0, left=50000); b.machine(9); p, new = b.prio(), b.wait(2.0)
        seen = []
        for _ in range(300): seen.append(b.go(p, new)[1]); Clock.t += 20
        first = seen.index(None) * 20
        assert first <= 1900, f"soltou só em {first} s"
        assert "starve" in seen[seen.index(None):], "depois da pausa reserva de novo"
        assert "prio-off" in b.log()
    check("prazo: a reserva solta em prioReserveMaxS, a fila anda, e depois reserva de novo", deadline)

    def idle_exit():  # cabe pela conta, mas algo de fora dela o segura: não espera o prazo cheio
        b = Box(t, "idle"); b.on(1.0); b.machine(4); p, new, was = b.prio(), b.wait(1.0), b.g["settle_wait"]
        b.g["settle_wait"] = lambda d, *a: {"code": "slow", "ratio": None, "psi": 70, "n": 1, "min": 1} if d["pid"] == p["pid"] else was(d, *a)
        r = []
        for _ in range(30): r.append(b.go(p, new)[1]); Clock.t += 20
        assert None in r and r.index(None) * 20 <= 340, ("solta pelo prioReserveGraceS", r)
    check("nada rodando explica a espera: solta em prioReserveGraceS, sem máquina parada", idle_exit)

    def never_fits():
        b = Box(t, "never"); b.on(3.0, left=3000); b.machine(4); new = b.wait(2.0)
        assert b.go(b.prio(cpu=20.0), new)[1] is None, "maior que a máquina: não reserva ao chegar"
        old = b.prio(cpu=20.0, waited=1300); assert b.go(old, b.wait(2.0, dur=600))[1] is None, "nem depois do limite segura quem termina antes"
        assert b.go(old, new)[1] == "starve", "esperou o limite: reserva, com prazo, para a fila esvaziar um dia"
        b.run.clear(); b.machine(1); assert b.go(old, new)[0] is None, "fila vazia: o que nunca cabe entra sozinho"
    check("job maior que a máquina não trava a fila e não morre de fome", never_fits)

    def stuck():
        b = Box(t, "stuck"); b.on(3.0, left=600); b.on(3.0, left=3000); b.machine(9); new = b.wait(2.0)
        p = b.prio(); assert b.go(p, new) == ["cpu", "starve"], "livre: reserva"
        assert b.go(p, new, blocked=[p]) == ["group", None], "preso em grupo, trava ou e2e: não reserva"
        big = b.prio(); big["est"]["memMB"] = 45000; b.put(big); assert b.go(big, new) == ["memory", None], "preso por memória: não reserva CPU"
        assert b.go(b.put({**p, "macMove": {"go": True}}), new)[1] is None, "indo ao Mac: não reserva"
        b.put(p); (Path(b.g["MOVE"]) / str(p["pid"])).write_text("{}"); assert b.go(p, new)[1] is None, "move-host pedido: não reserva"
        off = Box(t, "off", prioReserveMaxS=0); off.on(3.0); off.on(3.0); off.machine(9); assert off.go(off.prio(), off.wait(2.0))[1] is None, "0 desliga"
    check("preso em grupo, memória ou indo ao Mac: não reserva; 0 desliga", stuck)

    def dip():  # um vale de CPU promete a entrada para já; a promessa vencida não segura a fila
        b = Box(t, "dip"); b.on(3.0, left=600); b.on(3.0, left=3000); b.machine(4); p, new = b.prio(), b.wait(1.0, dur=300)
        b.g["cpu_real"] = lambda: 10.0; assert b.go(p, new) == ["cpu", "starve"], "no vale ele pode entrar já: segura"
        b.machine(10); Clock.t += 20
        assert b.go(p, new) == ["cpu", None], "o vale passou: a hora dele volta a ser o fim do 1º job, e o curto preenche a folga"
        assert b.lane(b.wait(1.0, dur=60, lane="fast")) is None, "a faixa rápida também"
        assert b.go(p, b.wait(4.0, dur=2000)) == ["cpu", "starve"], "quem atrasa a entrada continua esperando"
    check("hora prometida num vale de CPU não segura a fila depois dele", dip)

    def overdue():  # previsão que não vale: o job passou do p90, e o histórico diz que quem passou daí ainda leva muito
        b = Box(t, "overdue"); g = b.g; run = b.on(3.0, left=-100); b.on(3.0, left=9000); b.machine(9); p, new = b.prio(), b.wait(2.0, dur=400)
        assert b.go(p, new) == ["cpu", "starve"], "sem histórico: falta uma fração do que já rodou"
        Path(g["HIST"]).write_text("".join(json.dumps({"t": 1, "k": f"k{i}", "rc": 0, "durationS": 3000, "est": {"samples": 5, "durationS": 500}}) + "\n" for i in range(30)))
        g["rm"](g["ETA_RATIOS"]); g["hist_rows"] = lambda *a, **k: [json.loads(l) for l in open(g["HIST"])]
        assert b.go(p, new) == ["cpu", None], "falta muito: quem acaba antes preenche"
    check("job que estourou a previsão: o que falta vem do histórico", overdue)

    def ceiling():  # 29/12: o comum passou do limite e prioritários novos seguiram passando por 30 min
        def queue(b, waited=0, priority=False, cpu=2.0, cmd="npm run t", limit=600):  # pelo enqueue real: a ordem é a de produção
            b.pid += 1; pid = b.pid
            b.g["enqueue"](pid, Clock.t - waited, "/tmp/x", f"{cmd} {pid}", None, ["true"], more={"priority": True} if priority else {})
            saved, j = b.g["load"](pid), b.job("waiting", cpu=cpu, startedAt=None, command=f"{cmd} {pid}", priority=priority); b.pid = pid
            (Path(b.g["JOBS"]) / f"{j['pid']}.json").unlink(); j["est"].update(p50S=limit)
            return b.put({**saved, **j, "pid": pid, "queuedAt": Clock.t - waited, "sched": b.g["SCHED"]})
        def walk(b, me=None):  # me: de qual wrapper é a volta
            order = b.g["read_order"](); w = b.g["admit_walk"](order, lambda p: False, b.run, me_pid=str(me) if me else order[-1])[0]
            return {int(p): w[p] and w[p]["code"] for p in order}
        def box(name, cpu=9, **tune):
            b = Box(t, name, **tune); b.on(3.0, left=600); b.on(3.0, left=3000); b.machine(cpu); return b
        b = box("late", cpu=7); old = queue(b, waited=1210, cpu=4.55); new = [queue(b, priority=True) for _ in range(2)]
        w = walk(b); assert w[old["pid"]] is None and all(w[j["pid"]] for j in new), ("passou de 2x o limite e cabe: entra antes dos prioritários", w)
        b = box("hold"); old = queue(b, waited=1810, cpu=4.55); urgent = queue(b, priority=True)
        ship = queue(b, priority=True, cmd="git push origin x", cpu=1.0)
        w = walk(b); assert w[old["pid"]] == "cap" and w[urgent["pid"]] == "starve" and w[ship["pid"]] is None, ("não cabe: segura o prioritário, a publicação passa", w)
        big = {**urgent, "pid": 1, "lane": "fast", "est": {**urgent["est"], "cpu": 6.0, "samples": 5, "trusted": 5, "durationS": 2000, "p90S": 2000}}
        assert b.g["starve_hold"](big, b.run)["code"] == "starve", "a faixa rápida prioritária que o atrasaria também espera"
        b = box("window"); old = queue(b, waited=1810, cpu=4.55); ship = queue(b, priority=True, cmd="git push", cpu=4.55); urgent = queue(b, priority=True)
        order = b.g["read_order"](); w = b.g["admit_walk"](order, lambda p: False, b.run, me_pid=str(urgent["pid"]))[0]
        assert "prioAt" in w[str(old["pid"])] and w[str(urgent["pid"])]["pid"] == old["pid"] and "prioAt" not in w[str(urgent["pid"])], ("a janela da publicação não desfaz a reserva do comum", w)
        b = box("orca", cpu=7); old = queue(b, waited=1210, cpu=4.55); urgent = queue(b, priority=True, cpu=4.55)
        b.put({**old, "sched": 0, "nativeId": "n1"})  # esperando a vaga da fila do Orca
        w = walk(b, urgent["pid"]); assert w[urgent["pid"]], ("o atrasado que espera a vaga do Orca ainda segura o prioritário", w)
        w = walk(b, old["pid"]); assert w[old["pid"]] is None and w[urgent["pid"]], ("o prioritário devolve a vaga e o comum começa", w)
        b.put({**old, "sched": 0, "nativeId": "n1", "goAt": Clock.t - 301}); w = walk(b, urgent["pid"])
        assert w[urgent["pid"]] is None, ("o Orca não deu a vaga em prioReserveGraceS: o prioritário anda", w)
        b.put({**old, "sched": 0, "macMove": {"go": True}}); assert walk(b, urgent["pid"])[urgent["pid"]] is None, "indo ao Mac não segura"
        old.pop("ships"); b.put(old); assert walk(b, urgent["pid"])[urgent["pid"]] is None, "entrou pela versão antiga: sem teto, senão os dois se esperam"
        b = box("npm"); d = Path(tempfile.mkdtemp(dir=t)); (d / "package.json").write_text(json.dumps({"scripts": {"ship": "git push origin main"}}))
        assert b.g["publishes"]({"command": "pnpm ship", "argv": ["pnpm", "ship"], "cwd": str(d)}), "publicação dentro do package.json"
        b = box("order"); urgent, pinned = queue(b, priority=True), queue(b, priority=True); old = queue(b, waited=1810)
        alone = queue(b); alone["exclusive"] = True; b.put(alone); b.put({**pinned, "pinned": True})
        ids = [str(j["pid"]) for j in (urgent, pinned, old, alone)]
        assert b.g["overdue_first"](ids, Clock.t) == [ids[1], ids[2], ids[0], ids[3]], "quem o dono moveu fica; o exclusivo de trás não pula"
        b.g["prio_pause_projects"] = lambda: {"x"}; assert b.g["overdue_first"](ids, Clock.t) == ids, "--pause-others: sem teto"
        for name, waited, tune in (("young", 1190, {}), ("disabled", 1810, {"starveCeilN": 0}), ("longer", 1810, {"starveCeilN": 4})):
            b = box(name, **tune); old = queue(b, waited=waited, cpu=4.55); urgent = queue(b, priority=True)
            w = walk(b); assert w[urgent["pid"]] is None, (name, "abaixo do teto nada muda", w)
    check("teto: o comum que passou de starveCeilN vezes o limite entra antes do próximo prioritário", ceiling)

    def hunger():  # fila contínua de leves sem histórico: sem reserva ele nunca junta 4,55 núcleos
        b = Box(t, "hunger"); [b.on(1.5, left=60 * i) for i in range(1, 6)]; p, lights = b.prio(), 0
        for step in range(200):
            b.run[:] = [j for j in b.run if Clock.t < j["startedAt"] + j["est"].get("p90S", 300)]
            b.machine(round(3 + sum(j["cpuNow"] for j in b.run), 2)); new = b.wait(1.5)
            w = b.go(p, new)
            if w[0] is None: break
            if w[1] is None: new.update(status="running", startedAt=Clock.t, cpuNow=1.5); b.put(new); b.run.append(new); lights += 1
            Clock.t += 20
        print(f"  entrou em {step * 20} s; leves que passaram: {lights}")
        assert step * 20 <= 600, f"inanição: {step * 20} s esperando"
    check("inanição: com leves chegando sem parar, o prioritário entra", hunger)

    def mac():
        b = Box(t, "mac", platform="darwin"); b.g["mac_in_use"] = lambda: False
        b.on(2.0, left=600); b.on(2.0, left=3000); b.machine(6)  # Mac: usa até 0,6 dos 12 núcleos
        assert b.go(b.prio(cpu=3.0), b.wait(1.0)) == ["cpu", "starve"], "vale no Mac"
    check("Mac: a mesma reserva", mac)

    def slow_disk():  # 12:06 a 12:08: lentidão ligada, disco cheio por quem é de fora, CPU aliviando
        b = Box(t, "slowdisk"); g = b.g; run = [b.on(4.0), b.on(4.0)]; new = b.wait(2.0)
        g["save"](g["SLOW"], json.dumps({"on": True, "since": Clock.t - 200, "ts": 0, "ratio": 0.61}))
        b.machine(11.5, 36, ioSome=20, ioShare=0.0)
        g["slow_pass"](Clock.t); assert b.go(new) == ["slow"], "ainda na histerese"
        for _ in range(7): Clock.t += 20; g["slow_pass"](Clock.t)
        assert not g["slow_state"](), "PSI de CPU em 36% e disco de fora: a lentidão solta em slowReleaseS"
        assert json.loads(Path(g["SLOW"]).read_text())["ioPsi"] == 20, "o IO PSI medido segue gravado"
    check("lentidão: disco de fora não a mantém ligada", slow_disk)

    def stale_ratio():
        b = Box(t, "stale"); g = b.g; g["save"](g["SLOW"], json.dumps({"on": True, "since": Clock.t - 7000, "ts": Clock.t - 10, "ratio": 0.61})); b.machine(6, 50)
        g["slow_pass"](Clock.t)
        assert g["slow_factor"]() == 1.0 and not g["meas_contention"](), ("razão das 10:13 não pesa na escolha do host nem invalida medição", g["slow_state"]())
    check("lentidão: razão medida há horas expira", stale_ratio)

    def cores():  # 12:08:43: n=4 com 3 de fora ou leves; o mínimo garantido já "estava em uso"
        b = Box(t, "cores"); g = b.g; [b.on(0.5) for _ in range(4)]; b.machine(11.5, 70)
        g["save"](g["SLOW"], json.dumps({"on": True, "ts": Clock.t, "ratio": 0.5, "psi": 70}))
        assert b.go(b.wait(1.0)) != ["slow"], "quatro leves tomam 2 núcleos: o mínimo de 6 não está em uso"
        assert g["slow_keep_cores"]() == 6, g["slow_keep_cores"]()  # 2 pesados × 3 processos em 12 núcleos
        b.run.clear(); b.on(7.0); assert b.go(b.wait(1.0)) == ["slow"], "um job de 7 núcleos já enche o mínimo"
        c = Box(t, "cores2", slowKeepCores=8); c.on(7.0); c.machine(11.5, 70); c.g["save"](c.g["SLOW"], json.dumps({"on": True, "ts": Clock.t, "ratio": 0.5, "psi": 70}))
        assert c.go(c.wait(1.0)) != ["slow"], "slowKeepCores editável"
    check("lentidão: o mínimo garantido conta núcleos, não comandos", cores)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d: main(Path(d))
    sys.exit(1 if lib.FAILED else 0)
