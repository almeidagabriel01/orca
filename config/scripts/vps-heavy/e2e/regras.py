"""Regras aprendidas por condição: caso -> regra, minHits, espera na admissão. Sem carga, sem tocar a fila real.
Uso: python3 regras.py [caminho do vps-heavy]"""
import json, os, sys, tempfile, time
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED = []

class Clock:  # relógio falso
    t = time.time()
    def __getattr__(self, k): return getattr(time, k)
    def time(self): return Clock.t

def load_script(state):
    os.environ.update(HEAVY_STATE_DIR=state, VPS_HEAVY_NATIVE="0")
    g = {"__name__": "lib", "__file__": str(SCRIPT)}
    exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), g)
    g["time"] = Clock()
    return g

def check(name, fn):
    try: fn(); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:300]}", flush=True)

def job(pid, cmd="npm run x", **kw):
    return {"pid": pid, "status": "running", "command": cmd, "cwd": "/tmp/x", "startedAt": Clock.t - 600, **kw}

def main(t):
    state = t / "state"; (state / "config").mkdir(parents=True)
    g = load_script(str(state))
    def fake_psi(cpu): (state / "fake-brake.json").write_text(json.dumps({"cpu": cpu}))
    def case(factor, psi=83, heavy=5, jobs=()):
        return {"t": Clock.t, "hw": list(g["hardware"]()), "factor": factor, "psi": {"cpu": psi}, "heavy": heavy, "jobs": list(jobs)}
    rules = lambda: json.loads(Path(g["RULES"]).read_text())["rules"] if os.path.exists(g["RULES"]) else []
    new = job(900, status="waiting")

    def um_caso_nao_vale():
        g["rules_learn"](case("cpu-fora"))
        r = rules(); assert len(r) == 1 and r[0]["hits"] == 1 and r[0]["cpuPsi"] == 80 and r[0]["heavy"] == 5, r
        fake_psi(85); g["running_jobs"] = lambda: [job(i) for i in range(5)]
        assert g["rule_wait"](new, {}, 5, Clock.t) is None, "um caso só não é regra"
    check("um caso só não bloqueia (ruleMinHits)", um_caso_nao_vale)

    def dois_casos():
        Clock.t += 60; g["rules_learn"](case("cpu-fora", psi=87, heavy=6))
        r = rules(); assert len(r) == 1 and r[0]["hits"] == 2 and r[0]["cpuPsi"] == 80 and r[0]["heavy"] == 5, r  # mantém o mais conservador
        fake_psi(85); w = g["rule_wait"](new, {}, 5, Clock.t)
        assert w and w["code"] == "rule" and w["id"] == r[0]["id"], w
        assert "regra aprendida" in g["reason"](w, {"cap": 9}) and g["missing"](w, {"cap": 9})
        assert g["rule_wait"](new, {}, 5, Clock.t, True) is None, "regra de carga com núcleo livre para o job (PSI de leque na cota) passa"
        fake_psi(40); assert g["rule_wait"](new, {}, 5, Clock.t) is None, "PSI baixo passa"
        fake_psi(85); assert g["rule_wait"](new, {}, 3, Clock.t) is None, "poucos pesados passa"
        assert g["rule_wait"](new, {}, 0, Clock.t) is None, "nada rodando nunca bloqueia"
    check("dois casos viram regra que bloqueia com PSI alto e pesados; passa com PSI baixo", dois_casos)

    def validade():
        fake_psi(85); Clock.t += g["tune"]("ruleTtlH") * 3600 + 1
        assert g["rule_wait"](new, {}, 5, Clock.t) is None, "regra velha é ignorada"
        g["rules_learn"](case("memoria")); g["rules_learn"](case("cpu-fila", psi=99, heavy=4))
        r = rules(); assert len(r) == 1 and r[0]["hits"] == 1 and r[0]["cpuPsi"] == 95, r  # a velha caiu, memória ignorada
    check("regra velha é ignorada e some na gravação; fator de memória não gera regra", validade)

    def par():
        jobs = [{"cls": "vitest", "pace": 2.0}, {"cls": "tsc", "pace": 1.8}, {"cls": "gradle", "pace": 1.0}]
        g["rules_learn"](case("combinacao", jobs=jobs)); g["rules_learn"](case("combinacao", jobs=jobs))
        p = [r for r in rules() if r["kind"] == "pair"]; assert p and p[0]["classes"] == ["tsc", "vitest"] and p[0]["hits"] == 2, p
        fake_psi(1); g["running_jobs"] = lambda: [job(1, "pnpm exec tsc -b")]
        assert g["rule_wait"](job(901, "pnpm exec vitest run"), {}, 1, Clock.t)["code"] == "rule"
        assert g["rule_wait"](job(902, "gradle build"), {}, 1, Clock.t) is None, "outra classe passa"
        g["running_jobs"] = lambda: [job(1, "gradle build")]
        assert g["rule_wait"](job(901, "pnpm exec vitest run"), {}, 1, Clock.t) is None, "par não montado passa"
    check("par de classes espera quando a outra roda", par)

with tempfile.TemporaryDirectory() as d: main(Path(d))
sys.exit(1 if FAILED else 0)
