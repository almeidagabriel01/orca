"""Rota ao Mac (20/12/2026): `eslint e2e/x.e2e.ts` não é e2e. Sem rede: o clone do Mac vem do cache da sonda.
Uso: python3 mac-rota.py [caminho do vps-heavy]"""
import json, os, runpy, subprocess, sys, tempfile, time
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]

def main(t):
    home, state = t / "home", t / "home/.cache/vps-heavy"
    for d in (state / "config", state / "jobs"): d.mkdir(parents=True, exist_ok=True)
    (state / "config/peers").write_text("mac mac-fake\n")
    os.environ.update(HOME=str(home), HEAVY_STATE_DIR=str(state), VPS_HEAVY_NATIVE="1")
    repo, url = home / "repo", "https://example.invalid/orca/rota.git"
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    (repo / "a.txt").write_text("a\n")
    subprocess.run([*GIT, "-C", repo, "add", "-A"], check=True); subprocess.run([*GIT, "-C", repo, "commit", "-qm", "base"], check=True)
    subprocess.run(["git", "-C", repo, "remote", "add", "origin", url], check=True)
    (state / "config/native.json").write_text(json.dumps({"orca": "/bin/false", "macMinS": 0, "macExistsTtlS": 10 ** 9}))  # macAllow/macDeny padrão
    os.chdir(repo)
    s = runpy.run_path(str(SCRIPT))
    (state / "mac-repos.json").write_text(json.dumps({s["repo_key"](url): {"t": time.time(), "clone": "/Users/x/repo", "have": True}}))
    conf = s["native_conf"]()
    def why_of(cmd):
        argv, why = ["bash", "-c", cmd], []
        return bool(s["mac_source"](conf, argv, {"command": " ".join(argv), "cwd": str(repo), "argv": argv}, why)), why
    vai = ["npx tsc --noEmit && echo TSC_OK; npx eslint src/contas src/telas/contas.tsx src/financas e2e/contas-extrato.e2e.ts && echo LINT_OK;"  # job 9200 de 20/12
           " npx vitest related --run src/contas/extrato.tsx src/telas/contas.tsx src/financas/use-periodo.ts && echo VITEST_OK",
           "npx eslint e2e/x.e2e.ts;echo ok", "npx eslint e2e/x.e2e.ts&&npx tsc", "npx vitest run src/x.spec.tsx --config vitest.config.mts"]
    fica = ["npx playwright test e2e/x.spec.ts", "bash scripts/e2e.sh && npx tsc", "npx eslint e2e && npx tsc", "node e2e/run.js && npx tsc",
            "node --test e2e/x.test.js", "supabase start && npx vitest run", "docker compose up -d && npx vitest run", "npx eslint --fix src/a.ts"]
    bad = [c for c in vai if not why_of(c)[0]] + [c for c in fica if why_of(c)[0]]
    for c in vai: print(("PASS vai ao Mac: " if c not in bad else "FAIL devia ir: ") + c[:70], why_of(c)[1])
    for c in fica: print(("PASS fica na VPS: " if c not in bad else "FAIL devia ficar: ") + c[:70], why_of(c)[1])
    return 1 if bad else 0

with tempfile.TemporaryDirectory(prefix="vh-mac-rota-") as d: sys.exit(main(Path(d)))
