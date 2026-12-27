#!/bin/bash
# Fila dentro de fila: o job interno herda o escopo (cgroup) do job de fora; pausar o interno não pode congelar o de fora. Estado em pasta temporária.
# Uso: bash fila-dentro.sh [caminho do vps-heavy]   (sem escopo vpsheavy.slice no processo, só confere o SIGSTOP)
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/bin $T/s/config $T/w; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0; C=$T/s/config; S=$T/s; echo 4 > $C/max-jobs
echo '{"brake":{"cgroup":false,"countOutside":false,"diskMinGB":0},"tune":{"sessionMaxWaiting":0}}' > $C/native.json
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $S/fake-brake.json
echo 30000 > $S/fake-mem; echo 0.5 > $S/fake-cpu
OUT=$(grep -m1 vpsheavy.slice /proc/self/cgroup | cut -d: -f3); OUT=${OUT:+/sys/fs/cgroup$OUT/cgroup.freeze}
trap '[ -n "$OUT" ] && echo 0 > $OUT 2>/dev/null; pkill -f "$T/" 2>/dev/null; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
F=0; ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; sleep 0.3; done; return 1; }
pid() { $V ls --json | python3 -c 'import json,sys
j=[x for x in json.load(sys.stdin)["jobs"] if x["command"].endswith(sys.argv[1])]
print(j[0]["pid"] if j else "")' "$1"; }
(cd $T/w && $V --no-dedupe sleep 77 >/dev/null 2>&1 &)
until_ '[ -n "$(pid "sleep 77")" ]' 30; P=$(pid "sleep 77"); sleep 7   # uma amostra já gravou o escopo do job
$V pause $P >/dev/null 2>&1
KID=$(pgrep -f "^sleep 77$" | head -1)
ok "o job interno parou (SIGSTOP na árvore)" 'until_ "[ \"\$(ps -o stat= -p $KID | cut -c1)\" = T ]" 20'
ok "o escopo de fora continua descongelado" '[ -z "$OUT" ] || [ "$(cat $OUT)" = 0 ]'
$V resume $P >/dev/null 2>&1
ok "retomou" 'until_ "[ \"\$(ps -o stat= -p $KID | cut -c1)\" != T ]" 20'
$V stop $P >/dev/null 2>&1
exit $F
