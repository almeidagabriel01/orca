"""Mac livre usado de verdade (14/12/2026), sem rede: o `ssh` falso roda o lado do Mac aqui mesmo.
Uso: python3 mac-livre.py [caminho do vps-heavy]"""
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import time

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]

FAILED = []
def ok(name, cond, extra=""):
    if not cond: raise AssertionError(f"{name} {str(extra)[:600]}")
    print(f"PASS {name}", flush=True)

def section(fn):  # cada item roda mesmo se outro falhou (o script antigo falha em todos)
    try: fn()
    except Exception as e:
        FAILED.append(fn.__name__); print(f"FAIL {fn.__name__}: {type(e).__name__}: {e}", flush=True)

def main(t):
    home, state, tmp = t / "home", t / "home/.cache/vps-heavy", Path(tempfile.mkdtemp(dir="/tmp", prefix="vh-mac-livre-"))
    bin_ = home / ".local/bin"
    for d in (bin_, state / "config", state / "jobs", home / "roots", t / "inner"): d.mkdir(parents=True, exist_ok=True)
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    # ssh falso: sonda e preparo rodam aqui; o job (proxy) roda o `heavy --moved-from` aqui, com estado próprio
    (bin_ / "ssh").write_text(f"""#!/usr/bin/env bash
[[ " $* " == *" mac-fake "* ]] || exit 255
last="${{!#}}"
case "$last" in
  "python3 -c "*) exec bash -c "$last" ;;
  *) exec env SHELL=/bin/bash VPS_HEAVY_NATIVE=0 HEAVY_STATE_DIR={t}/inner bash -c "$last" ;;
esac
""")
    (bin_ / "ssh").chmod(0o755)
    # Orca falso: vaga com --mac-capable sai no Mac; sem ela nunca sai (fica esperando a VPS)
    (bin_ / "orca").write_text(f"""#!/usr/bin/env bash
echo "$*" >> {t}/orca.log
[ "$2" = lease ] || exit 0
echo '{{"id":"j1","status":"waiting"}}'
case " $* " in *" --mac-capable "*) sleep 0.3; echo '{{"id":"j1","status":"running","host":"mac"}}'; exit 0;; esac
exec sleep 120
""")
    (bin_ / "orca").chmod(0o755)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state),
           "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_UNKNOWN_GAP_S": "0", "VPS_HEAVY_NATIVE": "1"}
    os.environ.update(env)
    repo = home / "repo"
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    (repo / "sub").mkdir(); (repo / "a.txt").write_text("do-repo\n"); (repo / "sub/s.txt").write_text("s\n")
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", "https://example.invalid/orca/livre.git"], check=True)
    clone = home / "roots/repo"
    subprocess.run(["git", "clone", "-q", str(repo), str(clone)], check=True)
    subprocess.run(["git", "-C", clone, "remote", "set-url", "origin", "git@example.invalid:orca/livre.git"], check=True)
    lock = home / "sim-lock"
    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macMinS": 0, "macExistsTtlS": 0,
              "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"), "macLocks": [str(lock)],
              "macPrepRetryS": 1, "macDeny": "deploy|release", "tune": {"unknownGapS": 0, "maxCpuPerCore": 1000, "simUseRx": "zz-sem-cliente"}}  # o "Mac" é esta VPS: sem a CPU nem os processos dela
    (state / "config/native.json").write_text(json.dumps(native))
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))
    conf = s["native_conf"]()

    x = tmp / "x.sh"
    x.write_text(f"cd {repo}/sub && cat s.txt\ncat {repo}/a.txt\necho test-ok \"$PWD\"\n")
    def contagem_e_estouro():  # itens 3 e 4
      kids, now = [], int(time.time())
      for i, extra in enumerate([{}, {"extra": True}, {"lane": "fast"}]):
          p = subprocess.Popen(["vps-heavy", "120"], executable="/bin/sleep"); kids.append(p)
          (state / f"jobs/{p.pid}.json").write_text(json.dumps({"pid": p.pid, "command": f"pnpm j{i}", "argv": ["pnpm", f"j{i}"], "cwd": str(repo),
              "status": "running", "queuedAt": now - 50, "startedAt": now - 40, "slot": i + 1, "sched": 2, "cpuNow": 1, "lastCpuAt": now,
              "est": {"samples": 3, "durationS": 10, "p50S": 8, "p90S": 10, "cpu": 1, "memMB": 100}, **extra}))
      r = subprocess.run([SCRIPT, "ls", "--json"], capture_output=True, text=True, env=env, check=True)
      light = {j["command"]: j.get("light") for j in json.loads(r.stdout)["jobs"]}
      ok("contagem: só o job comum ocupa vaga do teto (light no ls --json)", light == {"pnpm j0": False, "pnpm j1": True, "pnpm j2": True}, light)
      ls = subprocess.run([SCRIPT, "ls"], capture_output=True, text=True, env=env, check=True).stdout
      ok("contagem: cabeçalho do ls diz os pesados no teto", "pesados no teto: 1" in ls, ls.splitlines()[0])

      # 4. job muito acima do p90 com fila esperando: aviso no ls e no brake.log; nunca é parado
      ok("estouro: ls marca só o job que segura vaga e passou do p90", ls.count("[passou 4") == 1 and "pnpm j0 [passou 4" in ls, ls)
      w = subprocess.Popen(["vps-heavy", "120"], executable="/bin/sleep"); kids.append(w)
      (state / f"jobs/{w.pid}.json").write_text(json.dumps({"pid": w.pid, "command": "pnpm espera", "argv": ["pnpm", "espera"], "cwd": str(repo),
          "status": "waiting", "queuedAt": now, "sched": 2}))
      (state / "order").write_text(f"{w.pid}\n")
      s["overrun_pass"](time.time())
      log = [json.loads(l) for l in (state / "brake.log").read_text().splitlines() if '"overrun"' in l]
      ok("estouro: brake.log registra o aviso, e o job segue vivo", log and log[0]["pid"] == kids[0].pid and kids[0].poll() is None, log)
      for k in kids: k.terminate(); k.wait()
      for f in (state / "jobs").glob("*.json"): f.unlink()
      (state / "order").write_text("")

    def tmp_vai_junto():  # item 1
      # 1. arquivo pequeno de /tmp: vai junto, com o caminho trocado lá (também os caminhos do repo dentro dele)
      why = []
      src = s["mac_source"](conf, ["bash", str(x)], {"command": f"bash {x}", "cwd": str(repo), "argv": ["bash", str(x)]}, why)
      ok("bash /tmp/x.sh de projeto que existe no Mac: elegível", src and src["files"] == {str(x): str(x)}, why)
      def refused(argv, body=None, word=""):
          if body is not None: x.write_text(body)
          why = []
          got = s["mac_source"](conf, argv, {"command": " ".join(argv), "cwd": str(repo), "argv": argv}, why)
          return got is None and word in (why or [""])[0], why
      ok("script que cita outro caminho daqui fica na VPS", *refused(["bash", str(x)], f"cat {tmp}/outro.txt\necho test\n", "cita"))
      ok("script que usa $HOME fica na VPS", *refused(["bash", str(x)], "cat $HOME/.npmrc\necho test\n", "HOME"))
      x.write_text(f"cd {repo}/sub && cat s.txt\ncat {repo}/a.txt\necho test-ok \"$PWD\"\n")
      ok("saída em /tmp (o job escreve ali) fica na VPS", *refused(["npx", "vitest", "run", f"--outputFile={tmp}/r.json"], None, "escreve"))
      ok("caminho que não existe fica na VPS", *refused(["npx", "vitest", "run", "/tmp/nao-existe-vh"], None, "não é arquivo"))
      ok("pasta fica na VPS", *refused(["npx", "vitest", "run", str(tmp)], None, "não é arquivo"))

    def falso_bloqueio():  # o filtro padrão não prende o job por texto de teste nem por pasta "x-build"
      (repo / "a.test.js").write_text("// release publish supabase\n")
      padrao = {**conf, "macDeny": s["MAC_DENY"]}
      def vai(*argv): return bool(s["mac_source"](padrao, list(argv), {"command": " ".join(argv), "cwd": str(repo), "argv": list(argv)}))
      ok("teste que cita release vai ao Mac", vai("vitest", "a.test.js"))
      ok("pasta native-build/ vai ao Mac", vai("sh", "-c", "node native-build/build-packages.mjs && vitest"))
      ok("comando build continua na VPS", not vai("sh", "-c", "pnpm build && vitest"))
      ok("npm ci antes do teste vai ao Mac", vai("sh", "-c", "npm ci && vitest"))
      ok("npm install continua na VPS", not vai("sh", "-c", "npm install x && vitest"))
      (repo / "gate.sh").write_text("npm ci\nvitest\n")
      ok("npm ci dentro de script continua na VPS", not vai("sh", "gate.sh"))
      (repo / "gate.sh").unlink()
      (repo / "a.test.js").unlink()

    def trava_so_simulador():  # item 2 (causa confirmada)
      # 2. trava do simulador ocupada: o envio ao Mac espera (o Mac é do dono enquanto o simulador roda; regra de 15/12);
      # o preparo do espelho não depende dela (21/12: move-host do dono falhava com "trava ocupada")
      lock.mkdir(exist_ok=True)
      argv = ["sh", "-c", "echo test"]
      plain = s["mac_source"](conf, argv, {"command": " ".join(argv), "cwd": str(repo), "argv": argv})
      bad = s["mac_ready"](conf, plain["peer"]["alias"], 0)
      ok("trava do simulador ocupada barra o envio ao Mac de job sem simulador", any("trava" in b for b in bad), bad)
      m0 = s["mac_mirror"](conf, plain)
      ok("o espelho de job sem simulador não depende da trava", m0 is not None, s["PREP_WHY"][0])
      if m0: os.close(m0["lock"])
      lock.rmdir()
      m = s["mac_mirror"](conf, plain); m2 = s["mac_mirror"](conf, plain)
      ok("dois jobs do mesmo repo juntos: espelhos diferentes, sem esperar um pelo outro", m2 and m2["target"]["cwd"] != m["target"]["cwd"], (m, m2))
      os.close(m["lock"]); os.close(m2["lock"])
      m3 = s["mac_mirror"](conf, plain); os.close(m3["lock"])
      ok("espelho livre é reaproveitado (dependências já instaladas)", m3["target"]["cwd"] in (m["target"]["cwd"], m2["target"]["cwd"]), m3)

    def copia_no_espelho():  # item 1
      x.write_text(f"cd {repo}/sub && cat s.txt\ncat {repo}/a.txt\necho test-ok \"$PWD\"\n")
      src = s["mac_source"](conf, ["bash", str(x)], {"command": f"bash {x}", "cwd": str(repo), "argv": ["bash", str(x)]})
      m = s["mac_mirror"](conf, src)
      os.close(m["lock"])
      mirror = Path(m["target"]["cwd"])
      copied = Path(m["target"]["argv"][1])
      ok("argv aponta para a cópia no espelho", m["target"]["argv"][0] == "bash" and copied.parent == mirror / ".git/vh-extra" and copied.is_file(), m["target"])
      body = copied.read_text()
      ok("caminhos do repo dentro da cópia trocados pelo espelho", str(repo) not in body and f"cd {mirror}/sub" in body, body)
      out = subprocess.run(m["target"]["argv"], capture_output=True, text=True, cwd=mirror).stdout
      ok("a cópia roda no espelho", out.splitlines()[:2] == ["s", "do-repo"], out)
      ok("x.sh original intacto", str(repo) in x.read_text())

    def nova_tentativa():  # item 2 (causa confirmada)
      # 2b. preparo falhou (trava): espera na VPS e tenta de novo; na 2ª vez roda no Mac, com o mesmo lugar na fila
      conf_sim = {**native, "macLockRx": "test-ok"}  # este job passa a contar como de simulador
      (state / "config/native.json").write_text(json.dumps(conf_sim))
      lock.mkdir(exist_ok=True)
      # grupo ocupado na VPS: com vaga aqui, o job comum não vai ao Mac (23/12/2026)
      full = subprocess.Popen(["vps-heavy", "120"], executable="/bin/sleep")
      (state / f"jobs/{full.pid}.json").write_text(json.dumps({"pid": full.pid, "status": "running", "argv": ["true"], "command": "true", "cwd": str(repo), "queuedAt": 1, "startedAt": time.time() - 60, "slot": 1, "group": "g1"}))
      p = subprocess.Popen([SCRIPT, "--no-dedupe", "--group", "g1", "sh", "-c", 'cat a.txt; echo test-ok "$PWD"'], cwd=repo, env={**env, "VPS_HEAVY_WAIT": "40"},
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
      t0 = time.time()
      while "--mac-capable" not in (t / "orca.log").read_text() if (t / "orca.log").exists() else True:
          if time.time() - t0 > 20: break
          time.sleep(0.2)
      time.sleep(1.5)
      lock.rmdir()  # o simulador desligou
      out, err = p.communicate(timeout=60)
      calls = [l for l in (t / "orca.log").read_text().splitlines() if " lease " in f" {l} "]
      ok("falha de preparo: nova tentativa no Mac depois da espera", p.returncode == 0 and "nova tentativa em" in err
         and sum("--mac-capable" in c for c in calls) >= 2 and any("--mac-capable" not in c for c in calls), (p.returncode, err, calls))
      ok("nova tentativa mantém o lugar (--queued-at-ms)", all("--queued-at-ms" in c for c in calls[1:]), calls)
      ok("na nova tentativa rodou no espelho do Mac", out.splitlines()[:1] == ["do-repo"] and str(t / "mirrors") in out, out)
      (state / "config/native.json").write_text(json.dumps(native))
      full.kill(); full.wait(); (state / f"jobs/{full.pid}.json").unlink(missing_ok=True)

    def move_host_outro_commit():  # caso do move-host
      # 6. move-host: clone do Mac em outro commit não roda direto; vai pelo espelho ou recusa
      (clone / "b.txt").write_text("outro\n"); subprocess.run([*GIT, "-C", clone, "add", "-A"], check=True)
      subprocess.run([*GIT, "-C", clone, "commit", "-qm", "outro"], check=True)
      (clone / "sub").mkdir(exist_ok=True)
      w = subprocess.Popen(["vps-heavy", "120"], executable="/bin/sleep")
      (state / f"jobs/{w.pid}.json").write_text(json.dumps({"pid": w.pid, "status": "waiting", "argv": ["true"], "command": "true",
                                                           "cwd": str(repo / "sub"), "queuedAt": 1}))
      r = subprocess.run([SCRIPT, "move-host", str(w.pid), "mac", str(clone / "sub")], capture_output=True, text=True, env=env)
      ok("move-host: clone em outro commit e job que o espelho não aceita: recusa", r.returncode == 1 and "outro commit" in r.stderr
         and not (state / f"move/{w.pid}").exists(), r.stderr)
      (state / f"jobs/{w.pid}.json").write_text(json.dumps({"pid": w.pid, "status": "waiting", "argv": ["bash", str(x)], "command": f"bash {x}",
                                                           "cwd": str(repo / "sub"), "queuedAt": 1}))
      mv = subprocess.Popen([SCRIPT, "move-host", str(w.pid), "mac", str(clone / "sub")], stderr=subprocess.PIPE, text=True, env=env)
      req, t0 = {}, time.time()
      while not req and time.time() - t0 < 30 and mv.poll() is None:
          try: req = json.loads((state / f"move/{w.pid}").read_text())
          except (OSError, ValueError): time.sleep(0.05)
      (state / f"move/{w.pid}").unlink(missing_ok=True)  # o wrapper apaga o pedido quando o espelho não fica pronto
      err = mv.communicate(timeout=30)[1]
      ok("move-host: clone em outro commit, job aceito pelo espelho: monta o espelho e entrega o destino pronto ao wrapper", "usando o espelho" in err and str(t / "mirrors") in req.get("cwd", "") and not req.get("mirror"), (err, req))
      ok("move-host: espera o preparo do espelho e diz quando ele falha", "não ficou pronto" in err and mv.returncode == 1, err)
      r = subprocess.run([SCRIPT, "mac-probe", str(repo / "sub")], capture_output=True, text=True, env=env)
      ok("mac-probe (Orca): clone em outro commit sai 4", r.returncode == 4, (r.returncode, r.stderr))
      w.terminate(); w.wait()

    for f in (contagem_e_estouro, tmp_vai_junto, falso_bloqueio, copia_no_espelho, trava_so_simulador, nova_tentativa, move_host_outro_commit): section(f)
    if FAILED: sys.exit(1)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d:
        try: main(Path(d))
        finally:
            for x in Path("/tmp").glob("vh-mac-livre-*"): subprocess.run(["rm", "-rf", str(x)])
