#!/bin/bash
# Fila parada com muitos esperando: com memória real livre, os que cabem rodam até o mínimo garantido. Uso: bash fome.sh [vps-heavy]
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/bin $T/w $T/s/config; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=20; cd $T/w; echo 9 > $T/s/config/max-jobs
trap 'pkill -f "$T/" 2>/dev/null; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
nap() { read -t $1 <> <(:); }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1 ($($V ls | head -12 | cut -c1-200))"; fi; }
echo '{"brake":{"enabled":false}}' > $T/s/config/native.json
echo '{"BIG":{"memMB":4500,"cpu":2,"durationS":2400,"samples":4},"MID":{"memMB":1400,"cpu":0.5,"durationS":400,"samples":4}}' > $T/s/fake-est.json
echo 9000 > $T/s/fake-mem; echo 7.9 > $T/s/fake-cpu   # 9 GB livres de verdade, CPU cheia por fora
($V --no-dedupe sh -c 'sleep 6300 # BIG' >/dev/null 2>&1 &); nap 3
for i in 1 2 3 4 5 6 7 8; do ($V --no-dedupe sh -c "sleep 630$i # MID" >/dev/null 2>&1 &); done; nap 15
run() { $V ls | grep -c "^running"; }
ok "longo subindo e CPU cheia por fora: pelo menos 4 rodam" '[ $(run) -ge 4 ]'
ok "nunca mais do que a memória real aguenta (9 GB - 3 de margem = 4 de 1,4 GB)" '[ $(run) -le 5 ]'
ok "quem espera mostra o motivo verdadeiro (memória), não só a ordem" '$V ls | grep "^waiting" | grep -q "memória"'
pkill -f "$T/"; nap 4; export HEAVY_STATE_DIR=$T/s2; mkdir -p $T/s2/config; cp $T/s/config/* $T/s2/config/; cp $T/s/fake-est.json $T/s/fake-cpu $T/s2/; echo 3500 > $T/s2/fake-mem
for i in 1 2 3; do ($V --no-dedupe sh -c "sleep 631$i # MID" >/dev/null 2>$T/e$i &); done; nap 20
ok "sem memória real, o mínimo não força: só o piso de um" '[ $(run) = 1 ]'
