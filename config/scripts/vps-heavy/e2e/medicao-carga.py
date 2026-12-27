"""Medição e carga, com processos reais: só começa com a máquina calma, ninguém entra em disputa com ela
e a contenção sustentada a encerra (código 79). Estado em pasta temporária, nunca a fila real.
Uso: python3 medicao-carga.py [caminho do vps-heavy]"""
import json, os, shutil, signal, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "vps-heavy").resolve()
FAILED = []

class World:
    def __init__(self, **tune):
        self.dir = Path(tempfile.mkdtemp()); self.q = self.dir / "s"; (self.q / "config").mkdir(parents=True)
        self.bin = self.dir / "vps-heavy"; shutil.copy(SCRIPT, self.bin); self.procs = []
        (self.q / "config/max-jobs").write_text("8")
        (self.q / "config/native.json").write_text(json.dumps({"brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0},
            "tune": {"sessionMaxWaiting": 0, "strictAlone": False, "measureBadS": 6, "measureSampleS": 1, **tune}}))
        for k, v in (("fake-mem", 30000), ("fake-cpu", 1), ("fake-ncpu", 12), ("fake-total-mb", 48000)): (self.q / k).write_text(str(v))
        self.load()
        self.env = {**os.environ, "HEAVY_STATE_DIR": str(self.q), "VPS_HEAVY_NATIVE": "0", "VPS_HEAVY_UNKNOWN_GAP_S": "0"}

    def load(self, cpu=0, io=0):
        tmp = self.q / "fake-brake.tmp"
        tmp.write_text(json.dumps({"cpu": cpu, "mem": 0, "memFull": 0, "io": 0, "ioSome": io, "load": 0, "availMB": 30000, "swapIO": 0, "swapPct": 0}))
        tmp.replace(self.q / "fake-brake.json")

    def start(self, *args):
        out = open(self.dir / f"out{len(self.procs)}", "w+")
        p = subprocess.Popen([str(self.bin), "--no-dedupe", *args], cwd=self.dir, env=self.env, stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        p.out = out; self.procs.append(p); return p

    def run(self, *args): return subprocess.run([str(self.bin), *args], cwd=self.dir, env=self.env, capture_output=True, text=True, timeout=60)

    def job(self, p):
        try: return json.loads((self.q / "jobs" / f"{p.pid}.json").read_text())
        except (OSError, ValueError): return {}

    def text(self, p): p.out.seek(0); return p.out.read()
    def history(self):
        try: return [json.loads(l) for l in (self.q / "history.jsonl").read_text().splitlines()]
        except OSError: return []

    def close(self):
        self.run("release", "--key", "m")
        for p in self.procs:
            try: os.killpg(p.pid, signal.SIGKILL)
            except OSError: pass
            p.wait()
        subprocess.run(["pkill", "-9", "-f", str(self.dir)], capture_output=True)
        shutil.rmtree(self.dir, ignore_errors=True)

def until(cond, secs=20):
    end = time.time() + secs
    while time.time() < end:
        if cond(): return
        time.sleep(0.2)
    raise AssertionError("não aconteceu no prazo")

def check(name, fn, **tune):
    w = World(**tune)
    try: fn(w); print("PASS " + name, flush=True)
    except Exception as e: FAILED.append(name); print(f"FAIL {name}: {type(e).__name__}: {str(e)[:400]}", flush=True)
    finally: w.close()

running = lambda w, p: w.job(p).get("status") == "running"
waiting = lambda w, p: w.job(p).get("status") == "waiting"

def calm_start(w):
    m = w.start("--alone", "sleep", "1")
    assert m.wait(20) == 0, w.text(m)

def waits_for_calm(w):
    first = w.start("sleep", "29"); until(lambda: running(w, first))  # pesado da fila: esvaziar pode acalmar
    w.load(cpu=55); m = w.start("--alone", "sleep", "30")
    until(lambda: w.job(m).get("lastWait") == "calm"); time.sleep(2)
    assert waiting(w, m), "começou sem calma"
    assert "máquina calma" in w.run("ls").stdout, w.run("ls").stdout
    later = w.start("sleep", "31")  # pesado novo não passa à frente: a máquina precisa esvaziar
    until(lambda: w.job(later).get("lastWait") == "starve")
    w.load(); until(lambda: running(w, m))

def hold_on_queue_expires(w):
    first = w.start("sleep", "29"); until(lambda: running(w, first))
    w.load(cpu=55); m = w.start("--alone", "sleep", "30")
    until(lambda: w.job(m).get("lastWait") == "calm")
    later = w.start("sleep", "31"); until(lambda: running(w, later))
    assert waiting(w, m), "começou sem calma"

def outside_load_holds_nobody(w):
    w.load(io=12); m = w.start("--alone", "sleep", "30")
    until(lambda: w.job(m).get("lastWait") == "calm")
    heavy = w.start("sleep", "31"); fast = w.start("--lane", "fast", "sleep", "32")
    until(lambda: running(w, heavy) and running(w, fast))
    assert waiting(w, m), "começou sem calma"

def solo_waits_for_calm(w):
    w.load(io=12); m = w.start("--alone", "sleep", "30")
    until(lambda: w.job(m).get("lastWait") == "calm"); time.sleep(2)
    assert waiting(w, m), "começou sem calma"
    w.load(); until(lambda: running(w, m))

def mac_signal(w):  # sem PSI (Mac): a CPU vem da carga por núcleo
    (w.q / "fake-load").write_text("30")
    m = w.start("--alone", "sleep", "30")
    until(lambda: w.job(m).get("lastWait") == "calm")
    (w.q / "fake-load").write_text("1"); until(lambda: running(w, m))

def with_rival(w):
    m = w.start("--alone", "sleep", "60"); until(lambda: running(w, m))
    r = w.start("sleep", "61"); until(lambda: running(w, r))
    return m, r

def spike_keeps(w):
    m, _ = with_rival(w); time.sleep(3)
    w.load(cpu=75); time.sleep(3); w.load(); time.sleep(10)
    assert m.poll() is None, "pico curto encerrou: " + w.text(m)

def sustained_aborts(w):
    m, r = with_rival(w); w.load(cpu=75)
    assert m.wait(30) == 79, f"saída {m.returncode}: {w.text(m)}"
    assert "inválida por carga" in w.text(m), w.text(m)
    assert r.poll() is None, "matou quem não era da medição"
    assert any(h.get("kind") == "invalid-load" for h in w.history()), "caso não gravado"
    assert not any(not h.get("kind") and "60" in h["k"] for h in w.history()), "entrou na estimativa"

def alone_high_load_keeps(w):
    (w.q / "fake-cpu").write_text("0")  # ninguém além dela gasta CPU: a pressão é a própria medição
    m = w.start("--alone", "sleep", "60"); until(lambda: running(w, m))
    w.load(cpu=75); time.sleep(12)
    assert m.poll() is None, "encerrou a medição sozinha: " + w.text(m)

def admission(w):
    m = w.start("--alone", "sleep", "60"); until(lambda: running(w, m))
    w.load(cpu=55); heavy = w.start("sleep", "61"); fast = w.start("--lane", "fast", "sleep", "62")
    until(lambda: w.job(heavy).get("lastWait") == "meas-load" and w.job(fast).get("lastWait") == "meas-load")
    w.load(); until(lambda: running(w, heavy) and running(w, fast))

def admission_needs_cores(w):
    (w.q / "fake-cpu").write_text("9")  # 9 ocupados + 1 da medição + a parte de um pesado (3) não cabem em 12
    m = w.start("--alone", "sleep", "60"); until(lambda: running(w, m))
    heavy = w.start("sleep", "61"); until(lambda: w.job(heavy).get("lastWait") == "meas-load"); time.sleep(2)
    assert waiting(w, heavy)
    (w.q / "fake-cpu").write_text("2"); until(lambda: running(w, heavy))

def hold(w, child):
    got = w.dir / "got-term"
    watch = subprocess.Popen(["bash", "-c", f"trap 'touch {got}; kill $!; exit 130' TERM; {child} & wait"], cwd=w.dir, start_new_session=True)
    w.procs.append(watch); watch.out = open(os.devnull)
    h = w.run("hold", "--key", "m", "--label", "lighthouse ci-local 0a1b2c3", "--cwd", str(w.dir), "--watch", str(watch.pid))
    assert h.returncode == 0, h.stderr
    return watch, got

def hold_aborts(w):
    r = w.start("sleep", "61"); watch, got = hold(w, "(exec -a lighthouse sleep 60)")
    time.sleep(3); w.load(cpu=75)
    until(got.exists, 30); watch.wait(10)
    rel = w.run("release", "--key", "m")
    assert rel.returncode == 79 and "inválida por carga" in rel.stderr, (rel.returncode, rel.stderr)
    assert r.poll() is None, "matou quem não era da medição"
    w.load(); again, _ = hold(w, "sleep 30")
    rel = w.run("release", "--key", "m"); assert rel.returncode == 0, "marca velha: " + rel.stderr

def hold_not_measuring_keeps(w):
    w.start("sleep", "61"); watch, got = hold(w, "sleep 60")  # o runner ainda prepara: nenhum processo de medição
    w.load(cpu=75); time.sleep(12)
    assert not got.exists() and watch.poll() is None, "encerrou sem medição rodando"

check("calma: começa na hora", calm_start)
check("sem calma: a medição espera e segura o pesado novo", waits_for_calm)
check("a segurada da fila vence e os outros entram", hold_on_queue_expires, measureCalmHoldS=2)
check("modo sozinha também espera a calma", solo_waits_for_calm, strictAlone=True)
check("carga de fora não segura a fila", outside_load_holds_nobody)
check("carga de fora não segura a fila no modo sozinha", outside_load_holds_nobody, strictAlone=True)
check("sem PSI, a carga por núcleo decide a calma", mac_signal)
check("pico curto não encerra", spike_keeps)
check("contenção sustentada encerra o comando direto com 79", sustained_aborts)
check("pressão da própria medição não a encerra", alone_high_load_keeps)
check("durante a medição, sem calma ninguém entra", admission)
check("durante a medição, só entra quem cabe nos núcleos", admission_needs_cores)
check("hold: avisa o --watch, release sai 79, chave nova limpa", hold_aborts)
check("hold sem processo de medição não é encerrado", hold_not_measuring_keeps)
sys.exit(1 if FAILED else 0)
