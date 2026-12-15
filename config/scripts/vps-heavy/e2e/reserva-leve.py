"""Partes da reserva de núcleos que não precisam de sudo, systemd nem carga: planejamento, trava de teste e invasores.
Uso: python3 reserva-leve.py [caminho do vps-heavy]"""
import json, os, runpy, sys, tempfile, time
from pathlib import Path

script = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[1] / "vps-heavy")
with tempfile.TemporaryDirectory() as d:
    os.environ.update(HEAVY_STATE_DIR=d, VPS_HEAVY_NATIVE="0")
    os.makedirs(f"{d}/config")
    s = runpy.run_path(script, run_name="lib")
    ok = lambda name, cond: print(("PASS " if cond else "FAIL ") + name, flush=True) or cond
    res = []
    res.append(ok("lista de núcleos: ida e volta", s["read_cpus"]("0-3,6,8-9") == [0, 1, 2, 3, 6, 8, 9] and s["fmt_cpus"]([0, 1, 2, 3, 6, 8, 9]) == "0-3,6,8-9"))
    reason = s["reserve_avail"]({"pid": os.getpid()})
    res.append(ok("estado de teste sem measureReserveUnits não reserva (trava)", reason[0] is False and "teste" in reason[1]))
    Path(f"{d}/config/native.json").write_text(json.dumps({"tune": {"measureReserve": False}}))
    time.sleep(0.01); os.utime(f"{d}/config/native.json", None)
    res.append(ok("desligada por tune", s["reserve_avail"]({"pid": os.getpid()}) == (False, "desligada (measureReserve)")))
    Path(f"{d}/config/native.json").write_text(json.dumps({"tune": {"measureReserveCores": "0-7", "measureCpuShare": 0.5}}))
    os.utime(f"{d}/config/native.json", (time.time() + 5, time.time() + 5))
    r, o = s["reserve_plan"]()
    sib = lambda c: set(s["read_cpus"](open(f"/sys/devices/system/cpu/cpu{c}/topology/thread_siblings_list").read())) & set(range(8)) if os.path.exists(f"/sys/devices/system/cpu/cpu{c}/topology/thread_siblings_list") else {c}
    res.append(ok("plano: reservados e resto separados e completos", r and o and not set(r) & set(o) and sorted(r + o) == list(range(8))))
    res.append(ok("plano: núcleo físico inteiro de um lado só", all(sib(c) <= set(r) or sib(c) <= set(o) for c in range(8))))
    mem, snap = {}, {"10": {"cpuS": 0.0, "args": "node medir"}, "11": {"cpuS": 0.0, "args": "stress"}, "12": {"cpuS": 0.0, "args": "[kworker]"}, "13": {"cpuS": 0.0, "args": "idle"}}
    core = {"10": 1, "11": 2, "12": 2, "13": 2}.get
    s["reserve_intruders"](mem, snap, "0-3", {"10"}, core)
    mem["it"] -= 10
    snap2 = {"10": {"cpuS": 9.0, "args": "node medir"}, "11": {"cpuS": 5.0, "args": "stress"}, "12": {"cpuS": 9.0, "args": "[kworker]"}, "13": {"cpuS": 0.1, "args": "idle"}}
    out = s["reserve_intruders"](mem, snap2, "0-3", {"10"}, core)
    res.append(ok("invasor: só quem gasta CPU nos núcleos reservados e não é da medição", [x["pid"] for x in out] == [11]))
    out = s["reserve_intruders"](mem, snap2, "4-7", {"10"}, core)
    res.append(ok("invasor: fora dos núcleos reservados não conta", out == []))
sys.exit(0 if all(res) else 1)
