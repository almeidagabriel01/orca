"""A cena que motivou a passada única (24/12/2026): um exclusivo rodando na VPS, sobrecarga crítica, 14 esperando e o Mac vazio.
O Mac puxa da fila até o limite dele e continua cheio enquanto houver quem possa ir; quem fica tem motivo.
Nada depende de quanto a máquina demora: a 1ª passada só sai com todos na fila, e cada comando do Mac só termina quando o teste solta.
Sem rede: o `ssh` falso roda o lado do Mac aqui. Uso: python3 mac-puxa.py [caminho do vps-heavy]"""
import fcntl, json, os, shutil, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:1500]}"), flush=True)
    if not cond: FAILED.append(name)
SSH = r'''#!/usr/bin/env python3
import os, subprocess, sys
if "mac-fake" not in sys.argv: sys.exit(255)
env = {k: v for k, v in os.environ.items() if not k.startswith("VH_")}
sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env={**env, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": env["MAC_STATE"]}).returncode)
'''
TOOL = '#!/usr/bin/env bash\n[ "$1" = ci ] && { mkdir -p node_modules; exit 0; }\n[ "$2" != test:functions ] || [ -d apps/api/node_modules ] || echo "$PWD" >> "$MARK.falta"\necho "$HEAVY_STATE_DIR $$ $(basename "$0") $*" >> "$MARK"\nwhile [ ! -e "$MARK.solta.$$" ] && [ $SECONDS -lt 600 ]; do sleep 0.1; done\n'  # npx e npm falsos: rodam até o teste soltar
VAI = [["npx", "eslint", "src/a.test.ts", "src/b"], ["npx", "vitest", "run", "src/a.test.ts", "src/b.test.ts"], ["npx", "eslint", "src/c.test.ts"], ["npx", "jest", "src/a.test.ts"],
       ["npm", "run", "test:functions"], ["npm", "run", "test:web"], ["npx", "tsc", "--noEmit"], ["env", "TEST_SHARD=1", "npx", "vitest", "run", "tests/x.spec.ts"], ["npx", "jest", "--config", "jest.config.js"],
       ["npx", "vitest", "run", "tests/y.spec.ts"]]
FICA = {"supabase": ["bash", "-c", "supabase start && npx vitest run"], "fora": ["python3", "-u", "{t}/fora/varrer-test.py"], "deploy": ["bash", "-c", "npm run deploy"], "docker": ["bash", "-c", "docker exec x npx vitest"]}

def main(t):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_, mark, repo = home / ".local/bin", t / "mark", home / "orca/workspaces/app/loja"
    for d in (bin_, state / "config", mac / "config", home / "roots", repo / "src", repo / "apps/api", t / "fora"): d.mkdir(parents=True, exist_ok=True)
    for d, mem, cpu, n, tot in ((state, 28000, 11.6, 12, 48000), (mac, 9100, 0.72, 10, 16384)):
        for k, v in (("fake-mem", mem), ("fake-cpu", cpu), ("fake-ncpu", n), ("fake-total-mb", tot), ("fake-load", 48 if d == state else 1)): (d / k).write_text(str(v))
        (d / "fake-brake.json").write_text(json.dumps({"cpu": 85 if d == state else 0}))
    (mac / "config/native.json").write_text(json.dumps({"tune": {"shortExtra": 0}, "brake": {"shortBypass": False}}))  # sem a vaga extra do curto: o teto é exato
    (mac / "config/max-jobs").write_text("3"); (state / "config/peers").write_text("mac mac-fake\n")
    (t / "fora/varrer-test.py").write_text(f"print(open('{t}/fora/grande').read())\n"); (t / "fora/grande").write_bytes(b"x" * (2 << 20))
    os.symlink(SCRIPT, bin_ / "heavy")
    for n, x in (("ssh", SSH), ("npx", TOOL), ("npm", TOOL)): (bin_ / n).write_text(x); (bin_ / n).chmod(0o755)
    (home / ".bash_profile").write_text(f"export PATH={bin_}:$PATH\n")
    env = {**{k: v for k, v in os.environ.items() if not k.startswith(("VH_", "ORCA_", "CLAUDE"))}, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac), "MARK": str(mark),
           "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_NATIVE": "1"}
    (state / "config/native.json").write_text(json.dumps({"orca": "/bin/false", "autoMax": False, "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"), "macLocks": [], "macCopyMaxKB": 1024,
                                                         "tune": {"simUseRx": "zz-nunca-casa", "sessionMaxWaiting": 0}, "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}))
    (repo / "package.json").write_text(json.dumps({"scripts": {"test:functions": "npm --prefix apps/api test", "test:web": "vitest run"}}))
    for f in ("src/a.test.ts", "src/b.test.ts", "src/c.test.ts", "apps/api/package-lock.json", "apps/site/package-lock.json"): (repo / f).parent.mkdir(exist_ok=True); (repo / f).write_text("x\n")
    (repo / "apps/api/node_modules").mkdir(); (repo / ".gitignore").write_text("node_modules\n")  # o site não tem dependências instaladas aqui
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", "git@example.invalid:time/loja.git"], check=True)
    now, hw = int(time.time()), [12, 48000]  # o que a VPS já mediu destes comandos; dois ficam sem histórico
    (state / "history.jsonl").write_text("".join(json.dumps({"t": now - 9000 + i, "k": k, "proj": "app", "rc": 0, "durationS": dur, "cpu": cpu, "memMB": mb, "pss": True, "familyVersion": 1, "hw": hw}) + "\n" for i in range(3) for k, mb, cpu, dur in (
        ("npx eslint src/a.test.ts src/b", 250, 1.1, 33), ("npx vitest run <files>", 213, 1.4, 30), ("npx eslint src/c.test.ts", 250, 1.1, 20), ("npx jest src/a.test.ts", 282, 0.8, 18), ("npm run test:functions", 1839, 3.4, 123),
        ("npm run test:web", 1155, 3.4, 280), ("npx tsc --noEmit", 1117, 1.6, 134), ("npx vitest run tests/x.spec.ts", 536, 0.8, 17))))
    jobs = lambda d: [json.loads(f.read_text()) for f in (d / "jobs").glob("*.json") if f.exists()] if (d / "jobs").exists() else []
    def safe(d):
        try: return jobs(d)
        except (OSError, ValueError): return safe(d)
    run = lambda *a: subprocess.Popen([str(SCRIPT), "--no-dedupe", *a], cwd=repo, env=env, stdout=subprocess.DEVNULL, stderr=open(t / "err", "a"), start_new_session=True)
    calm = lambda on: ((state / "fake-load").write_text("48" if on else "1"), (state / "fake-brake.json").write_text(json.dumps({"cpu": 85 if on else 0})))
    def until(cond, s=90):  # o prazo só estoura com a fila quebrada
        end = time.time() + s
        while not (got := cond()) and time.time() < end: time.sleep(0.2)
        return got
    marks = lambda: [l.split() for l in mark.read_text().splitlines()] if mark.exists() else []
    on_mac = lambda: [j for j in safe(mac) if j["status"] == "running"]
    calm(False); (state / "fake-cpu").write_text("1")
    excl = run("--exclusive", "--", "sleep", "900")
    until(lambda: any(j["status"] == "running" for j in safe(state)), 30)
    calm(True); (state / "fake-cpu").write_text("11.6")
    gate = open(state / "mac-probe.lock", "a"); fcntl.flock(gate, fcntl.LOCK_EX)  # sem passada até todos estarem na fila
    ps = [run("--", *(x.format(t=t) for x in a)) for a in [*VAI[:5], *FICA.values(), *VAI[5:]]]
    queued = until(lambda: sum(j["status"] == "waiting" and bool(j.get("lastWait")) for j in safe(state)) == len(ps))
    gate.close()
    ok("os 14 esperam na fila, com o Mac vazio", queued and not marks(), safe(state))
    ok("em 1 minuto o Mac estava no limite dele", until(lambda: len(on_mac()) >= 3, 60), [(j["command"], j.get("lane")) for j in on_mac()])  # com os rápidos: nem sempre 3 pesados cabem antes de um sair
    held = lambda: sum(j["status"] == "moved" or bool((j.get("macMove") or {}).get("go")) for j in safe(state))  # no Mac, rodando ou na fila de lá, e em preparo
    done = lambda: sum(p.poll() is not None for p in ps)
    settled = lambda: len(there := safe(mac)) >= held() and all(j["status"] == "running" or j.get("lastWait") not in (None, "ramp", "settle") for j in there)  # tudo o que chegou lá roda ou já foi barrado
    seen, peak, freed = [], [0], []
    def pick():  # solta um rápido antes de um pesado: os pesados se acumulam no Mac e um teto acima de 3 aparece
        started = [(" ".join(r[2:]), r[1]) for r in marks() if r[1] not in freed]
        return next((pid for j in sorted(on_mac(), key=lambda j: j.get("lane") != "fast") for c, pid in started if j["command"].endswith(c)), None)
    n_heavy = lambda: sum(j.get("lane") != "fast" for j in on_mac())
    heavy = lambda: peak.append(min(n_heavy(), n_heavy()))  # a leitura não é uma foto: a troca de um por outro não conta dois
    for k in range(len(VAI)):  # antes de cada vaga se abrir: os 3 do limite e um sucessor, enquanto houver quem possa ir
        want = min(len(VAI) - k, 4)
        full = until(lambda: heavy() or done() == k and held() >= want and settled() and pick())
        seen.append((held(), want)); heavy()
        if not full: break
        freed.append(full); Path(f"{mark}.solta.{full}").touch()
    until(lambda: done() == len(VAI), 30)
    rows = marks()
    ok("todos os que podem ir começaram no Mac, com o exclusivo e a sobrecarga daqui", len(rows) == len(VAI) and all(r[0] == str(mac) for r in rows), rows)
    if len(rows) < len(VAI): print("ERRO " + (t / "err").read_text()[-1500:], flush=True)
    ok("e continuou cheio, com sucessor, enquanto havia quem pudesse ir", len(freed) == len(VAI), seen)
    setup = state / "mac-setup.json"; keep = json.loads(setup.read_text()).get("_auto", {}).get("keep") if setup.exists() else None
    ok("o Mac aceita um espelho por vaga e um para o sucessor de cada", keep == 6, keep)
    idas = [r["t"] for l in (state / "brake.log").read_text().splitlines() if (r := json.loads(l)).get("ev") == "host"]
    ok("a primeira passada leva mais de um", len(idas) == len(VAI) and sum(x - idas[0] < 4 for x in idas) >= 3, idas)  # passadas ficam 5 s (macProbeGapS) uma da outra
    dirs = lambda x: {(m / x).exists() for m in (t / "mirrors").glob("*/s*/*/apps")}
    ok("o espelho instala as dependências do subprojeto que as tem aqui, e só dele", dirs("api/node_modules") == {True} and dirs("site/node_modules") == {False} and not Path(f"{mark}.falta").exists(), (dirs("api/node_modules"), dirs("site/node_modules")))
    ok("nunca passou dos 3 comandos pesados do Mac", max(peak) <= 3, max(peak))
    quem = {" ".join(x.format(t=t) for x in a): k for k, a in FICA.items()}
    why = {quem[j["command"]]: j.get("macWhy") for j in safe(state) if j.get("command") in quem}
    ok("quem fica tem motivo legítimo", len(why) == len(FICA) and "serviço" in why["supabase"] and "contêiner" in why["docker"] and "publica" in why["deploy"] and "macCopyMaxKB" in why["fora"] and all(why.values()) and not any("sem folga" in w for w in why.values()), why)

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-puxa-"))
    try: main(t)
    finally:
        subprocess.run(["pkill", "-f", str(t)], capture_output=True)
        shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
