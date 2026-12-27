"""Palavra de medição dentro de um script não faz do comando uma medição; o processo de medição faz, e aí ela fica sozinha.
Processos reais, padrões de fábrica, contêiner de mentira (cgroup em pasta). Estado em pasta temporária, nunca a fila real.
Uso: python3 medicao-script.py [caminho do vps-heavy]"""
import json, os, shutil, signal, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "vps-heavy").resolve()
FAILED = []

class World:
    def __init__(self):
        self.dir = Path(tempfile.mkdtemp()); self.q = self.dir / "s"; self.cg = self.dir / "cg"; (self.q / "config").mkdir(parents=True); self.cg.mkdir()
        self.bin = self.dir / "vps-heavy"; shutil.copy(SCRIPT, self.bin); self.procs = []; self.extra = []
        (self.q / "config/max-jobs").write_text("8")
        (self.q / "config/native.json").write_text(json.dumps({"brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0},
            "tune": {"sessionMaxWaiting": 0, "strictAlone": True, "measureSampleS": 1, "measureGraceS": 3}}))
        for k, v in (("fake-mem", 30000), ("fake-cpu", 1), ("fake-ncpu", 12), ("fake-total-mb", 48000)): (self.q / k).write_text(str(v))
        (self.q / "fake-brake.json").write_text('{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":30000,"swapIO":0,"swapPct":0}')
        self.env = {**os.environ, "HEAVY_STATE_DIR": str(self.q), "VPS_HEAVY_NATIVE": "0", "VPS_HEAVY_UNKNOWN_GAP_S": "0", "VPS_HEAVY_CGROUP_ROOT": str(self.cg)}

    def script(self, name, body):  # a palavra fica só dentro do arquivo, nunca no comando
        (self.dir / name).write_text(body + "\n"); return self.start("bash", name)

    def start(self, *args):
        out = open(self.dir / f"out{len(self.procs)}", "w+")
        p = subprocess.Popen([str(self.bin), "--no-dedupe", *args], cwd=self.dir, env=self.env, stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        p.out = out; self.procs.append(p); return p

    def boxed(self, argv0, name="ab"):  # processo "dentro de um contêiner": fora da árvore do job, no cgroup de um contêiner sem dono
        p = subprocess.Popen(["bash", "-c", f"exec -a '{argv0}' sleep 60"]); self.extra.append(p)
        box = self.cg / f"docker-{name * 32}.scope"; box.mkdir(exist_ok=True); (box / "cgroup.procs").write_text(f"{p.pid}\n")
        return p

    def job(self, p):
        try: return json.loads((self.q / "jobs" / f"{p.pid}.json").read_text())
        except (OSError, ValueError): return {}

    def paused(self, p): return self.paused_pid(p.pid)
    def paused_pid(self, pid): return (self.q / "paused" / f"{pid}.json").exists()
    def text(self, p): p.out.seek(0); return p.out.read()

    def close(self):
        for p in self.procs:
            try: os.killpg(p.pid, signal.SIGCONT); os.killpg(p.pid, signal.SIGKILL)
            except OSError: pass
            p.wait()
        for p in self.extra: p.kill(); p.wait()
        subprocess.run(["pkill", "-9", "-f", str(self.dir)], capture_output=True)
        shutil.rmtree(self.dir, ignore_errors=True)

def until(cond, secs=25, what="não aconteceu no prazo"):
    end = time.time() + secs
    while time.time() < end:
        if cond(): return
        time.sleep(0.2)
    raise AssertionError(what)

def check(name, fn):
    w = World()
    try: fn(w); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:400]}", flush=True)
    finally: w.close()

running = lambda w, p: w.job(p).get("status") == "running"
waiting = lambda w, p: w.job(p).get("status") == "waiting"
MENTION = "# roda o lighthouse só com --com-medicao"
# navegador sem janela, cliente docker e comandos que só citam o caminho: nada disso é medição
CITERS = ("chrome-headless-shell", "docker logs -f web", "node /x/node_modules/.bin/vitest run perf/medir.test.ts",
          "node /x/node_modules/.bin/eslint perf/medir.mjs src", "grep -n x perf/medir.sh", "git -C /x/projects/lighthouse status")
COMMON = MENTION + "".join(f"\n(exec -a '{c}' sleep 40) &" for c in CITERS) + "\nwait"
MEASURES = f"{MENTION}\nwhile [ ! -e go ]; do sleep 0.2; done\n(exec -a 'node perf/medir.mjs' sleep 8)\nsleep 40"
NEIGHBOUR = "# roda vitest\nsleep 41"  # teste: a fila não congela

def real(w): return [v for v in json.loads((w.q / "learn.json").read_text()).values() if v.get("real")] if (w.q / "learn.json").exists() else []
def measure_file(w): (w.dir / "perf").mkdir(); (w.dir / "perf/medir.sh").write_text("sleep 8\n")
def strict_wait(w, p, why):
    until(lambda: waiting(w, p) and w.job(p).get("lastWait") == "strict", 10, why)

def common_suite(w):
    first = w.start("sleep", "41"); until(lambda: running(w, first))
    suite = w.script("run.sh", COMMON)
    until(lambda: running(w, suite), 10, f"a suíte esperou a fila esvaziar: {w.job(suite).get('lastWait')}")
    time.sleep(5)
    after = w.start("sleep", "42"); until(lambda: running(w, after), 10, "a suíte segurou a fila")
    assert not w.paused(first) and not real(w), "tomou citação por medição"

def command_that_measures(w):
    measure_file(w)
    first = w.start("sleep", "4"); until(lambda: running(w, first))
    m = w.start("sh", "perf/medir.sh"); strict_wait(w, m, "o comando de medição não esperou sozinho")
    until(lambda: running(w, m))
    other = w.start("sleep", "43"); time.sleep(3)
    assert waiting(w, other), "entrou ao lado da medição"

def script_that_runs_it(w):  # uma linha do script roda o arquivo de medição: sozinho já na 1ª vez, ao lado de quem não se congela
    measure_file(w)
    first = w.script("t.sh", NEIGHBOUR); until(lambda: running(w, first))
    m = w.script("ci.sh", "echo antes\nsh perf/medir.sh"); strict_wait(w, m, "a medição começou acompanhada")

def guarded_line(w):  # a linha que roda a medição está desligada: espera sozinho, mas o navegador e o docker não seguram a fila
    m = w.script("ci.sh", '[ "${LH:-}" ] && npx lighthouse "$URL"\n(exec -a chrome-headless-shell sleep 40) &\n(exec -a "docker logs -f web" sleep 40) &\nwait')
    until(lambda: running(w, m), 10, "o script não entrou")
    other = w.start("sleep", "50"); until(lambda: running(w, other), 15, "segurou a fila sem medir")

def sometimes(w):  # a mesma família roda a medição só às vezes: toda vez espera sozinho, e tendo medido uma vez também
    measure_file(w)
    body = "if [ -e mede ]; then sh perf/medir.sh; fi\nsleep 4"
    m = w.script("ci.sh", body); assert m.wait(30) == 0, w.text(m)
    first = w.script("t.sh", NEIGHBOUR); until(lambda: running(w, first))
    (w.dir / "mede").touch(); strict_wait(w, w.script("ci.sh", body), "começou acompanhada depois de uma rodada sem medir")

def lines(w):  # o que roda a medição e o que só parece
    g, old = {"__name__": "lib", "__file__": str(w.bin)}, dict(os.environ)
    os.environ.update(w.env)
    try: exec(compile(w.bin.read_text(), str(w.bin), "exec"), g)
    finally: os.environ.clear(); os.environ.update(old)
    def kind(line): (w.dir / "l.sh").write_text("# lighthouse\n" + line + "\n"); return g["strict_text"](["bash", str(w.dir / "l.sh")])
    runs = ("node perf/medir.mjs", "sh ./perf/medir.sh", "perf/medir.sh", "timeout 600 node perf/medir.mjs", "env A=1 node perf/medir.mjs", "nice -n 10 node perf/medir.mjs",
            "if ! node perf/medir.mjs; then exit 1; fi", "x && y || node --import tsx perf/medir.ts", "npx tsx perf/medir.ts", "npx --yes lighthouse@12 https://a.example",
            "npx lighthouse --output json https://a.example", "./node_modules/.bin/lighthouse \"$URL\"", "npx @lhci/cli autorun", "docker run --rm img lighthouse https://a.example")
    only = ('  "perf/medir.mjs",', "await import('./perf/medir.mjs')", "node --check perf/medir.mjs", "bash -n perf/medir.sh", "node --test perf/medir.test.mjs",
            "npm test # depois; node perf/medir.mjs", "// node perf/medir.mjs", "docker exec lighthouse npm test", "say('Lighthouse na fila do lighthouse')")
    wrong = [l for l in runs if kind(l) != "runs"] + [l for l in only if kind(l) == "runs"]
    assert not wrong, wrong

def measures_unseen(w):  # só o processo mostra: segura a fila, congela quem entrou depois e a família passa a esperar
    m = w.script("ci.sh", MEASURES); until(lambda: running(w, m), 10, "o script não entrou como comum")
    later = w.start("sleep", "44"); until(lambda: running(w, later))
    (w.dir / "go").touch()
    until(lambda: w.paused(later), 10, "não congelou quem entrou durante a soltura")
    other = w.start("sleep", "45"); time.sleep(3)
    assert waiting(w, other), "entrou ao lado da medição"
    until(lambda: not w.paused(later) and running(w, other), 30, "a fila não voltou depois da medição")
    assert real(w), "não gravou que a família mede"

def company_is_said(w):  # quem já rodava não é congelado; o dono é avisado
    first = w.start("sleep", "46"); until(lambda: running(w, first)); time.sleep(1.1)  # no mesmo segundo ele contaria como quem entrou depois
    m = w.script("ci.sh", f"{MENTION}\n(exec -a 'node perf/medir.mjs' sleep 6)")
    assert m.wait(30) == 0, w.text(m)
    assert not w.paused(first) and "já rodavam" in w.text(m), w.text(m)

def nested(w):  # o job de dentro mede: congelar o de fora travava a fila inteira
    (w.dir / "inner.sh").write_text(f"{MENTION}\n(exec -a 'node perf/medir.mjs' sleep 6)\n")
    outer = w.script("outer.sh", f"{w.bin} --no-dedupe bash inner.sh")
    assert outer.wait(40) == 0, w.text(outer)
    after = w.start("true"); assert after.wait(20) == 0, w.text(after)

def relatives(w):  # pai e filho podem começar no mesmo segundo: a hora não os separa, a árvore sim
    g, old = {"__name__": "lib", "__file__": str(w.bin)}, dict(os.environ)
    os.environ.update(w.env)
    try: exec(compile(w.bin.read_text(), str(w.bin), "exec"), g)
    finally: os.environ.clear(); os.environ.update(old)
    parent, other = subprocess.Popen(["bash", "-c", "sleep 30; true"], stderr=subprocess.DEVNULL), subprocess.Popen(["sleep", "30"]); w.extra += [other, parent]
    until(lambda: g["tree"](parent.pid), 5)
    child = int(g["tree"](parent.pid)[0]); g["alive"] = g["is_wrapper"] = lambda p: True
    for pid in (parent.pid, child, other.pid): g["save_job"]({"pid": pid, "status": "running", "startedAt": 100, "command": "x", "cwd": str(w.dir), "meas": {}})
    try:
        for measuring, kin in ((child, parent.pid), (parent.pid, child)):
            with g["Control"](): g["meas_pause"](g["load"](measuring))
            assert not w.paused_pid(kin), "congelou o pai ou o filho de quem mede"
            assert w.paused_pid(other.pid), "o de fora devia ter sido congelado"
            g["resume_job"](str(other.pid)); (w.q / "pause-meta" / f"{other.pid}.json").unlink(missing_ok=True)
    finally:
        for pid in (parent.pid, child, other.pid): g["resume_job"](str(pid))
        os.kill(child, signal.SIGKILL)

def remembers(w):  # mediu uma vez: uma rodada sem medir não apaga
    body = f"{MENTION}\nif [ -e mede ]; then (exec -a lhci sleep 4); fi\nsleep 4"
    (w.dir / "mede").touch(); m = w.script("f.sh", body); assert m.wait(30) == 0, w.text(m)
    (w.dir / "mede").unlink(); m = w.script("f.sh", body); assert m.wait(30) == 0, w.text(m)
    first = w.start("sleep", "47"); until(lambda: running(w, first))
    strict_wait(w, w.script("f.sh", body), "esqueceu que a família mede")

def measure_in_container(w):
    m = w.script("box.sh", f"{MENTION}\n(exec -a 'docker run img node x' sleep 40)")
    until(lambda: running(w, m), 10, "o script não entrou")
    w.boxed("node /usr/local/bin/lighthouse http://x")
    until(lambda: (w.job(m).get("meas") or {}).get("ev"), 10, "não viu o lighthouse do contêiner")
    other = w.start("sleep", "48"); time.sleep(3)
    assert waiting(w, other), "entrou ao lado do lighthouse do contêiner"
    assert not real(w), "contêiner sem dono não prova que a família mede"

def others_in_containers(w):  # contêiner que já existia é de outro; navegador não prova
    w.boxed("node /usr/local/bin/lighthouse http://x", "cd")
    time.sleep(1.5)
    m = w.script("box.sh", f"{MENTION}\n(exec -a 'docker run img npm test' sleep 40)")
    until(lambda: running(w, m), 10, "o script não entrou")
    w.boxed("/ms-playwright/chrome-linux/headless_shell --headless"); time.sleep(5)
    other = w.start("sleep", "49"); until(lambda: running(w, other), 10, "segurou a fila")

for n, f in (("suíte que só cita a medição não espera a fila nem a segura", common_suite),
             ("comando que é a medição continua esperando sozinho", command_that_measures),
             ("script que roda o arquivo de medição espera sozinho já na 1ª vez", script_that_runs_it),
             ("linha de medição desligada não segura a fila", guarded_line),
             ("script que mede só às vezes espera sozinho toda vez", sometimes),
             ("as linhas que rodam a medição e as que só parecem", lines),
             ("processo de medição sem linha que o mostre segura a fila e fica lembrado", measures_unseen),
             ("medição que rodou acompanhada avisa", company_is_said),
             ("medição em job aninhado não trava a fila", nested),
             ("quem mede não congela o próprio pai nem o próprio filho", relatives),
             ("rodada sem medir não apaga a família medidora", remembers),
             ("lighthouse dentro de contêiner segura a fila", measure_in_container),
             ("contêiner de outro e navegador não seguram a fila", others_in_containers)):
    check(n, f)
sys.exit(bool(FAILED))
