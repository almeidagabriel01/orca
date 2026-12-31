"""Sincronização VPS<->Mac: busca direta em múltiplos remotos (origin/fork), compressão ida/volta (zstd/gzip) e clone APFS de node_modules.
Sem rede: usa ssh falso local. Uso: python3 mac-sync.py [caminho do vps-heavy]"""
import hashlib, json, os, runpy, shutil, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED = []

def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:700]}"), flush=True)
    if not cond: FAILED.append(name)

FAKE_SSH = r'''#!/usr/bin/env python3
import os, subprocess, sys
if "mac-fake" not in sys.argv: sys.exit(255)
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"], "NO_MAC": "1"}
if os.environ.get("FAKE_DARWIN"): env["PYTHONPATH"] = os.environ["T"] + "/py"
sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env=env, start_new_session=True).returncode)
'''

FAKE_GIT = r'''#!/usr/bin/env bash
if [ -n "$NO_MAC" ]; then case " $* " in *" fetch "*)
  echo "$*" >> "$T/fetch.log"
esac; fi
exec "$REAL_GIT" "$@"
'''

def main(t):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_ = home / ".local/bin"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac / "config", mac / "jobs"): d.mkdir(parents=True, exist_ok=True)
    for d in (state, mac):
        for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000), ("fake-load", 1),
                     ("fake-brake.json", '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":200000,"swapIO":0,"swapPct":0}')):
            (d / k).write_text(str(v))
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    for name, body in (("ssh", FAKE_SSH), ("git", FAKE_GIT), ("npx", '#!/usr/bin/env bash\necho "rodou $PWD"\n')):
        (bin_ / name).write_text(body); (bin_ / name).chmod(0o755)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state),
           "MAC_STATE": str(mac), "T": str(t), "REAL_GIT": shutil.which("git"), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_NATIVE": "1"}
    env.pop("NO_MAC", None); env.pop("FAKE_DARWIN", None); os.environ.update(env)
    git = lambda *a: subprocess.run([*GIT, *map(str, a)], check=True, capture_output=True, text=True).stdout.strip()

    origin, fork, repo, clone = t / "origin.git", t / "fork.git", home / "orca/workspaces/app/proj", home / "roots/proj"
    git("init", "-q", "--bare", origin); git("init", "-q", "--bare", fork)
    repo.mkdir(parents=True); git("init", "-q", "-b", "main", repo)
    git("-C", repo, "remote", "add", "origin", origin)
    git("-C", repo, "remote", "add", "fork", fork)
    git("-C", repo, "remote", "add", "secret", "https://user:token123@example.invalid/repo.git")

    def commit(name, text="x\n"):
        (repo / name).write_text(text); git("-C", repo, "add", "-A"); git("-C", repo, "commit", "-qm", name)
        return git("-C", repo, "rev-parse", "HEAD")

    commit("a.test.ts")
    git("-C", repo, "push", "-q", "origin", "main")
    git("clone", "-q", origin, clone)

    native = {"orca": str(bin_ / "orca"), "pollMs": 200, "autoMax": False, "macExistsTtlS": 0,
              "macRoots": [str(home / "roots")], "macMirrorRoot": str(t / "mirrors"),
              "macLocks": [], "macPrepRetryS": 3, "macProbeGapS": 1, "macCheckTimeoutS": 60,
              "tune": {"maxCpuPerCore": 1000, "simUseRx": "zz-nunca-casa", "warnS": 0},
              "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0}}
    (state / "config/native.json").write_text(json.dumps(native))
    (mac / "config/native.json").write_text(json.dumps({"nativeQueue": False, "brake": {"enabled": False}}))
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))["mac_source"].__globals__
    conf = s["native_conf"]()
    argv = ["npx", "vitest", "run", "a.test.ts"]
    src = lambda: s["mac_source"](conf, argv, {"cwd": str(repo), "argv": argv, "command": " ".join(argv), "est": {"samples": 3, "durationS": 600}})
    def mirror(x=None):
        m = s["mac_mirror"](conf, x or src())
        if m: os.close(m["lock"])
        return m and m["target"]["cwd"], s["PREP_WHY"][0]
    setup = state / "mac-setup.json"

    # ---- 1. Multi-remote direct fetch (fork/fork-main) + credential filter + fallback ----
    git("-C", repo, "checkout", "-q", "-b", "fork-main")
    for i in range(5): commit(f"fork-{i}.txt", f"conteudo fork {i}\n" * 100)
    fork_tip = git("-C", repo, "rev-parse", "HEAD")
    git("-C", repo, "push", "-q", "fork", "fork-main")

    # Simula VPS lenta (< macOriginBelowKBps=512) sem origin medido ainda
    setup.write_text(json.dumps({"_net": {"vps": 100 * 1024}}))
    base_sha, base_url, base_ref = s["remote_base"](str(repo), fork_tip, [], {})
    ok("remote_base escolhe fork/fork-main exato (0 commits na VPS) e ignora URL com credencial",
       base_sha == fork_tip and str(fork) == base_url and base_ref == "refs/heads/fork-main",
       (base_sha, base_url, base_ref))

    # 1 commit local acima de fork/fork-main
    local_tip = commit("local-wip.txt", "wip\n")
    base_sha2, base_url2, _ = s["remote_base"](str(repo), local_tip, [], {})
    ok("com 1 commit local sobre fork/fork-main, remote_base ainda escolhe fork/fork-main",
       base_sha2 == fork_tip and base_url2 == str(fork), (base_sha2, base_url2))

    # Verifica que mac_pack cria bundle minimo (so 1 commit local, sem os 5 do fork)
    x = src()
    with tempfile.TemporaryFile() as pack:
        s["mac_pack"](conf, x, pack)
        pack_sz = os.fstat(pack.fileno()).st_size
    ok("mac_pack usa base do fork e gera pacote minimo (<= 1 bloco tar de 10 KB)",
       x.get("base") == fork_tip and x.get("baseUrl") == str(fork) and pack_sz <= 10240,
       (x.get("base"), x.get("baseUrl"), pack_sz))

    # Prepara espelho de verdade: Mac busca fork/fork-main direto no fork.git
    (t / "fetch.log").unlink(missing_ok=True)
    d, why = mirror()
    flog = (t / "fetch.log").read_text() if (t / "fetch.log").exists() else ""
    ok("preparo busca fork-main direto no remoto fork e faz checkout do commit local",
       d and git("-C", d, "rev-parse", "HEAD") == local_tip and str(fork) in flog,
       (d, why, flog[:300]))

    # Fallback: remoto fork indisponivel no Mac -> MAC_PREP volta codigo 6 e VPS manda completo
    shutil.rmtree(Path(d).parent)
    setup.write_text(json.dumps({"_net": {"vps": 100 * 1024}}))
    fork_bak = t / "fork.git.off"
    fork.rename(fork_bak)
    d, why = mirror()
    fork_bak.rename(fork)
    ok("se o remoto fork falhar no Mac, cai no fallback (full=True) e prepara pela VPS",
       d and git("-C", d, "rev-parse", "HEAD") == local_tip, (d, why))

    # ---- 2. Compressao ida e volta (gzip -> zstd) ----
    big_txt = ("linha repetitiva de teste para validar compressao no fio\n" * 4000)  # ~228 KB
    (repo / "working-tree-big.txt").write_text(big_txt)
    # 2a. Sem zstd confirmado ainda -> gzip
    setup.write_text(json.dumps({"_net": {"vps": 5 << 20}}))
    with tempfile.TemporaryFile() as pack:
        _, _, comp1 = s["mac_pack"](conf, src(), pack)
        sz1 = os.fstat(pack.fileno()).st_size
    ok("ida com arquivos da arvore usa gzip antes de confirmar zstd e comprime >5x",
       comp1 == "gzip" and sz1 < len(big_txt) // 5, (comp1, sz1, len(big_txt)))

    # 2b. Prepara espelho: Mac extrai gzip e informa zstd disponivel
    d, why = mirror()
    st_after = json.loads(setup.read_text())
    ok("Mac extrai pacote comprimido (gzip) e preserva arquivo grande da working tree",
       d and (Path(d) / "working-tree-big.txt").read_text() == big_txt, (d, why))

    # 2c. Com zstd confirmado (se instalado nesta maquina), proxima ida usa zstd
    has_zstd = bool(shutil.which("zstd"))
    if has_zstd:
        ok("Mac reporta zstd disponivel em _net", st_after.get("_net", {}).get("zstd") is True, st_after.get("_net"))
        with tempfile.TemporaryFile() as pack:
            _, _, comp2 = s["mac_pack"](conf, src(), pack)
            sz2 = os.fstat(pack.fileno()).st_size
        ok("segunda ida sobe automaticamente para zstd e comprime >10x",
           comp2 == "zstd" and sz2 < len(big_txt) // 10, (comp2, sz2, len(big_txt)))
        d, why = mirror()
        ok("Mac extrai pacote zstd corretamente",
           d and (Path(d) / "working-tree-big.txt").read_text() == big_txt, (d, why))

    # 2d. Sem arquivos na arvore (so bundle): modo auto nao recomprime
    (repo / "working-tree-big.txt").unlink()
    ok("pack_comp em modo auto nao recomprime quando so ha bundle",
       s["pack_comp"](False, sys.stdout) == "", s["pack_comp"](False, sys.stdout))

    # 2e. Volta (mac_result): arquivo grande gravado no espelho volta comprimido e integro
    d, why = mirror()
    time.sleep(0.05)
    out_file = Path(d) / "relatorio-grande.json"
    out_payload = json.dumps({"itens": ["valor repetido " + str(i) for i in range(4000)]})
    out_file.write_text(out_payload)
    req = {"mirrorPath": d, "top": str(repo), "roots": [str(repo)], "files": {}, "news": [], "own": [], "hidden": [], "alias": "mac-fake"}
    res = s["mac_result"](conf, req, "pair-sync-test")
    expected_comp = "zstd" if has_zstd else "gzip"
    returned_key = str(repo / "relatorio-grande.json")
    ok("volta (mac_result) comprime o payload e devolve o arquivo identico",
       res and res.get("comp") == expected_comp and returned_key in res["files"] and res["files"][returned_key][0].decode() == out_payload,
       (res and res.get("comp"), res and list(res.get("files", {}).keys())))

    # ---- 3. Clone APFS de node_modules entre espelhos irmaos (cp -cR) ----
    # Cria sitecustomize falso que simula sys.platform='darwin' no lado do Mac + cp falso que aceita -cR
    (t / "py").mkdir(exist_ok=True)
    (t / "py/sitecustomize.py").write_text("import sys\nsys.platform = 'darwin'\n")
    real_cp = shutil.which("cp")
    (bin_ / "cp").write_text(f'''#!/usr/bin/env bash
if [ "$1" = "-cR" ]; then
  echo "$*" >> "{t}/cp.log"
  [ -e "{t}/cp-fail" ] && exit 1
  shift
  exec {real_cp} -a "$@"
fi
exec {real_cp} "$@"
''')
    (bin_ / "cp").chmod(0o755)

    # Prepara s0 com node_modules e stamp valido
    s0 = Path(d)
    nm0 = s0 / "node_modules"
    (nm0 / "demo-pkg").mkdir(parents=True, exist_ok=True)
    (nm0 / "demo-pkg/index.js").write_text("module.exports = 42;\n")
    (nm0 / ".modules.yaml").write_text("layoutVersion: 5\n")
    step = {"dir": "", "cmd": "exit 9", "stamp": "lock-hash-abc123"}
    stamp_file = s0 / ".git" / ("vh-deps-" + hashlib.sha1(b"").hexdigest())
    mod_sha = hashlib.sha1((nm0 / ".modules.yaml").read_bytes()).hexdigest()
    stamp_file.write_text(json.dumps({"stamp": step["stamp"], "names": ["demo-pkg"], "marks": {".modules.yaml": mod_sha}}))

    # Segura s0 para forcar preparo no slot irmao s1
    x0 = src()
    st = json.loads(setup.read_text())
    st["_auto"] = {"keep": 3}
    st[f"{x0['key']}/s0"]["stamp"] = step["stamp"]
    setup.write_text(json.dumps(st))
    lk = s["try_lock"](f"{state}/mirror-{x0['key']}-s0.lock")
    os.environ["FAKE_DARWIN"] = "1"
    try:
        x1 = {**src(), "install": [step], "stamp": step["stamp"]}
        d1, why1 = mirror(x1)
        ok("APFS clone_deps clona node_modules de s0 para s1 via cp -cR sem rodar install",
           d1 and d1 != d and (Path(d1) / "node_modules/demo-pkg/index.js").read_text() == "module.exports = 42;\n"
           and (t / "cp.log").exists() and "-cR" in (t / "cp.log").read_text(),
           (d1, why1, (t / "cp.log").read_text() if (t / "cp.log").exists() else ""))

        # Fallback quando cp -cR falha: roda o install normal
        shutil.rmtree(Path(d1).parent)
        (t / "cp-fail").write_text("")
        ok_step = {"dir": "", "cmd": "mkdir -p node_modules/fallback-pkg && echo ok > node_modules/fallback-pkg/x", "stamp": step["stamp"]}
        x2 = {**src(), "install": [ok_step], "stamp": step["stamp"]}
        d2, why2 = mirror(x2)
        ok("quando cp -cR falha (nao-APFS), limpa parcial e cai no install normal",
           d2 and (Path(d2) / "node_modules/fallback-pkg/x").exists(), (d2, why2))
    finally:
        os.environ.pop("FAKE_DARWIN", None)
        os.close(lk)

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-sync-"))
    try: main(t)
    finally: os.chdir("/"); shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK mac-sync")
    sys.exit(1 if FAILED else 0)
