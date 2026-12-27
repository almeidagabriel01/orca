"""O botão "Run on Mac" do Orca é o único estado do envio ao Mac (26/12/2026): desligado, nada novo sai, por nenhum caminho;
o que espera no Mac volta, o que já roda lá termina, e o pedido direto do dono (move-host) segue valendo. Religar vale na hora.
Sem rede e sem Orca: o `ssh` falso roda o lado do Mac aqui, e o banco do perfil do Orca é de mentira.
Uso: python3 mac-botao.py [caminho do vps-heavy]"""
import json, os, runpy, shutil, signal, sqlite3, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path
from mac_passada import passada

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
OFF = "Run on Mac desligado"
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:800]}"), flush=True)
    if not cond: FAILED.append(name)
def until(f, s):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(0.2)
    return False

FAKE_SSH = r'''#!/usr/bin/env python3
import os, subprocess, sys
if "mac-fake" not in sys.argv: sys.exit(255)
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"]}
sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env=env).returncode)
'''

class Orca:  # o perfil do Orca deste host, como o app grava
    def __init__(self, home):
        self.dir = home / ".config/orca"; self.db = self.dir / "profiles/p-1/profile-state.db"; self.con = None
    def write(self, settings):  # None: sem a linha das configurações
        if not self.con:
            self.db.parent.mkdir(parents=True, exist_ok=True)
            (self.dir / "orca-profile-index.json").write_text(json.dumps({"schemaVersion": 1, "activeProfileId": "p-1", "profiles": []}))
            self.con = sqlite3.connect(self.db); self.con.execute("pragma journal_mode=wal")
            self.con.execute("create table if not exists profile_state_documents (domain text primary key not null, payload text not null)")
        self.con.execute("delete from profile_state_documents")
        if settings is not None: self.con.execute("insert into profile_state_documents values ('settings', ?)", (json.dumps(settings),))
        self.con.commit()
    def button(self, on): self.write({"jobScheduler": {"offloadEnabled": on}})
    def close(self): self.con and self.con.close(); self.con = None
    def wipe(self): self.close(); shutil.rmtree(self.dir, ignore_errors=True)

def main(t):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_, mark = home / ".local/bin", t / "mark"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac / "config", mac / "jobs", mark): d.mkdir(parents=True, exist_ok=True)
    for d in (state, mac):
        for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (d / k).write_text(str(v))
        (d / "config/max-jobs").write_text("1")
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    (bin_ / "ssh").write_text(FAKE_SSH); (bin_ / "ssh").chmod(0o755)
    (bin_ / "orca").write_text("#!/usr/bin/env bash\n[ \"$2\" = lease ] || exit 0\necho '{\"id\":\"j'$$'\",\"status\":\"waiting\"}'\n"
                               "echo '{\"id\":\"j'$$'\",\"status\":\"running\"}'\nexec sleep 120\n")
    (bin_ / "orca").chmod(0o755)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac),
           "MARK": str(mark), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_NATIVE": "1"}
    os.environ.update(env)
    repo = home / "orca/workspaces/app/cestinha"
    (repo / "scripts").mkdir(parents=True)
    (repo / "scripts/build.sh").write_text('#!/usr/bin/env bash\npwd > "$MARK/$1"\nif [ "$2" = fica ]; then while [ ! -e "$MARK/solta-$1" ]; do sleep 0.2; done; fi\n')
    (repo / "scripts/build.sh").chmod(0o755)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", "git@example.invalid:time/cestinha.git"], check=True)
    subprocess.run(["git", "clone", "-q", str(repo), str(home / "roots/cestinha")], check=True)
    subprocess.run(["git", "-C", home / "roots/cestinha", "remote", "set-url", "origin", "https://example.invalid/time/cestinha.git"], check=True)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"),
              "macMirrorKeep": 3, "macLocks": [], "macMoveRepos": ["time/cestinha"], "macPrepRetryS": 1, "macCheckTimeoutS": 60, "macProbeGapS": 1,
              "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-nunca-casa"}, "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}
    conf_file = state / "config/native.json"
    conf_file.write_text(json.dumps(native)); (mac / "config/native.json").write_text(json.dumps({"nativeQueue": False, "brake": {"enabled": False}}))
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT)); s = s["mac_pass"].__globals__
    orca = Orca(home)
    def offload():  # o que o script lê agora, sem a memória curta dele
        s.get("BUTTON", {}).clear(); return s["native_conf"]()["offload"]

    # de onde vem o estado
    ok("sem Orca neste host: vale o native.json", offload() is True)
    conf_file.write_text(json.dumps({**native, "offload": False})); ok("e o native.json desliga", offload() is False)
    orca.button(True); ok("com Orca, o botão ligado vale acima do native.json", offload() is True); conf_file.write_text(json.dumps(native))
    orca.button(False); ok("botão desligado", offload() is False)
    ok("e no caminho de quem não usa a fila do Orca também", s["native_conf_or_def"]()["offload"] is False)
    orca.button(True); offload(); orca.button(False); grava = s["save"]
    def cheio(p, x): raise OSError(28, "disco cheio")
    s["save"] = cheio; ok("disco cheio: vale o botão lido agora, não a cópia velha", offload() is False); s["save"] = grava
    orca.button(True); orca.close(); wal = Path(f"{orca.db}-wal")
    ok("Orca fechado: vale o último estado gravado", not wal.exists() and offload() is True)
    ok("e a leitura não deixa arquivo no perfil dele", not wal.exists())
    orca.db.write_bytes(b"isto nao e um banco" * 500); ok("banco ilegível: vale o último estado lido (ligado)", offload() is True)
    orca.db.unlink(); ok("banco sumido: idem", offload() is True)
    orca.button(False); offload(); orca.close(); orca.db.write_bytes(b"isto nao e um banco" * 500); ok("banco ilegível: vale o último estado lido (desligado)", offload() is False)
    for f in state.glob("run-on-mac*"): f.unlink()
    ok("ilegível e nunca lido: desligado", offload() is False)
    orca.wipe(); orca.write({"jobScheduler": {}}); ok("chave ausente: desligado, como o app mostra", offload() is False)
    orca.write(None); ok("sem configurações gravadas: desligado", offload() is False)
    index = orca.dir / "orca-profile-index.json"; orca.button(True); offload()
    index.write_text(json.dumps({"activeProfileId": "../../fora"})); ok("perfil com nome estranho: não sai da pasta, vale o último", offload() is True)
    index.write_text("{"); ok("índice ilegível: vale o último", offload() is True)
    orca.wipe()

    # cada caminho de envio, com o botão desligado
    move, now = passada(s), time.time()
    def job(**kw):
        d = {"pid": 4242, "status": "waiting", "cwd": str(repo), "argv": ["npx", "vitest", "run"], "command": "npx vitest run", "lastWait": "cpu",
             "queuedAt": now, "est": {"samples": 3, "durationS": 600, "memMB": 500, "cpu": 1}, **kw}
        (state / "jobs/4242.json").write_text(json.dumps(d)); return d
    def conf(on): orca.button(on); offload(); (state / "mac-probe.json").unlink(missing_ok=True); return s["native_conf"]()
    pw = {"argv": ["bash", "-c", "npx playwright test a.e2e.ts"], "command": "bash -c npx playwright test a.e2e.ts"}
    on = conf(True); job(); r = move("4242", on); ok("ligado: o que espera aqui vai", r[0], r)
    job(**pw); s["vps_room"], sala = (lambda *a: False), s["vps_room"]; r = move("4242", conf(True), fresh=True); ok("ligado: o e2e que acaba de entrar vai", r[0], r)
    r = move("4242", conf(False), fresh=True); ok("desligado: o e2e que acaba de entrar fica, com o motivo", r == (None, OFF), r); s["vps_room"] = sala
    job(); r = move("4242", conf(False)); ok("desligado: o que espera aqui fica, com o motivo", r == (None, OFF), r)
    def already(c):  # entrou com o botão ligado
        f = state / "jobs/4242.json"; d = job(); f.write_text(json.dumps({**d, "mac": s["mac_elig"](on, d["argv"], d)[0]}))
        order, s["read_order"] = s["read_order"], lambda: ["4242"]
        try: s["mac_pass"]("4242", c)
        finally: s["read_order"] = order
        req = Path(s["MOVE"]) / "4242"; sent = req.exists(); req.unlink(missing_ok=True); return sent, json.loads(f.read_text()).get("macWhy")
    r = already(conf(False)); ok("desligado: quem entrou antes também fica, com o motivo", r == (False, OFF), r)
    r = already(conf(True)); ok("religado: ele vai", r[0], r)
    ok("quem ficou pelo botão não conta como 'podia ir'", "mac-late" not in (state / "brake.log").read_text())
    d = job(); why = []
    conf(True); s["mac_elig"](on, d["argv"], d); off = conf(False)
    ok("desligado: ida automática já marcada não sai", s["mac_source"](off, d["argv"], {**d, "auto": True}, why, explicit=True) is None and why == [OFF], why)
    ok("desligado: o pedido direto do dono sai", s["mac_source"](off, d["argv"], d, explicit=True) is not None)
    x = {"key": "k", "stamp": "p", "getS": 0, "slot": "k/s0"}
    job(lastWait="orca"); ok("ligado: o preparo de quem a fila do Orca segura não larga", s["prep_drop"]("4242", conf(True), x, 1, 1000, 1.0, now) is False); off = conf(False)
    ok("desligado: o preparo em andamento larga", s["prep_drop"]("4242", off, x, 1, 1000, 1.0, now) is True)
    ok("e largar não guarda vaga aqui", "macDropAt" not in json.loads((state / "jobs/4242.json").read_text()))
    lock = os.open(t / "trava", os.O_CREAT | os.O_RDWR); s["save"], salvo = (lambda p, x: None), s["save"]
    prep, s["mac_prep"] = s["mac_prep"], lambda *a: (conf(False), {"target": {"x": 1}, "lock": lock})[1]
    conf(True); r = s["move_target"]("4242", d["argv"], {"mirror": True, "auto": True}); ok("desligado no fim do preparo: não sai", r == (None, None) and s["PREP_WHY"][0] == OFF, (r, s["PREP_WHY"]))
    lock = os.open(t / "trava", os.O_CREAT | os.O_RDWR); conf(True); r = s["move_target"]("4242", d["argv"], {"mirror": True}); ok("e o do dono sai", r[0] == {"x": 1}, r)
    s["mac_prep"], s["save"] = prep, salvo
    job(argv=["true"], command="true"); sinais = {n: signal.getsignal(n) for n in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)}; conf(False)
    r = s["proxy"]("4242", {"peer": "mac", "alias": "mac-fake", "hostname": "mac-fake", "cwd": str(repo)}, False, True)
    for n, f in sinais.items(): signal.signal(n, f)
    ok("desligado entre o preparo e o lançamento: não sai", r is None and json.loads((state / "jobs/4242.json").read_text())["status"] == "waiting", r)
    (state / "jobs/4242.json").unlink()

    # de ponta a ponta: uma vaga em cada host, a daqui ocupada
    orca.button(True); procs = []
    def run(*a, here=False, prio=False):
        p = subprocess.Popen([str(SCRIPT), "--no-dedupe", *(["--here=teste"] if here else []), *(["--priority"] if prio else []), "--", "bash", "scripts/build.sh", *a], cwd=repo, env=env,
                             stdout=subprocess.DEVNULL, stderr=open(t / f"{a[0]}.err", "wb"), start_new_session=True)
        procs.append(p); return p
    me = lambda p: s["load"](p.pid) or {}
    macjob = lambda p: next((j for f in (mac / "jobs").glob("*.json") if (j := s["jload"](str(f), {})).get("fromPid") == str(p.pid)), {})
    where = lambda n: (mark / n).read_text().strip() if (mark / n).exists() else ""
    err = lambda n: (t / f"{n}.err").read_text()[-600:]
    free = lambda n: (mark / f"solta-{n}").touch()
    try:
        run("vaga", "fica", here=True); ok("a VPS está cheia", until(lambda: where("vaga") == str(repo), 30), err("vaga"))
        x = run("antes", here=True); ok("outro já espera aqui", until(lambda: str(x.pid) in s["read_order"](), 30), err("antes"))
        a = run("roda", "fica"); ok("ligado: vai sozinho e roda no Mac", until(lambda: where("roda") and where("roda") != str(repo), 60), (me(a), err("roda")))
        b = run("espera"); ok("o seguinte espera na fila do Mac", until(lambda: macjob(b).get("status") == "waiting" and me(b).get("macWaitAt"), 60), (me(b).get("macWhy"), me(b).get("lastWait"), err("espera")))
        orca.button(False)
        ok("desligado: ele volta, com a VPS ainda cheia", until(lambda: me(b).get("status") == "waiting" and not macjob(b), 40), (me(b), macjob(b), err("espera")))
        ok("e entra atrás de quem já esperava", until(lambda: s["read_order"]() == [str(x.pid), str(b.pid)], 10), (x.pid, b.pid, s["read_order"]()))
        c = run("novo"); ok("desligado: o que entra agora espera aqui, com o motivo", until(lambda: me(c).get("macWhy") == OFF, 30), (me(c), err("novo")))
        time.sleep(6); ok("e nenhum dos dois foi", not macjob(b) and not macjob(c) and me(b).get("status") == me(c).get("status") == "waiting" and not where("espera") and not where("novo"), (me(b), me(c)))
        ok("o que já rodava no Mac segue lá", a.poll() is None and macjob(a).get("status") == "running", macjob(a))
        free("roda"); rc = a.wait(60); ok("e termina com o resultado de lá", rc == 0 and where("roda") != str(repo), (rc, err("roda")))
        r = subprocess.run([str(SCRIPT), "move-host", str(b.pid), "mac"], cwd=repo, env=env, capture_output=True, text=True, timeout=90)
        rc = b.wait(60) if not r.returncode else None; ok("desligado: o move-host do dono roda no Mac", rc == 0 and where("espera") not in ("", str(repo)), (r.stdout[-200:], r.stderr[-400:], err("espera")))
        orca.button(True); rc = c.wait(60) if until(lambda: c.poll() is not None, 60) else None
        ok("religado: quem entrou com o botão desligado vai na hora", rc == 0 and where("novo") not in ("", str(repo)), (me(c), err("novo")))
        run("roda2", "fica"); until(lambda: where("roda2"), 60); e = run("entrega", prio=True)
        ok("o prioritário espera no Mac", until(lambda: macjob(e).get("status") == "waiting" and me(e).get("macWaitAt"), 60), (me(e).get("macWhy"), err("entrega")))
        orca.button(False); ok("e, desligado, volta na frente dos comuns", until(lambda: s["read_order"]() == [str(e.pid), str(x.pid)], 40), (e.pid, x.pid, s["read_order"]()))
    finally:
        for p in procs:
            if p.poll() is None: p.kill()

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-botao-"))
    try: main(t)
    finally:
        subprocess.run(["pkill", "-f", f"{t}"], capture_output=True)
        shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
