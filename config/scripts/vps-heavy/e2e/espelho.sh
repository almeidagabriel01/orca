#!/usr/bin/env bash
# Espelho no Mac de verdade (`ssh mac`), sem Orca: repositório descartável nos dois lados.
set -u
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d) || exit 1; MAC=${MAC:-mac}; M=.cache/orca-offload-e2e
mkdir -p $T/state/config; echo "mac $MAC" > $T/state/config/peers
trap 'ssh $MAC "rm -rf ~/$M"; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
g() { git -c user.name=e2e -c user.email=e2e@example.invalid "$@"; }
git init -q -b main $T/repo; cd $T/repo
mkdir sub; echo v1 > a.txt; echo fica > apagar.txt; printf '.env\nignorado\n' > .gitignore; echo ok > sub/s.txt
g add -A; g commit -qm base; git remote add origin https://example.invalid/orca/e2e.git
git bundle create -q $T/b main
ssh $MAC "rm -rf ~/$M && mkdir -p ~/$M/roots && cat > ~/$M/b" < $T/b
ssh $MAC "cd ~/$M && git clone -q -b main b roots/repo && git -C roots/repo remote set-url origin git@example.invalid:orca/e2e.git && rm b && mkdir -p mirrors/velho/x/repo && touch -t 202001010000 mirrors/velho/x"
before=$(ssh $MAC "cd ~/$M/roots/repo && git rev-parse HEAD && git for-each-ref && git status --porcelain && ls -a")
# commit sem push, alterado, novo, apagado, ignorado e segredo não ignorado
echo novo-commit > c.txt; g add c.txt; g commit -qm local
echo v2 > a.txt; echo n > sub/novo.txt; rm apagar.txt; echo segredo > .env; echo x > ignorado; echo segredo > sub/.env.local
cat > $T/t.py <<PY
import importlib.machinery, importlib.util, json, os, sys
l = importlib.machinery.SourceFileLoader("vh", "$D/../vps-heavy"); vh = importlib.util.module_from_spec(importlib.util.spec_from_loader("vh", l)); l.exec_module(vh)
os.makedirs(vh.Q, exist_ok=True)
conf = vh.native_conf(); conf.update(macRoots=["~/$M/roots"], macMirrorRoot="~/$M/mirrors", macLocks=["~/$M/trava"], macExistsTtlS=0, macNoClone=os.environ.get("NOCLONE") != "0")
def job(cmd): return {"command": " ".join(cmd), "cwd": os.getcwd(), "argv": cmd, "est": {"samples": 0}}
def src(*cmd): return vh.mac_source(conf, list(cmd), job(list(cmd)))
mode = sys.argv[1]
if mode == "go":
    s = src("sh", "-c", "echo lint"); assert s, "não elegível"
    m = vh.mac_mirror(conf, s); assert m, "sem espelho"; print(m["target"]["cwd"])
elif mode == "no": print("NONE" if not src(*sys.argv[2:]) else "ELEGIVEL")
elif mode in ("locked", "locked-sim"):  # trava ocupada só barra quem usa simulador (macLockRx)
    if mode == "locked-sim": conf.update(macLockRx="lint")
    s = src("sh", "-c", "echo lint"); m = vh.mac_mirror(conf, s); print("NONE" if not m else "ESPELHOU")
PY
run() { env HEAVY_STATE_DIR=$T/state VPS_HEAVY_NATIVE=1 python3 $T/t.py "$@"; }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fi; }
P=$(run go); echo "espelho: $P"
ok "alterado, novo, commit sem push e deleção chegam" '[ "$(ssh $MAC "cd $P && cat a.txt sub/novo.txt c.txt; ls apagar.txt 2>/dev/null; git rev-parse HEAD")" = "$(printf "v2\nn\nnovo-commit\n$(git rev-parse HEAD)")" ]'
ok "ignorados e segredos não vão" '[ -z "$(ssh $MAC "cd $P && ls -a . sub | grep -E \"^(\\.env|ignorado)\"")" ]'
ok "clone original do Mac intacto" '[ "$(ssh $MAC "cd ~/$M/roots/repo && git rev-parse HEAD && git for-each-ref && git status --porcelain && ls -a")" = "$before" ]'
ok "espelho velho removido" 'ssh $MAC "[ ! -e ~/$M/mirrors/velho/x ]"'
git checkout -q a.txt; rm sub/novo.txt; P=$(run go)
ok "segunda rodada volta ao estado atual" '[ "$(ssh $MAC "cd $P && cat a.txt; ls sub")" = "$(printf "v1\ns.txt")" ]'
# o clone do Mac andou só num ref remoto depois do espelho: o bundle conta com esse commit e o espelho reaproveitado não o tem
echo c2 > d.txt; g add d.txt; g commit -qm c2; git bundle create -q $T/b2 main
ssh $MAC "cat > ~/$M/b2 && git -C ~/$M/roots/repo fetch -q ~/$M/b2 main:refs/remotes/origin/feature && rm ~/$M/b2" < $T/b2
echo c3 > e.txt; g add e.txt; g commit -qm c3; P2=$(run go)
ok "espelho reaproveitado busca do clone o commit que o bundle não leva" '[ "$P2" = "$P" ] && [ "$(ssh $MAC "cd $P && cat d.txt e.txt")" = "$(printf "c2\nc3")" ]'
ssh $MAC "mkdir ~/$M/trava"
ok "trava de simulador ocupada: job de simulador não vai" '[ "$(run locked-sim 2>/dev/null)" = NONE ]'
ok "trava de simulador ocupada: job sem simulador vai, sem tocar no clone do Mac" 'c=$(ssh $MAC "cd ~/$M/roots/repo && git for-each-ref && git status --porcelain"); [ "$(run locked 2>/dev/null)" = ESPELHOU ] && [ "$(ssh $MAC "cd ~/$M/roots/repo && git for-each-ref && git status --porcelain")" = "$c" ]'
ssh $MAC "rmdir ~/$M/trava"
for c in "./deploy.sh test" "supabase-local.sh up" "npm ci" "npx vitest run -u"; do ok "fica na VPS: $c" '[ "$(run no $c)" = NONE ]'; done
for c in "supabase-local.sh run -- vitest" "npm run build"; do ok "vai: $c" '[ "$(run no $c)" = ELEGIVEL ]'; done
echo x > $T/x; ok "arquivo pequeno de /tmp vai junto" '[ "$(run no npx vitest run $T/x)" = ELEGIVEL ]'
git remote set-url origin https://example.invalid/orca/so-na-vps.git; n=$(ssh $MAC "ls ~/$M/mirrors | wc -l")
ok "sem clone no Mac e macNoClone desligado: não vai, nada é copiado" '[ "$(NOCLONE=0 run no sh -c "echo lint")" = NONE ] && [ "$(ssh $MAC "ls ~/$M/mirrors | wc -l")" = "$n" ]'
P3=$(run go)
ok "sem clone no Mac: o espelho sai do origin e do bundle, com a árvore daqui" '[ -n "$P3" ] && [ "$P3" != "$P" ] && [ "$(ssh $MAC "cd $P3 && git rev-parse HEAD && cat a.txt c.txt e.txt && git remote get-url origin && ls -d ~/$M/roots/*")" = "$(git rev-parse HEAD; cat a.txt c.txt e.txt; git remote get-url origin; ssh $MAC "echo ~/$M/roots/repo")" ]'
