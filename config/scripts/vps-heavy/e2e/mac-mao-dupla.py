"""Mão dupla VPS e Mac (21/12/2026): o job que espera recurso na VPS vai ao Mac quando termina antes lá; o que ainda
espera na fila do Mac volta à VPS quando ela tem vaga. No máximo uma ida e uma volta por job.
Sem rede: o `ssh` falso roda o lado do Mac aqui, com o estado do "Mac" em outra pasta.
Uso: python3 mac-mao-dupla.py [caminho do vps-heavy]"""
import json, os, runpy, shutil, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path
from mac_passada import passada

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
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

def main(t):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_, mark = home / ".local/bin", t / "mark"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac / "config", mac / "jobs", mark): d.mkdir(parents=True, exist_ok=True)
    for d in (state, mac):
        for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (d / k).write_text(str(v))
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
    (repo / "scripts/build.sh").write_text('#!/usr/bin/env bash\npwd > "$MARK/pwd"\n')
    (repo / "scripts/build.sh").chmod(0o755)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", "git@example.invalid:time/cestinha.git"], check=True)
    subprocess.run(["git", "clone", "-q", str(repo), str(home / "roots/cestinha")], check=True)
    subprocess.run(["git", "-C", home / "roots/cestinha", "remote", "set-url", "origin", "https://example.invalid/time/cestinha.git"], check=True)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macRoots": [str(home / "roots")],
              "macMirrorRoot": str(t / "mirrors"), "macLocks": [], "macMoveRepos": ["time/cestinha"], "macPrepRetryS": 1, "macCheckTimeoutS": 60,
              "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-nunca-casa"},
              "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}
    (state / "config/native.json").write_text(json.dumps(native)); (mac / "config/native.json").write_text(json.dumps({"nativeQueue": False, "brake": {"enabled": False}}))  # a carga real daqui não é a do Mac
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))
    s = s["mac_pass"].__globals__  # as funções leem estes globais (o run_path devolve uma cópia)
    conf, move = s["native_conf"](), passada(s)
    now = time.time()

    def job(**kw):  # job esperando CPU na VPS, com a vaga do Orca devolvida (o script segura)
        d = {"pid": 4242, "status": "waiting", "cwd": str(repo), "argv": ["npx", "vitest", "run"], "command": "npx vitest run", "lastWait": "cpu",
             "queuedAt": now, "est": {"samples": 3, "durationS": 600, "memMB": 500, "cpu": 1}, **kw}
        (state / "jobs/4242.json").write_text(json.dumps(d)); return d
    holder = lambda left: {"pid": 5151, "status": "running", "startedAt": time.time() - 3600 + left, "command": "bash pesado.sh", "cwd": str(repo),
                           "est": {"samples": 3, "durationS": 3600, "p90S": 3600, "memMB": 500, "cpu": 1}, "slot": 1, "lastCpuAt": now, "cpuNow": 1}
    vaga = [3000]; s["ls_rows"] = lambda maxage=30: [{"pid": 4242, "estimatedStartAt": vaga[0] and time.time() + vaga[0]}]  # quando o ls daqui diz que o job começa

    for x in ("mac-probe.json",): Path(s["Q"], x).unlink(missing_ok=True)
    conf = {**conf, "macProbeGapS": 0}
    job(); s["running_jobs"] = lambda: [holder(3000)]; s["critical_overload"] = s["brake_over"] = lambda *a: None
    req, why = move("4242", conf)
    ok("espera CPU, a vaga daqui sai em 50 min: vai ao Mac, com o motivo", req and req["mirror"] and req["auto"] and "o Mac tem vaga e aqui espera (cpu)" in req["why"], (req, why))
    vaga[0] = 5  # preparo de 20 s: 5 s aqui ganha
    req, why = move("4242", conf)
    ok("a vaga daqui sai já: fica, e diz onde termina antes", req is None and (why or "").startswith("termina antes aqui"), why)
    s["critical_overload"] = lambda *a: ["CPU"]; ok("sobrecarga aqui nunca segura a ida", move("4242", conf)[0]); s["critical_overload"] = lambda *a: None
    job(est={"samples": 0, "durationS": 600, "memMB": 500, "cpu": 1}); ok("comando sem histórico: vai, sem comparar", move("4242", conf)[0])
    job(); vaga[0] = None; ok("sem previsão de quando começa aqui: vai, sem comparar", move("4242", conf)[0])
    vaga[0] = 3000
    job(lastWait="group", group="banco"); ok("espera a vez de um grupo do próprio dono: fica", move("4242", conf)[1] == "espera a vez do grupo banco, que é daqui")
    for x in ("order", "cap", "exclusive", "overload"): job(lastWait=x); ok(f"espera por {x}: vai", move("4242", conf)[0])
    hist = Path(s["HIST"]); k = s["job_key"](job())
    hist.write_text(json.dumps({"t": int(now), "kind": "mac-run", "k": k, "runS": 9000, "vpsS": 600}) + "\n")
    req, why = move("4242", conf)
    ok("o Mac já levou 2,5 h com este comando: fica", req is None and (why or "").startswith("termina antes aqui"), why)
    hist.write_text(json.dumps({"t": int(now), "kind": "mac-run", "k": "outro", "runS": 60, "vpsS": 600}) + "\n")
    ok("sem ida deste comando, a razão Mac ÷ VPS das outras vale", s["mac_dur"](job(), 600) == 60.0)
    hist.unlink()
    # e2e que acabou de entrar, com a VPS livre: roda onde termina antes, pelo que cada host levou de verdade
    s["running_jobs"] = lambda: []
    pw = lambda *a, **kw: job(argv=["bash", "-c", "npx playwright test " + " ".join(a)], command="bash -c npx playwright test " + " ".join(a), lastWait=None, **kw)
    fresco = lambda: move("4242", conf, fresh=True)
    def ido(run_s, **kw): hist.write_text(json.dumps({"t": int(now), "kind": "mac-run", "k": s["job_key"](pw("a.e2e.ts")), "proj": "app", "runS": run_s, **kw}) + "\n")
    ido(120); pw("a.e2e.ts"); s["vps_room"], sala = (lambda *a: False), s["vps_room"]; f = state / "jobs/4242.json"
    f.write_text(json.dumps({k: v for k, v in json.loads(f.read_text()).items() if k != "lastWait"})); r = fresco()
    ok("e2e que acaba de entrar com a VPS cheia, ainda sem motivo de espera: vai", r[0] and "mac-err" not in (state / "brake.log").read_text(), r); s["vps_room"] = sala; pw("a.e2e.ts")
    req, why = fresco()
    ok("VPS livre e o Mac 5x mais rápido nesta família: vai ao Mac", req and "termina antes no Mac" in req["why"], (req, why))
    s["mac_mark"](conf, req["job"], s["MAC_BAD"]); r = fresco(); ok("e2e que não rodou no Mac e passou aqui (127): não gasta outra ida até o prazo", r[0] is None and r[1].startswith(f"{s['MAC_BAD']}; nova tentativa às"), r); s["mac_mark"](conf, req["job"])
    ido(900); req, why = fresco()
    ok("VPS livre e o Mac mais lento: roda na VPS", req is None and (why or "").startswith("termina antes aqui"), why)
    ido(590); ok("o ganho do Mac não paga o preparo: roda na VPS", fresco()[0] is None, fresco())
    ido(120, rc=1); ok("ida com teste vermelho também mede o tempo", s["mac_dur"](pw("a.e2e.ts"), 600) == 120)
    hist.write_text("".join(json.dumps(r) + "\n" for r in ({"k": "npx playwright test b.e2e.ts", "proj": "app", "rc": 0, "durationS": 1000}, {"kind": "mac-run", "k": "npx playwright test b.e2e.ts", "proj": "app", "runS": 250, "vpsS": 300})))
    ok("família nova: vale a razão real Mac ÷ VPS das parecidas, não a estimativa da ida", s["mac_dur"](pw("a.e2e.ts"), 600) == 150)
    muitos = pw("a.e2e.ts", "b.e2e.ts", "c.e2e.ts", "d.e2e.ts")
    hist.write_text(json.dumps({"kind": "mac-run", "k": s["job_key"](muitos), "runS": 100, "files": 16}) + "\n")
    ok("mesma família com menos arquivos: o tempo do Mac acompanha", s["mac_dur"](muitos, 600) == 50, s["mac_dur"](muitos, 600))
    ok("`env A=b` na frente não muda a família", len({s["job_key"]({"argv": [*x, "bash", "scripts/build.sh"], "command": "", "cwd": str(repo)}) for x in ([], ["env", "P=1"], ["env", "P=2", "Q=3"])}) == 1)
    hist.unlink(); job()
    # quem está a caminho conta na folga do Mac; quem já roda lá não segura os outros
    (Path(s["MOVE"]) / str(os.getpid())).write_text("{}")
    gone = Path(s["JOBS"]) / f"{os.getpid()}.json"
    s["running_jobs"] = lambda: [holder(3000)]
    moved = lambda **kw: gone.write_text(json.dumps({"pid": os.getpid(), "status": "moved", "est": {"memMB": 300000, "cpu": 1}, "movedTo": {"peer": "mac"}, **kw}))
    def busy(): (Path(s["Q"]) / "mac-probe.json").unlink(missing_ok=True); return "memória: precisa de" in (move("4242", conf)[1] or "")
    teto = lambda n: (mac / "config/max-jobs").write_text(str(n)); teto(1)  # com teto maior iria como sucessor
    moved(status="waiting"); ok("outro a caminho toma a memória que falta: espera", busy())
    moved(status="waiting", est={"memMB": 100, "cpu": 1}); teto(2); ok("outro a caminho e o Mac tem lugar para os dois: vai junto", not busy()); teto(1)
    moved(movedAt=time.time()); ok("saiu daqui agora e o Mac ainda não o mostrou: segue contando", busy())
    moved(movedAt=time.time(), macState="rodando no Mac"); ok("o que já roda no Mac não conta de novo", not busy())
    moved(); ok("marca de wrapper antigo, sem hora: não conta", not busy())
    (Path(s["Q"]) / "mac-probe.json").unlink(missing_ok=True); gone.unlink()
    s["running_jobs"] = lambda: []
    (Path(s["MOVE"]) / str(os.getpid())).unlink()
    pr = Path(s["Q"]) / "mac-probe.json"
    pr.write_text(json.dumps({"t": time.time()}))
    ok("outro wrapper sondou o Mac há pouco: espera o intervalo", move("4242", {**conf, "macProbeGapS": 60}) == (None, None))
    pr.unlink()
    job(argv=["bash", "-c", "npx vitest run && npm run deploy"], command="bash -c npx vitest run && npm run deploy")
    req, why = move("4242", conf)
    ok("publicação fica na VPS mesmo em repo de macMoveRepos", req is None and "publica" in (why or ""), why)
    job(macBack=True); ok("já voltou do Mac uma vez, e a espera passou: vai de novo", move("4242", conf)[0], move("4242", conf))
    job(macBack=True, macAfter=time.time() + 60); ok("voltou há pouco: espera macAgainS", move("4242", conf) == (None, None), move("4242", conf))
    job(backing=True)
    ok("voltando ao outro host: não começa", s["start"]("4242", 1) is False)
    # a volta: só quando a VPS começaria o job de verdade, e sem chamar mais do que cabe
    volta = lambda run, **kw: (s.__setitem__("running_jobs", lambda: run), s["vps_room"](job(**kw)))[1]
    ok("VPS vazia: volta", volta([])); ok("exclusivo rodando aqui: não volta", not volta([{**holder(900), "exclusive": True}]))
    ok("rápido com o grupo ocupado aqui: não volta", not volta([{**holder(900), "group": "e2e"}], group="e2e", lane="fast") and volta([], lane="fast"))
    ok("grupo ocupado aqui: não volta", not volta([{**holder(900), "group": "e2e"}], group="e2e"))
    (state / "config/max-jobs").write_text("1"); x = {**job(), "pid": 5152}; s["running_jobs"] = lambda: []
    ok("uma vaga e outro já voltando: não chama o segundo", not s["vps_room"](job(), [x])); (state / "config/max-jobs").unlink()
    # quem volta tem a vaga guardada na viagem: outro não entra no lugar dele
    (state / "config/max-jobs").write_text("1"); trip = Path(s["MOVE"]) / f"{os.getpid()}.back"; coming = state / f"jobs/{os.getpid()}.json"
    def turn(**kw): coming.write_text(json.dumps({"pid": os.getpid(), "status": "moved", "cwd": str(repo), "command": "npx vitest run", "argv": ["npx", "vitest", "run"], "queuedAt": now, "est": {"samples": 3, "durationS": 600, "memMB": 500, "cpu": 1}, "movedTo": {"peer": "mac"}, **kw})); job(); s["write_order"](["4242"]); return s["tick"]("4242")
    live, wrap = s["alive"], s["is_wrapper"]; s["alive"] = s["is_wrapper"] = lambda p: True
    trip.touch(); ok("a vaga de quem volta do Mac fica guardada na viagem", turn() == "wait")
    ok("ele já começou no Mac: não volta, e a vaga é dos outros", turn(macRanAt=now) == "first")
    os.utime(trip, (now - 999, now - 999)); ok("viagem que não terminou no prazo não segura a vaga", turn() == "first")
    ok("quem largou o preparo do Mac tem a vaga guardada até começar", turn(status="waiting", macDropAt=now) == "wait" and s["tick"](str(os.getpid())) == "first" and turn(status="waiting", macDropAt=now - 999) == "first")
    turn(status="waiting", macDropAt=now); ok("a vaga guardada não é oferecida a outro", not s["vps_room"](job())); turn(status="waiting"); ok("sem ela, há lugar", s["vps_room"](job()))
    # quem larga o preparo: só com vaga de verdade, e uma vez a cada macAgainS
    key = s["mac_source"](conf, ["npx", "vitest", "run"], job())["key"]; x = {"key": key, "stamp": "p", "getS": 0, "slot": f"{key}/s0"}; (state / "mac-setup.json").write_text(json.dumps({f"{key}/s0": {"stamp": "p", "s": 4, "w": 4, "at": now}, "_cold": {key: 200}})); hist.write_text(json.dumps({"t": int(now), "kind": "mac-run", "k": "outro", "runS": 80, "vpsS": 100}) + "\n")
    coming.unlink(); larga = lambda sent=1, bps=1.0, **kw: (job(**kw), s["prep_drop"]("4242", conf, x, sent, 1000, bps, time.time()))[1]; held = s["try_lock"](f"{state}/mirror-{key}-s0.lock")
    ok("preparo quente quase pronto, com a trava deste job: não larga", not larga(1000)); ok("envio que ainda leva 999 s: larga", larga()); ok("sem velocidade nenhuma: larga", larga(bps=0))
    ok("largou há pouco: não larga de novo", not larga(macDropAt=time.time())); ok("quem a fila do Orca segurava não larga", not larga(lastWait="orca")); os.close(held); hist.unlink(); coming.write_text("{}")
    trip.unlink(); ok("sem volta marcada, nada é guardado", turn() == "first"); coming.unlink(); (state / "config/max-jobs").unlink(); s["alive"], s["is_wrapper"] = live, wrap
    # quantos e2e juntos: pela máquina, não por um número fixo
    e2e = lambda pid, cmd="bash scripts/web.sh", **kw: {"pid": pid, "status": "running", "group": "e2e", "startedAt": time.time() - 900, "command": cmd, "cwd": str(repo),
                               "argv": cmd.split(), "est": {"samples": 3, "durationS": 3600, "p90S": 3600, "memMB": 2000, "cpu": 2}, "slot": 1, "lastCpuAt": now, "cpuNow": 2, "rssMB": 2000, **kw}
    linux, room = s["LINUX"], {"maxCpu": 6.0, "cpuBusy": 2.2, "cpuDemand": 2.2, "freeMB": 9000}  # o Mac de 21/12: 2,2 núcleos usados
    tune = lambda **kw: (state / "config/native.json").write_text(json.dumps({**native, "tune": {**native["tune"], "simUseRx": "maestro", **kw}}))
    stats = Path(s["E2E_STATS"]); one = [e2e(5151)]
    line = lambda a, dur, k="bash scripts/web.sh {playwright}", rc=0: json.dumps({"t": int(a + dur), "startedAt": int(a), "familyVersion": 1, "k": k, "proj": "cestinha", "durationS": dur,
                               "rc": rc, "group": "e2e", "cpu": 1.8, "memMB": 2000, "hw": list(s["hardware"]())}) + "\n"
    def limit(hist="", d=None, run=one, c=room):
        stats.unlink(missing_ok=True); hist and Path(s["HIST"]).write_text(hist)
        n = s["e2e_max"](d or {}, run, c); Path(s["HIST"]).unlink(missing_ok=True); return n
    solo = "".join(line(now - 90000 + i * 2000, 600) for i in range(3))
    pairs = lambda dur: "".join(line(now - 50000 + i * 4000 + j, dur) for i in range(6) for j in (0, 5))
    tune()
    ok("VPS sem prova de que dois juntos andam bem: um por vez", limit(solo) == 1)
    ok("VPS com prova de que juntos ficam 2x mais lentos: um por vez", limit(solo + pairs(1200)) == 1)
    ok("com prova de que não ficam lentos, os recursos decidem", limit(solo + pairs(620)) == 3, limit(solo + pairs(620)))
    ok("job fora do grupo, que só cita e2e no script, não serve de prova", limit((solo + pairs(620)).replace('"group": "e2e", ', "")) == 1)
    ok("lista de arquivos que muda não serve de prova", limit((solo + pairs(620)).replace("{playwright}", "<files>")) == 1)
    tune(endToEndNeedProof=False)
    ok("Mac: um rodando, 3,8 núcleos livres, 1,8 por e2e: até 3", limit(solo) == 3, limit(solo))
    ok("Mac sem núcleos: só o que já roda", limit(solo, c={**room, "cpuBusy": 5.0}) == 1)
    ok("Mac sem RAM: só o que já roda", limit(solo, c={**room, "freeMB": 1500}) == 1)
    ok("nenhum rodando e sem folga: o mínimo é 1", limit(solo, run=[], c={**room, "freeMB": 0}) == 1)
    ok("Mac em que o histórico mostra lentidão: volta a um por vez", limit(solo + pairs(1200)) == 1)
    s["LINUX"] = False
    vm = lambda used, age=0: Path(s["DOCKER_VM"]).write_text(json.dumps({"t": time.time() - age, "vm": {"totMB": 8000, "usedMB": used, "vmMB": 2000, "boxes": []}}))
    need = {"dockerNeed": 1200}
    vm(1200); ok("Docker do Mac com lugar: entra outro", limit(solo, need) >= 2)
    vm(6800); ok("Docker do Mac cheio: não entra outro", limit(solo, need) == 1)
    vm(1200, 3600); ok("leitura velha do Docker: não entra outro", limit(solo, need) == 1)
    s["LINUX"] = linux; Path(s["DOCKER_VM"]).unlink()
    tune(endToEndMax=2); ok("endToEndMax do dono vale sobre a conta", limit(solo + pairs(1200)) == 2)
    s["running_jobs"] = lambda: one
    job(group="e2e", command="bash scripts/web.sh", argv=["bash", "scripts/web.sh"])
    ok("com lugar no grupo, o segundo e2e começa", s["start"]("4242", 2) is True)
    job(group="e2e"); s["running_jobs"] = lambda: [e2e(5151), e2e(5152)]
    ok("grupo cheio: o terceiro não começa", s["start"]("4242", 3) is False)
    job(group="e2e", command="maestro test a.yaml", argv=["maestro", "test", "a.yaml"]); s["running_jobs"] = lambda: [e2e(5151, "maestro test b.yaml")]
    ok("simulador e emulador seguem um por vez", s["start"]("4242", 2) is False)
    job(group="e2e", command="emulator -avd x", argv=["emulator", "-avd", "x"])
    ok("o emulador citado só em macLockRx também", s["start"]("4242", 2) is False)
    s["running_jobs"] = lambda: one; tune(); stats.unlink(missing_ok=True); job(group="e2e")
    ok("VPS com o padrão: o segundo e2e não começa", s["start"]("4242", 2) is False)
    job(group="outro"); s["running_jobs"] = lambda: [e2e(5151, group="outro")]; tune(endToEndMax=9)
    ok("outros grupos seguem um por vez", s["start"]("4242", 2) is False)
    for g in Path(s["BUSY"]).iterdir(): g.unlink()

    # estimativa: parada não é falta de memória, e 2 partes não ensinam 1 parte
    est = lambda rows, *parts: s["family_est"]({"argv": ["bash", "p.sh", "e2e", *parts], "command": "p.sh", "cwd": str(repo)}, rows)["memMB"]
    row = {"proj": "cestinha", "k": "p.sh", "familyVersion": 1, "durationS": 2231, "cpu": 4, "pss": True, "rc": 0, "memMB": 6898, "hw": list(s["hardware"]())}
    kill = {**row, "rc": -9, "resourceFail": True}
    ok("morto por sinal 9 com swap em 1%: memória sem o fator de falta", est([{**kill, "swapPct": 1.1}]) == 6898)
    ok("morto por sinal 9 com o swap cheio: fator mantido", est([{**kill, "swapPct": 70}]) == 10347)
    ok("histórico de 2 partes vale a metade para 1 parte", est([{**row, "parts": 2}], "a.ts b.ts") == 3449)
    ok("e o de 1 parte vale o dobro para 2", est([{**row, "parts": 1, "memMB": 3000}], "a.ts b.ts", "c.ts d.ts") == 6000)
    (state / "config/native.json").write_text(json.dumps(native))

    (state / "jobs/4242.json").unlink()
    s["running_jobs"] = lambda: []

    # de ponta a ponta: o Mac cheio (teto 1, um job lá); o job que foi ao Mac espera lá e volta quando a VPS tem vaga
    (mac / "config/max-jobs").write_text("1"); (state / "config/max-jobs").write_text("1")
    menv = {**env, "HEAVY_STATE_DIR": str(mac), "VPS_HEAVY_NATIVE": "0"}
    mhold = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--", "sleep", "120"], cwd=t, env=menv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    vhold = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--here", "--", "sleep", "120"], cwd=repo, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        running = lambda st, p: (json.loads((st / f"jobs/{p}.json").read_text()) if (st / f"jobs/{p}.json").exists() else {}).get("status") == "running"
        ok("um job roda no Mac e outro na VPS", until(lambda: running(mac, mhold.pid) and running(state, vhold.pid), 30))
        j = lambda p: {"pid": p, "command": "npx vitest run", "argv": ["npx", "vitest", "run"], "cwd": str(repo), "est": {"samples": 3, "memMB": 100, "cpu": 0, "durationS": 60}}
        ok("Mac com o teto cheio pela fila de lá: vai um sucessor por vaga", s["mac_ready"](conf, "mac-fake", j(1)) == [], s["mac_ready"](conf, "mac-fake", j(1)))
        bad = s["mac_ask"](conf, "mac-fake", [j(1)], [j(2)])["bad"]["1"]
        ok("teto cheio e o sucessor já a caminho: ninguém mais vai", bad == ["fila do Mac cheia (2 de 1)"], bad)
        w = subprocess.Popen([str(SCRIPT), "--", "bash", "scripts/build.sh"], cwd=repo, env=env,  # com dedupe: depois do execv o job não segue a si mesmo
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        ok("o novo espera na VPS", until(lambda: (json.loads((state / f"jobs/{w.pid}.json").read_text()) if (state / f"jobs/{w.pid}.json").exists() else {}).get("status") == "waiting", 30))
        req = {"peer": "mac", "alias": "mac-fake", "hostname": "mac-fake", "cwd": None, "mirror": True, "auto": True}
        (Path(s["MOVE"]) / str(w.pid)).write_text(json.dumps(req))  # o envio (a decisão já foi testada acima)
        macjob = lambda: next((json.loads(f.read_text()) for f in (mac / "jobs").glob("*.json") if json.loads(f.read_text()).get("fromPid") == str(w.pid)), {})
        ok("foi ao Mac e espera na fila de lá", until(lambda: macjob().get("status") == "waiting", 60), macjob())
        vhold.kill()  # a VPS fica com vaga
        rc = w.wait(90)
        pwd = (mark / "pwd").read_text().strip() if (mark / "pwd").exists() else ""
        err = w.stderr.read().decode()
        ok("voltou à VPS sem rodar no Mac, rodou aqui e devolveu 0", rc == 0 and pwd == str(repo) and "voltou do Mac" in err, (rc, pwd, err[-800:]))
        log = [json.loads(l) for l in (state / "brake.log").read_text().splitlines()] if (state / "brake.log").exists() else []
        ok("o brake.log diz por que voltou", any(e["ev"] == "mac-back" and e["pid"] == w.pid for e in log), log[-3:])
        ok("o job do Mac saiu sem rodar", until(lambda: not macjob(), 10), macjob())
        ok("o job do Mac que já rodava segue lá", mhold.poll() is None)
        # chamado de volta, e a vaga daqui some no caminho: não fica preso aqui por macAgainS, vai de novo logo
        vhold = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--here", "--group", "banco", "--", "sleep", "120"], cwd=repo, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        ok("a VPS enche de novo", until(lambda: running(state, vhold.pid), 30)); (mark / "pwd").unlink(missing_ok=True)
        w = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--", "bash", "scripts/build.sh"], cwd=repo, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        me = lambda: json.loads((state / f"jobs/{w.pid}.json").read_text()) if (state / f"jobs/{w.pid}.json").exists() else {}
        ok("o segundo espera na fila do Mac", until(lambda: macjob().get("status") == "waiting" or (me().get("status") == "waiting" and not (Path(s["MOVE"]) / str(w.pid)).exists() and (Path(s["MOVE"]) / str(w.pid)).write_text(json.dumps(req)) and False), 60), macjob())
        prior = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--here", "--group", "banco", "--", "sleep", "61"], cwd=repo, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        ok("outro espera aqui, na frente", until(lambda: str(prior.pid) in s["read_order"](), 20)); prior_ahead = s["read_order"]()
        time.sleep(1); (state / "config/max-jobs").write_text("2"); until(lambda: (Path(s["MOVE"]) / f"{w.pid}.back").exists(), 60); (state / "config/max-jobs").write_text("1")
        ok("voltou e aqui já não cabe", until(lambda: me().get("status") == "waiting", 40), me()); ok("entra na frente de quem já esperava", s["read_order"]()[:1] == [str(w.pid)], (prior_ahead, s["read_order"]())); prior.kill()
        ok("pode ir de novo logo, e não em macAgainS", until(lambda: me().get("macAfter"), 10) and me()["macAfter"] - time.time() <= conf["macProbeGapS"] + 6, me())
        ok("vai de novo", until(lambda: macjob().get("status") == "waiting" and me().get("macWaitAt"), 60), me()); (state / "config/max-jobs").write_text("2"); time.sleep(8)
        ok("e não é chamado outra vez antes de macAgainS", not (Path(s["MOVE"]) / f"{w.pid}.back").exists() and me().get("status") == "moved", me()); (state / "config/max-jobs").write_text("1"); mhold.kill()
        rc = w.wait(60); ok("rodou no Mac na segunda ida, com a VPS ainda cheia", rc == 0 and (mark / "pwd").read_text().strip() != str(repo) and vhold.poll() is None, (rc, w.stderr.read().decode()[-600:]))
        # o dono manda ao Mac um job que já rodava; ele espera lá e a VPS o chama: recomeça aqui, em vez de sair com 76
        vhold.kill(); mhold = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--", "sleep", "120"], cwd=t, env=menv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        w = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--", "bash", "-c", 'echo x >> "$MARK/vezes"; sleep 5'], cwd=repo, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        ok("o Mac cheio, e o job roda aqui", until(lambda: running(mac, mhold.pid) and running(state, w.pid) and (mark / "vezes").exists(), 40))
        r = subprocess.run([str(SCRIPT), "move-host", str(w.pid), "mac"], cwd=repo, env=env, capture_output=True, text=True, timeout=60)
        rc = w.wait(100); ok("movido pelo dono enquanto rodava e chamado de volta: roda aqui até o fim", rc == 0 and len((mark / "vezes").read_text().split()) == 2, (rc, r.stdout[-200:], r.stderr[-300:], w.stderr.read().decode()[-600:]))
    finally:
        for p in (mhold, vhold):
            if p.poll() is None: p.kill()

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-dupla-"))
    try: main(t)
    finally:
        subprocess.run(["pkill", "-f", f"{t}"], capture_output=True)
        shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
