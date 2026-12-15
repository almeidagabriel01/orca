#!/bin/bash
# Reserva de núcleos com systemctl e docker SIMULADOS (e2e/sim): sem sudo, sem cgroup real, sem carga. Daemon, wrappers e fila de verdade, estado isolado.
# Uso: bash reserva-sim.sh [caminho do vps-heavy]. Precisa de 4 núcleos permitidos ao shell (taskset de verdade nos sleeps do teste). bash 3.2.
set -u
D=$(cd "$(dirname "$0")" && pwd); SRC=${1:-$D/../vps-heavy}
MYC=$(python3 -c "
import re
t=[l.split(':')[1] for l in open('/proc/self/status') if l.startswith('Cpus_allowed_list')][0].strip().replace(' ','')
o=[]
for x in t.split(','):
    a,_,b=x.partition('-'); o+=range(int(a),int(b or a)+1)
print(','.join(map(str,o[:4])) if len(o)>=4 else '')")
[ -n "$MYC" ] || { echo "SKIP menos de 4 núcleos permitidos"; exit 0; }
T=$(mktemp -d); mkdir -p $T/bin $T/s/config $T/w $T/fake/cg $T/fake/containers $T/fake/units $T/fake/scopes; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy; S=$T/s; C=$S/config; echo 9 > $C/max-jobs
echo "$MYC" | python3 -c "
import sys
o=[int(x) for x in sys.stdin.read().split(',')]
print(','.join(map(str,o)))" > /dev/null
printf '%s\n' "$MYC" > $T/fake/cg/cpuset.cpus.effective; printf 'vhtestA.slice\nvhtestB.slice\n' > $T/fake/known
export HEAVY_STATE_DIR=$S VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0 FAKE=$T/fake VPS_HEAVY_CGFS=$T/fake/cg VPS_HEAVY_CGROUP_ROOT=$T/fake/scopes VPS_HEAVY_SYSTEMCTL=$D/sim/systemctl VPS_HEAVY_DOCKER=$D/sim/docker
echo "{\"brake\":{\"cgroup\":false,\"countOutside\":false,\"diskMinGB\":0},\"tune\":{\"sessionMaxWaiting\":0,\"measureReserveUnits\":\"vhtestA.slice vhtestB.slice\",\"measureReserveCores\":\"$MYC\",\"measureReserveMinCpus\":2,\"measureReserveIdleS\":3,\"measureReserveWaitS\":8,\"measureReserveRetryS\":6,\"measureReserveFreshS\":6,\"measureGraceS\":600,\"measureHoldMaxS\":120}}" > $C/native.json
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":99999,"swapIO":0,"swapPct":0}' > $S/fake-brake.json; echo 60000 > $S/fake-mem; echo 0.5 > $S/fake-cpu
cleanup() { for p in $(pgrep -f "$T/bin/vps-heavy"); do kill -9 $p 2>/dev/null; done; for p in $(pgrep -f "^sleep 4[0-9]$|^sleep 6[0-9]$|^sleep 7[0-9]$"); do [ "$(readlink /proc/$p/cwd)" = "$T/w" ] && kill -9 $p 2>/dev/null; done; rm -rf $T; }
trap cleanup EXIT
F=0; ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; sleep 0.3; done; return 1; }
run() { (cd $T/w && $V --no-dedupe "$@" >/dev/null 2>&1 &); }
js() { python3 -c "import json,sys;d=json.load(open('$S/reserve.json'));print(d.get('$1',''))" 2>/dev/null; }
unitv() { cat $T/fake/units/$1 2>/dev/null; }
J() { python3 - "$@" <<'PY'
import json,os,sys,glob
what,pat,S=sys.argv[1:4]
for f in glob.glob(S+"/jobs/*.json"):
    try: d=json.load(open(f)); os.kill(int(d["pid"]),0)
    except Exception: continue
    if pat in d["command"]: print({"st":d["status"],"pid":d["pid"]}[what]); sys.exit()
print("none")
PY
}
st() { J st "$1" $S; }
mysleep() { for p in $(pgrep -f "^sleep $1\$"); do [ "$(readlink /proc/$p/cwd)" = "$T/w" ] && { echo $p; return; }; done; }
allowed() { grep Cpus_allowed_list /proc/$1/status | cut -f2; }
printf '# lighthouse\nsleep 60\n' > $T/w/meas.sh; printf '# lighthouse\nsleep 61\n' > $T/w/meas2.sh
active() { [ "$(js state)" = active ] && [ "$(js proven)" = True ]; }

# 1. caso normal: medição + 4 jobs; sem deadlock no tick
run bash meas.sh
ok "daemon sobe, reserva e prova a medição" 'until_ "active" 100'
O=$(js others); R=$(js reserved)
for i in 1 2 3 4; do run sleep 4$i; done
ok "os 4 jobs entram com a medição rodando (sem deadlock)" 'until_ "[ \"\$(st \"sleep 41\")\$(st \"sleep 42\")\$(st \"sleep 43\")\$(st \"sleep 44\")\" = runningrunningrunningrunning ]" 100'
ok "units confinadas ao resto" '[ "$(unitv vhtestA.slice)" = "$O" ] && [ "$(unitv vhtestB.slice)" = "$O" ]'
MP=$(mysleep 60)
ok "a medição só nos reservados (taskset de verdade)" '[ -n "$MP" ] && until_ "[ \"\$(allowed $MP)\" = \"$R\" ]" 40 || { echo "  permitido: $(allowed $MP) esperado $R"; false; }'
ok "ls e ls --json com reserva ativa" '$V ls | grep -q "núcleos reservados" && $V ls --json | python3 -c "import json,sys;r=json.load(sys.stdin)[\"reserve\"];sys.exit(0 if r[\"state\"]==\"active\" else 1)"'
run bash meas2.sh; sleep 3
ok "segunda medição espera: uma por vez" '[ "$(st meas2.sh)" = waiting ]'
$V stop $(J pid meas2.sh $S) >/dev/null 2>&1; $V cancel $(J pid meas2.sh $S) >/dev/null 2>&1
$V stop $(J pid meas.sh $S) >/dev/null 2>&1
ok "medição acabou: units voltam e o daemon sai" 'until_ "[ -z \"\$(unitv vhtestA.slice)\" ] && [ -z \"\$(unitv vhtestB.slice)\" ] && [ \"\$(js state)\" = off ]" 100'
ok "cpuset efetivo conferido de volta ao total" '[ "$(cat $T/fake/cg/vhtestA.slice/cpuset.cpus.effective)" = "$MYC" ]'
for p in 1 2 3 4; do $V stop $(J pid "sleep 4$p" $S) >/dev/null 2>&1; done

# 2. daemon parado e depois SIGKILL: heartbeat velho vira exclusivo; ExecStopPost (reserve-undo) devolve; o daemon volta sozinho
run bash meas.sh; until_ 'active' 100; DP=$(js pid); kill -STOP $DP  # daemon congelado: heartbeat para de andar
sleep 8; run sleep 71
ok "daemon morto: sem heartbeat a fila volta ao exclusivo" 'sleep 3; [ "$(st "sleep 71")" = waiting ]'
kill -9 $DP; $V reserve-undo
ok "reserve-undo (ExecStopPost) devolve os núcleos" '[ -z "$(unitv vhtestA.slice)" ] && [ -z "$(unitv vhtestB.slice)" ]'
ok "o daemon volta e o job que esperava entra" 'until_ "active && [ \"\$(st \"sleep 71\")\" = running ]" 150'

# 3. SIGKILL do dono da medição: sem medição por measureReserveIdleS o daemon devolve
MW=$(J pid meas.sh $S); [ "$MW" != none ] && kill -9 $MW; sleep 0.5; $V stop $(J pid "sleep 71" $S) >/dev/null 2>&1
ok "dono morto: units devolvidas e estado off" 'until_ "[ -z \"\$(unitv vhtestA.slice)\" ] && [ \"\$(js state)\" = off ]" 100'

# 4. versão antiga: o job dela segue; a medição antiga (alone sem aloneBy) é exclusiva para os novos
git -C "$D" show f73f3853599:config/scripts/vps-heavy/vps-heavy > $T/old-vps-heavy 2>/dev/null; chmod +x $T/old-vps-heavy
(cd $T/w && $T/old-vps-heavy --no-dedupe bash meas2.sh >/dev/null 2>&1 &); until_ '[ "$(st meas2.sh)" = running ]' 60
run sleep 72; sleep 5
ok "medição da versão antiga segura a fila (exclusiva)" '[ "$(st "sleep 72")" = waiting ] && $V ls >/dev/null && $V ls --json >/dev/null'
exit $F
