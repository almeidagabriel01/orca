"""Palavra de medição dentro de um script não faz do comando uma medição; o processo de medição faz, e aí ela fica sozinha.
Processos reais, padrões de fábrica, contêiner de mentira (cgroup em pasta). Estado em pasta temporária, nunca a fila real.
Uso: python3 medicao-script.py [caminho do vps-heavy]"""
import json, os, shutil, signal, subprocess, sys, tempfile, time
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

    def boxed(self, argv0):  # processo "dentro de um contêiner": fora da árvore do job, no cgroup de um contêiner sem dono
        p = subprocess.Popen(["bash", "-c", f"exec -a '{argv0}' sleep 60"]); self.extra.append(p)
        box = self.cg / f"docker-{'ab' * 32}.scope"; box.mkdir(exist_ok=True); (box / "cgroup.procs").write_text(f"{p.pid}\n")
        return p

    def job(self, p):
        try: return json.loads((self.q / "jobs" / f"{p.pid}.json").read_text())
        except (OSError, ValueError): return {}

    def paused(self, p): return (self.q / "paused" / f"{p.pid}.json").exists()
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
# navegador sem janela de um teste comum + cliente docker na árvore: nenhum dos dois é medição
COMMON = f"{MENTION}\n(exec -a chrome-headless-shell sleep 40) &\n(exec -a 'docker logs -f web' sleep 40) &\nwait"
MEASURES = f"{MENTION}\nwhile [ ! -e go ]; do sleep 0.2; done\n(exec -a 'node perf/medir.mjs' sleep 8)\nsleep 40"

def common_suite(w):
    first = w.start("sleep", "41"); until(lambda: running(w, first))
    suite = w.script("run.sh", COMMON)
    until(lambda: running(w, suite), 10, f"a suíte esperou a fila esvaziar: {w.job(suite).get('lastWait')}")
    time.sleep(5)
    after = w.start("sleep", "42"); until(lambda: running(w, after), 10, "a suíte segurou a fila")
    assert not w.paused(first), "pausou quem já rodava"

def command_that_measures(w):
    (w.dir / "perf").mkdir(); (w.dir / "perf/medir.sh").write_text("sleep 40\n")
    first = w.start("sleep", "4"); until(lambda: running(w, first))
    m = w.start("sh", "perf/medir.sh")
    until(lambda: waiting(w, m) and w.job(m).get("lastWait") == "strict", 10, "o comando de medição não esperou sozinho")
    until(lambda: running(w, m))
    other = w.start("sleep", "43"); time.sleep(5)
    assert waiting(w, other), "entrou ao lado da medição"

def script_that_measures(w):
    first = w.start("sleep", "44"); until(lambda: running(w, first))
    m = w.script("ci.sh", MEASURES); until(lambda: running(w, m), 10, "o script não entrou como comum")
    (w.dir / "go").touch()
    until(lambda: w.paused(first), 10, "a medição começou com outro pesado rodando ao lado")
    other = w.start("sleep", "45"); time.sleep(3)
    assert waiting(w, other), "entrou ao lado da medição"
    until(lambda: not w.paused(first) and running(w, other), 30, "a fila não voltou depois da medição")
    m.send_signal(signal.SIGTERM); m.wait(20)
    # a família provou que mede: na próxima ela espera sozinha, como antes
    (w.dir / "go").unlink(); again = w.script("ci.sh", MEASURES)
    until(lambda: waiting(w, again) and w.job(again).get("lastWait") == "strict", 10, "2ª vez não esperou a máquina livre")

def forgets(w):  # a família que mediu uma vez e passa a terminar sem medir volta a entrar como comum
    body = f"{MENTION}\nif [ -e mede ]; then (exec -a lhci sleep 4); fi\nsleep 4"
    (w.dir / "mede").touch(); m = w.script("f.sh", body); assert m.wait(30) == 0, w.text(m)
    (w.dir / "mede").unlink(); m = w.script("f.sh", body); assert m.wait(30) == 0, w.text(m)
    first = w.start("sleep", "46"); until(lambda: running(w, first))
    m = w.script("f.sh", body); until(lambda: running(w, m), 10, "continuou como medição")

def measure_in_container(w):
    m = w.script("box.sh", f"{MENTION}\n(exec -a 'docker run img node x' sleep 40)")
    until(lambda: running(w, m), 10, "o script não entrou")
    w.boxed("node /usr/local/bin/lighthouse http://x"); time.sleep(3)
    other = w.start("sleep", "47"); time.sleep(4)
    assert waiting(w, other), "entrou ao lado do lighthouse do contêiner"

def browser_in_container(w):
    w.boxed("/ms-playwright/chrome-linux/headless_shell --headless")
    m = w.script("box.sh", f"{MENTION}\n(exec -a 'docker run img npm test' sleep 40)")
    until(lambda: running(w, m), 10, "o script não entrou")
    time.sleep(5)
    other = w.start("sleep", "48"); until(lambda: running(w, other), 10, "o navegador do contêiner segurou a fila")

for n, f in (("suíte que só cita a medição não espera a fila nem a segura", common_suite),
             ("comando que é a medição continua esperando sozinho", command_that_measures),
             ("perf/medir chamado por outro script fica sozinho", script_that_measures),
             ("família que parou de medir volta a ser comum", forgets),
             ("lighthouse dentro de contêiner segura a fila", measure_in_container),
             ("navegador dentro de contêiner não segura a fila", browser_in_container)):
    check(n, f)
sys.exit(bool(FAILED))
