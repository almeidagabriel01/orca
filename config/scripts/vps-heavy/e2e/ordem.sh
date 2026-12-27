#!/bin/bash
# Posição manual e prioridade por projeto na fila do script. Sem Orca: estado em pasta temporária, nunca a fila real.
# Uso: bash ordem.sh [caminho do vps-heavy]
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/bin $T/s/config $T/w/alvo $T/w/outro; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0; C=$T/s/config; echo 1 > $C/max-jobs
echo '{"tune":{"sessionMaxWaiting":0}}' > $C/native.json  # teto por sessão tem teste próprio; aqui todos vêm da mesma sessão
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json
trap 'pkill -f "$T/" 2>/dev/null; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
nap() { read -t $1 <> <(:); }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; nap 0.2; done; return 1; }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fi; }
nord() { wc -l < $T/s/order 2>/dev/null || echo 0; }
job() { local n=$(nord); (cd $T/w/$1 && $V --no-dedupe "${@:2}" >/dev/null 2>&1 &); until_ '[ $(nord) -gt $n ]' 75; }  # job <pasta> cmd...
order() { for p in $(cat $T/s/order 2>/dev/null); do python3 -c "import json;print(json.load(open('$T/s/jobs/$p.json'))['command'].split()[-1])"; done | tr '\n' ' '; }
pidof_() { pgrep -f "$V.*$1" | head -1; }
(cd $T/w/outro && $V --no-dedupe sleep 900 >/dev/null 2>&1 &); nap 2
for n in 11 12 13 14; do job outro sleep $n; done
ok "ordem de chegada" '[ "$(order)" = "11 12 13 14 " ]'
$V move $(pidof_ "sleep 14") to 1; ok "move to 1 vai ao topo" '[ "$(order)" = "14 11 12 13 " ]'
$V move $(pidof_ "sleep 12") to 3; ok "move to 3 vai à posição 3" '[ "$(order)" = "14 11 12 13 " ]'
$V move $(pidof_ "sleep 13") to 2; ok "move to 2" '[ "$(order)" = "14 13 11 12 " ]'
job outro sleep 15; job outro sleep 16
ok "jobs novos não passam na posição do dono" '[ "$(order)" = "14 13 11 12 15 16 " ]'
$V move $(pidof_ "sleep 16") to 99; ok "to maior que a fila vai ao fim" '[ "$(order)" = "14 13 11 12 15 16 " ]'
$V priority set alvo; job alvo sleep 21
ok "job novo do projeto prioritário vai ao topo" '[ "$(order | cut -d" " -f1)" = 21 ]'
job outro sleep 17; nap 1; job alvo sleep 22; nap 1
ok "segundo do projeto fica atrás do primeiro, à frente dos comuns" '[ "$(order | cut -d" " -f1-2)" = "21 22" ]'
$V priority clear alvo; $V priority set outro >/dev/null
ok "set põe os que já esperam no topo" '[ "$(order | cut -d" " -f1)" != 21 ] && [ "$(order | cut -d" " -f1-3)" != "21 22 14" ]'
$V priority clear; $V priority set alvo --pause-others; nap 1
R=$(pidof_ "sleep 900"); ok "pausa o job de outro projeto" 'until_ "$V ls --json | grep -q pausedAt" 60'
$V ls --json | python3 -c 'import json,sys;print([j["pid"] for j in json.load(sys.stdin)["jobs"] if j.get("pausedAt")])' 
ok "ls --json lista priorityProjects" '$V ls --json | grep -q "\"pauseOthers\": true"'
$V priority clear alvo; ok "clear retoma" 'until_ "! $V ls --json | grep -q pausedAt" 60'
$V priority set alvo --pause-others; nap 1; $V cancel $(pidof_ "sleep 21") >/dev/null; $V cancel $(pidof_ "sleep 22") >/dev/null
ok "sem job do projeto, retoma sozinho" 'until_ "! $V ls --json | grep -q pausedAt" 80'
