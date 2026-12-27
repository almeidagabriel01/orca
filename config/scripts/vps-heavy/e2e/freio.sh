#!/bin/bash
# Freio de sobrecarga, cgroup, aprendizado e prioridade por projeto. Sem Orca: só o script, estado em pasta temporária.
# Uso: bash freio.sh [caminho do vps-heavy]   (o arquivo precisa se chamar vps-heavy)
set -u
if [[ ${1:-} == --fake ]]; then exec python3 -E -s "$(dirname "$0")/fake.py"; fi
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/bin $T/w $T/s/config; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0; C=$T/s/config; cd $T/w; echo 6 > $C/max-jobs
mine() { local p; for p in $(pgrep -f "$1"); do grep -qsF "HEAVY_STATE_DIR=$T" /proc/$p/environ && echo $p; done; }  # só processo deste teste
trap 'pkill -f "$T/" 2>/dev/null; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
nap() { read -t $1 <> <(:); }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; nap 0.2; done; return 1; }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }; F=0
conf() { echo "{\"brake\":{\"sustainS\":2,\"relieveS\":3,\"pauseGapS\":2,\"resumeGapS\":2,\"maxPauseS\":60,\"immuneS\":1$1}}" > $C/native.json; }
hot() { echo '{"cpu":95,"mem":15,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json; }; calm() { echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json; }
job() { ($V "${@:2}" >/dev/null 2>$T/err.$1 &); }  # job <nome> [flags] cmd...
pidof_() { pgrep -f "$V.*$1" | head -1; }
st() { ps -o stat= -p $1 | tr -d ' '; }
cgof() { python3 -c "import json;print(json.load(open('$T/s/jobs/$1.json')).get('cg',''))" 2>/dev/null; }
frozen() { grep -q 'frozen 1' $(cgof $1)/cgroup.events 2>/dev/null; }
paused() { $V ls --json | python3 -c 'import json,sys;print(",".join(str(j["pid"]) for j in json.load(sys.stdin)["jobs"] if j.get("pausedAt")))'; }
softclean() { calm; $V brake resume >/dev/null; kill $(mine "[s]leep 9[0-9]") 2>/dev/null; nap 1; rm -rf $T/s/{jobs,order,busy,paused,pause-meta,brake.json,brake-state.json}; mkdir -p $T/s/paused $T/s/pause-meta; }
nopause() { calm; $V brake resume >/dev/null; kill $(mine "[s]leep 9[0-9]") 2>/dev/null; nap 1; rm -rf $T/s/{jobs,order,busy,paused,pause-meta,brake.json,combos.json,brake-state.json,history.jsonl,fake-mem}; mkdir -p $T/s/paused $T/s/pause-meta; echo 6 > $C/max-jobs; }

conf ""; calm
# 1. pausa o mais novo, congela no cgroup, mostra no ls, retoma quando alivia
job a --no-dedupe sleep 9000; nap 1; job b --no-dedupe sleep 9100; nap 3; hot
until_ '[ -n "$(paused)" ]' 150; B=$(pidof_ "sleep 9100"); A=$(pidof_ "sleep 9000")
ok "pausa o job mais novo (não o antigo)" '[ "$(paused)" = "$B" ]'
ok "o outro segue rodando" '[ -z "$(echo $(paused) | grep $A)" ]'
ok "congelado no cgroup do job" 'frozen $B'
ok "ls mostra PAUSADO" '$V ls | grep -q "PAUSADO"'
ok "stderr do job avisa a pausa" 'until_ "grep -q PAUSADO $T/err.b" 40'
calm; until_ '[ -z "$(paused)" ]' 150; ok "retoma quando alivia" '[ -z "$(paused)" ] && ! frozen $B'
ok "stderr avisa a retomada" 'until_ "grep -q retomado $T/err.b" 25'
nopause
# 2. nunca pausa exclusivo, prioridade, grupo, teste ou medição; nem o único job
job x --no-dedupe --exclusive sleep 9000; job y --no-dedupe --priority sleep 9100; job z --no-dedupe --group g sleep 9200; nap 4; hot; nap 14
ok "exclusivo, prioritário e de grupo ficam rodando" '[ -z "$(paused)" ]'; nopause; kill $(mine "sleep 9200") 2>/dev/null
job d --no-dedupe sh -c 'sleep 9000 # deploy'; job e --no-dedupe sleep 9100; nap 3; hot; nap 14
D=$(pidof_ "sleep 9000 # deploy"); ok "deploy nunca é pausado" '[ -z "$(paused | grep -x $D)" ]'; nopause
job t --no-dedupe sh -c 'sleep 9000 # vitest'; job u --no-dedupe sleep 9100; nap 3; hot; nap 14
D=$(pidof_ "sleep 9000 # vitest"); ok "teste não é pausado por padrão (risco de timeout)" '[ -z "$(paused | grep -x $D)" ]'; nopause
job s --no-dedupe sleep 9000; nap 3; hot; nap 14; ok "job único nunca é pausado (minRunning)" '[ -z "$(paused)" ]'; nopause
# 3. tempo máximo pausado e sem inanição
conf ',"maxPauseS":6,"immuneS":600'; job a --no-dedupe sleep 9000; nap 1; job b --no-dedupe sleep 9100; nap 3; hot
until_ '[ -n "$(paused)" ]' 150; ok "pausou" '[ -n "$(paused)" ]'
B=$(pidof_ "sleep 9100"); until_ '[ -z "$(paused | grep -x $B)" ]' 150; ok "volta sozinho no tempo máximo, mesmo com a sobrecarga" '[ -z "$(paused | grep -x $B)" ]'; nap 8
ok "imune depois de retomar: não é pausado de novo (sem inanição)" '[ -z "$(paused | grep -x $B)" ]'; nopause; conf ""
# 4. wrapper morto com job congelado: o guarda descongela
job a --no-dedupe sleep 9000; nap 1; job b --no-dedupe sleep 9100; nap 3; hot; until_ '[ -n "$(paused)" ]' 150
B=$(pidof_ "sleep 9100"); CG=$(cgof $B); ok "estava congelado" 'frozen $B'; kill -9 $B; until_ '! grep -q "frozen 1" $CG/cgroup.events' 60; nap 3
ok "wrapper morto: o guarda descongela, nada fica congelado" '! grep -q "frozen 1" $CG/cgroup.events 2>/dev/null && [ -z "$(find $T/s/paused -name "*.json")" ]'; nopause
# 5. stop em job pausado mata de verdade
job a --no-dedupe sleep 9000; nap 1; job b --no-dedupe sleep 9100; nap 3; hot; until_ '[ -n "$(paused)" ]' 150; B=$(pidof_ "sleep 9100")
$V stop $B >/dev/null; until_ '! kill -0 $B 2>/dev/null' 50; ok "stop num job pausado o encerra" '! kill -0 $B 2>/dev/null'; nopause
# 6. freio desligado retoma tudo e não pausa; processo fora da fila nunca é tocado
job a --no-dedupe sleep 9000; nap 1; job b --no-dedupe sleep 9100; ( setsid sleep 9500 & ) ; nap 3; hot; until_ '[ -n "$(paused)" ]' 150
O=$(pgrep -f "^sleep 9500"); ok "processo fora da fila não é pausado" '[ "$(st $O)" != T ] && ! grep -q "frozen 1" /sys/fs/cgroup$(cut -d: -f3 /proc/$O/cgroup)/cgroup.events 2>/dev/null'
conf ',"enabled":false'; until_ '[ -z "$(paused)" ]' 150; ok "desligar o freio retoma tudo" '[ -z "$(paused)" ]'; nap 8; ok "desligado, não pausa mais" '[ -z "$(paused)" ]'; kill $(mine "sleep 9500") 2>/dev/null; nopause; conf ""
# 7. admissão: sob sobrecarga não admite novo; alivia e admite
conf ',"guaranteeJobs":1'; job a --no-dedupe sleep 9000; nap 3; hot; nap 14; job n --no-dedupe sleep 9100; nap 3
ok "sobrecarga sustentada não admite novo job" '$V ls | grep -q "freio: máquina sobrecarregada"'
calm; until_ '$V ls | grep -q "sleep 9100" && ! $V ls | grep -q "^waiting"' 150; ok "alivia e admite" '! $V ls | grep -q "^waiting"'; nopause
# 8. sobrecarga sem travamento não ensina
job a --no-dedupe sleep 9000; job b --no-dedupe sleep 9100; nap 3; hot; nap 14
ok "sem travamento não grava combinação" '[ ! -e $T/s/combos.json ]'; nopause
# 9. prioridade por projeto
$V priority set alvo --for 1h; ok "prioridade por CLI" '$V priority ls | grep -q alvo'
$V priority clear alvo; ok "remove prioridade" '[ -z "$($V priority ls)" ]'
$V priority set alvo --for 1m >/dev/null; python3 - <<PY
import json;p="$C/priorities.json";d=json.load(open(p));d["projects"]["alvo"]["until"]=1;json.dump(d,open(p,"w"))
PY
ok "prioridade vencida deixa de valer" '[ -z "$($V priority ls)" ]'
# 10. a prioridade vale também para quem já espera; o motivo aparece no ls
echo 1 > $C/max-jobs; rm -f $T/s/history.jsonl; conf ',"enabled":false,"shortBypass":false'; mkdir -p $T/w/alvo $T/w/outro
job a --no-dedupe sleep 9000; nap 2; (cd $T/w/outro && $V --no-dedupe sleep 9100 >/dev/null 2>&1 &); nap 1; (cd $T/w/alvo && $V --no-dedupe sleep 9200 >/dev/null 2>&1 &); nap 2
$V priority set alvo >/dev/null; kill $(pidof_ "sleep 9000"); until_ '$V ls | grep -q "running.*sleep 9[12]"' 100
ok "projeto prioritário passa à frente de quem esperava antes" '$V ls | grep "^running" | grep -q "sleep 9200"'
ok "ls mostra o motivo" '$V ls | grep -q "projeto prioritário: alvo"'
# 11. congelar zera a CPU da árvore inteira (inclusive filho em outra sessão) e manda a memória para o swap
nopause; conf ""
job a --no-dedupe sh -c 'setsid sh -c "while :; do :; done" & exec python3 -c "b=bytearray(150<<20)
while True: pass" # CPUHOG'
until_ '[ -n "$(pidof_ CPUHOG)" ] && [ -n "$(cgof $(pidof_ CPUHOG))" ]' 200; P=$(pidof_ CPUHOG); CG=$(cgof $P); nap 3
$V pause $P >/dev/null; nap 6; u1=$(grep usage_usec $CG/cpu.stat | cut -d' ' -f2); nap 4; u2=$(grep usage_usec $CG/cpu.stat | cut -d' ' -f2)
ok "pausado: a CPU do escopo inteiro para (inclui filho em outra sessão)" '[ -n "$P" ] && [ $((u2 - u1)) -lt 20000 ]'
ok "ls mostra o que o congelado ainda ocupa" '$V ls | grep PAUSADO | grep -q "ainda ocupa"'
$V resume $P >/dev/null; nap 4; u3=$(grep usage_usec $CG/cpu.stat | cut -d' ' -f2); ok "retomado, o escopo volta a gastar CPU" '[ $u3 -gt $((u2 + 100000)) ]'
$V stop $P >/dev/null; kill $(mine "while :; do :; don[e]") 2>/dev/null; nopause
# 12. sinais novos: swap em thrashing aciona o freio
job a --no-dedupe sleep 9000; nap 2; echo '{"cpu":0,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":900,"swapPct":60}' > $T/s/fake-brake.json; nap 16
ok "swap em thrashing aciona o freio" '$V ls | grep -q "freio ATIVO.*swap"'; nopause
# 13. job parado por fora (kill -STOP) aparece e não é tratado como ocioso
job a --no-dedupe sleep 9000; nap 8; kill -STOP $(mine "^sleep 9000"); until_ '$V ls | grep -q "PAUSADO (externo)"' 120
ok "parado por fora aparece no ls" '$V ls | grep -q "PAUSADO (externo)"'; kill -CONT $(mine "^sleep 9000"); nopause
# 14. estimativa por projeto: o mesmo comando em outro projeto não herda o pico
mkdir -p $T/w/pa $T/w/pb; K='sleep 77'
for i in 1 2; do echo "{\"t\":1,\"k\":\"$K\",\"proj\":\"pa\",\"memMB\":6000,\"cpu\":1,\"durationS\":100,\"rc\":0,\"pss\":true}" >> $T/s/history.jsonl; echo "{\"t\":1,\"k\":\"$K\",\"proj\":\"pb\",\"memMB\":300,\"cpu\":1,\"durationS\":100,\"rc\":0,\"pss\":true}" >> $T/s/history.jsonl; done
(cd $T/w/pb && $V --no-dedupe sleep 77 >/dev/null 2>&1 &); nap 3
ok "estimativa usa o histórico do próprio projeto" '$V ls --json | python3 -c "import json,sys;j=[x for x in json.load(sys.stdin)[\"jobs\"] if \"sleep 77\" in x[\"command\"]][0];sys.exit(0 if j[\"estimate\"][\"memMB\"]<1000 else 1)"'; kill $(mine "[s]leep 77") 2>/dev/null
# 15. pausa do dono usa cgroup.freeze, não expira com o freio e o resume vale com o freio ligado
nopause; conf ',"maxPauseS":4'; job a --no-dedupe sleep 9000; nap 8; P=$(pidof_ "sleep 9000"); $V pause $P >/dev/null; CG=$(cgof $P)
ok "pausa do dono congela o cgroup" 'grep -q "frozen 1" $CG/cgroup.events'; nap 10
ok "pausa do dono não expira nem é retomada pelo freio" '$V ls | grep -q "PAUSADO (dono)"'
$V resume $P >/dev/null; ok "resume retoma com o freio ligado" 'until_ "grep -q \"frozen 0\" $CG/cgroup.events" 25'
job b --no-dedupe sleep 9100; nap 2; hot; nap 14; ok "depois do resume manual o freio não repausa o mesmo job" '[ -z "$(paused | grep -x $P)" ]'; nopause
ok "pause de pid que não é job falha" '! $V pause 1 2>/dev/null'
# 16. CPU e carga sozinhas não ligam o freio; abaixo de critLoadPerCore (acima, a trava crítica segura a entrada) também não seguram a entrada
nopause; conf ',"cpuSoft":true'; job a --no-dedupe sleep 9000; job b --no-dedupe sleep 9200; nap 3
high() { echo '{"cpu":95,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":'$1',"availMB":9999,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json; }
high 8; nap 12; ok "CPU e carga altas: sem freio, sem pausa e sem aprender" '! $V ls | grep -q "freio ATIVO" && [ -z "$(paused)" ] && [ ! -f $T/s/combos.json ]'
high 2; nap 2; job n --no-dedupe sleep 9100; nap 4
ok "CPU alta admite sem pausa e sem aprender" '! $V ls | grep -q "freio ATIVO" && [ -z "$(paused)" ] && [ ! -f $T/s/combos.json ] && ! $V ls | grep -q "^waiting"'
nopause
# 18. travamento falso: pausa na hora (inclusive teste), grava, não repete sem folga
conf ',"comboMinCount":1,"stallSustainS":2,"stallGapS":3,"relieveS":3'; job a --no-dedupe sleep 9000; nap 1; job b --no-dedupe sleep 9100; nap 1; job c --no-dedupe sh -c 'sleep 9200 # vitest'; nap 4
echo '{"cpu":10,"mem":0,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"swapIO":0,"swapPct":0,"latMs":6000}' > $T/s/fake-brake.json
until_ '[ -n "$(paused)" ]' 100; victim=$(pidof_ "sleep 9200 # vitest")
ok "travamento: pausa na hora o mais novo, mesmo sendo teste" '[ "$(paused)" = "$victim" ]'
ok "grava a combinação como travamento" 'grep -q "\"stall\": true" $T/s/combos.json'
ok "ls mostra o que foi cortado e por quê" '$V ls | grep -q "cortado.*travamento detectado" && $V ls | grep -q "travamento: latência 6000"'
calm; until_ '[ -z "$(paused)" ]' 150; softclean; echo 8000 > $T/s/fake-mem  # sem folga grande (stallSlackMB): a combinação vale
job a --no-dedupe sleep 9000; nap 1; job b --no-dedupe sleep 9100; nap 3; job c --no-dedupe sh -c 'sleep 9200 # vitest'; nap 4
ok "combinação que travou não repete" '$V ls | grep "^waiting" | grep -q "TRAVOU"'
echo 30000 > $T/s/fake-mem; ok "com folga grande o comando roda" 'until_ "! \$V ls | grep -q \"^waiting\"" 100'; rm -f $T/s/fake-mem; nopause; conf ""
# 19. carga de fora liga o freio sem pausar a fila; 2 jobs da fila com a memória travada: pausa um
nopause; conf ""; job a --no-dedupe sleep 9000; nap 1; job b --no-dedupe sleep 9100; nap 3
echo '{"cpu":0,"mem":15,"memFull":0,"io":0,"ioSome":0,"load":0,"availMB":9999,"memTotalMB":64000,"cpuBusy":8,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json; nap 12
ok "carga de fora: freio liga, não pausa e o ls diz" '$V ls | grep -q "freio ATIVO.*carga de fora" && [ -z "$(paused)" ]'
echo '{"cpu":0,"mem":40,"memFull":35,"io":0,"ioSome":0,"load":0,"availMB":500,"swapIO":0,"swapPct":0}' > $T/s/fake-brake.json
until_ '[ -n "$(paused)" ]' 100; ok "2 jobs da fila com a memória travada: pausa um" '[ -n "$(paused)" ]'; nopause
exit $F
