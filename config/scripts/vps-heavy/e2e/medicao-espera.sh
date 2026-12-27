#!/bin/bash
# Janela reservada da medição, com processos reais e o rótulo exato do hold do Actions. Estado em pasta temporária, nunca a fila real.
# Uso: bash medicao-espera.sh [caminho do vps-heavy]   (bash 3.2: só sleep inteiro ou decimal, sem read -t fracionário)
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/bin $T/s/config $T/w; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0; C=$T/s/config; S=$T/s; echo 6 > $C/max-jobs
echo '{"brake":{"cgroup":false,"countOutside":false,"diskMinGB":0},"tune":{"strictAlone":true,"sessionMaxWaiting":0}}' > $C/native.json
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $S/fake-brake.json
echo '{"sleep 40":{"durationS":40,"samples":4},"sleep 5":{"durationS":5,"samples":4},"sleep 90":{"durationS":90,"samples":4}}' > $S/fake-est.json
echo 30000 > $S/fake-mem; echo 0.5 > $S/fake-cpu
trap '$V release --key m >/dev/null 2>&1; pkill -f "$T/" 2>/dev/null; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
F=0; ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; sleep 0.3; done; return 1; }
J() { $V ls --json | python3 -c 'import json,sys
j=[x for x in json.load(sys.stdin)["jobs"] if x["command"].endswith(sys.argv[1])]
print((j[0].get(sys.argv[2]) or "") if j else "none")' "$1" "$2"; }
st() { J "$1" status; }
run() { (cd $T/w && $V --no-dedupe "$@" >/dev/null 2>$T/err.$$ &); }
L="lighthouse ci-local 318ab597e80c"

run sleep 40; until_ '[ "$(st "sleep 40")" = running ]' 30
(cd $T/w && $V hold --key m --label "$L" --cwd $T/w >$T/hold.out 2>&1; echo $? > $T/hold.rc) &
until_ '[ "$(st "$L")" = waiting ]' 30
run sleep 90; run sleep 33
ok "curto conhecido entra antes da medição" 'run sleep 5; until_ "[ \"\$(st \"sleep 5\")\" = running ]" 40'
ok "o hold diz para quando está reservado" 'J "$L" reason | grep -q "^medição reservada para [0-9][0-9]:[0-9][0-9]"'
ok "longo conhecido espera a medição" 'J "sleep 90" reason | grep -q "^espera a medição de "'
ok "sem histórico não entra" '[ "$(st "sleep 33")" = waiting ]'
ok "a medição começa quando o que já rodava termina" 'until_ "[ -s $T/hold.rc ]" 200 && [ "$(cat $T/hold.rc)" = 0 ] && [ "$(st "sleep 40")" = none ]'
sleep 3
ok "nada começa com ela rodando" '[ "$(st "sleep 90")$(st "sleep 33")" = waitingwaiting ]'
$V release --key m >/dev/null 2>&1
ok "acabou a medição: solta na hora" 'until_ "[ \"\$(st \"sleep 90\")\$(st \"sleep 33\")\" = runningrunning ]" 60'
exit $F
