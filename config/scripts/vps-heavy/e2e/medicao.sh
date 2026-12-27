#!/bin/bash
# Exclusividade por evidência, aprendizado por família e detector de ociosidade. Estado em pasta temporária, nunca a fila real.
# Uso: bash medicao.sh [caminho do vps-heavy]   (bash 3.2: só sleep inteiro ou decimal, sem read -t fracionário)
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/bin $T/s/config $T/w; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0; C=$T/s/config; S=$T/s; echo 4 > $C/max-jobs
echo '{"brake":{"cgroup":false,"countOutside":false,"diskMinGB":0},"tune":{"strictAlone":true,"sessionMaxWaiting":0,"measureGraceS":3,"measureProveIdleS":3,"idleCaseS":4,"idleCaseFreeMB":100,"measureRx":"fakemeasure","strictRx":"lighthouse"}}' > $C/native.json
echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $S/fake-brake.json
echo 30000 > $S/fake-mem; echo 0.5 > $S/fake-cpu
trap 'pkill -f "$T/" 2>/dev/null; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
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

# a evidência fica em arquivos, fora do texto do comando (o texto carrega "lighthouse", não a medição)
cd $T/w; mkdir -p perf
echo 'sleep 45 # lighthouse build' > build.sh
echo 'sleep 22; (exec -a fakemeasure sleep 14); sleep 30 # lighthouse medir' > medir.sh
echo "if [ -e $T/mede ]; then (exec -a fakemeasure sleep 9); else sleep 7; fi # lighthouse familia" > lighthouse-fam.sh
cd - >/dev/null

# 1. caso do incidente: build com "lighthouse" no texto que nunca mede não segura a fila
run bash build.sh; until_ '[ "$(st "build.sh")" = running ]' 30
run sleep 51; run sleep 52; run sleep 53
ok "sem medição, os outros entram depois da tolerância" 'until_ "[ \"\$(st \"sleep 51\")\$(st \"sleep 52\")\$(st \"sleep 53\")\" = runningrunningrunning ]" 60'
ok "o build segue rodando" '[ "$(st "build.sh")" = running ]'
clean

# 2. medição de verdade: quem entrou durante a soltura é congelado, ninguém novo entra, e tudo volta quando ela acaba
run bash medir.sh; until_ '[ "$(st "medir.sh")" = running ]' 30
run sleep 61; ok "entra na soltura" 'until_ "[ \"\$(st \"sleep 61\")\" = running ]" 60'
ok "a medição começou: o que entrou antes é congelado" 'until_ "[ \"\$(paused \"sleep 61\")\" = True ]" 80'
run sleep 62; sleep 4
ok "durante a medição ninguém novo entra" '[ "$(st "sleep 62")" = waiting ]'
ok "acabou a medição: o congelado volta" 'until_ "[ \"\$(paused \"sleep 61\")\" = False ]" 120'
ok "e o que esperava entra sozinho" 'until_ "[ \"\$(st \"sleep 62\")\" = running ]" 80'
clean

# 3. aprendizado por família: terminou sem medir, a próxima entra como comum; se mede, desfaz
rm -f $S/learn.json  # o caso 2 mediu e deixou a família dele gravada
run bash lighthouse-fam.sh; ok "1ª vez roda como medição" 'until_ "$V ls --json | grep -q \"\\\"alone\\\": true\"" 30'
ok "terminou sem evidência: família gravada" 'until_ "grep -qs lighthouse $S/learn.json" 200'
run bash lighthouse-fam.sh; run sleep 71
ok "2ª vez entra como comum e não segura ninguém" 'until_ "[ \"\$(st fam.sh)\$(st \"sleep 71\")\" = runningrunning ]" 60 && ! $V ls --json | grep -q "\"alone\": true"'
touch $T/mede; until_ '[ "$(st "fam.sh")" = none ]' 60; clean
run bash lighthouse-fam.sh; run sleep 72
ok "com evidência depois, desfaz o aprendizado" 'until_ "! grep -qs lighthouse $S/learn.json" 80'
rm -f $T/mede; clean; rm -f $S/learn.json

# 4. --alone explícito nunca é afrouxado
run --alone sleep 40; until_ '[ "$(st "sleep 40")" = running ]' 30
run sleep 81; sleep 9
ok "--alone segura a fila sem evidência nenhuma" '[ "$(st "sleep 81")" = waiting ]'
clean

# 5. detector: espera por grupo com máquina livre vira caso gravado, visível no ls, avisado uma vez
run --group g sleep 60; until_ '[ "$(st "sleep 60")" = running ]' 30
(cd $T/w && $V --no-dedupe --group g sleep 61 >/dev/null 2>$T/espera.err &)
ok "ls --json mostra o caso" 'until_ "$V ls --json | python3 -c \"import json,sys;c=json.load(sys.stdin)[\\\"idleCases\\\"];sys.exit(0 if c and c[0][\\\"code\\\"]==\\\"group\\\" and c[0][\\\"holder\\\"].get(\\\"pid\\\") else 1)\"" 80'
ok "ls em texto mostra o caso" '$V ls | grep -q "^ociosa:"'
sleep 3
ok "o aviso sai uma vez só" '[ "$(grep -c "este job espera" $T/espera.err)" = 1 ]'
ok "caso gravado em arquivo" 'grep -q "\"ev\": \"open\"" $S/idle-cases.jsonl'
clean

# 6. hold de medição: sem provar que está ocioso, segura; depois de medir e parar, solta
echo 'sleep 4; (exec -a fakemeasure sleep 6); sleep 60' > $T/w/watch.sh; bash $T/w/watch.sh & W=$!
(cd $T/w && $V hold --key m1 --label "lighthouse ci x" --cwd $T/w --watch $W >/dev/null 2>&1)
run sleep 91; sleep 3
ok "hold ainda sem ter medido: segura" '[ "$(st "sleep 91")" = waiting ]'
ok "hold mediu e parou: os outros entram" 'until_ "[ \"\$(st \"sleep 91\")\" = running ]" 120'
$V release --key m1 >/dev/null 2>&1; kill $W 2>/dev/null; clean

# 7. padrões de fábrica (sem trocar measureRx nem strictRx): a medição chamada direto segura; --only lighthouse-1 não; lhci e chrome --headless seguram
echo '{"brake":{"cgroup":false,"countOutside":false,"diskMinGB":0},"tune":{"strictAlone":true,"sessionMaxWaiting":0,"measureGraceS":3,"measureProveIdleS":3}}' > $C/native.json
echo 'sleep 40' > $T/w/perf/medir.sh; run sh perf/medir.sh; until_ '[ "$(st "perf/medir.sh")" = running ]' 30
run sleep 91; sleep 9
ok "padrão: perf/medir chamado direto é a medição e segura a fila" '[ "$(st "sleep 91")" = waiting ]'
clean
echo '# lighthouse
(exec -a "node run.mjs --only lighthouse-1,lighthouse-2" sleep 40)' > $T/w/so.sh; run bash so.sh; until_ '[ "$(st "so.sh")" = running ]' 30
run sleep 92
ok "padrão: --only lighthouse-1,lighthouse-2 no filho não é evidência" 'until_ "[ \"\$(st \"sleep 92\")\" = running ]" 60'
clean
printf '# lighthouse\n(exec -a "lhci autorun" sleep 40)\n' > $T/w/ev.sh; run bash ev.sh; until_ '[ "$(st "ev.sh")" = running ]' 30
sleep 6; run sleep 93; sleep 9
ok "padrão: lhci autorun chamado pelo script segura a fila" '[ "$(st "sleep 93")" = waiting ]'
clean
echo '(exec -a "chrome --headless=new" sleep 40)' > $T/w/lighthouse.sh; run bash lighthouse.sh; until_ '[ "$(st "lighthouse.sh")" = running ]' 30
run sleep 94; sleep 9
ok "padrão: no comando que é a medição, o chrome sem janela é evidência" '[ "$(st "sleep 94")" = waiting ]'
clean
exit $F
