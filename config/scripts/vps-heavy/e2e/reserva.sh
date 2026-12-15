#!/bin/bash
# Reserva de núcleos para a medição, com cgroup e systemd de verdade, mas só em slices de teste (vhtestN-*.slice): nunca user.slice nem runners.
# Uso: bash reserva.sh [caminho do vps-heavy]. Sem sudo -n, systemd-run ou cpuset: SKIP. bash 3.2: sem read -t fracionário.
set -u
if ! { command -v systemd-run >/dev/null && sudo -n true 2>/dev/null && grep -q cpuset /sys/fs/cgroup/cgroup.controllers 2>/dev/null; }; then echo "SKIP sem sudo -n, systemd-run ou cpuset"; exit 0; fi
RX="lighthouse|perf/medir"
# recusa sozinho: medição real rodando na fila de verdade (ou reserva ativa) precisa dos núcleos; teste de carga nunca roda junto (FORCE_LOAD=1 ignora)
if [ -z "${FORCE_LOAD:-}" ] && command -v vps-heavy >/dev/null; then
  if [ -e "$HOME/.cache/vps-heavy/reserve.json" ] || vps-heavy ls --json 2>/dev/null | python3 -c "import json,re,sys;sys.exit(0 if any(x['status']=='running' and re.search(sys.argv[1],x['command'],re.I) for x in json.load(sys.stdin)['jobs']) else 1)" "$RX"; then echo "RECUSADO: há medição real rodando na fila; teste de carga não roda agora"; exit 3; fi
fi
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d); mkdir -p $T/bin $T/s/config $T/w; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
N=vhtest$$; RES=${N}res.slice; MEAS=${N}meas.slice; S=$T/s; C=$S/config; echo 9 > $C/max-jobs; U=0
printf '#!/bin/sh\nexec sudo -n systemctl "$@"\n' > $T/bin/sysctl; chmod +x $T/bin/sysctl  # o daemon de teste roda como o usuário: o systemctl vai por sudo, só nas slices vhtest
export HEAVY_STATE_DIR=$S VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0 VPS_HEAVY_SYSTEMCTL=$T/bin/sysctl
echo "{\"brake\":{\"cgroup\":false,\"countOutside\":false,\"diskMinGB\":0},\"tune\":{\"sessionMaxWaiting\":0,\"measureReserveUnits\":\"$RES\",\"measureGraceS\":600,\"measureHoldMaxS\":40}}" > $C/native.json
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":99999,"swapIO":0,"swapPct":0}' > $S/fake-brake.json; echo 60000 > $S/fake-mem; echo 0.5 > $S/fake-cpu
cleanup() { sudo -n systemctl stop "$N-u*" >/dev/null 2>&1; sudo -n systemctl set-property --runtime $RES AllowedCPUs= >/dev/null 2>&1; sudo -n systemctl stop $RES $MEAS >/dev/null 2>&1; rm -rf $T; }
trap cleanup EXIT
F=0; ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; sleep 0.3; done; return 1; }
runin() { local slice=$1; shift; U=$((U+1)); sudo -n systemd-run -q --slice=$slice --unit=$N-u$U --uid=$(id -u) --gid=$(id -g) --collect -p KillMode=process --working-directory=$T/w -E HEAVY_STATE_DIR=$S -E VPS_HEAVY_NATIVE=0 -E VPS_HEAVY_UNKNOWN_GAP_S=0 -E VPS_HEAVY_SYSTEMCTL=$T/bin/sysctl -E PATH=$PATH -E HOME=$HOME $V --no-dedupe "$@"; }
J() { python3 - "$@" <<'PY'
import json,os,sys,glob
what,pat,S=sys.argv[1:4]
for f in glob.glob(S+"/jobs/*.json"):
    try: d=json.load(open(f)); os.kill(int(d["pid"]),0)
    except Exception: continue
    if pat in d["command"]:
        print({"st":d["status"],"pid":d["pid"],"why":(d.get("meas") or {}).get("noReserve","")}[what]); sys.exit()
print("none")
PY
}
st() { J st "$1" $S; }
prop() { sudo -n systemctl show -p AllowedCPUs --value $RES; }
cpus() { python3 -c "
import sys
o=[]
for x in sys.argv[1].replace(' ',',').split(','):
    a,_,b=x.partition('-')
    if a.strip().isdigit(): o+=range(int(a),int(b or a)+1)
print(' '.join(map(str,sorted(set(o)))))" "$1"; }
allowed() { grep Cpus_allowed_list /proc/$1/status | cut -f2; }
js() { python3 -c "import json;print(json.load(open('$S/reserve.json')).get('$1',''))" 2>/dev/null; }
rsv() { python3 -c "import json;print(json.load(open('$S/reserve.json'))['$1'])" 2>/dev/null; }
printf '# lighthouse\nsleep 33\n' > $T/w/meas.sh; printf '# lighthouse\nsleep 31\n' > $T/w/meas2.sh

# A. medição rodando + 4 jobs que entram, em núcleos separados
runin $MEAS bash meas.sh; ok "medição começa e reserva os núcleos" 'until_ "[ -s $S/reserve.json ] && [ \"\$(st meas.sh)\" = running ]" 60'
for i in 1 2 3 4; do runin $RES sleep 4$i; done
ok "os 4 jobs entram com a medição rodando" 'until_ "[ \"\$(st \"sleep 41\")\$(st \"sleep 42\")\$(st \"sleep 43\")\$(st \"sleep 44\")\" = runningrunningrunningrunning ]" 80'
R=$(cpus "$(rsv reserved)"); O=$(cpus "$(rsv others)")
ok "reserva guarda núcleos físicos inteiros e deixa o resto" '[ -n "$R" ] && [ -n "$O" ] && [ -z "$(comm -12 <(echo $R | tr " " "\n" | sort) <(echo $O | tr " " "\n" | sort))" ]'
ok "cgroup da unidade confinada só no resto" '[ "$(cpus "$(cat /sys/fs/cgroup/$RES/cpuset.cpus.effective)")" = "$O" ]'
JP=$(pgrep -f "^sleep 41$" | head -1); MP=$(pgrep -f "^sleep 33$" | head -1)
ok "o job vizinho só alcança o resto" '[ "$(cpus "$(allowed $JP)")" = "$O" ]'
ok "a medição só alcança os núcleos reservados" 'until_ "[ \"\$(cpus \"\$(allowed \$MP)\")\" = \"\$R\" ]" 40'
ok "ls diz os núcleos reservados" '$V ls | grep -q "núcleos reservados"; $V ls --json | python3 -c "import json,sys;sys.exit(0 if json.load(sys.stdin)[\"reserve\"] else 1)"'
runin $MEAS bash meas2.sh; sleep 4
ok "segunda medição espera: uma por vez" '[ "$(st meas2.sh)" = waiting ] && $V ls | grep -q "atrás da medição"'

# B. fim normal desfaz
ok "fim normal: reserva desfeita" 'until_ "[ "$(js state)" = off ] && [ -z \"\$(prop)\" ]" 200'
until_ '[ "$(st meas2.sh)" = none ]' 200
ok "a medição que esperava entra e termina" '[ "$(js state)" = off ] || until_ "[ "$(js state)" = off ]" 100'

# C. SIGKILL do dono: o daemon desfaz
printf '# lighthouse\nsleep 120\n' > $T/w/meas3.sh; runin $MEAS bash meas3.sh; until_ '[ -s $S/reserve.json ] && [ "$(prop)" != "" ]' 60
W=$(rsv owner); sudo -n kill -9 $W; sudo -n kill -9 $(pgrep -f "^sleep 120$") 2>/dev/null
ok "SIGKILL do dono: o daemon desfaz a reserva" 'until_ "[ "$(js state)" = off ] && [ -z \"\$(prop)\" ]" 120'

# D. medição dentro da unidade confinada: decidido antes da admissão, fica exclusiva e o ls diz o motivo (nada é confinado por ela)
printf '# lighthouse\nsleep 60\n' > $T/w/meas4.sh; runin $RES bash meas4.sh
ok "medição dentro da unidade confinada: exclusiva, sem reserva" 'until_ "[ \"\$(st meas4.sh)\" = running ]" 80 && [ "$(js state)" = off ] || [ "$(js state 2>/dev/null)" != active ]'
ok "ls diz que está exclusiva e por quê" '$V ls | grep -q "medição exclusiva: sem núcleos reservados (o job roda dentro de uma unidade confinada)"'
exit $F
