"""Memória de comando sem histórico: vale o programa pesado que ele roda; sem parecido, prudência quando a memória é curta.
Sem isso, um render novo entra com o palpite pequeno, usa muito mais e o swap para a fila.
Uso: python3 memoria-parecida.py [caminho do vps-heavy]"""
import importlib.util, json, os, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

spec = importlib.util.spec_from_file_location("cpu_reserva", Path(__file__).with_name("cpu-reserva.py"))
lib = importlib.util.module_from_spec(spec); spec.loader.exec_module(lib)
Clock, check, HW = lib.Clock, lib.check, [10, 16384]
RENDER = [6000, 7000, 8000, 9000, 9000, 9500, 11000, 11200, 11400, 11500]

def box(t, name, rows):
    b = lib.Box(t, name, ncpu=10, mb=16384, platform="darwin"); b.g["mac_in_use"] = lambda: False; b.g["alive"] = lambda p: True
    Path(b.g["HIST"]).write_text("".join(json.dumps({"t": 1, "familyVersion": 1, "rc": 0, "durationS": 300, "cpu": 0.5, "real": True, "hw": HW, "proj": "outro", "est": {"samples": 3}, **r}) + "\n" for r in rows))
    return b
renders = [{"k": f"/opt/homebrew/bin/blender -b -P cena{i}.py", "memMB": m} for i, m in enumerate(RENDER)]
def est(b, cmd, cwd="/tmp/x"): return b.g["estimate"]({"command": f"bash -c {cmd}", "argv": ["bash", "-c", cmd], "cwd": str(cwd)})

def main(t):
    def real():
        b = box(t, "real", renders); cmd = 'D=/x; B=$HOME/.local/opt/blender; [ "$(uname)" = Darwin ] && B=/opt/homebrew/bin/blender; for m in a b; do $B -b -P nova.py -- --modo $m; done'
        e = est(b, cmd); assert 11000 <= e["memMB"] <= 11500, e
        b.fake(**{"fake-mem": 8700 + 3000, "fake-cpu": 1}); run = [b.job(cpu=1.0, samples=5, cpuNow=1.0)]
        j = b.job("waiting", startedAt=None); j["est"] = e; (Path(b.g["JOBS"]) / f"{j['pid']}.json").write_text(json.dumps(j))
        w = b.walk(run, [j])[str(j["pid"])]; assert w and w["code"] == "memory" and w["needMB"] >= 11000, w
        b.g["running_jobs"] = lambda: []; assert b.walk([], [j])[str(j["pid"])] is None, "nada pesado rodando: entra sozinho"
    check("render com texto novo espera a memória que os outros renders usaram", real)

    def inside():
        b = box(t, "inside", renders); d = t / "proj"; (d / "sub").mkdir(parents=True)
        (d / "seg.sh").write_text("source sub/lib.sh\nbash sub/render.sh\n"); (d / "sub/lib.sh").write_text("X=1\n"); (d / "sub/render.sh").write_text('B=/opt/homebrew/bin/blender\n"$B" -b\n')
        for cmd in ("bash seg.sh", "cd sub && bash render.sh", "BLENDER=x; $BLENDER -b"): assert est(b, cmd, d)["memMB"] > 11000, cmd
        assert est(b, "bash nao-existe.sh", d)["memMB"] == 800
        n = box(t, "prog", [{"k": "bash seg.sh", "memMB": 9000, "prog": "blender"}]); assert est(n, "/opt/x/blender -b")["memMB"] == 9000, "o maior processo medido ensina, mesmo com o nome escondido"
    check("programa dentro de script, de script chamado por script e em variável", inside)

    def edges():
        b = box(t, "edges", renders + [{"k": "bash a.sh", "memMB": 9000, "prog": "node"}, {"k": "/usr/bin/jq . x", "memMB": 40}])
        assert est(b, "node teste.js")["memMB"] == 800, "node roda qualquer coisa: não ensina"
        assert est(b, "jq . y")["memMB"] == 800, "programa leve"
        assert est(b, "cat blender-notas.txt")["memMB"] == 800, "outro nome"
        assert est(box(t, "other", [{**r, "hw": [12, 49152]} for r in renders]), "blender -b")["memMB"] == 800, "outra máquina"
        assert est(box(t, "empty", []), "blender -b")["memMB"] == 800, "sem histórico nenhum"
        own = box(t, "own", renders + [{"k": "bash -c blender leve", "memMB": 300, "proj": "x"}] * 3); assert est(own, "blender leve")["memMB"] == 300, "o histórico do próprio comando vale mais"
        old = box(t, "old", [{"k": "bash -c /usr/bin/git push", "memMB": 3000}]); assert est(old, "git status")["memMB"] == 800, "ferramenta do sistema numa linha antiga"
        guess = [{"k": "bash -c /opt/x/bin/git push && npm run e2e", "memMB": 12000}]; assert est(box(t, "guess", guess), "git status")["memMB"] == 800, "só o nome, um caso: pode ter sido o vizinho"
        assert est(box(t, "guess3", guess * 3), "git status")["memMB"] == 12000, "repetiu: vale"
        blob = t / "blob.sh"; blob.write_text("X=" + "a" * 60000 + "\nblender -b\n"); began = time.monotonic()
        assert est(b, f"bash {blob}")["memMB"] > 11000 and time.monotonic() - began < 5, "linha contínua enorme não para a fila (a busca não pode ser quadrática)"
        assert est(b, "true # blender")["memMB"] == 800, "comentário"
        assert b.g["prog_name"]("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --x") == "google chrome"
    check("quem não ensina: interpretador, programa leve, nome parecido, outra máquina", edges)

    def blind():
        b = box(t, "blind", [{"k": f"t{i}", "memMB": 2000 + 200 * i, "est": {"samples": 0}} for i in range(30)]); run = [b.job(cpu=1.0, samples=5, cpuNow=1.0)]
        new = b.job("waiting", startedAt=None, cpu=1.0); at = lambda free: (b.fake(**{"fake-mem": free + 3000, "fake-cpu": 1}), b.walk(run, [new])[str(new["pid"])])[1]
        assert (at(5000) or {}).get("code") == "memory", "5 GB livres e desconhecidos daqui usam até 7,2 GB: espera"
        assert at(9000) is None, "memória de sobra: entra com o palpite pequeno"
        big = b.job(cpu=1.0, samples=5, cpuNow=1.0, rssMB=6000); big["est"]["p90S"] = 9000; (Path(b.g["JOBS"]) / f"{big['pid']}.json").write_text(json.dumps(big)); Clock.t += 400
        light = b.job("waiting", startedAt=None, cpu=0.5, samples=5); light["est"].update(memMB=4500, durationS=20000); (Path(b.g["JOBS"]) / f"{light['pid']}.json").write_text(json.dumps(light)); b.fake(**{"fake-mem": 8000}); r = b.walk([big], [new, light])
        assert r[str(new["pid"])]["code"] == "memory" and r[str(light["pid"])]["code"] == "starve", ("esperou o limite: a reserva guarda a memória prudente, não os 800 MB", r)
        b.g["running_jobs"] = lambda: [big]; assert not b.g["vps_room"](new), "a volta do Mac usa a mesma conta"
        few = box(t, "few", [{"k": "t", "memMB": 9000, "est": {"samples": 0}}]); n = few.job("waiting", startedAt=None, cpu=1.0); few.fake(**{"fake-mem": 8000, "fake-cpu": 1})
        assert few.walk([few.job(cpu=1.0, samples=5, cpuNow=1.0)], [n])[str(n["pid"])] is None, "um caso só não é regra"
    check("sem parecido: prudente só com memória curta", blind)

    def shown():
        b = box(t, "shown", []); tag = lambda **kw: b.g["admit_tag"]({"status": "running", "estimate": {"memMB": 800, "durationS": 300, "samples": 0}, **kw})
        assert "0.8G (usa 10.8G)" in tag(rssMB=11059), tag(rssMB=11059)
        assert "usa" not in tag(rssMB=500) and "usa" not in tag() and "usa" not in tag(status="waiting", rssMB=11059)
    check("ls: memória real quando passa da previsão", shown)

    def recorded():
        st = t / "rec"; (st / "config").mkdir(parents=True)
        subprocess.run([str(lib.SCRIPT), "--no-dedupe", "python3", "-c", "import time; x = bytearray(90 << 20); time.sleep(6)"], env={**os.environ, "HEAVY_STATE_DIR": str(st), "VPS_HEAVY_NATIVE": "0"}, capture_output=True, timeout=60)
        rows = [json.loads(l) for l in (st / "history.jsonl").read_text().splitlines()]; assert str(rows[-1].get("prog")).startswith("python3"), rows
    check("o histórico grava o maior processo", recorded)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d: main(Path(d))
    sys.exit(1 if lib.FAILED else 0)
