"""Repassa a decisão de ida sobre comandos reais de dois dias de fila (24 e 25/12/2026), com nomes trocados. Cada linha traz
os minutos que esperou. Falha se um que pode ir passar a ficar (a parcela cai) ou se um que tem de ficar passar a ir. Sem rede.
Uso: python3 mac-repasse.py [caminho do vps-heavy]"""
import json, os, runpy, subprocess, sys, tempfile
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy").resolve()
GIT = ["git", "-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid"]
PASTA = "cd {repo} || exit 1\nB={fora}; W=${VPS_HEAVY_CPUS:-4}; r=0\n"
FORA = {  # os scripts de fora da worktree, no formato em que os agentes os escrevem
    "conf.sh": PASTA + 's(){ n=$1; shift; t=$SECONDS; "$@" > $B/conf-$n.log 2>&1; c=$?; echo "$n saiu $c em $((SECONDS-t)) s"; [ $c = 0 ] || r=1; }\ns tipos npx tsc --noEmit -p web/tsconfig.json\ns web bash -c "cd web && time npx vitest run --maxWorkers=$W"\nexit $r\n',
    "final.sh": 'L={fora}/final; mkdir -p $L\ncd {repo} || exit 1\necho "commit $(git rev-parse --short HEAD)"; r=0\n(cd web && npx eslint --quiet src) && echo LINT ok || r=1\n(cd web && npx vitest run) 2>&1 | tee $L/site.log | grep -E "FAIL|Tests " | sort -u; [ "${PIPESTATUS[0]}" = 0 ] || r=1\nexit $r\n',
    "area.sh": 'cd "$1/agent"; shift\nRLS=true SQL_TEST_URL=$DB_URL GEMINI_API_KEY=fake {repo}/agent/.venv/bin/pytest -q --tb=short "$@"\n',
    "rodada.sh": 'cd {repo}; B={fora}/rodadas; O=$B/r-$(date +%s); mkdir -p $O\nfor i in 1 2 3; do npx vitest run > $O/$i.log 2>&1; echo "$i $?"; done\n',
    "suites.sh": 'export L={fora}/fim T=$1; shift; mkdir -p $L; cd {repo}\none(){ bash check.sh $1 >$L/$1.log 2>&1; c=$?; echo "$1 rc=$c"; return $c; }\nexport -f one; printf "%s\\n" "$@" | xargs -P3 -I{} bash -c "one {}"\n',
    "raiz/tests/regra.spec.ts": 'import { it } from "vitest"\nit("@1 vale", () => {})\n', "raiz/vitest.config.ts": "export default {}\n",
    "tmp-longe.sh": "cd {repo} && npx vitest run > {longe}/f1.log 2>&1\n", "chave-env.sh": "cd {repo}/agent; set -a; . ./.env; set +a; .venv/bin/pytest -q\n",
    "sobe.sh": "cd {repo} && npm test && git push origin HEAD\n", "le-rodadas.sh": 'cd {repo}; for f in {fora}/rodadas/*.bin; do wc -c "$f"; done\n', "entra.sh": "docker exec banco-local psql -U postgres -c 'select 1'\n",
}
VAI = [  # (jobs, minutos, comando)
    (9, 128, "bash scripts/testa-site.sh e2e e2e/recarga.e2e.ts e2e/tema.e2e.ts"), (1, 37, 'bash -c \'cd "{repo}/web" && npx vite build > /dev/null 2>&1; echo BUILD=$?\''),
    (3, 82, "bash {fora}/rodada.sh"), (1, 33, "bash {fora}/suites.sh fora portao mac espelho"), (1, 22, "bash -c 'npx tsc -b; echo TSC=$?; npx eslint .; echo LINT=$?; npx vitest run; echo UNIT=$?'"),
    (3, 30, "bash {fora}/final.sh"), (1, 11, "bash {fora}/conf.sh"), (12, 70, "scripts/supabase-local.sh run -- bash {fora}/area.sh {repo} tests/test_regra.py -rs"),
    (1, 18, "bash -c 'echo \"começou $(date +%T) $(uptime)\"; time scripts/supabase-local.sh run -- bash -c \"scripts/testa-site.sh login --workers=1 --retries=0 --trace=retain-on-failure --output=test-results/login\"'"),
    (1, 16, "bash -c 'cd agent && env -u APP_RLS .venv/bin/pytest -q tests/test_regra.py'"), (2, 12, "agent/.venv/bin/pytest -q -p no:cacheprovider --tb=line agent/tests/test_regra.py"),
    (40, 45, "bunx vitest run --root {fora}/raiz tests/regra.spec.ts -t @1"), (1, 12, "bash -c 'cd web && npx tsc --noEmit --incremental --tsBuildInfoFile node_modules/.cache/tsc.tsbuildinfo; echo tsc=$?; npx eslint e2e; echo eslint=$?'"),
    (5, 25, "npx jest src/cache.test.ts src/tela.test.tsx"), (1, 7, "env MARCA=/tmp/fica-aqui npx vitest run src/modelo.spec.ts"), (1, 6, "sh -c 'npm ci --no-audit --no-fund && cd web && npm test'"),
    (6, 9, "node --import ./check.mjs --test --test-concurrency=2 src/contas.test.ts"), (1, 3, "bash -c 'npm ci && npm test'"),
]
FICA = [  # (motivo, comando)
    ("fora da pasta", "bash {fora}/tmp-longe.sh"), ("macFolderMaxMB", "bash {fora}/le-rodadas.sh"), ("segredo", "bash {fora}/chave-env.sh"), ("publica", "bash {fora}/sobe.sh"), ("contêiner daqui", "bash {fora}/entra.sh"),
    ("publica", "sh web/scripts/deploy-producao.sh"), ("fica nesta máquina", "npm ci --no-audit --no-fund"), ("publica", "bash -c 'npm test && npx wrangler deploy'"), ("publica", "bash -c 'eas update --branch main'"), ("publica", "bash -c 'npm test && git -C . push'"), ("publica", "bash -c 'npm test; npx vercel --prod'"),
    ("publica", "psql postgresql://banco.example.com/app -f a.sql"), ("muda o código", "bash -c 'npx eslint --fix src && npx vitest run'"), ("muda o git", "bash -c 'npm test && git commit -am x'"), ("fica nesta máquina", "scripts/supabase-local.sh up"),
]
PISO = 1  # parcela dos minutos de VAI que tem de poder ir

def main(t):
    home, state = t / "home", t / "home/.cache/vps-heavy"
    repo, fora, longe = home / "repo", home / "tarefa", t / "longe"
    for d in (state / "config", state / "jobs", repo / "web/scripts", repo / "agent/tests", repo / "scripts", repo / "src", repo / "e2e", fora / "rodadas", longe): d.mkdir(parents=True)
    fill = lambda x: x.replace("{repo}", str(repo)).replace("{fora}", str(fora)).replace("{longe}", str(longe))
    for name, body in {**{f: "#!/usr/bin/env bash\necho ok\n" for f in ("check.sh", "scripts/testa-site.sh", "scripts/supabase-local.sh", "web/scripts/deploy-producao.sh")}, "check.mjs": "", "package.json": '{"scripts":{"test":"vitest run"}}',
                       "package-lock.json": "{}", "agent/tests/test_regra.py": "", "agent/requirements.lock": "pytest==8.0.0\n", ".gitignore": ".venv\n.env\nnode_modules\ntest-results\n"}.items(): (repo / name).write_text(body)
    for cmd in (["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-qm", "base"], ["remote", "add", "origin", "https://example.invalid/time/app.git"]): subprocess.run([*GIT, "-C", str(repo), *cmd], check=True)
    (repo / "agent/.env").write_text("X=1\n"); (repo / "agent/.venv/bin").mkdir(parents=True)
    (repo / "agent/.venv/pyvenv.cfg").write_text("version_info = 3.12.3\n"); (repo / "agent/.venv/bin/pytest").write_text("#!/bin/sh\n"); (repo / "agent/.venv/bin/python").symlink_to(sys.executable)
    for name, body in FORA.items(): (fora / name).parent.mkdir(parents=True, exist_ok=True); (fora / name).write_text(fill(body))
    (fora / "rodadas/velha.bin").write_bytes(b"\0" * (21 << 20))  # a pasta cresce a cada rodada; só gravar nela não a leva
    env = {"HOME": str(home), "PATH": "/usr/local/bin:/usr/bin:/bin", "SHELL": "/bin/bash", "LANG": "C.UTF-8", "HEAVY_STATE_DIR": str(state), "ORCA_BACKGROUND_LAUNCH": "1", "VPS_HEAVY_NATIVE": "1"}
    (state / "fake-base-env.json").write_text(json.dumps(env)); (state / "config/peers").write_text("mac mac-fake\n")
    (state / "config/native.json").write_text(json.dumps({"macMoveRepos": ["time/app"], "macLocks": []}))
    os.environ.clear(); os.environ.update(env); os.chdir(repo)
    s = runpy.run_path(str(SCRIPT)); import shlex
    def why(c):
        argv = shlex.split(fill(c)); data, reason = s["mac_elig"](s["native_conf"](), argv, {"cwd": str(repo), "argv": argv, "command": " ".join(argv)})
        assert bool(data) != bool(reason), (c, data, reason); return reason
    bad, went, total = 0, 0, sum(m for _, m, _ in VAI)
    for n, m, c in VAI:
        r = why(c); went += 0 if r else m
        if r: print(f"  ficou ({n} jobs, {m} min): {c[:110]}: {r}")
    ok = went >= PISO * total; bad += not ok; print(f"{'PASS' if ok else 'FAIL'} vão {went} dos {total} min que podem ir ({100 * went // total}%)")
    for word, c in FICA:
        r = why(c); ok = r and word in r; bad += not ok; print(f"{'PASS' if ok else 'FAIL'} fica: {c[:90]}: {r}")
    return bad

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="vh-repasse-") as d: sys.exit(1 if main(Path(d).resolve()) else 0)
