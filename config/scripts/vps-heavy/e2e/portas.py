"""Dois e2e que abrem a mesma porta não rodam juntos na mesma máquina; com portas diferentes, rodam.
Uso: python3 portas.py [caminho do vps-heavy]"""
import json, os, runpy, shutil, socket, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:800]}"), flush=True)
    if not cond: FAILED.append(name)
def free_port():
    with socket.socket() as x: x.bind(("127.0.0.1", 0)); return x.getsockname()[1]
SERVE = """import os, socket, sys, time
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
time.sleep(1); t0 = time.time()
s.bind(("127.0.0.1", int(os.environ.get("E2E_PORTA") or sys.argv[1]))); s.listen(); time.sleep(5)
print("JANELA", t0, time.time())
"""

def main(t):
    state, repo = t / "estado", t / "repo"
    (state / "config").mkdir(parents=True); repo.mkdir()
    for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (state / k).write_text(str(v))
    (state / "config/native.json").write_text(json.dumps({"tune": {"endToEndMax": 4, "unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-nunca-casa"}, "brake": {"enabled": False}}))
    (state / "config/max-jobs").write_text("6")
    (repo / "serve.py").write_text(SERVE)
    os.environ.update(HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="0", ORCA_BACKGROUND_LAUNCH="1")
    for k in ("E2E_PORTA", "PORT"): os.environ.pop(k, None)
    def par(*cmds):  # [(código, início, fim)] dos jobs postos juntos na fila
        ps = [subprocess.Popen([str(SCRIPT), "--no-dedupe", "--group", "e2e", "--", *c], cwd=repo, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for c in cmds]
        out = []
        for p in ps:
            o, e = p.communicate(timeout=120); w = next((l.split() for l in o.splitlines() if l.startswith("JANELA")), ["", 0, 0])
            out.append((p.returncode, float(w[1]), float(w[2]), e[-300:]))
        return out
    juntos = lambda r: r[0][1] < r[1][2] and r[1][1] < r[0][2]
    a, b, c = free_port(), free_port(), free_port()
    r = par(["python3", "serve.py", str(a)], ["python3", "serve.py", str(a)])
    ok("primeira vez do comando, porta ainda não medida: um de cada vez, os dois passam", [x[0] for x in r] == [0, 0] and not juntos(r), r)
    rows = [json.loads(l) for l in (state / "history.jsonl").read_text().splitlines()]
    ok("o histórico guarda a porta que cada um abriu", [x.get("ports") for x in rows] == [[a], [a]], rows)
    outro = ["bash", "-c", f"exec python3 serve.py {a}"]; par(outro)
    r = par(["python3", "serve.py", str(a)], outro)
    ok("comandos diferentes, já medidos, com a mesma porta: um de cada vez, os dois passam", [x[0] for x in r] == [0, 0] and not juntos(r), r)
    r = par(["env", f"E2E_PORTA={b}", "python3", "serve.py", str(a)], ["env", f"E2E_PORTA={c}", "python3", "serve.py", str(a)])
    ok("mesmo comando com a porta trocada pela variável: rodam juntos", [x[0] for x in r] == [0, 0] and juntos(r), r)

    s = runpy.run_path(str(SCRIPT))["port_plan"].__globals__
    row = lambda ports, rc=0, key=None, k="python3 serve.py": json.dumps({"k": k, "proj": "repo", "rc": rc, "ports": ports, "portKey": key or plan()[0]}) + "\n"
    def plan(*argv, **kw):
        argv = list(argv) or ["python3", "serve.py"]
        return s["port_plan"]({"argv": argv, "command": " ".join(argv), "cwd": str(repo), "family": "python3 serve.py", **kw})
    if shutil.which("lsof"):  # o Mac não tem `ss`
        real = subprocess.run
        def sem_ss(cmd, *a, **k):
            if cmd[0] == "ss": raise FileNotFoundError(cmd[0])
            return real(cmd, *a, **k)
        with socket.socket() as x:
            x.bind(("127.0.0.1", 0)); x.listen(); subprocess.run = sem_ss
            try: achou = s["listen_ports"]({str(os.getpid())})
            finally: subprocess.run = real
            ok("sem `ss`, o `lsof` acha a porta do processo", x.getsockname()[1] in (achou or ()), achou)
    hist = lambda *ls: (state / "history.jsonl").write_text("".join(ls))
    hist(); ok("nunca medido: sem palpite", plan()[1] is None)
    ok("nunca medido, com a porta na variável: vale a variável", plan("env", "APP_PORT=4791", "python3", "serve.py")[1] == [4791])
    ok("nome que só parece porta e número que não é porta: fora", plan("env", "REPORT=4791", "PORT=80", "python3", "serve.py")[1] is None)
    os.environ["ORCA_AGENT_HOOK_PORT"] = "45123"; ok("porta do terminal não é do job", plan()[1] is None); del os.environ["ORCA_AGENT_HOOK_PORT"]
    npm = lambda nome, repo=repo: s["port_plan"]({"argv": [], "command": "", "cwd": str(repo), "family": f"pnpm run {nome}"})
    hist(row([4310], k="pnpm run web", key=npm("web")[0])); ok("outro script do package.json não herda a porta", npm("web")[1] == [4310] and npm("api")[1] is None, npm("api"))
    ok("o mesmo comando em outro projeto não é o mesmo script", npm("web")[0] != npm("web", t / "outro")[0])
    hist(row([4310, 40001]), row([4310, 40777])); ok("a porta sorteada a cada vez não conta", plan()[1] == [4310])
    hist(row([4310]), row([], rc=1)); ok("a execução que morreu antes de abrir a porta não apaga a medida", plan()[1] == [4310])
    hist(row([4310], k="python3 serve.py outro")); ok("o mesmo script com outro arquivo, nunca medido: vale a porta do script", plan()[1] == [4310])
    hist(row([4100]), row([4310], k="python3 serve.py outro")); ok("com medida do próprio comando, só ela vale", plan()[1] == [4100])
    sh = lambda x: {"argv": ["bash", "-c", x], "command": f"bash -c {x}", "cwd": str(repo), "family": f"bash -c {x}"}
    hist(row([4310], k="bash -c um", key=s["port_plan"](sh("dois"))[0])); ok("`bash -c` de outro texto não é o mesmo script", s["port_plan"](sh("dois"))[1] is None)
    hist(row([])); ok("medido e sem porta: não segura ninguém", plan()[1] == [])
    hist(row([4310], key="outra")); ok("mesma família com outras variáveis, sem porta dita: supõe a mesma porta", plan("env", "MODO=x", "python3", "serve.py")[1] == [4310])
    job = lambda pid, ports, key="k", fam="f", **kw: {"pid": pid, "ports": ports, "portKey": key, "family": fam, "group": "e2e", "status": "running", "command": "x", "cwd": str(repo), **kw}
    clash = s["port_clash"]
    ok("a porta em comum aparece no motivo", clash(job(1, [4310, 9]), job(2, [4310])) == "a porta 4310, que o job 2 usa")
    ok("o mesmo script, ainda sem medida: um de cada vez", "do mesmo script" in clash(job(1, None), job(2, [4310])))
    ok("porta que o job abriu sem estar prevista também conta", "5000" in clash(job(1, [5000]), job(2, None, key="z", portsSeen=[5000])))
    ok("portas diferentes ou comandos sem medida e diferentes: juntos", not clash(job(1, [1]), job(2, [2])) and not clash(job(1, None), job(2, None, key="g")))
    ok("job de versão antiga, sem os campos: juntos", not clash({"pid": 1, "family": "f"}, {"pid": 2, "family": "f"}))
    full = s["group_full"](job(1, [4310], status="waiting"), [job(2, [4310])])
    ok("o ls diz qual porta e qual job", "4310" in str(s["reason"]({"code": "group", "why": full}, {})), full)

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-portas-"))
    try: main(t)
    finally: shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
