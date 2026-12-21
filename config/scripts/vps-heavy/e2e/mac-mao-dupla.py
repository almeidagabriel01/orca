"""Mão dupla VPS e Mac (21/12/2026): o job que espera recurso na VPS vai ao Mac quando termina antes lá; o que ainda
espera na fila do Mac volta à VPS quando ela tem vaga. No máximo uma ida e uma volta por job.
Sem rede: o `ssh` falso roda o lado do Mac aqui, com o estado do "Mac" em outra pasta.
Uso: python3 mac-mao-dupla.py [caminho do vps-heavy]"""
import json, os, runpy, subprocess, sys, tempfile, time
from pathlib import Path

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
    repo = home / "orca/workspaces/app/caixinha"
    (repo / "scripts").mkdir(parents=True)
    (repo / "scripts/build.sh").write_text('#!/usr/bin/env bash\npwd > "$MARK/pwd"\n')
    (repo / "scripts/build.sh").chmod(0o755)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", "git@example.invalid:time/caixinha.git"], check=True)
    subprocess.run(["git", "clone", "-q", str(repo), str(home / "roots/caixinha")], check=True)
    subprocess.run(["git", "-C", home / "roots/caixinha", "remote", "set-url", "origin", "https://example.invalid/time/caixinha.git"], check=True)
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0, "macRoots": [str(home / "roots")],
              "macMirrorRoot": str(t / "mirrors"), "macLocks": [], "macMoveRepos": ["time/caixinha"], "macPrepRetryS": 1,
              "macBackCheckS": 1, "macBackDwellS": 1,
              "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-nunca-casa"},
              "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}
    (state / "config/native.json").write_text(json.dumps(native))
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))
    s = s["mac_move"].__globals__  # as funções leem estes globais (o run_path devolve uma cópia)
    conf = s["native_conf"]()
    now = time.time()

    def job(**kw):  # job esperando CPU na VPS, com a vaga do Orca devolvida (o script segura)
        d = {"pid": 4242, "status": "waiting", "cwd": str(repo), "argv": ["npx", "vitest", "run"], "command": "npx vitest run", "lastWait": "cpu",
             "queuedAt": now, "est": {"samples": 3, "durationS": 600, "memMB": 500, "cpu": 1}, **kw}
        (state / "jobs/4242.json").write_text(json.dumps(d)); return d
    holder = lambda left: {"pid": 5151, "status": "running", "startedAt": time.time() - 3600 + left, "command": "bash pesado.sh", "cwd": str(repo),
                           "est": {"samples": 3, "durationS": 3600, "p90S": 3600, "memMB": 500, "cpu": 1}, "slot": 1, "lastCpuAt": now, "cpuNow": 1}
    s["ls_rows"] = lambda maxage=30: []  # sem previsão do ls: vale quando a 1ª vaga pesada sai

    for x in ("mac-probe.json",): Path(s["Q"], x).unlink(missing_ok=True)
    conf = {**conf, "macProbeGapS": 0}
    job(); s["running_jobs"] = lambda: [holder(3000)]
    req, why = s["mac_move"]("4242", conf)
    ok("espera CPU, a vaga daqui sai em 50 min: vai ao Mac, com o motivo", req and req["mirror"] and req["auto"] and "termina antes no Mac" in req["why"], (req, why))
    s["running_jobs"] = lambda: [holder(5)]  # preparo de 20 s: 5 s aqui ganha
    req, why = s["mac_move"]("4242", conf)
    ok("a vaga daqui sai já: fica, e diz onde termina antes", req is None and (why or "").startswith("termina antes aqui"), why)
    s["running_jobs"] = lambda: [holder(3000)]
    hist = Path(s["HIST"]); k = s["job_key"](job())
    hist.write_text(json.dumps({"t": int(now), "kind": "mac-run", "k": k, "runS": 9000, "vpsS": 600}) + "\n")
    req, why = s["mac_move"]("4242", conf)
    ok("o Mac já levou 2,5 h com este comando: fica", req is None and (why or "").startswith("termina antes aqui"), why)
    hist.write_text(json.dumps({"t": int(now), "kind": "mac-run", "k": "outro", "runS": 60, "vpsS": 600}) + "\n")
    ok("sem ida deste comando, a razão Mac ÷ VPS das outras vale", s["mac_dur"](job(), 600) == 60.0)
    hist.unlink()
    (Path(s["MOVE"]) / str(os.getpid())).write_text("{}")
    ok("outro job indo ao Mac agora: um envio por vez", s["mac_move"]("4242", conf) == (None, "outro job está indo ao Mac agora"))
    (Path(s["MOVE"]) / str(os.getpid())).unlink()
    pr = Path(s["Q"]) / "mac-probe.json"
    pr.write_text(json.dumps({"t": time.time()}))
    ok("outro wrapper sondou o Mac há pouco: espera o intervalo", s["mac_move"]("4242", {**conf, "macProbeGapS": 60}) == (None, None))
    pr.unlink()
    job(argv=["bash", "-c", "npx vitest run && npm run build"], command="bash -c npx vitest run && npm run build")
    req, why = s["mac_move"]("4242", conf)
    ok("build (macDeny) fica na VPS mesmo em repo de macMoveRepos", req is None and "macDeny" in (why or ""), why)
    job(macBack=True)
    ok("já voltou do Mac uma vez: não vai de novo", s["mac_move"]("4242", conf) == (None, None))
    job(movedFrom="vps")
    ok("veio de outro host: não vai de novo", s["mac_move"]("4242", conf) == (None, None))
    job(backing=True)
    ok("voltando ao outro host: não começa", s["start"]("4242", 1) is False)
    (state / "jobs/4242.json").unlink()
    s["running_jobs"] = lambda: []

    # de ponta a ponta: o Mac cheio (teto 1, um job lá); o job que foi ao Mac espera lá e volta quando a VPS tem vaga
    (mac / "config/max-jobs").write_text("1"); (state / "config/max-jobs").write_text("1")
    menv = {**env, "HEAVY_STATE_DIR": str(mac), "VPS_HEAVY_NATIVE": "0"}
    mhold = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--", "sleep", "120"], cwd=t, env=menv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    vhold = subprocess.Popen([str(SCRIPT), "--no-dedupe", "--", "sleep", "120"], cwd=repo, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        running = lambda st, p: (json.loads((st / f"jobs/{p}.json").read_text()) if (st / f"jobs/{p}.json").exists() else {}).get("status") == "running"
        ok("um job roda no Mac e outro na VPS", until(lambda: running(mac, mhold.pid) and running(state, vhold.pid), 30))
        bad = s["mac_ready"](conf, "mac-fake", 100, 0, None, False, False, True)
        ok("Mac com o teto cheio: a ida geral não vai", "fila do Mac cheia (1 de 1)" in bad, bad)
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
    finally:
        for p in (mhold, vhold):
            if p.poll() is None: p.kill()

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-dupla-"))
    try: main(t)
    finally:
        subprocess.run(["pkill", "-f", f"{t}"], capture_output=True)
        subprocess.run(["rm", "-rf", str(t)])
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
