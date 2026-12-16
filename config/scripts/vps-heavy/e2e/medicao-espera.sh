#!/bin/bash
# Medição esperando sem fim (tune.strictWaitS): depois do limite a fila para de admitir pesado novo até ela rodar. Estado em pasta temporária, nunca a fila real.
# Uso: bash medicao-espera.sh [caminho do vps-heavy]   (bash 3.2: só sleep inteiro ou decimal, sem read -t fracionário)
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d); mkdir -p $T/bin $T/s/config $T/w; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0; C=$T/s/config; S=$T/s; echo 4 > $C/max-jobs
echo '{"brake":{"cgroup":false,"countOutside":false,"diskMinGB":0},"tune":{"sessionMaxWaiting":0,"measureGraceS":3,"measureProveIdleS":3,"idleCaseS":4,"idleCaseFreeMB":100,"strictWaitS":4}}' > $C/native.json
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $S/fake-brake.json
echo 30000 > $S/fake-mem; echo 0.5 > $S/fake-cpu
trap 'pkill -f "$T/" 2>/dev/null; rm -rf $T' EXIT
F=0; ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; sleep 0.3; done; return 1; }
J() { python3 - "$@" <<'PY'
import json,os,sys,glob
mode,pat,S=sys.argv[1:4]
for f in glob.glob(S+"/jobs/*.json"):
    try: d=json.load(open(f)); os.kill(int(d["pid"]),0)
    except Exception: continue
    if pat in d["command"]:
        print(d["status"] if mode=="st" else os.path.exists(S+"/paused/%s.json"%d["pid"])); sys.exit()
print("none" if mode=="st" else False)
PY
}
st() { J st "$1" $S; }
paused() { J paused "$1" $S; }
run() { (cd $T/w && $V --no-dedupe "$@" >/dev/null 2>$T/err.$$ &); }
clean() { for f in $S/jobs/*.json; do [ -e "$f" ] || continue; p=$(basename $f .json); $V stop $p >/dev/null 2>&1 || $V cancel $p >/dev/null 2>&1; done; sleep 1; pkill -f "$T/bin/vps-heavy" 2>/dev/null; sleep 1; rm -f $S/jobs/*.json $S/order $S/paused/*.json; }

run sleep 31; until_ '[ "$(st "sleep 31")" = running ]' 30      # pesado rodando: a medição não pode começar
run --alone sleep 5; sleep 1
run sleep 32
ok "antes do limite, job novo entra na frente da medição" 'until_ "[ \"\$(st \"sleep 32\")\" = running ]" 30'
sleep 5
run sleep 33; sleep 3
ok "passado o limite, a fila não admite pesado novo" '[ "$(st "sleep 33")" = waiting ]'
ok "o motivo diz que espera a medição" '$V ls --json | python3 -c "import json,sys;j=[x for x in json.load(sys.stdin)[\"jobs\"] if x[\"command\"].endswith(\"sleep 33\")][0];sys.exit(0 if j[\"wait\"][\"code\"]==\"strict\" and j[\"wait\"].get(\"starve\") else 1)"'
ok "não é caso ocioso (espera de propósito)" '! $V ls --json | grep -q "\"code\": \"strict\", \"holder\".*sleep 33"'
for p in $(python3 -c "import json,glob;print(' '.join(str(json.load(open(f))['pid']) for f in glob.glob('$S/jobs/*.json') if 'sleep 3' in json.load(open(f))['command'] and 'sleep 33' not in json.load(open(f))['command']))"); do $V stop $p >/dev/null 2>&1; done
ok "sem pesado rodando, a medição começa" 'until_ "[ \"\$(st \"sleep 5\")\" = running ]" 60'
ok "e o que esperava entra depois dela" 'until_ "[ \"\$(st \"sleep 33\")\" = running ]" 80'
clean
exit $F
