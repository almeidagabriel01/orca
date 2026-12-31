"""Limite automático e configurável via `tune` para os espelhos no Mac (`~/.cache/vps-heavy-mirrors`):
- slots em uso (trava de preparo na pasta, `.git/vh-busy` de job rodando ou recém-tocado) nunca são removidos;
- slots ociosos excedentes por repositório (`tune.macMirrorIdleKeep`) são podados por LRU;
- teto total (`tune.macMirrorMaxGB` e `tune.macMirrorTotalShare`) poda globalmente por LRU e pode ser desligado (-1);
- poda automática na faxina (`reap` / `--dry-run`), no preparo (`MAC_PREP` -> `brake.log`) e pós-job no Mac (`reap.log`).
Sem rede: roda localmente em pasta temporária. Uso: python3 mac-espelho-limite.py [caminho do vps-heavy]"""
import fcntl, json, os, runpy, shutil, subprocess, sys, tempfile, time, types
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

def make_slot(root, repo_key, slot, name, mb, age_s):
    slot_dir = root / repo_key / slot
    git_dir = slot_dir / name / ".git"
    git_dir.mkdir(parents=True, exist_ok=True)
    (git_dir / "index").write_text("idx")
    (git_dir / "vh-own").write_text(str(mb))
    (git_dir / "vh-busy").touch()
    ts = time.time() - age_s
    os.utime(slot_dir, (ts, ts))
    return slot_dir

def list_slots(root, repo_key):
    d = root / repo_key
    return sorted(p.name for p in d.iterdir() if p.is_dir()) if d.exists() else []

def main(t):
    home, state, mac = t / "home", t / "home/.cache/vps-heavy", t / "mac-state"
    bin_, mirrors = home / ".local/bin", t / "mirrors"
    for d in (bin_, state / "config", state / "jobs", mac / "config", mirrors):
        d.mkdir(parents=True, exist_ok=True)
    os.symlink(SCRIPT, bin_ / "heavy")
    (state / "config/peers").write_text("mac mac-fake\n")
    (bin_ / "ssh").write_text(FAKE_SSH); (bin_ / "ssh").chmod(0o755)
    os.environ.update({
        "HOME": str(home),
        "PATH": f"{bin_}:{os.environ['PATH']}",
        "HEAVY_STATE_DIR": str(state),
        "MAC_STATE": str(mac),
        "VPS_HEAVY_NATIVE": "1",
    })

    def write_native(tune_cfg=None, **extra):
        cfg = {
            "orca": "/bin/false",
            "macExistsTtlS": 0,
            "macRoots": [str(home / "roots")],
            "macMirrorRoot": str(mirrors),
            "macLocks": [],
            "macMoveRepos": ["origin"],
            "tune": {"simUseRx": "zz-nunca-casa", **(tune_cfg or {})},
            **extra,
        }
        (state / "config/native.json").write_text(json.dumps(cfg))
        return cfg

    write_native()
    s = runpy.run_path(str(SCRIPT))
    prune = s["prune_mirrors_local"]

    # 1) Padrão tune.macMirrorIdleKeep=1: poda ociosos excedentes por LRU e nunca remove slots travados ou recentes
    make_slot(mirrors, "proops", "s0", "app", 4300, 9 * 3600)  # mais antigo -> será travado com vh-busy
    make_slot(mirrors, "proops", "s1", "app", 4300, 7 * 3600)  # ocioso antigo -> deve sair
    make_slot(mirrors, "proops", "s2", "app", 4300, 5 * 3600)  # será travado na pasta (preparo)
    make_slot(mirrors, "proops", "s3", "app", 4300, 2 * 3600)  # ocioso mais recente -> fica (idleKeep=1)
    make_slot(mirrors, "apotek", "s0", "api", 1250, 8 * 3600)  # ocioso antigo -> deve sair
    make_slot(mirrors, "apotek", "s1", "api", 1250, 6 * 3600)  # ocioso antigo -> deve sair
    make_slot(mirrors, "apotek", "s2", "api", 1250, 3 * 3600)  # ocioso mais recente -> fica
    make_slot(mirrors, "recente", "s0", "web", 1000, 4 * 3600)  # ocioso antigo -> deve sair
    make_slot(mirrors, "recente", "s1", "web", 1000, 10)  # recém-tocado (<60s) -> nunca sai

    write_native({"macMirrorIdleKeep": 1, "macMirrorMaxGB": -1})  # isola idleKeep
    fd_busy = os.open(mirrors / "proops/s0/app/.git/vh-busy", os.O_RDWR)
    fcntl.flock(fd_busy, fcntl.LOCK_SH)
    fd_prep = os.open(mirrors / "proops/s2", os.O_RDONLY)
    fcntl.flock(fd_prep, fcntl.LOCK_EX)
    try:
        dry = prune(root=str(mirrors), dry=True)
        ok("dry-run identifica os excedentes sem apagar nada",
           sorted(x["key"] for x in dry) == ["apotek/s0", "apotek/s1", "proops/s1", "recente/s0"]
           and list_slots(mirrors, "proops") == ["s0", "s1", "s2", "s3"],
           (dry, list_slots(mirrors, "proops")))

        got = prune(root=str(mirrors), dry=False)
        ok("slots em uso (vh-busy e trava de preparo) e recém-tocado nunca saem; ociosos excedentes saem por LRU",
           list_slots(mirrors, "proops") == ["s0", "s2", "s3"]
           and list_slots(mirrors, "apotek") == ["s2"]
           and list_slots(mirrors, "recente") == ["s1"]
           and sorted(x["key"] for x in got) == ["apotek/s0", "apotek/s1", "proops/s1", "recente/s0"]
           and sum(x["mb"] for x in got) == 4300 + 1250 + 1250 + 1000,
           (list_slots(mirrors, "proops"), list_slots(mirrors, "apotek"), list_slots(mirrors, "recente"), got))
    finally:
        os.close(fd_busy)
        os.close(fd_prep)

    # 2) Configurável via tune: macMirrorIdleKeep=2 mantém 2 ociosos; 0 desliga limite por repo
    shutil.rmtree(mirrors); mirrors.mkdir()
    for i, age in enumerate((9, 6, 4, 2)):
        make_slot(mirrors, "proj", f"s{i}", "app", 1000, age * 3600)
    write_native({"macMirrorIdleKeep": 2, "macMirrorMaxGB": -1})
    prune(root=str(mirrors), dry=False)
    ok("tune.macMirrorIdleKeep=2 mantém os 2 slots ociosos mais recentes (LRU)",
       list_slots(mirrors, "proj") == ["s2", "s3"], list_slots(mirrors, "proj"))

    make_slot(mirrors, "proj", "s0", "app", 1000, 9 * 3600)
    make_slot(mirrors, "proj", "s1", "app", 1000, 6 * 3600)
    write_native({"macMirrorIdleKeep": 0, "macMirrorMaxGB": -1})
    prune(root=str(mirrors), dry=False)
    ok("tune.macMirrorIdleKeep=0 + tune.macMirrorMaxGB=-1 desliga a poda por slots e tamanho",
       list_slots(mirrors, "proj") == ["s0", "s1", "s2", "s3"], list_slots(mirrors, "proj"))

    # 3) Teto total configurável via tune.macMirrorMaxGB (LRU global, respeitando slot em uso)
    shutil.rmtree(mirrors); mirrors.mkdir()
    make_slot(mirrors, "repoA", "s0", "a", 4000, 8 * 3600)  # mais antigo -> travado (não pode sair)
    make_slot(mirrors, "repoB", "s0", "b", 4000, 6 * 3600)  # 2º mais antigo -> deve sair
    make_slot(mirrors, "repoC", "s0", "c", 4000, 4 * 3600)  # 3º mais antigo -> deve sair
    make_slot(mirrors, "repoD", "s0", "d", 4000, 2 * 3600)  # mais recente -> fica
    write_native({"macMirrorIdleKeep": 0, "macMirrorMaxGB": 8})  # teto 8 GB (8192 MB)
    fd_busy = os.open(mirrors / "repoA/s0/a/.git/vh-busy", os.O_RDWR)
    fcntl.flock(fd_busy, fcntl.LOCK_SH)
    try:
        got = prune(root=str(mirrors), dry=False)
        ok("tune.macMirrorMaxGB=8 poda ociosos mais antigos até caber no teto, preservando slot travado",
           list_slots(mirrors, "repoA") == ["s0"]
           and list_slots(mirrors, "repoB") == []
           and list_slots(mirrors, "repoC") == []
           and list_slots(mirrors, "repoD") == ["s0"]
           and sorted(x["key"] for x in got) == ["repoB/s0", "repoC/s0"],
           (got, [list_slots(mirrors, r) for r in ("repoA", "repoB", "repoC", "repoD")]))
    finally:
        os.close(fd_busy)

    # 4) Teto automático via tune.macMirrorTotalShare (proporcional ao disco total do Mac)
    shutil.rmtree(mirrors); mirrors.mkdir()
    make_slot(mirrors, "r1", "s0", "a", 6000, 8 * 3600)
    make_slot(mirrors, "r2", "s0", "b", 6000, 5 * 3600)
    make_slot(mirrors, "r3", "s0", "c", 6000, 2 * 3600)
    write_native({"macMirrorIdleKeep": 1, "macMirrorMaxGB": 0, "macMirrorTotalShare": 0.03})  # 3% de 500 GB = 15 GB
    real_du = s["shutil"].disk_usage
    s["shutil"].disk_usage = lambda _p: types.SimpleNamespace(total=500 << 30, free=160 << 30)
    try:
        got = prune(root=str(mirrors), dry=False)
        ok("teto automático (3% de 500 GB = 15 GB) poda o mais antigo (18 GB -> 12 GB)",
           list_slots(mirrors, "r1") == [] and list_slots(mirrors, "r2") == ["s0"] and list_slots(mirrors, "r3") == ["s0"],
           (got, list_slots(mirrors, "r1"), list_slots(mirrors, "r2"), list_slots(mirrors, "r3")))
    finally:
        s["shutil"].disk_usage = real_du

    # 5) Integração com `vps-heavy reap --dry-run` e `vps-heavy reap` + registro no reap.log
    shutil.rmtree(mirrors); mirrors.mkdir()
    make_slot(mirrors, "fax", "s0", "app", 2048, 5 * 3600)
    make_slot(mirrors, "fax", "s1", "app", 2048, 2 * 3600)
    write_native({"macMirrorIdleKeep": 1, "macMirrorMaxGB": -1})
    r_dry = subprocess.run([sys.executable, str(SCRIPT), "reap", "--dry-run"], capture_output=True, text=True, check=True)
    ok("reap --dry-run lista espelho excedente e MB sem apagar",
       "fax/s0" in r_dry.stdout and "2048 MB" in r_dry.stdout and list_slots(mirrors, "fax") == ["s0", "s1"],
       r_dry.stdout)
    r_run = subprocess.run([sys.executable, str(SCRIPT), "reap"], capture_output=True, text=True, check=True)
    reap_log = (state / "reap.log").read_text() if (state / "reap.log").exists() else ""
    ok("reap apaga espelho excedente e registra MB liberados no reap.log",
       list_slots(mirrors, "fax") == ["s1"] and '"rule": "mirror"' in reap_log and '"mb": 2048' in reap_log,
       (r_run.stdout, reap_log))

    # 6) Integração no fluxo de preparo (`MAC_PREP` via fake SSH) registra poda e MB liberados no brake.log
    shutil.rmtree(mirrors); mirrors.mkdir()
    origin = t / "origin.git"; subprocess.run(["git", "init", "-q", "--bare", str(origin)], check=True)
    repo = home / "orca/workspaces/app/loja"; repo.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", str(origin)], check=True)
    (repo / "a.txt").write_text("ok\n")
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True)
    subprocess.run([*GIT, "-C", repo, "commit", "-qm", "init"], check=True)
    head = subprocess.run(["git", "-C", repo, "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    make_slot(mirrors, "velho", "s0", "app", 3000, 6 * 3600)
    make_slot(mirrors, "velho", "s1", "app", 3000, 2 * 3600)
    write_native({"macMirrorIdleKeep": 1, "macMirrorMaxGB": -1})
    os.chdir(repo)
    conf = s["native_conf"]()
    argv = ["bash", "-c", "cat a.txt"]
    job = {"cwd": str(repo), "argv": argv, "command": " ".join(argv), "sha": head, "est": {"samples": 3, "durationS": 600}}
    why = []
    src = s["mac_source"](conf, argv, job, why, explicit=True)
    m = s["mac_mirror"](conf, src)
    if m: os.close(m["lock"])
    brake_log = (state / "brake.log").read_text() if (state / "brake.log").exists() else ""
    ok("preparo do espelho (MAC_PREP) poda ocioso excedente no Mac e registra no brake.log",
       bool(m) and list_slots(mirrors, "velho") == ["s1"] and '"ev": "mac-mirror-prune"' in brake_log and '"freedMB": 3000' in brake_log,
       (list_slots(mirrors, "velho"), brake_log[-500:]))

if __name__ == "__main__":
    t = Path(tempfile.mkdtemp(prefix="vh-mirror-lim-"))
    try: main(t)
    finally: os.chdir("/"); shutil.rmtree(t, ignore_errors=True)
    print("FALHAS: " + ", ".join(FAILED) if FAILED else "OK", flush=True)
    sys.exit(1 if FAILED else 0)
