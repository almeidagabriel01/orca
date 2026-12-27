#!/bin/bash
# Faxina (reap): trava presa, órfão parado, tail de arquivo apagado, job cujo agente morreu, estado sem dono e lockf sem -k.
# Sem Orca: só o script, estado em pasta temporária. Com HEAVY_STATE_DIR o reap só olha processos com o texto de
# $HEAVY_STATE_DIR/reap-scope (a pasta do teste); sem esse arquivo, nenhum processo de fora da fila.
# Uso: bash faxina.sh [caminho do vps-heavy]   (o arquivo precisa se chamar vps-heavy)
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/bin $T/w $T/s/config; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0 VPS_HEAVY_UNKNOWN_GAP_S=0; C=$T/s/config; cd $T/w; echo 6 > $C/max-jobs
trap 'pkill -f "$T" 2>/dev/null; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
nap() { read -t $1 <> <(:) 2>/dev/null || sleep $1; }  # macOS: sem /dev/fd, cai no sleep
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; nap 0.2; done; return 1; }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }; F=0
conf() { echo "{\"brake\":{\"enabled\":false},\"tune\":{\"reapEnabled\":false,\"reapEveryS\":1,\"reapLockS\":2,\"reapOrphanS\":2,\"reapIdleS\":3,\"reapWaitS\":2,\"reapTailS\":3,\"reapLocks\":[\"$T/sim-lock\",\"$T/k-lock\",\"$T/k2-lock\"]$1}}" > $C/native.json; }
reap() { timeout 30 $V reap >/dev/null 2>&1 && [ -e $T/s/reap.json ]; }  # sem a faxina, `reap` vira um job comum e falha
ran() { [ -e $T/s/reap.json ]; }  # falso positivo só conta se a faxina rodou
live() { [ -n "${1:-}" ] && kill -0 $1 2>/dev/null; }
sweep() { pkill -f "$T" 2>/dev/null; nap 1.5; }  # tudo o que o teste lançou tem a pasta dele nos argumentos
pidf() { pgrep -f "$1" | head -1; }
pidj() { pgrep -f "^python3 $V --no-dedupe sleep $1" | head -1; }  # o wrapper, não o agente de mentira
logged() { grep -q "\"rule\": \"$1\"" $T/s/reap.log 2>/dev/null && grep "\"rule\": \"$1\"" $T/s/reap.log | grep -q "\"act\": \"$2\""; }
# quem adota órfão aqui (init, systemd --user ou um subreaper): o teste o trata como init
( (exec -a $T/adopt sleep 30) & ); nap 0.5; pgrep -f "^$T/adopt" | head -1 | xargs ps -o ppid= -p | tr -d ' ' > $T/s/fake-init
echo $T > $T/s/reap-scope; conf ""

[ "${SO:-}" != 9 ] && {  # SO=9 roda só a seção 9 e SO=1-8 só as outras (a VPS e o Mac estão cheios)
# 1. dono de trava só com shell/sleep, órfão e velho: mata; com trabalho embaixo ou dono vivo: só avisa
( flock $T/sim-lock sh -c 'echo PRESA; while sleep 1; do :; done' $T >/dev/null & )
( flock $T/k2-lock bash -c 'exec -a fake-maestro sleep 999' & )
flock $T/k-lock sh -c 'while sleep 1; do :; done' $T & VIVO=$!
nap 3; PRESA=$(pidf "flock $T/sim-lock"); TESTE=$(pidf "flock $T/k2-lock")
ok "reap roda e grava o estado" 'reap'
ok "trava órfã só com sleep: solta" 'until_ "! live $PRESA" 25 && flock -n $T/sim-lock true'
ok "trava com teste vivo embaixo: fica (falso positivo)" 'live $TESTE && $V reap --dry-run | grep -q "avisa.*trava.*$TESTE.*tem trabalho embaixo"'
ok "trava com o dono vivo: fica (falso positivo)" 'live $VIVO && $V reap --dry-run | grep -q "avisa.*trava.*$VIVO.*dono vivo"'
ok "reap.log registra o quê, por quê, pid e idade" 'logged trava kill && grep "\"act\": \"kill\"" $T/s/reap.log | grep -q "\"pid\": $PRESA.*\"ageS\""'
pkill -f fake-maestro; sweep

# 2. lockf sem -k: quem espera um arquivo de trava que já foi apagado é solto; quem espera o arquivo atual fica
flock $T/k-lock sh -c 'while sleep 1; do :; done' $T & A=$!; nap 0.5; flock $T/k-lock true & W=$!
flock $T/k2-lock sh -c 'while sleep 1; do :; done' $T & B=$!; nap 0.5; flock $T/k2-lock true & W2=$!
nap 6; rm $T/k-lock; touch $T/k-lock; reap
ok "espera num arquivo de trava apagado: solto" 'until_ "! live $W" 25'
ok "dono da trava apagada: só avisa" 'live $A && logged trava-k warn'
ok "espera o arquivo atual: fica (falso positivo)" 'ran && live $W2'
sweep

# 3. teste/build órfão, velho e sem CPU: mata depois de reapIdleS; o que gasta CPU fica
( (exec -a "npx vitest run $T/parado" sleep 999) & )
( (exec -a "npx vitest run $T/ocupado" python3 -c 'while 1: pass') & )
( (exec -a "npx vite $T/dev" sleep 999) & )
nap 3; PARADO=$(pidf "vitest run $T/parado"); OCUPADO=$(pidf "vitest run $T/ocupado"); DEV=$(pidf "npx vite $T/dev"); reap; nap 4; reap
ok "teste órfão sem CPU: morto" 'until_ "! live $PARADO" 25 && logged órfão kill'
ok "teste órfão gastando CPU: fica (falso positivo)" 'ran && live $OCUPADO'
ok "servidor de dev órfão parado: só avisa (falso positivo)" 'live $DEV && grep "\"pid\": $DEV" $T/s/reap.log | grep -q "\"act\": \"warn\""'
sweep

# 4. tail -F de arquivo apagado: mata só o tail; o de arquivo que existe fica
echo x > $T/some.log; echo y > $T/fica.log
( tail -F $T/some.log >/dev/null 2>&1 & ); ( tail -F $T/fica.log >/dev/null 2>&1 & ); tail -F $T/ainda-nao.log >/dev/null 2>&1 & NOVO=$!
nap 1; SOME=$(pidf "tail -F $T/some.log"); FICA=$(pidf "tail -F $T/fica.log"); rm $T/some.log; reap; nap 4; reap
ok "tail de arquivo apagado: morto" 'until_ "! live $SOME" 25 && logged tail kill'
ok "tail de arquivo que existe: fica (falso positivo)" 'ran && live $FICA'
ok "tail de arquivo ainda não criado, com quem lançou vivo: fica (falso positivo)" 'ran && live $NOVO'
sweep

# 5. job da fila cujo agente morreu: esperando é cancelado; rodando sem CPU é parado; com o agente vivo, nada
printf '#!/bin/bash\n"$@"\n' > $T/bin/agent  # agente de mentira: roda como `claude` (o nome que a fila grava como quem pediu)
$V --no-dedupe sleep 9000 >/dev/null 2>&1 & nap 2; echo 1 > $C/max-jobs
(exec -a claude bash $T/bin/agent $V --no-dedupe sleep 9100 >/dev/null 2>&1) & AG1=$!
(exec -a claude bash $T/bin/agent $V --no-dedupe sleep 9200 >/dev/null 2>&1) & AG2=$!
nap 2; J1=$(pidj 9100); J2=$(pidj 9200)
ok "esperando com agente gravado" '$V ls --json | python3 -c "import json,sys;j=[x for x in json.load(sys.stdin)[\"jobs\"] if x[\"pid\"]==$J1][0];assert j[\"status\"]==\"waiting\" and j[\"asker\"][\"pid\"]==$AG1"'
kill -9 $AG1; nap 3; reap
ok "esperando com o agente morto: cancelado" 'until_ "! live $J1" 25 && logged fila cancel'
ok "esperando com o agente vivo: fica (falso positivo)" 'ran && live $J2'
$V stop $(pidj 9000) >/dev/null; sweep; echo 6 > $C/max-jobs
(exec -a claude bash $T/bin/agent $V --no-dedupe sleep 9300 >/dev/null 2>&1) & AG3=$!
(exec -a claude bash $T/bin/agent $V --no-dedupe sleep 9400 >/dev/null 2>&1) & AG4=$!
until_ '$V ls | grep -q "running.*sleep 9400"' 50; nap 6; J3=$(pidj 9300); J4=$(pidj 9400)
kill -9 $AG3; reap; nap 4; reap
ok "rodando sem CPU com o agente morto: parado" 'until_ "! live $J3" 40 && logged fila stop'
ok "rodando sem CPU com o agente vivo: só avisa (falso positivo)" 'live $J4 && logged fila warn'
$V stop $J4 >/dev/null; sweep

# 6. estado da fila sem dono vivo: apaga; o de dono vivo fica
mkdir -p $T/s/move $T/s/pause-meta; $V --no-dedupe sleep 9500 >/dev/null 2>&1 & nap 2; J5=$(pidj 9500)
for f in move/999999 pause-meta/999999.json move/$J5; do echo '{}' > $T/s/$f; touch -d '-1 hour' $T/s/$f; done; reap
ok "estado de pid morto: apagado" '[ ! -e $T/s/move/999999 ] && [ ! -e $T/s/pause-meta/999999.json ] && logged estado rm'
ok "estado de job vivo: fica (falso positivo)" 'ran && [ -e $T/s/move/$J5 ]'
rm -f $T/s/move/$J5; $V stop $J5 >/dev/null; sweep

# 7. só avisar: nada morre, o log diz por quê
conf ',"reapWarnOnly":true'; ( flock $T/sim-lock sh -c 'while sleep 1; do :; done' $T & ); nap 3; P=$(pidf "flock $T/sim-lock"); reap
ok "só avisar: não mata" 'live $P && grep -q "só aviso" $T/s/reap.log'
sweep

# 8. roda sozinha pelo laço (ls sem jobs chama o freio), e o ls mostra a última ação
conf ',"reapEnabled":true'; rm -f $T/s/reap.stamp; ( flock $T/sim-lock sh -c 'while sleep 1; do :; done' $T & ); nap 3; P=$(pidf "flock $T/sim-lock")
$V ls >/dev/null; ok "o laço solta a faxina sozinha" 'until_ "! live $P" 50'
ok "ls mostra a última ação da faxina" '$V ls | grep -q "^faxina .*matou $P"'
ok "ls --json traz a faxina" '$V ls --json | python3 -c "import json,sys;assert json.load(sys.stdin)[\"reap\"][\"last\"][\"pid\"]==$P"'
conf ',"reapEnabled":false'; rm -f $T/s/reap.stamp; ( flock $T/sim-lock sh -c 'while sleep 1; do :; done' $T & ); nap 3; P=$(pidf "flock $T/sim-lock")
$V ls >/dev/null; nap 3; ok "desligada: o laço não solta a faxina" 'ran && live $P'; sweep
}
[ "${SO:-}" != 1-8 ] && {
# 9. órfão girando CPU, fora da fila: mata só shell -c sem trabalho embaixo cuja pasta temporária sumiu; o resto só avisa
# (o script antigo só olhava o parado, e a palavra orca da pasta do teste o protegia)
mkdir -p $T/tmp $T/tmp/vivo
conf ',"reapSpinAgeS":2,"reapSpinS":3,"reapSpinCpuPct":1,"reapTempRoots":["'$T'/tmp"]'
SPIN='while [ $SECONDS -lt 60 ]; do i=0; while [ $i -lt 30000 ]; do i=$((i+1)); done; sleep 0.5; done'  # uns 20% de um núcleo, termina sozinho: a VPS e o Mac estão cheios
orf() { ( bash -c "$1" >/dev/null 2>&1 & ); }
# o comando real do incidente (installLockReleaseGate + removeOwnedInstallLockCommand): a pasta e o .orca-fence-owner levam "orca", que o reapProtectRx protege
read -r -d '' GATE <<'EOF_GATE'
if gate_owner=$(cat '@@LOCK@@/.orca-fence-owner' 2>/dev/null) && [ "$gate_owner" != 't-first' ]; then exit 0; fi; if ( : <'@@LOCK@@/.holder-flock' ) 2>/dev/null && exec 7<'@@LOCK@@/.holder-flock' && command -v flock >/dev/null 2>&1; then held_tries=0; until flock -x -n 7 2>/dev/null; do held_tries=$((held_tries + 1)); [ "$held_tries" -ge 10 ] && { echo INSTALL_LOCK_RELEASE_BUSY >&2; exit 1; }; sleep 1; done; fi;  if [ -x '/' ] && [ ! -e '@@LOCK@@' ] && [ ! -L '@@LOCK@@' ]; then :; elif [ ! -r '@@LOCK@@' ] || [ ! -x '@@LOCK@@' ]; then false; elif [ ! -e '@@LOCK@@/.orca-fence-owner' ] && [ ! -L '@@LOCK@@/.orca-fence-owner' ]; then :; elif current_owner=$(cat '@@LOCK@@/.orca-fence-owner' 2>/dev/null); then if [ "$current_owner" = 't-first' ]; then rm -rf '@@LOCK@@'; fi; else false; fi
EOF_GATE
orf "$SPIN # ${GATE//@@LOCK@@/$T/tmp/orca-lock-holder-gone-k/.install-lock}"
for w in orca-serve claude codex GradleDaemon KotlinCompileDaemon /Applications/Orca.app/Contents/MacOS/Orca qemu-system-x86_64 Simulator.app; do orf "$SPIN # $w $T/tmp/gone-$(basename $w)/x"; done
orf "python3 -c 'exec(\"import time;t=time.time()\\nwhile time.time()-t<60:\\n sum(range(3000000));time.sleep(.5)\")'; true # $T/tmp/gone-trabalho/x"
orf "$SPIN # $T/tmp/vivo/x"
orf "$SPIN # $T/x"
orf "while [ \$SECONDS -lt 60 ]; do sleep 1; done # $T/tmp/gone-parado/x"
( python3 -c "import os,sys;os.setsid();os.execvp('bash',['bash','-c',sys.argv[1]])" "$SPIN # $T/tmp/gone-lider/x" >/dev/null 2>&1 & )
$V --no-dedupe bash -c "$SPIN # $T/tmp/gone-fila/x" >/dev/null 2>&1 & nap 2
K=$(pidf "gone-k/.install-lock"); nap 5; reap; nap 15; reap  # o ps do Linux conta CPU em segundos inteiros: janela longa o bastante com a VPS e o Mac cheios
ok "shell órfão girando, pasta temporária sumiu: morto" '[ -n "$K" ] && until_ "! live $K" 25 && logged girando kill && grep "\"rule\": \"girando\"" $T/s/reap.log | grep -q "\"pid\": $K"'
alive() { live $(pidf "$1"); }
logpid() { grep "\"act\": \"$2\"" $T/s/reap.log 2>/dev/null | grep -q "\"pid\": $(pidf "$1")[,}]"; }  # pelo pid: o cmd do log é cortado em 200 letras e a pasta do teste é longa
for w in gone-orca-serve gone-claude gone-codex gone-GradleDaemon gone-KotlinCompileDaemon gone-Orca gone-qemu-system-x86_64 gone-Simulator.app; do
  ok "protegido ou simulador, mesmo com a prova: fica ($w)" 'alive "$w/x" && ! logpid "$w/x" kill'
done
ok "shell com trabalho embaixo: fica e só avisa" 'alive "gone-trabalho/x" && logpid "gone-trabalho/x" warn'
ok "pasta temporária ainda existe: fica e só avisa" 'alive "tmp/vivo/x" && logpid "tmp/vivo/x" warn'
ok "sem pasta temporária citada: fica e só avisa" 'alive "# $T/x\$" && logpid "# $T/x\$" warn'
ok "sem CPU, mesmo com a prova: fica (o (b) cuida do parado)" 'alive "gone-parado/x" && ! logpid "gone-parado/x" kill'
ok "líder de grupo (serviço): fica, nem avisa" 'alive "gone-lider/x" && ! logpid "gone-lider/x" warn && ! logpid "gone-lider/x" kill'
ok "job da fila: fica" 'alive "gone-fila/x" && ! logpid "gone-fila/x" warn && ! logpid "gone-fila/x" kill'
conf ',"reapSpinAgeS":2,"reapSpinS":3,"reapSpinCpuPct":1,"reapSpinKill":false,"reapTempRoots":["'$T'/tmp"]'
orf "$SPIN # $T/tmp/orca-lock-holder-gone-d/.install-lock"; nap 5; reap; nap 15; reap
ok "reapSpinKill desligado: só avisa" 'alive "gone-d/.install-lock" && logpid "gone-d/.install-lock" warn'
sweep
}
exit $F
