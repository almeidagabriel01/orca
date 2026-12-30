"""Dono de contêiner só por prova, com pausa e parada ligadas (dono, retomada, faxina, queda), só a conta, o padrão (soma), e tudo desligado (desligado, conta, troca). Docker de mentira (socket e CLI) e cgroup em pasta: nada real é tocado. Uso: python3 conteiner-dono.py [vps-heavy [parte]]; sem parte, roda todas, três por vez"""
import http.server, json, os, pathlib, re, shutil, signal, socket, socketserver, subprocess, sys, tempfile, threading, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
SRC = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).parent.parent / "vps-heavy").resolve()
PARTS = ("dono", "retomada", "faxina", "queda", "desligado", "conta", "troca", "soma"); PART = sys.argv[2] if len(sys.argv) > 2 else ""
if not PART:
    from concurrent.futures import ThreadPoolExecutor
    sys.exit(any(ThreadPoolExecutor(3).map(lambda x: subprocess.run([sys.executable, __file__, str(SRC), x]).returncode, PARTS)))
signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
T = pathlib.Path(tempfile.mkdtemp(prefix="cd-")); CG, S, BIN = T / ("cg/system.slice" if PART == "soma" else "cg"), T / "s", T / "bin"
for d in (CG, S / "config", BIN, T / "w"): d.mkdir(parents=True)
V = BIN / "vps-heavy"; shutil.copy(SRC, V); V.chmod(0o755)
(S / "config/max-jobs").write_text("6"); (S / "config/native.json").write_text('{"brake":{"enabled":false,"cgroup":false},"tune":{"unknownGapS":0,"autoMax":false,"reapEnabled":false%s}}' % (',"boxProof":true' if PART in PARTS[:4] else "" if PART == "soma" else ',"boxCount":false'))
(S / "fake-brake.json").write_text('{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}')
for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000), ("fake-load", 1)): (S / k).write_text(str(v))  # a carga real não segura os jobs do teste
(S / "reap-scope").write_text(str(T)); (S / "reap-docker").touch()
bad = 0
def ok(name, good, extra=""):
    global bad; bad += not good; print("PASS" if good else "FAIL", name, "" if good else extra, flush=True)
def until(f, s=20):
    end = time.time() + s
    while time.time() < end:
        try:
            if (r := f()): return r
        except (OSError, ValueError, KeyError, IndexError): pass
        time.sleep(0.1)
    return None

# ---- Docker de mentira
boxes, bodies, heads = {}, [], []
def cid(name): return (name.encode().hex() * 64)[:64]
def scope(name): return (CG.parent / "a.slice/a-b.slice" if PART == "soma" and name == "ca" else CG) / f"docker-{cid(name)}.scope"  # ca: criado com --cgroup-parent=a-b.slice
def turn_on(name, **kw):
    d = scope(name); shutil.rmtree(d, ignore_errors=True); d.mkdir(parents=True)
    for f, t in {"cgroup.procs": "", "memory.stat": "anon 734003200\ninactive_file 0\n", "memory.current": "734003200", "cpu.stat": "usage_usec 5\n", "cgroup.freeze": "0"}.items(): (d / f).write_text(t)
    boxes[name] = {**boxes.get(name, {}), "Id": cid(name), "Name": "/" + name, "Created": "2026-01-01T00:00:00Z", "Config": {"Image": "postgres", "Labels": {}}, "State": {"Running": True, "StartedAt": f"t{time.time()}"}, **kw}
def turn_off(name):  # guarda a pasta velha: o cgroup de verdade não repete inode, a pasta comum repete
    scope(name).rename(T / f"old-{name}-{time.time()}"); boxes[name]["State"]["Running"] = False
def dump(): (T / "cs.json").write_text(json.dumps(list(boxes.values())))
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def address_string(self): return "x"
    def say(self, code, body=b""):
        self.send_response(code)
        if code not in (204, 304): self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body: self.wfile.write(body)
    def do_GET(self):
        n = self.path.split("/")[2] if self.path.startswith("/containers/") else ""
        b = next((b for k, b in boxes.items() if n in (k, b["Id"])), None)
        if b: return self.say(200, json.dumps(b).encode())
        if self.path == "/_ping": return self.say(200, b"OK")
        if self.path == "/big": return self.say(200, b"x" * 3_000_000)
        self.say(404)
    def do_POST(self):
        heads.append(str(self.headers))
        if self.headers.get("Upgrade"):  # attach: ecoa até o cliente fechar a escrita, depois despede
            self.wfile.write(b"HTTP/1.1 101 UPGRADED\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n"); self.wfile.flush()
            data = self.rfile.read(); self.wfile.write(data + b"|fim"); self.close_connection = True; return
        body = b""
        if self.headers.get("Transfer-Encoding") == "chunked":
            while (n := int(self.rfile.readline(), 16)): body += self.rfile.read(n); self.rfile.readline()
            self.rfile.readline()
        else: body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if "/containers/create" in self.path: bodies.append(body); return self.say(201, b'{"Id":"x"}')
        m = re.search(r"/containers/([^/]+)/(start|restart)", self.path)
        if not m: return self.say(404)
        if m[2] == "start" and boxes.get(m[1], {}).get("State", {}).get("Running"): return self.say(304)
        turn_on(m[1]); self.say(204)
        if m[1] == "curto": turn_off("curto"); del boxes["curto"]  # --rm
class Srv(socketserver.ThreadingMixIn, socketserver.UnixStreamServer): daemon_threads = True; request_queue_size = 64
SOCK = str(T / "d.sock"); threading.Thread(target=Srv(SOCK, H).serve_forever, daemon=True).start()
(BIN / "docker").write_text(f'''#!{sys.executable}
import json, os, sys, time
a, T, CG = sys.argv[1:], {str(T)!r}, {str(CG)!r}
open(T + "/cli.log", "a").write(" ".join(a) + "\\n")
cs = json.load(open(T + "/cs.json")) if os.path.exists(T + "/cs.json") else []
if a[0] in ("pause", "unpause"):
    if a[0] == "unpause" and os.path.exists(T + "/unpause-fails"): sys.exit(1)
    if a[0] == "pause" and os.path.exists(T + "/pause-hangs"): open(T + "/hung", "w"); time.sleep(60)
    d = [x for x in os.listdir(CG) if x.startswith("docker-" + a[1])]
    if not d: sys.exit(1)
    open(CG + "/" + d[0] + "/cgroup.freeze", "w").write("1" if a[0] == "pause" else "0")
elif a[0] == "ps": print("\\n".join(c["Id"] for c in cs))
elif a[0] == "inspect": print(json.dumps([c for c in cs if c["Id"] in a[1:]]))
elif a[0] == "stop": pass
else: sys.exit(1)
'''); (BIN / "docker").chmod(0o755)
(BIN / "ss").write_text("#!/bin/sh\n"); (BIN / "ss").chmod(0o755)
# job "docker": cria e liga pela API (como compose e supabase), a partir de um processo filho
(T / "w/docker-job.py").write_text('''import http.client, os, socket, subprocess, sys, time
def call(path):
    c = http.client.HTTPConnection("docker"); c.sock = socket.socket(socket.AF_UNIX); c.sock.connect(os.environ["DOCKER_HOST"][7:])
    c.request("POST", path, b"{}"); r = c.getresponse(); r.read(); return r.status
if sys.argv[1] == "child":
    for n in sys.argv[2:]: call("/v1.51/containers/create?name=" + n); print(n, call("/v1.51/containers/" + n + "/start"))
else: subprocess.run([sys.executable, __file__, "child", *sys.argv[2:]])
open(sys.argv[1] + ".ready", "w").write(os.environ.get("DOCKER_HOST", "")) if sys.argv[1] != "child" else None
if sys.argv[1] != "child": time.sleep(300)
''')
ENV = {**os.environ, "HEAVY_STATE_DIR": str(S), "VPS_HEAVY_NATIVE": "0", "VPS_HEAVY_UNKNOWN_GAP_S": "0", "VPS_HEAVY_CGROUP_ROOT": str(CG), "PATH": f"{BIN}:{os.environ['PATH']}", "DOCKER_HOST": f"unix://{SOCK}"}
procs = []
def job(tag, *names, wait=True):
    p = subprocess.Popen([str(V), "--no-dedupe", sys.executable, "docker-job.py", tag, *names], cwd=T / "w", env=ENV, stdin=subprocess.DEVNULL, stdout=open(T / f"{tag}.log", "w"), stderr=subprocess.STDOUT, start_new_session=True)
    procs.append(p)
    if wait: assert until(lambda: (T / f"w/{tag}.ready").exists(), 90), (T / f"{tag}.log").read_text()
    return p
def vh(*a):
    for _ in range(20):
        r = subprocess.run([str(V), *map(str, a)], cwd=T / "w", env=ENV, capture_output=True, text=True, timeout=40)
        if a[0] != "pause" or "já está pausado" not in r.stderr: break
        time.sleep(0.5)  # máquina cheia: o processo recém-retomado ainda aparece parado
    return r
def frozen(n): return (scope(n) / "cgroup.freeze").read_text() == "1"
def state(p):
    kid = subprocess.run(["pgrep", "-P", str(p.pid), "-f", "docker-job"], capture_output=True, text=True).stdout.split()
    return open(f"/proc/{kid[0]}/stat").read().rsplit(")", 1)[1].split()[0]
def kids_of(p): return subprocess.run(["pgrep", "-P", str(p.pid), "-f", "docker-job"], capture_output=True, text=True).stdout.split()
marker = lambda p: S / f"paused/{p.pid}.json"

def dono():
    turn_on("velho"); turn_on("solto"); turn_on("parado"); turn_off("parado")
    # dois jobs que começam juntos, cada um com o seu; B também "liga" um que já estava ligado
    a, b = job("a", "ca", wait=False), job("b", "cb", "velho", wait=False)
    assert until(lambda: (T / "w/a.ready").exists() and (T / "w/b.ready").exists(), 90), (T / "a.log").read_text() + (T / "b.log").read_text()
    for me, other, mine, his in ((b, a, "cb", "ca"), (a, b, "ca", "cb")):
        r = vh("pause", me.pid); n = "b" if me is b else "a"
        ok(f"pausar {n}: congela o contêiner dele", frozen(mine), r.stderr)
        ok(f"pausar {n}: o outro job e o contêiner dele seguem", not frozen(his) and state(other) != "T")
        ok(f"pausar {n}: sem prova (já ligado antes, de fora) não é tocado", not frozen("velho") and not frozen("solto"))
        vh("resume", me.pid); ok(f"retomar {n}: solta tudo", not any(map(frozen, ("ca", "cb", "velho", "solto"))) and state(me) != "T")
    out = json.loads(vh("ls", "--json").stdout)["outsideBoxes"]
    ok("memória do contêiner sem prova conta como de fora; a do provado, não", {x["id"] for x in out} == {cid("velho")[:12], cid("solto")[:12]}, out)
    # religado: por fora perde o dono; por outro job, passa a ser dele
    turn_off("ca"); turn_on("ca"); vh("pause", a.pid); ok("religado por fora: sem dono", not frozen("ca")); vh("resume", a.pid)
    c = job("c", "parado"); turn_off("cb"); d = job("d", "cb")
    vh("pause", b.pid); ok("religado por outro job: não é mais do antigo", not frozen("cb")); vh("resume", b.pid)
    vh("pause", d.pid); ok("religado por outro job: é de quem religou", frozen("cb")); vh("resume", d.pid)
def retomada():
    turn_on("parado"); turn_off("parado"); turn_on("cb"); turn_off("cb"); c = job("c", "parado")
    # quem alguém já tinha pausado não é solto pela retomada
    (scope("parado") / "cgroup.freeze").write_text("1"); vh("pause", c.pid); vh("resume", c.pid)
    ok("contêiner já pausado por alguém: a retomada não solta", frozen("parado")); (scope("parado") / "cgroup.freeze").write_text("0")
    # quem pausa morre no meio
    (T / "pause-hangs").touch(); k = subprocess.Popen([str(V), "pause", str(c.pid)], cwd=T / "w", env=ENV, start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    until(lambda: (T / "hung").exists()); os.killpg(k.pid, signal.SIGKILL); (T / "pause-hangs").unlink()
    (scope("parado") / "cgroup.freeze").write_text("1")  # o Docker concluiu o pedido
    r = vh("resume", c.pid); ok("pausa morta no meio: a retomada solta o contêiner", not frozen("parado") and state(c) != "T", r.stderr)
    # Docker não solta na hora: insiste
    vh("pause", c.pid); (T / "unpause-fails").touch(); vh("resume", c.pid); still = frozen("parado"); (T / "unpause-fails").unlink()
    ok("unpause falhou: a fila insiste até soltar", still and until(lambda: not frozen("parado"), 15))
    # a fila reiniciou no meio: wrapper e guarda mortos com SIGKILL
    vh("pause", c.pid); assert frozen("parado")
    kids = subprocess.run(["pgrep", "-P", str(c.pid), "-f", "docker-job"], capture_output=True, text=True).stdout.split()
    subprocess.run(["pkill", "-9", "-f", f"{V} _guard {c.pid} "]); c.kill(); c.wait(); time.sleep(0.5)
    left = frozen("parado"); r = vh("resume", c.pid)
    ok("fila reiniciou no meio: resume solta o contêiner e o processo", left and not frozen("parado") and not marker(c).exists() and all(open(f"/proc/{x}/stat").read().rsplit(")", 1)[1].split()[0] != "T" for x in kids), r.stderr)
    for x in kids: os.kill(int(x), signal.SIGKILL)
    d = job("d", "cb")  # só agora: o laço dele soltaria o contêiner de cima antes do resume
    kids = subprocess.run(["pgrep", "-P", str(d.pid), "-f", "docker-job"], capture_output=True, text=True).stdout.split()
    vh("pause", d.pid); subprocess.run(["pkill", "-9", "-f", f"{V} _guard {d.pid} "]); d.kill(); d.wait(); vh("brake", "sample")
    ok("fila reiniciou no meio: o próximo laço da fila solta", not frozen("cb") and not marker(d).exists())
    for x in kids: os.kill(int(x), signal.SIGKILL)
def faxina():
    # faxina: para só o contêiner de teste que um job morto da fila ligou
    tc = {"Config": {"Image": "postgres", "Labels": {"org.testcontainers": "true", "org.testcontainers.session-id": "s"}}}
    turn_on("solto"); c, e = job("c", "parado"), job("e", "cb"); vh("stop", c.pid); c.wait(40)
    for n in ("parado", "cb", "solto"): boxes[n].update(tc)
    dump()  # cb: dono vivo; parado: dono morto; solto: sem prova
    (T / "cli.log").write_text(""); dry = vh("reap", "--dry-run").stdout; vh("reap"); vh("reap")
    stops = [l for l in (T / "cli.log").read_text().splitlines() if l.startswith("stop")]
    ok("faxina: sem prova só avisa; com prova e dono morto, para", stops == [f"stop {cid('parado')}"] and "sem prova" in dry, (stops, dry))
    # o socket do job repassa tudo
    sk = str(S / f"boxes/{e.pid}.sock")
    def raw(data, half=True):
        s = socket.socket(socket.AF_UNIX); s.settimeout(10); s.connect(sk); s.sendall(data)
        if half: s.shutdown(socket.SHUT_WR)
        out = b""
        while (x := s.recv(65536)): out += x
        return out
    ok("attach com stdin fechado: ida e volta inteiras", raw(b"POST /containers/x/attach HTTP/1.1\r\nHost: d\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n" + b"z" * 200000).endswith(b"z" * 200000 + b"|fim"))
    ok("a resposta avisa que a conexão fecha", b"\r\nConnection: close\r\n" in raw(b"GET /big HTTP/1.1\r\nHost: d\r\n\r\n", False)[:300])
    ok("resposta grande chega inteira e a conexão fecha", raw(b"GET /big HTTP/1.1\r\nHost: d\r\nConnection: keep-alive\r\n\r\n", False).count(b"x") >= 3_000_000)
    body = json.dumps({"HostConfig": {"Binds": [f"{sk}:/var/run/docker.sock:ro"]}, "n": "é"}).encode(); want = body.replace(sk.encode(), SOCK.encode())
    raw(b"POST /containers/create HTTP/1.1\r\nHost: d\r\nContent-Length: %d\r\n\r\n" % len(body) + body, False)
    raw(b"POST /containers/create HTTP/1.1\r\nHost: d\r\nTransfer-Encoding: chunked\r\n\r\n%x\r\n" % len(body) + body + b"\r\n0\r\n\r\n", False)
    ok("socket do job montado no contêiner vira o de verdade", bodies[-2:] == [want, want], bodies[-2:])
    ok("socket só do dono", oct(os.stat(sk).st_mode & 0o77) == "0o0" or oct(os.stat(S / "boxes").st_mode & 0o77) == "0o0")
    vh("stop", e.pid); e.wait(20); ok("fim do job: o socket some e o contêiner segue ligado", not os.path.exists(sk) and scope("cb").exists())
def queda():
    turn_on("solto"); turn_off("solto")
    (S / "boxes").write_text("")  # pasta impossível: o socket não sobe
    a = job("a", "solto"); ok("socket não sobe: o job usa o Docker direto e liga o contêiner", (T / "w/a.ready").read_text() == ENV["DOCKER_HOST"] and "204" in (T / "a.log").read_text(), (T / "a.log").read_text())
    vh("pause", a.pid); ok("socket não sobe: o contêiner fica sem dono", not frozen("solto") and state(a) == "T"); vh("resume", a.pid)
    (S / "boxes").unlink(); b = job("b", "cb"); sk = S / f"boxes/{b.pid}.sock"
    ok("socket de pé: é o DOCKER_HOST do job", (T / "w/b.ready").read_text() == f"unix://{sk}" and sk.exists())
    kids = kids_of(b); vh("stop", b.pid); b.wait(40); ok("fim do job: socket e processo somem", not sk.exists() and kids and not any(os.path.exists(f"/proc/{k}") for k in kids))
    c = job("c", "cc"); sk = S / f"boxes/{c.pid}.sock"; kids = kids_of(c); c.kill(); c.wait(); vh("brake", "sample")
    ok("wrapper morto com SIGKILL: o próximo laço da fila tira o socket", not sk.exists())
    for k in kids: os.kill(int(k), signal.SIGKILL)

def desligado():
    turn_on("velho"); a, b = job("a", "ca", wait=False), job("b", "cb", "velho", wait=False)
    assert until(lambda: (T / "w/a.ready").exists() and (T / "w/b.ready").exists(), 90), (T / "a.log").read_text() + (T / "b.log").read_text()
    ok("desligado: DOCKER_HOST do job fica como veio e não há socket", all((T / f"w/{x}.ready").read_text() == ENV["DOCKER_HOST"] for x in "ab") and not (S / "boxes").exists())
    for me, other in ((b, a), (a, b)):
        r = vh("pause", me.pid); ok("desligado: pausar um para só o processo dele", state(me) == "T" and state(other) != "T", r.stderr)
        ok("desligado: nenhum contêiner é tocado", not any(map(frozen, ("ca", "cb", "velho"))))
        vh("resume", me.pid); ok("desligado: retomar solta", state(me) != "T")
    vh("stop", a.pid); a.wait(40); vh("stop", b.pid); b.wait(40)
    log = (T / "cli.log").read_text() if (T / "cli.log").exists() else ""
    ok("desligado: a fila não manda pause, unpause nem stop ao Docker", not re.search(r"^(pause|unpause|stop)", log, re.M), log)
    tc = {"Config": {"Image": "postgres", "Labels": {"org.testcontainers": "true", "org.testcontainers.session-id": "s"}}}
    for n in boxes: boxes[n].update(tc)
    dump(); (S / "boxes").mkdir()  # anotação de quando esteve ligado não vale mais
    for n in boxes: (S / f"boxes/{cid(n)[:12]}.json").write_text(json.dumps({"job": "1-1", "at": boxes[n]["State"]["StartedAt"], "ino": os.stat(scope(n)).st_ino}))
    dry = vh("reap", "--dry-run").stdout; vh("reap"); vh("reap")
    ok("desligado: a faxina só avisa", "stop" not in (T / "cli.log").read_text() and "sem prova" in dry, dry)

def conta():  # funções do script, com a máquina de mentira
    import runpy
    os.environ.update(ENV); g = runpy.run_path(str(V), run_name="x"); now, me = time.time(), os.getpid()
    turn_on("db"); (scope("db") / "cgroup.procs").write_text(str(me))
    base = {"pid": me, "status": "running", "startedAt": now, "queuedAt": now, "cwd": str(T / "w"), "command": "supabase start", "argv": ["supabase", "start"], "family": "supabase start"}
    g["capacity"].__globals__["running_jobs"] = lambda: run
    (S / "fake-mem").write_text("10000"); (S / "fake-ncpu").write_text("12")
    old = [{"t": now - 9999 + i, "k": g["job_key"](base), "proj": g["proj_of"](base["cwd"]), "memMB": 5000, "dockerMB": 3000, "stack": "supabase", "cpu": 1, "durationS": 100, "rc": 0, "pss": True, "familyVersion": 1} for i in range(3)]
    g["save"](g["HIST"], "".join(json.dumps(r) + "\n" for r in old)); os.makedirs(g["JOBS"], exist_ok=True)
    g["RUN_LOAD"].clear()
    def enq(cmd):
        g["enqueue"](me, int(now), base["cwd"], " ".join(cmd), None, cmd, None, {}); return g["load"](me)
    d = enq(["supabase", "start"]); run = [{**d, "status": "running", "startedAt": now, "rssMB": 500}]
    ok("job com contêiner recém-ligado: a memória que falta segue reservada", g["capacity"]()["freeMB"] <= 10000 - 4500 * 1, g["capacity"]())
    for _ in range(60): g["record"](d, 2000, 100, 100, 0)  # a fila só vê os 2 GB de fora do contêiner
    d = enq(["supabase", "start"]); ok("estimativa não encolhe sem a medida do contêiner", 5000 <= d["est"]["memMB"] <= 7500, d["est"])
    run = [{**d, "status": "running", "startedAt": now, "rssMB": 2000}]; left = g["capacity"]()["reservedMB"]
    ok("e a fila guarda os 3 GB que o contêiner ainda vai tomar", left >= 3000, left)
    n = enq(["docker", "compose", "up"]); ok("sem histórico: a estimativa soma o contêiner", n["est"]["memMB"] >= n["dockerNeed"] + 500, n)
    h = {**d, "status": "running", "docker": True, "lastCpuAt": now - 9999}; ok("job com contêiner e sem prova nunca é dado como ocioso", not g["is_idle"](h) and g["is_idle"]({**h, "docker": False}))
    ok("medição sozinha: job com contêiner segue contando como ocupado", g["meas_busy"]([h]) == [h])
    snap = {str(me): {"args": "node medir.js", "ppid": "1", "cpuS": 0, "etimeS": 5, "rssKB": 0}}
    use = lambda u, t: ((scope("db") / "cpu.stat").write_text(f"usage_usec {u}\n"), g["save"](g["Q"] + "/boxcpu.json", json.dumps({str(scope("db")): {"t": time.time() - 2, "u": 0}})))
    use(4_000_000, 0); m = {**h, "meas": {"blindSeen": True}}
    ok("medição: docker já visto e contêiner de fora ocupado = cega, segura a fila", g["meas_scan"](snap, [str(me)], [], m)[1] is True)
    use(1000, 0); ok("medição: contêiner parado e sem docker na árvore = prova de ausência", g["meas_scan"](snap, [str(me)], [], m)[1] is False)
    use(4_000_000, 0); out = g["outside_boxes"](); ok("memória e CPU do contêiner aparecem como de fora", [(x["rssMB"], x["cpu"] >= 100) for x in out] == [(700, True)], out)
    ok("nenhum contêiner tem dono", g["docker_owned"]() == {})
    # Mac: a VM do Docker desconta tudo o que está em contêiner e o que os jobs ainda vão pôr
    vm = {"totMB": 8192, "usedMB": 3000, "vmMB": 0, "boxes": []}; job1 = {"status": "running", "startedAt": now, "dockerNeed": 2500}
    ok("Mac: job novo reserva o contêiner inteiro, sem medida própria", g["docker_free"](vm, [job1]) == 8192 - 3000 - 512 - 2500)
    ok("Mac: depois da subida vale o uso real da VM", g["docker_free"](vm, [{**job1, "startedAt": now - 9999}]) == 8192 - 3000 - 512)
    G = g["mac_box_mb"].__globals__; lin = G["LINUX"]; G["LINUX"] = False
    g["save"](g["DOCKER_VM"], json.dumps({"t": now, "vm": {**vm, "boxes": [{"id": cid("db")[:12], "mb": 700, "at": "x"}]}})); G["LINUX"], got = False, g["mac_box_mb"](job1)
    ok("Mac: nenhum contêiner é contado como do job", got == 0, got); G["LINUX"] = lin

def soma():  # o padrão: o contêiner conta para o job que o ligou, mesmo que o texto do comando não cite docker; pausar e parar, nunca
    # a conta vem do cgroup; o `return` sozinho na linha faz a fila manter este teste no Linux
    if sys.platform != "linux": return
    shutil.copy(T / "w/docker-job.py", T / "w/tarefa.py"); (T / "w/package.json").write_text('{"scripts":{"verifica":"python3 tarefa.py a ca"}}')
    (BIN / "npm").write_text(f"#!/bin/sh\nexec {sys.executable} tarefa.py a curto ca\n"); (BIN / "npm").chmod(0o755)
    cmd = ["npm", "run", "verifica"]; bad_row = {"t": time.time() - 9999, "k": " ".join(cmd), "proj": "w", "memMB": 195, "cpu": 0.02, "durationS": 900, "rc": 0, "pss": True, "familyVersion": 1}
    (S / "history.jsonl").write_text("".join(json.dumps({**bad_row, "t": bad_row["t"] + i}) + "\n" for i in range(8)))
    turn_on("solto"); t0 = time.time(); bx = T / "bx"; (bx / "instances").mkdir(parents=True); ENV["BUILDX_CONFIG"] = str(bx)
    p = subprocess.Popen([str(V), "--no-dedupe", *cmd], cwd=T / "w", env=ENV, stdin=subprocess.DEVNULL, stdout=open(T / "a.log", "w"), stderr=subprocess.STDOUT, start_new_session=True); procs.append(p)
    assert until(lambda: (T / "w/a.ready").exists(), 90), (T / "a.log").read_text()
    job_ = lambda: json.loads((S / f"jobs/{p.pid}.json").read_text())
    ok("8 linhas que não viram o contêiner não valem como histórico", job_()["est"]["samples"] == 0 and job_()["est"]["cpu"] >= 0.5 and "dockerNeed" not in job_(), job_()["est"])
    mem = "anon 5242880000\nshmem 104857600\ninactive_file 0\n"; (scope("ca") / "memory.stat").write_text(mem); (scope("ca") / "memory.current").write_text("5347737600")
    def burn():  # 10 núcleos no contêiner do job
        (scope("ca") / "cpu.stat").write_text(f"usage_usec {int((time.time() - t0) * 10e6)}\n"); return 7 <= (j := job_()).get("cpuNow", 0) <= 14 and j.get("rssMB", 0) >= 5100
    ok("CPU e memória do contêiner contam para o job que o ligou", until(burn, 30), job_())
    j = job_(); ok("a cota de CPU do job não conta o contêiner", j["cpuNow"] - j["cpuBox"] < 2, j)
    out = json.loads(vh("ls", "--json").stdout)["outsideBoxes"]; ok("e ele sai da conta de fora; o sem dono fica", {x["id"] for x in out} == {cid("solto")[:12]}, out)
    r = vh("pause", p.pid); ok("pausar o job não congela o contêiner", not frozen("ca") and not frozen("solto"), r.stderr); vh("resume", p.pid)
    os.environ.update(ENV); os.chdir(T / "w"); import runpy; g = runpy.run_path(str(V), run_name="x")
    until(burn, 30); c = g["capacity"](); ok("admissão: os núcleos do contêiner contam como pedidos pela fila", c["cpuOwn"] >= 7, c)
    (bx / "instances/b").write_text(json.dumps({"Endpoint": (T / "w/a.ready").read_text()}))  # `docker buildx create` dentro do job
    end = time.time() + 8
    while time.time() < end: burn(); time.sleep(0.2)
    vh("stop", p.pid); p.wait(40)
    row = json.loads((S / "history.jsonl").read_text().splitlines()[-1])
    ok("histórico: a linha tem a CPU e a memória do contêiner", row.get("box") is True and row["cpu"] >= 3 and row["memMB"] >= 5100 and row["dockerMB"] >= 5000, row)
    log = (T / "cli.log").read_text() if (T / "cli.log").exists() else ""; ok("a fila não manda pause nem stop ao Docker", not re.search(r"^(pause|unpause|stop)", log, re.M), log)
    ok("builder criado no job continua servindo depois dele", json.loads((bx / "instances/b").read_text())["Endpoint"] == ENV["DOCKER_HOST"])
    ok("sem o socket do job, a linha não diz que viu os contêineres", g["box_seen"]({}) is False)
    os.environ["DOCKER_HOST"] = "unix:///nao-existe.sock"; ok("máquina sem Docker: não há contêiner para perder", g["box_seen"]({}) is True)
    ok("sem acesso ao socket e com docker na árvore (sudo): não viu", g["box_seen"]({"docker": True}) is False)
    keep = {k: os.environ.pop(k, None) for k in ("DOCKER_HOST", "PATH")}; os.environ.update(DOCKER_CONTEXT="outro", PATH="/nada"); ok("contexto próprio sem o programa docker: sem erro", g["docker_sock"]() == ""); del os.environ["DOCKER_CONTEXT"]; os.environ.update(keep, DOCKER_HOST=ENV["DOCKER_HOST"])
    B, sk = g["BOX"], g["box_serve"].__globals__; sk["mark_native"] = lambda *a, **k: None; path = g["box_serve"]("1")
    def ask(line):
        B.pop("lost", None); c = socket.socket(socket.AF_UNIX); c.connect(path); c.sendall(f"POST {line} HTTP/1.1\r\nHost: d\r\nContent-Length: 0\r\n\r\n".encode())
        while c.recv(65536): pass
        return g["box_seen"]({"docker": True})
    turn_on("meu"); turn_off("meu")
    ok("contêiner que o job ligou, e exec dentro dele: a fila viu", ask("/v1.51/containers/meu/start") and ask("/v1.51/containers/meu/exec"), B)
    ok("exec ou start em contêiner de outro: não viu", not ask("/v1.51/containers/solto/exec") and not ask("/v1.51/containers/solto/start"), B)
    ok("build roda no daemon: não viu", not any(map(ask, ("/v1.51/build?t=x", "/session", "/grpc"))), B)
    d = {"command": " ".join(cmd), "argv": cmd, "cwd": str(T / "w")}
    rows = [{**bad_row, **x} for x in ({}, {}, {}, {"cpu": 9.5, "memMB": 5300, "dockerMB": 5100, "box": True})]
    est = lambda rs: (pathlib.Path(g["HIST"]).write_text("".join(json.dumps(r) + "\n" for r in rs)), g["estimate"](d))[1]
    e = est(rows); ok("próxima execução: vale só a linha que viu o contêiner", e["samples"] == 1 and e["cpu"] >= 9 and e["memMB"] >= 5100, e)
    e = est([{**bad_row, "cpu": 1.5}] * 3 + rows[3:]); ok("linha antiga com CPU na árvore também sai quando o contêiner já foi medido", e["samples"] == 1 and e["cpu"] >= 9, e)
    e = est([{**bad_row, "box": True}] * 3); ok("job leve de verdade, já com a marca: o histórico vale", e["samples"] == 3 and e["cpu"] < 0.1, e)
    env = {"A": "1"}; box = {**env, "DOCKER_HOST": f"unix://{S}/boxes/1.sock"}; own = {**env, "DOCKER_HOST": "unix:///outro.sock"}
    ok("fila dentro de fila: o socket do job de fora não muda a chave nem segura o job aqui", g["env_digest"](box) == g["env_digest"](env) != g["env_digest"](own) and g["request_env"](box, env) == ({}, None) and g["request_env"](own, env)[1] == "DOCKER_HOST")
    nest = {**box, "BUILDX_BUILDER": "x", "VH_BUILDER": "x"}; ok("nem o builder que a fila de fora passou; o do pedido conta", g["env_digest"](nest) == g["env_digest"](env) != g["env_digest"]({**env, "BUILDX_BUILDER": "x"}) and g["request_env"](nest, env) == ({}, None))
    e = est([{**bad_row, "durationS": 20}] * 3); ok("linha antiga curta segue valendo", e["samples"] == 3, e)

def troca():  # job pausado pela versão antiga, com o contêiner de outro congelado; o script é trocado
    if os.environ.get("VH_OLD"):  # com o script antigo de verdade: VH_OLD=<caminho> python3 conteiner-dono.py <novo> troca
        shutil.copy(os.environ["VH_OLD"], V); a, b = job("a", "ca", wait=False), job("b", "cb", wait=False)
        assert until(lambda: (T / "w/a.ready").exists() and (T / "w/b.ready").exists(), 90)
        vh("pause", b.pid); was = [n for n in ("ca", "cb") if frozen(n)]; new = V.with_suffix(".new"); shutil.copy(SRC, new); new.chmod(0o755); os.replace(new, V)
        vh("brake", "sample"); ok("troca real: o contêiner congelado pela versão antiga é solto pela nova", was and not frozen("ca") and not frozen("cb") and state(b) == "T", was)
        vh("resume", b.pid); ok("troca real: retomar solta o job", state(b) != "T"); return
    turn_on("alheio"); turn_on("terceiro"); a, b = job("a"), job("b")
    def old_pause(p, box):  # o que a versão antiga deixa: marcador sem `proof`, árvore parada, contêiner pausado
        vh("pause", p.pid); m = json.loads(marker(p).read_text()); m.pop("proof", None); m["containers"] = [cid(box)[:12]]; marker(p).write_text(json.dumps(m)); (scope(box) / "cgroup.freeze").write_text("1")
    old_pause(a, "alheio"); vh("brake", "sample")
    ok("troca: o próximo laço da fila nova solta o contêiner; o job segue pausado", not frozen("alheio") and state(a) == "T" and json.loads(marker(a).read_text())["containers"] == [])
    r = vh("resume", a.pid); ok("troca: retomar solta o job", state(a) != "T" and not marker(a).exists(), r.stderr)
    old_pause(b, "terceiro"); vh("resume", b.pid); ok("troca: retomar direto solta job e contêiner", not frozen("terceiro") and state(b) != "T")

try: globals()[PART]()
except Exception as e: import traceback; traceback.print_exc(); ok("o teste chegou ao fim", False, repr(e)[:1500])
finally:
    for p in procs:
        if p.poll() is None: subprocess.run([str(V), "stop", str(p.pid)], env=ENV, capture_output=True, timeout=30)
    subprocess.run(["pkill", "-9", "-f", str(V)])
    shutil.rmtree(T, ignore_errors=True)
    print(f"{PART}: falhas:", bad, flush=True); sys.exit(bool(bad))
