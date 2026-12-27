#!/bin/bash
# Pausa e retomada manual (dono e externo). Sem Orca: estado em pasta temporária, sem cgroup, só processos do teste.
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/bin $T/w $T/s/config; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0; C=$T/s/config; cd $T/w; echo 6 > $C/max-jobs
echo '{"brake":{"cgroup":false,"sustainS":2,"relieveS":3,"pauseGapS":2,"resumeGapS":2,"maxPauseS":60,"immuneS":600}}' > $C/native.json
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json
mine() { local p; for p in $(pgrep -f "$1"); do grep -qsF "HEAVY_STATE_DIR=$T" /proc/$p/environ && echo $p; done; }  # só processo deste teste
trap 'kill -CONT $(mine "sleep 77[0-9][0-9]$") 2>/dev/null; pkill -f "$T/bin/vps-heavy" 2>/dev/null; kill $(mine "sleep 77[0-9][0-9]$") 2>/dev/null; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
nap() { read -t $1 <> <(:); }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; nap 0.2; done; return 1; }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fi; }
job() { ($V --no-dedupe "$@" >/dev/null 2>&1 &); }
wp() { pgrep -f "$V --no-dedupe sleep $1" | head -1; }
by() { $V ls --json | python3 -c 'import json,sys;print(",".join(str(j.get("pausedBy")) for j in json.load(sys.stdin)["jobs"] if j["pid"]==int("'$1'")))'; }
st() { ps -o stat= -p $(pgrep -P $1 | head -1) | tr -d ' '; }

job sleep 7701; job sleep 7702; until_ '[ -n "$(wp 7701)" ] && [ -n "$(wp 7702)" ] && [ "$($V ls | grep -c "^running")" = 2 ]' 80
A=$(wp 7701); B=$(wp 7702)
# dono
$V pause $B >/dev/null; ok "pause: job fica parado (T)" 'until_ "[[ \$(st $B) == T* ]]" 25'
ok "ls mostra pausado pelo dono" '[ "$(by $B)" = dono ]'
ok "pause de novo é recusado" '! $V pause $B 2>/dev/null'
ok "pause de pid que não é da fila é recusado" '! $V pause 1 2>/dev/null'
# freio ligado e quente: pausa do dono não é retomada, e o outro job (único vivo) não é pausado
echo '{"cpu":95,"mem":15,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json; nap 12
ok "freio quente não retoma o pausado do dono" '[ "$(by $B)" = dono ]'
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json; nap 8
ok "freio calmo também não retoma o pausado do dono" '[ "$(by $B)" = dono ]'
$V resume $B >/dev/null; ok "resume: volta a rodar" 'until_ "[[ \$(st $B) != T* ]]" 25 && [ "$(by $B)" = None ]'
ok "resume de job rodando é recusado" '! $V resume $B 2>/dev/null'
# retomada manual com freio quente: não repausa o mesmo job
echo '{"cpu":95,"mem":15,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json; nap 14
ok "freio quente com job retomado: não repausa" '[ "$(by $B)" = None ]'
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json; $V brake resume >/dev/null; nap 2
# externo
kill -STOP $(pgrep -P $A | head -1); nap 6
ok "ls mostra pausado por fora (externo)" '[ "$(by $A)" = externo ]'
$V resume $A >/dev/null; ok "resume retoma o parado por fora" 'until_ "[[ \$(st $A) != T* ]]" 25 && [ "$(by $A)" = None ]'
