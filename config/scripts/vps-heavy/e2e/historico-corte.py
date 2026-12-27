"""Histórico com data de corte: execução medida com a máquina lotada (PSI/carga altos) fica fora da CPU típica
(estimativa da família e teto automático). Estado temporário, sem carga real.
Uso: python3 historico-corte.py [caminho do vps-heavy]"""
import json, os, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

sys.dont_write_bytecode = True
SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED = []

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:300]}", flush=True)

def main(t):
    (t / "config").mkdir(parents=True)
    os.environ.update(HEAVY_STATE_DIR=str(t), VPS_HEAVY_NATIVE="0")
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    g["hardware"] = lambda: (12, 48000)
    HIST, NATIVE = Path(g["HIST"]), t / "config" / "native.json"
    now = int(time.time())
    d = {"pid": 1, "command": "npm test", "cwd": str(t)}
    def row(cpu, **kw): return {"t": now - 3600, "familyVersion": 1, "k": "npm test", "proj": g["proj_of"](str(t)), "memMB": 500, "cpu": cpu,
                                "durationS": 300, "rc": 0, "pss": True, "hw": [12, 48000], **kw}
    est = lambda h: g["family_est"](d, h)["cpu"]

    def happy():
        h = [row(4.0, psiAvg=10, lpcAvg=0.5)] * 2 + [row(1.0, psiAvg=85, lpcAvg=4.0)] * 8  # lotada: recebeu 1 núcleo
        assert est(h) == 4.0, est(h)
        assert est([row(4.0, psiAvg=10, lpcAvg=0.5)] * 2 + [row(1.0, psiAvg=10, lpcAvg=3.0)] * 8) == 4.0, "carga por núcleo sozinha também lota"
    check("execução lotada sai da CPU típica da família", happy)

    def all_crowded():
        assert est([row(1.5, psiAvg=90, lpcAvg=5)] * 5) == 1.5, "todas lotadas: usa todas (nunca zero)"
        assert g["calm_cpu"]([]) == []
    check("todas as linhas lotadas: volta a usar todas", all_crowded)

    def cutoff():
        old, new = [row(1.0, t=now - 7200)] * 9, [row(3.0, t=now - 60)]  # linhas antigas sem a carga medida
        assert est(old + new) == 1.0, "corte desligado (0): linha sem medida vale"
        NATIVE.write_text(json.dumps({"tune": {"histCutoffTs": now - 3600}}))
        try:
            assert est(old + new) == 3.0, "corte: antiga sem medida conta como lotada"
            assert est(new + [row(1.0, t=now - 7200, psiAvg=5, lpcAvg=0.2)] * 9) == 1.0, "antiga COM medida calma vale mesmo antes do corte"
        finally: NATIVE.unlink()
    check("data de corte: só vale para linha sem a carga medida, 0 desliga", cutoff)

    def slots():
        HIST.write_text("".join(json.dumps(r) + "\n" for r in [row(2.0, psiAvg=10, lpcAvg=0.5)] * 20 + [row(0.5, psiAvg=90, lpcAvg=4)] * 40))
        NATIVE.write_text(json.dumps({"tune": {"slotPriorN": 0, "maxCpuPerCore": 1.0}}))
        try:
            n = g["learned_slots"](12, 48000)
            assert n == 6, f"teto pela CPU calma (12 / 2 = 6), não pela lotada (12 / 0,5 = 24): {n}"
        finally: NATIVE.unlink(); HIST.unlink()
    check("teto automático usa a CPU típica sem as execuções lotadas", slots)

    def rec():
        g["RUN_LOAD"].clear(); g["RUN_LOAD"].update(n=4, psi=200.0, lpc=6.0, lpcMax=2.5)
        g["record"]({"pid": 1, "command": "npm test", "cwd": str(t), "est": {}}, 400, 600, 300, 0)
        r = json.loads(HIST.read_text().splitlines()[-1])
        assert (r["psiAvg"], r["lpcAvg"], r["lpcMax"]) == (50.0, 1.5, 2.5), r
        assert not g["hist_crowded"](r), "PSI 50 < 60 e carga 1,5 < 2: calma"
        g["RUN_LOAD"].clear(); g["record"]({"pid": 1, "command": "npm test", "cwd": str(t), "est": {}}, 400, 600, 300, 0)
        assert "psiAvg" not in json.loads(HIST.read_text().splitlines()[-1]), "sem amostra: não inventa carga"
    check("record grava a carga média da execução", rec)

with tempfile.TemporaryDirectory() as d: main(Path(d))
sys.exit(1 if FAILED else 0)
