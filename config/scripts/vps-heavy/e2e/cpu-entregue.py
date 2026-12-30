"""Núcleos entregues: a VM que recebe 5 de 12 reparte 5, a ociosa segue com 12 e a medida volta sozinha. /proc/stat e relógio de mentira.
Uso: python3 cpu-entregue.py [caminho do vps-heavy]   (o script antigo falha). Sem carga, sem rede, sem tocar a fila real."""
import importlib.util, json, sys, tempfile
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

spec = importlib.util.spec_from_file_location("reserva_lib", Path(__file__).with_name("cpu-reserva.py")); lib = importlib.util.module_from_spec(spec); spec.loader.exec_module(lib)
Clock, check = lib.Clock, lib.check
Clock.monotonic = lambda self: Clock.t - 1_700_000_000

class Vm(lib.Box):
    def __init__(self, t, name, **kw):
        super().__init__(t, name, native={"procsPerJob": 0}, **kw); self.f = [1000] * 8; self.psi(0); self.go(0, 0, 0, 1)
    def go(self, used, idle, load, secs, steal=0):  # a máquina passa `secs` com tantos núcleos usados e ociosos
        for _ in range(max(1, secs // 5)):
            dt = min(5, secs); Clock.t += dt
            for i, v in ((0, used), (3, idle), (7, steal)): self.f[i] += round(v * dt * 100)
            self.fake(**{"fake-stat": "cpu  " + " ".join(map(str, self.f)) + " 0 0\n", "fake-load": load}); self.g["busy_now"]()
    def cap(self, run=()): return self.g["capacity"](list(run))
    def cores(self): return self.cap()["ncpu"]

def main(t):
    def short():
        b = Vm(t, "falta"); before = b.cap(); b.go(4.8, 0.3, 35, 900); c = b.cap()
        assert before["ncpu"] == 12 and c["ncpu"] == 5 and c["maxCpu"] == 5, (before, c)
        assert b.g["proc_budget"]() == 4 and b.g["cpu_plan"]()["procs"] == 2 and b.g["slow_cpu_max"]() == 5 and b.g["cpu_free"]()[1] < 1 and c["cpuBusy"] >= 4.5, c
        assert c["marginMB"] == before["marginMB"] and c["memAvailMB"] == before["memAvailMB"] and b.g["hardware"]() == (12, 49152), "memória e identidade não mudam"
    check("chegam 5 de 12: capacidade, teto e processos por comando sobre 5; memória igual", short)

    def partial():  # números medidos numa VM real: carga 33 e ainda assim 1,8 núcleo ocioso
        b = Vm(t, "parcial"); b.go(4.8, 1.8, 33, 900); assert b.cores() == 6, b.cores()
        f = Vm(t, "inteira"); f.go(8.5, 3.5, 20, 900); assert f.cores() == 12, ("os 12 chegam, com folga", f.cores())
    check("sobrecarga com parte ociosa também mostra a falta; com os 12 chegando, não", partial)

    def admission():
        b = Vm(t, "admite"); b.go(4.8, 0.3, 35, 900); b.go(3.0, 2.0, 3, 10)
        run = [b.job(cpu=3.0, samples=5, cpuNow=3.0)]; new = b.job("waiting", cpu=3.0, samples=5)
        w = b.walk(run, [new])[str(new["pid"])]; assert w and w["code"] in ("cpu", "cap"), w
        f = Vm(t, "folga"); f.go(3.0, 9.0, 3, 900); run = [f.job(cpu=3.0, samples=5, cpuNow=3.0)]; new = f.job("waiting", cpu=3.0, samples=5)
        assert f.walk(run, [new])[str(new["pid"])] is None, "12 entregues: cabe"
    check("com 3 núcleos em uso, outro de 3 espera se chegam 5 e entra se chegam 12", admission)

    def quota():
        b = Vm(t, "cota"); b.go(4.8, 0.3, 35, 900); g = b.g; got = []; g["set_quota"] = lambda d, c: got.append(c) or True
        def run(**kw):
            d = b.job(cpuNow=4.0, cpu=4.0, **kw); g["running_jobs"] = lambda: [d]; g["cpu_cap_pass"](Clock.t); return got
        w = b.job("waiting", cpu=2.0, lastWait="cpu"); g["cap_waiters"] = lambda d: [w]; assert run() == [2.0], ("a parte sai dos núcleos entregues", got)
        got.clear(); w["lastWait"] = "memory"; b.fake(**{"fake-cpu": 0.5}); assert run(cpuCap=2.0, cpuCapAt=1) == [4.0], ("a cota sobe até o entregue", got)
    check("cota de CPU: parte e subida sobre os núcleos entregues", quota)

    def lag():  # a medida ainda está descendo: cheia é cheia
        b = Vm(t, "descendo"); b.go(4.8, 0.2, 35, 30); c = b.cap(); assert c["ncpu"] > 6 and c["cpuBusy"] >= 0.9 * c["ncpu"], c
    check("enquanto a medida desce, a máquina cheia não parece ter folga", lag)

    def idle():
        b = Vm(t, "ociosa"); b.go(0.3, 11.7, 0.3, 900); assert b.cores() == 12, b.cores()
        b.go(0.3, 2.0, 0.3, 900); assert b.cores() == 12, ("ociosa que não conta todos os tiques", b.cores())
        b.go(2.9, 0.1, 1.0, 900); assert b.cores() == 12, ("sem demanda maior que o recebido", b.cores())
    check("máquina ociosa ou sem demanda não parece ter menos núcleos", idle)

    def back():
        b = Vm(t, "volta"); b.go(4.8, 0.3, 35, 900); assert b.cores() == 5
        b.go(11.8, 0.2, 20, 10); assert b.cores() == 12, ("o uso prova na hora", b.cores())
        b.go(4.8, 0.3, 35, 900); b.go(3.0, 9.0, 3, 60); assert b.cores() < 7, ("ociosidade curta não solta tudo", b.cores())
        b.go(3.0, 9.0, 3, 2400); assert b.cores() == 12, ("volta sem ninguém mexer", b.cores())
        b.go(4.8, 0.3, 35, 900); b.go(8.0, 4.0, 9, 2400); assert b.cores() == 12, ("volta com jobs rodando e sem fila", b.cores())
    check("os núcleos voltam: a medida sobe sozinha", back)

    def recovery():
        b = Vm(t, "recuperacao"); b.go(4.8, 0.3, 35, 900); assert b.cores() == 5
        b.go(5.5, 6.5, 5.5, 300); assert b.cores() >= 9, b.cores()
        b.go(4.8, 0.3, 35, 900); assert b.cores() == 5, "retorno da limitação deve reduzir a capacidade"
    check("recupera em minutos e volta a reduzir quando a VPS limita novamente", recovery)

    def steal():
        b = Vm(t, "steal"); b.go(6.0, 0.1, 30, 900, steal=5.9); assert b.cores() == 6, b.cores()
    check("steal não conta como núcleo recebido", steal)

    def stale():
        b = Vm(t, "atrasado"); b.go(4.8, 0.3, 35, 900); old = [x - 1000 for x in b.f[:7]]; kept = json.loads(Path(b.g["CORES"]).read_text())
        b.g["cores_step"](old, 12); assert json.loads(Path(b.g["CORES"]).read_text()) == kept
    check("leitura atrasada de outro processo não recomeça a medida", stale)

    def new_machine():
        b = Vm(t, "troca"); b.go(4.8, 0.3, 35, 900); b.fake(**{"fake-ncpu": 8}); b.go(1, 7, 1, 5); assert b.cores() == 8, b.cores()
        b.go(3.9, 0.1, 35, 900); assert b.cores() == 4; b.f = [10] * 8; b.go(3.9, 0.1, 35, 5); assert b.cores() == 4, "reinício: contadores do zero"
    check("troca de máquina recomeça a medida; contador zerado não a estraga", new_machine)

    def delivery():
        b = Vm(t, "entrega"); b.go(4.8, 0.3, 35, 900); g, c = b.g, b.cap()
        big = b.job("waiting", cpu=7.0, samples=5, priority=True)
        assert g["prio_waits"](big, {"code": "cpu"}, c, Clock.t), "entrega maior que os núcleos de hoje reserva já"
        assert b.walk([], [big])[str(big["pid"])] is None, "e entra quando nenhum pesado roda"
        b.fake(**{"fake-load": 30}); assert g["load_per_core"]() == 2.5, "sobrecarga e porta da entrega: por núcleo contratado"
    check("publicação e entrega seguem com garantia", delivery)

    def off():
        b = Vm(t, "desligado"); b.go(4.8, 0.3, 35, 900); (b.state / "config/native.json").write_text(json.dumps({"tune": {"cpuDelivered": False}})); assert b.cores() == 12
        m = lib.Box(t, "mac", platform="darwin"); m.fake(**{"fake-stat": "cpu 1 1 1 1 1 1 1 1", "fake-cpu": 1}); assert m.g["cpus"]() == 12
    check("desligado, ou no Mac: os núcleos da máquina", off)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d: main(Path(d))
    sys.exit(1 if lib.FAILED else 0)
