"""Commit que só existe na VPS chega ao espelho do Mac (26/12/2026): também com o clone de lá fora de uso (trava ocupada),
com a lista do que o Mac tem velha ou errada, com espelho sumido e com clone atrasado.
Sem rede: o `ssh` falso roda o lado do Mac aqui. Uso: python3 mac-falta.py [caminho do vps-heavy]"""
import fcntl, json, os, runpy, shutil, socket, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
FAILED = []
def ok(name, cond, extra=""):
    print(f"{'PASS' if cond else 'FAIL'} {name}" + ("" if cond else f" {str(extra)[:800]}"), flush=True)
    if not cond: FAILED.append(name)
FAKE_SSH = r'''#!/usr/bin/env python3
import os, subprocess, sys
if "mac-fake" not in sys.argv: sys.exit(255)
env = {**os.environ, "SHELL": "/bin/bash", "VPS_HEAVY_NATIVE": "0", "HEAVY_STATE_DIR": os.environ["MAC_STATE"]}
sys.exit(subprocess.run(["bash", "-c", sys.argv[-1]], env=env).returncode)
'''
def commit(repo, name):
    (repo / name).write_text(name + "\n")
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", name], check=True)
    return subprocess.run(["git", "-C", repo, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()

def main(t):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_ = home / ".local/bin"
    for d in (bin_, state / "config", state / "jobs", home / "roots", mac / "config"): d.mkdir(parents=True, exist_ok=True)
    for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (mac / k).write_text(str(v))
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    (bin_ / "ssh").write_text(FAKE_SSH); (bin_ / "ssh").chmod(0o755)
    os.environ.update({"HOME": str(home), "PATH": f"{bin_}:{os.environ['PATH']}", "HEAVY_STATE_DIR": str(state), "MAC_STATE": str(mac), "VPS_HEAVY_NATIVE": "1"})
    git = lambda d, *a: subprocess.run(["git", "-C", d, *a], capture_output=True, text=True).stdout.strip()
    origin, clone, mirrors = t / "origin.git", home / "roots/loja", t / "mirrors"
    subprocess.run(["git", "init", "-q", "--bare", str(origin)], check=True)
    repo = home / "orca/workspaces/app/loja"; repo.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True); git(repo, "remote", "add", "origin", str(origin))
    commit(repo, "base"); git(repo, "push", "-q", "origin", "main"); git(repo, "fetch", "-q", "origin")
    subprocess.run(["git", "clone", "-q", str(repo), str(clone)], check=True); git(clone, "remote", "set-url", "origin", str(origin))
    lock = t / "mac-sim-lock"; lock.write_text("")
    native = {"orca": "/bin/false", "macExistsTtlS": 0, "macRoots": [str(home / "roots")], "macMirrorRoot": str(mirrors), "macMirrorKeep": 2,
              "macLocks": [str(lock)], "macMoveRepos": ["origin"], "tune": {"simUseRx": "zz-nunca-casa"}}
    (state / "config/native.json").write_text(json.dumps(native)); os.chdir(repo)
    s = runpy.run_path(str(SCRIPT)); s = s["mac_mirror"].__globals__; base_conf = s["native_conf"](); argv = ["bash", "-c", "cat base"]; url = str(origin)
    s["prep_note"](({"url": url}), time.time())
    def send(**kw):
        why, s["PREP_WHY"][0] = [], ""; conf = {**base_conf, **kw}
        job = {"cwd": str(repo), "argv": argv, "command": " ".join(argv), "sha": git(repo, "rev-parse", "HEAD"), "est": {"samples": 3, "durationS": 600}}
        src = s["mac_source"](conf, argv, job, why, explicit=True); m = src and s["mac_mirror"](conf, src)
        if m: os.close(m["lock"])
        return m and m["target"]["cwd"], "; ".join(why) or s["PREP_WHY"][0]
    def arrived(name, got):
        d, why = got; head = git(repo, "rev-parse", "HEAD")
        ok(name, d and git(d, "rev-parse", "HEAD") == head and git(d, "status", "--porcelain") == "" and git(d, "fsck", "--connectivity-only", head) == "", why)
        return d
    known = lambda **kw: (state / "mac-repos.json").write_text(json.dumps({s["repo_key"](url): {"t": time.time(), "clone": str(clone), "have": [], **kw}}))
    clone_state = lambda: (git(clone, "for-each-ref"), git(clone, "status", "--porcelain"), git(clone, "rev-parse", "HEAD"), git(clone, "count-objects", "-v"))
    base = git(repo, "rev-parse", "HEAD")

    arrived("clone atrasado: os commits daqui vão no pacote", (commit(repo, "a1"), commit(repo, "a2"), send())[2])
    # o clone tem o commit local, e a trava do simulador o tira de uso
    b1 = commit(repo, "b1"); git(clone, "fetch", "-q", str(repo), "main:refs/heads/copia"); commit(repo, "b2"); before = clone_state()
    with open(lock) as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        arrived("trava ocupada, e só o clone tem os commits de base: vão daqui", send())
        shutil.rmtree(mirrors); (state / "mac-setup.json").unlink(); arrived("o mesmo com o espelho criado do zero", send())
    ok("o clone do Mac não mudou", clone_state() == before, (before, clone_state()))
    # lista velha: diz que o clone tem commits que ele não tem mais
    c1 = commit(repo, "c1"); commit(repo, "c2"); known(have=[base, c1])
    arrived("lista velha do clone", send(macExistsTtlS=600))
    ok("a lista que errou sai do cache", s["repo_key"](url) not in json.loads((state / "mac-repos.json").read_text()))
    # o clone tem só o objeto do commit, sem os pais: ele responde que tem
    commit(repo, "d0"); d1 = commit(repo, "d1"); raw = subprocess.run(["git", "-C", repo, "cat-file", "commit", d1], capture_output=True).stdout
    subprocess.run(["git", "-C", clone, "hash-object", "-t", "commit", "-w", "--stdin"], input=raw, capture_output=True, check=True); commit(repo, "d2")
    arrived("o clone tem o commit pela metade", send())
    # espelhos: um sumiu, e o registro daqui ainda conta com ele
    e1 = commit(repo, "e1"); commit(repo, "e2"); key = s["hashlib"].sha1(s["repo_key"](url).encode()).hexdigest()[:12]
    setup = json.loads((state / "mac-setup.json").read_text()); setup[f"{key}/s1"] = {"head": e1, "stamp": "x", "s": 1, "w": 1, "at": 1}; (state / "mac-setup.json").write_text(json.dumps(setup))
    arrived("espelho que tinha os commits sumiu", send())
    away = clone.rename(t / "clone-fora"); commit(repo, "f1"); known(have=[base]); shutil.rmtree(mirrors)
    d = arrived("clone sumiu depois da resposta, e nenhum espelho", send(macExistsTtlS=600)); away.rename(clone)
    refs = "\n".join(git(x, "for-each-ref", "--format=%(refname)") for x in (repo, clone, *([d] if d else [])))
    ok("nenhuma ref temporária sobrou", not [r for r in refs.split() if "vh-heavy" in r or "tmp" in r], refs)
    # nada alcança: o erro diz o que houve em cada fonte, e só este job espera
    (repo / "grande").write_bytes(os.urandom(2 << 20)); g1 = commit(repo, "g1"); commit(repo, "g2"); known(have=[g1])
    with open(lock) as f:
        fcntl.flock(f, fcntl.LOCK_EX); d, why = send(macExistsTtlS=600, macMaxMB=1)
    ok("pacote maior que macMaxMB: não sai, com o motivo de cada fonte", d is None and all(x in why for x in ("clone do Mac: trava ocupada", "origin: ", "not our ref", "macMaxMB")), why)
    ok("e os outros jobs do repositório seguem indo", s["prep_retry"](base_conf, url)[0] == 0, s["prep_retry"](base_conf, url))
    arrived("sem o limite, o mesmo job vai", send())
    # o espelho não grava: mandar tudo também falha, e isso é defeito de lá, não do commit
    commit(repo, "h1"); objs = [x for m in mirrors.glob("*/s*/*/.git/objects") for x in (m, *m.iterdir()) if x.is_dir()]
    for x in objs: x.chmod(0o555)
    d, why = send()
    for x in objs: x.chmod(0o755)
    ok("espelho que não grava segura o repositório", d is None and s["prep_retry"](base_conf, url)[0] > time.time(), (d, why)); s["prep_note"]({"url": url}, time.time())
    # origin que aceita a conexão e não responde: a segunda ida tem prazo próprio
    with socket.create_server(("127.0.0.1", 0)) as mudo:
        url = f"git://127.0.0.1:{mudo.getsockname()[1]}/origin"; git(repo, "remote", "set-url", "origin", url); git(clone, "remote", "set-url", "origin", url)
        i1 = commit(repo, "i1"); commit(repo, "i2"); known(have=[base, i1]); t0 = time.time()
        arrived("origin mudo e lista velha: vai daqui, sem gastar o prazo todo", send(macExistsTtlS=600, macColdS=3)); ok("e em menos de 30 s (o prazo do primeiro envio é 60)", time.time() - t0 < 30, time.time() - t0)
        known(have=[base, commit(repo, "i3")]); arrived("o mesmo, com o próprio commit do job na lista", send(macExistsTtlS=600))
    url = str(origin); git(repo, "remote", "set-url", "origin", url); git(clone, "remote", "set-url", "origin", url)
    s["install_plan"] = lambda top, rel: [{"dir": "", "cmd": "exit 3", "stamp": "1"}]
    d, why = send(); ok("instalação que falha segue segurando o repositório", d is None and s["prep_retry"](base_conf, url)[0] > time.time(), why)

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-falta-"))
    try: main(t)
    finally: os.chdir("/"); shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True); sys.exit(1 if FAILED else 0)
