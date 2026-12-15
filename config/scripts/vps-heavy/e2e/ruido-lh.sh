#!/bin/bash
# Medição web de verdade (o Lh), sozinha e com vizinhos: A) reserva ligada, sem vizinhos; B) reserva ligada, vizinhos entram na fila e ficam confinados;
# C) contraste, sem reserva, vizinhos soltos nos mesmos núcleos. Slices de teste (vhtestN*), nunca user.slice. Relata benchmarkIndex, TBT e erros.
# Uso: LH_BIN=/caminho/do/binario bash ruido-lh.sh [vps-heavy]   (sem LH_BIN, google-chrome, sudo -n ou cpuset: SKIP)
set -u
L=light; L=${L}house  # a palavra fica fora do texto deste arquivo: a fila real o trataria como medição
RX="$L|perf/medir"
# recusa sozinho: medição real rodando na fila de verdade (ou reserva ativa) precisa dos núcleos; teste de carga nunca roda junto (FORCE_LOAD=1 ignora)
if [ -z "${FORCE_LOAD:-}" ] && command -v vps-heavy >/dev/null; then
  if [ -e "$HOME/.cache/vps-heavy/reserve.json" ] || vps-heavy ls --json 2>/dev/null | python3 -c "import json,re,sys;sys.exit(0 if any(x['status']=='running' and re.search(sys.argv[1],x['command'],re.I) for x in json.load(sys.stdin)['jobs']) else 1)" "$RX"; then echo "RECUSADO: há medição real rodando na fila; teste de carga não roda agora"; exit 3; fi
fi
LH=${LH_BIN:-/tmp/lh-test/node_modules/.bin/$L}; RUNS=${RUNS:-3}
if ! { [ -x "$LH" ] && command -v google-chrome >/dev/null && sudo -n true 2>/dev/null && grep -q cpuset /sys/fs/cgroup/cgroup.controllers; }; then echo "SKIP sem o binario (LH_BIN), google-chrome, sudo -n ou cpuset"; exit 0; fi
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d); mkdir -p $T/bin $T/s/config $T/w $T/site $T/out; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
N=vhtest$$; RES=${N}res.slice; MEAS=${N}meas.slice; FREE=${N}free.slice; S=$T/s; C=$S/config; echo 9 > $C/max-jobs; U=0; PORT=$((20000 + $$ % 20000))
printf '#!/bin/sh\nexec sudo -n systemctl "$@"\n' > $T/bin/sysctl; chmod +x $T/bin/sysctl  # o daemon de teste roda como o usuário: o systemctl vai por sudo, só nas slices vhtest
export HEAVY_STATE_DIR=$S VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0 VPS_HEAVY_SYSTEMCTL=$T/bin/sysctl
echo "{\"brake\":{\"cgroup\":false,\"countOutside\":false,\"diskMinGB\":0},\"tune\":{\"sessionMaxWaiting\":0,\"measureReserveUnits\":\"$RES\",\"measureGraceS\":600,\"measureHoldMaxS\":600}}" > $C/native.json
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":99999,"swapIO":0,"swapPct":0}' > $S/fake-brake.json; echo 60000 > $S/fake-mem; echo 0.5 > $S/fake-cpu
cat > $T/site/index.html <<'H'
<!doctype html><title>t</title><h1>alvo</h1><script>let x=0;for(let i=0;i<2e7;i++)x+=Math.sqrt(i);document.body.append(String(x))</script>
H
python3 -m http.server $PORT --bind 127.0.0.1 -d $T/site >/dev/null 2>&1 & HTTP=$!
cleanup() { kill $HTTP 2>/dev/null; sudo -n systemctl stop "$N-u*" >/dev/null 2>&1; sudo -n systemctl set-property --runtime $RES AllowedCPUs= >/dev/null 2>&1; sudo -n systemctl stop $RES $MEAS $FREE >/dev/null 2>&1; rm -rf $T; }
trap cleanup EXIT
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; sleep 0.5; done; return 1; }
runin() { local slice=$1; shift; U=$((U+1)); sudo -n systemd-run -q --slice=$slice --unit=$N-u$U --uid=$(id -u) --gid=$(id -g) --collect -p KillMode=process --working-directory=$T/w -E HEAVY_STATE_DIR=$S -E VPS_HEAVY_NATIVE=0 -E VPS_HEAVY_UNKNOWN_GAP_S=0 -E VPS_HEAVY_SYSTEMCTL=$T/bin/sysctl -E PATH=$PATH -E HOME=$HOME "$@"; }
cat > $T/w/lh.sh <<EOS
# $L
for i in \$(seq $RUNS); do $LH http://127.0.0.1:$PORT/ --chrome-flags="--headless=new --no-sandbox --disable-gpu" --only-categories=performance --output=json --output-path=$T/out/\$1.\$i.json --quiet >/dev/null 2>&1; done
EOS
printf '# neighbor\ntimeout 240 python3 -c "while 1: pass"\n' > $T/w/burn.sh
jobs_done() { python3 -c "
import json,glob,os
n=0
for f in glob.glob('$S/jobs/*.json'):
    try: d=json.load(open(f)); os.kill(int(d['pid']),0)
    except Exception: continue
    if 'lh.sh' in d['command']: n+=1
print(n)"; }
echo "ambiente antes: load $(cut -d' ' -f1-3 /proc/loadavg), $(nproc --all) núcleos"
# A: sozinha, com reserva
runin $MEAS $V --no-dedupe bash lh.sh A; sleep 3; until_ '[ "$(jobs_done)" = 0 ]' 240
# B: vizinhos já rodando quando a medição começa, depois confinados
for i in 1 2 3 4; do runin $RES $V --no-dedupe bash burn.sh; done; sleep 3
runin $MEAS $V --no-dedupe bash lh.sh B; sleep 3; until_ '[ "$(jobs_done)" = 0 ]' 400
BUSY=$(cat /sys/fs/cgroup/$RES/cpuset.cpus.effective 2>/dev/null); echo "unidade dos vizinhos confinada em: ${BUSY:-?} (medição em $(python3 -c "import json;print(json.load(open('$S/reserve.json'))['reserved'])" 2>/dev/null || echo '-'))"
sudo -n systemctl stop "$N-u*" >/dev/null 2>&1; sleep 2
# C: contraste, sem a fila: vizinhos soltos e a ferramenta sem prender
for i in 1 2 3 4; do runin $FREE python3 -c "while 1: pass"; done; sleep 3
runin $MEAS bash lh.sh C; until_ '[ -s $T/out/C.'$RUNS'.json ]' 240; sleep 2
python3 - $T/out $RUNS <<'PY'
import json,statistics as st,sys,glob
out,runs=sys.argv[1],int(sys.argv[2])
def rd(c):
    r=[]
    for i in range(1,runs+1):
        try: j=json.load(open(f"{out}/{c}.{i}.json"))
        except Exception: r.append({"bi":None,"tbt":None,"err":"sem relatório","bad":99}); continue
        a=j.get("audits",{})
        r.append({"bi":j.get("environment",{}).get("benchmarkIndex"),"tbt":a.get("total-blocking-time",{}).get("numericValue"),
                  "err":(j.get("runtimeError") or {}).get("code"),"bad":sum(1 for x in a.values() if x.get("scoreDisplayMode")=="error")})
    return r
res={c:rd(c) for c in "ABC"}
for c,name in (("A","sozinha, com reserva"),("B","com vizinhos confinados, com reserva"),("C","contraste: vizinhos soltos, sem reserva")):
    r=res[c]; bi=[x["bi"] for x in r if x["bi"]]; tb=[x["tbt"] for x in r if x["tbt"] is not None]
    print(f"{c} {name}: benchmarkIndex {[round(x) for x in bi]} mediana {round(st.median(bi)) if bi else '-'}; TBT {[round(x) for x in tb]} ms; erros de execução {sum(1 for x in r if x['err'])}; auditorias com erro {sum(x['bad'] for x in r)}")
a=[x["bi"] for x in res["A"] if x["bi"]]; b=[x["bi"] for x in res["B"] if x["bi"]]
ok = bool(a and b) and abs(st.median(b)-st.median(a))/st.median(a) < 0.15 and not any(x["err"] or x["bad"] for x in res["B"])
print("PASS B perto de A e sem corrida vazia" if ok else "FAIL B longe de A ou com erro")
sys.exit(0 if ok else 1)
PY
