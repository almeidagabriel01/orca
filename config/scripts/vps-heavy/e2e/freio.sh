#!/bin/bash
# Freio de sobrecarga, cgroup, aprendizado e prioridade por projeto. Sem Orca: só o script, estado em pasta temporária.
# Uso: bash freio.sh [caminho do vps-heavy]   (o arquivo precisa se chamar vps-heavy)
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d); mkdir -p $T/bin $T/w $T/s/config; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0; C=$T/s/config; cd $T/w; echo 6 > $C/max-jobs
trap 'pkill -f "$T/" 2>/dev/null; rm -rf $T' EXIT
nap() { read -t $1 <> <(:); }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; nap 0.2; done; return 1; }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fi; }
conf() { echo "{\"brake\":{\"sustainS\":2,\"relieveS\":3,\"pauseGapS\":2,\"resumeGapS\":2,\"maxPauseS\":60,\"immuneS\":1$1}}" > $C/native.json; }
hot() { echo '{"cpu":95}' > $T/s/fake-brake.json; }; calm() { echo '{}' > $T/s/fake-brake.json; }
job() { ($V "${@:2}" >/dev/null 2>$T/err.$1 &); }  # job <nome> [flags] cmd...
pidof_() { pgrep -f "$V.*$1" | head -1; }
st() { ps -o stat= -p $1 | tr -d ' '; }
cgof() { python3 -c "import json;print(json.load(open('$T/s/jobs/$1.json')).get('cg',''))" 2>/dev/null; }
frozen() { grep -q 'frozen 1' $(cgof $1)/cgroup.events 2>/dev/null; }
paused() { $V ls --json | python3 -c 'import json,sys;print(",".join(str(j["pid"]) for j in json.load(sys.stdin)["jobs"] if j.get("pausedAt")))'; }
softclean() { calm; $V brake resume >/dev/null; pkill -f "[s]leep 9[0-9]"; nap 1; rm -rf $T/s/{jobs,order,busy,paused,pause-meta,brake.json,brake-state.json,fake-brake.json}; mkdir -p $T/s/paused $T/s/pause-meta; }
nopause() { calm; $V brake resume >/dev/null; pkill -f "[s]leep 9[0-9]"; nap 1; rm -rf $T/s/{jobs,order,busy,paused,pause-meta,brake.json,combos.json,brake-state.json,fake-brake.json}; mkdir -p $T/s/paused $T/s/pause-meta; }

conf ""; calm
# 1. pausa o mais novo, congela no cgroup, mostra no ls, retoma quando alivia
job a --no-dedupe sleep 90; nap 1; job b --no-dedupe sleep 91; nap 3; hot
until_ '[ -n "$(paused)" ]' 150; B=$(pidof_ "sleep 91"); A=$(pidof_ "sleep 90")
ok "pausa o job mais novo (não o antigo)" '[ "$(paused)" = "$B" ]'
ok "o outro segue rodando" '[ -z "$(echo $(paused) | grep $A)" ]'
ok "congelado no cgroup do job" 'frozen $B'
ok "ls mostra PAUSADO" '$V ls | grep -q "PAUSADO"'
ok "stderr do job avisa a pausa" 'until_ "grep -q PAUSADO $T/err.b" 40'
calm; until_ '[ -z "$(paused)" ]' 150; ok "retoma quando alivia" '[ -z "$(paused)" ] && ! frozen $B'
ok "stderr avisa a retomada" 'until_ "grep -q retomado $T/err.b" 25'
nopause
# 2. nunca pausa exclusivo, prioridade, grupo, teste ou medição; nem o único job
job x --no-dedupe --exclusive sleep 90; job y --no-dedupe --priority sleep 91; job z --no-dedupe --group g sleep 92; nap 4; hot; nap 14
ok "exclusivo, prioritário e de grupo ficam rodando" '[ -z "$(paused)" ]'; nopause; pkill -f "sleep 92"
job d --no-dedupe sh -c 'sleep 90 # deploy'; job e --no-dedupe sleep 91; nap 3; hot; nap 14
D=$(pidof_ "sleep 90 # deploy"); ok "deploy nunca é pausado" '[ -z "$(paused | grep -x $D)" ]'; nopause
job t --no-dedupe sh -c 'sleep 90 # vitest'; job u --no-dedupe sleep 91; nap 3; hot; nap 14
D=$(pidof_ "sleep 90 # vitest"); ok "teste não é pausado por padrão (risco de timeout)" '[ -z "$(paused | grep -x $D)" ]'; nopause
job s --no-dedupe sleep 90; nap 3; hot; nap 14; ok "job único nunca é pausado (minRunning)" '[ -z "$(paused)" ]'; nopause
# 3. tempo máximo pausado e sem inanição
conf ',"maxPauseS":6,"immuneS":600'; job a --no-dedupe sleep 90; nap 1; job b --no-dedupe sleep 91; nap 3; hot
until_ '[ -n "$(paused)" ]' 150; ok "pausou" '[ -n "$(paused)" ]'
B=$(pidof_ "sleep 91"); until_ '[ -z "$(paused | grep -x $B)" ]' 150; ok "volta sozinho no tempo máximo, mesmo com a sobrecarga" '[ -z "$(paused | grep -x $B)" ]'; nap 8
ok "imune depois de retomar: não é pausado de novo (sem inanição)" '[ -z "$(paused | grep -x $B)" ]'; nopause; conf ""
# 4. wrapper morto com job congelado: o guarda descongela
job a --no-dedupe sleep 90; nap 1; job b --no-dedupe sleep 91; nap 3; hot; until_ '[ -n "$(paused)" ]' 150
B=$(pidof_ "sleep 91"); CG=$(cgof $B); ok "estava congelado" 'frozen $B'; kill -9 $B; until_ '! grep -q "frozen 1" $CG/cgroup.events' 60; nap 3
ok "wrapper morto: o guarda descongela, nada fica congelado" '! grep -q "frozen 1" $CG/cgroup.events 2>/dev/null && [ -z "$(find $T/s/paused -name "*.json")" ]'; nopause
# 5. stop em job pausado mata de verdade
job a --no-dedupe sleep 90; nap 1; job b --no-dedupe sleep 91; nap 3; hot; until_ '[ -n "$(paused)" ]' 150; B=$(pidof_ "sleep 91")
$V stop $B >/dev/null; until_ '! kill -0 $B 2>/dev/null' 50; ok "stop num job pausado o encerra" '! kill -0 $B 2>/dev/null'; nopause
# 6. freio desligado retoma tudo e não pausa; processo fora da fila nunca é tocado
job a --no-dedupe sleep 90; nap 1; job b --no-dedupe sleep 91; ( setsid sleep 95 & ) ; nap 3; hot; until_ '[ -n "$(paused)" ]' 150
O=$(pgrep -f "^sleep 95"); ok "processo fora da fila não é pausado" '[ "$(st $O)" != T ] && ! grep -q "frozen 1" /sys/fs/cgroup$(cut -d: -f3 /proc/$O/cgroup)/cgroup.events 2>/dev/null'
conf ',"enabled":false'; until_ '[ -z "$(paused)" ]' 150; ok "desligar o freio retoma tudo" '[ -z "$(paused)" ]'; nap 8; ok "desligado, não pausa mais" '[ -z "$(paused)" ]'; pkill -f "sleep 95"; nopause; conf ""
# 7. admissão: sob sobrecarga não admite novo; alivia e admite
job a --no-dedupe sleep 90; nap 3; hot; nap 14; job n --no-dedupe sleep 91; nap 3
ok "sobrecarga sustentada não admite novo job" '$V ls | grep -q "freio: máquina sobrecarregada"'
calm; until_ '$V ls | grep -q "sleep 91" && ! $V ls | grep -q "^waiting"' 150; ok "alivia e admite" '! $V ls | grep -q "^waiting"'; nopause
# 8. aprendizado: combinação que sobrecarregou espera, decai e tem espera máxima
conf ',"comboMaxWaitS":8'; job a --no-dedupe sleep 90; job b --no-dedupe sleep 91; nap 3; hot; until_ '[ -f $T/s/combos.json ]' 100; calm; softclean
ok "registra a combinação" '[ -f $T/s/combos.json ]'
job a --no-dedupe sleep 90; nap 2; job b --no-dedupe sleep 91; nap 2
ok "mesma combinação não é admitida de novo" '$V ls | grep -q "combinação que já sobrecarregou"'
until_ '! $V ls | grep -q "^waiting"' 100; ok "não bloqueia para sempre (espera máxima)" '! $V ls | grep -q "^waiting"'; nopause
conf ',"comboHalfLifeH":0.00001'; job a --no-dedupe sleep 90; nap 2; job b --no-dedupe sleep 91; nap 3
ok "com o tempo a combinação decai e deixa de bloquear" '! $V ls | grep -q "combinação"'; nopause; conf ""
# 9. prioridade por projeto
$V priority set alvo --for 1h; ok "prioridade por CLI" '$V priority ls | grep -q alvo'
$V priority clear alvo; ok "remove prioridade" '[ -z "$($V priority ls)" ]'
$V priority set alvo --for 1m >/dev/null; python3 - <<PY
import json;p="$C/priorities.json";d=json.load(open(p));d["projects"]["alvo"]["until"]=1;json.dump(d,open(p,"w"))
PY
ok "prioridade vencida deixa de valer" '[ -z "$($V priority ls)" ]'
# 10. a prioridade vale também para quem já espera; o motivo aparece no ls
echo 1 > $C/max-jobs; rm -f $T/s/history.jsonl; conf ',"enabled":false,"shortBypass":false'; mkdir -p $T/w/alvo $T/w/outro
job a --no-dedupe sleep 90; nap 2; (cd $T/w/outro && $V --no-dedupe sleep 91 >/dev/null 2>&1 &); nap 1; (cd $T/w/alvo && $V --no-dedupe sleep 92 >/dev/null 2>&1 &); nap 2
$V priority set alvo >/dev/null; kill $(pidof_ "sleep 90"); until_ '$V ls | grep -q "running.*sleep 9[12]"' 100
ok "projeto prioritário passa à frente de quem esperava antes" '$V ls | grep "^running" | grep -q "sleep 92"'
ok "ls mostra o motivo" '$V ls | grep -q "projeto prioritário: alvo"'
