. $T/lib.sh; cd $W; rm -f count*; on
for n in 1 2 3 4; do v --no-dedupe sh -c "echo x>>count$n; sleep 15" n$n 2>>e3 & nap 1; done; nap 12
ok "teto 9: os 4 rodam juntos como hoje" '[ $(ls count* | wc -l) = 4 ]'; v ls | head -6; wait
rm -f count*; on; echo 1 > $C/max-jobs
# faixa rápida não gasta vaga pesada
v --lane fast --no-dedupe sh -c 'sleep 15' f & f=$!; nap 3; v --no-dedupe sh -c 'echo x>count_h' h & nap 12; ok "teto 1 + rápida rodando: pesado começa" '[ -e count_h ]'; wait
# teto sobe para quem já espera
v --no-dedupe sh -c 'sleep 25' a & nap 2; v --no-dedupe sh -c 'echo x>count_s' s & nap 8; ok "teto 1: espera" '[ ! -e count_s ]'; v slots 3; nap 8; ok "slots 3 libera quem esperava" '[ -e count_s ]'; wait
# stop
echo 9 > $C/max-jobs; v --no-dedupe sh -c 'sleep 60' st & s=$!; nap 6; p=$(v ls --json | python3 -c 'import json,sys;print(json.load(sys.stdin)["jobs"][0]["pid"])'); v stop $p; wait $s; ok "stop = 143" '[ $? = 143 ]'; nap 3; ok "stop libera a vaga nativa" '! stat_ | grep -q ":running"'
# move-host com ssh falso
printf '#!/bin/sh\nfor a; do last=$a; done\necho "remoto"; exit 4\n' > $H/.local/bin/ssh; chmod +x $H/.local/bin/ssh; echo "remoto remoto" > $C/peers
v --no-dedupe sh -c 'sleep 60' mh >mh.out 2>&1 & m=$!; nap 6; p=$(v ls --json | python3 -c 'import json,sys;print(json.load(sys.stdin)["jobs"][0]["pid"])'); v move-host $p remoto /tmp; wait $m; r=$?; ok "move-host (rodando): saída e código do outro host" '[ $r = 4 ] && grep -q remoto mh.out'; nap 3; ok "move-host libera a vaga nativa" '! stat_ | grep -q ":running"'
rm $H/.local/bin/ssh
# antigo de verdade (script original) enche o teto
echo 1 > $C/max-jobs; rm -f count*; "${E[@]}" $T/old-bin/vps-heavy --no-dedupe sh -c 'sleep 15' & nap 2; v --no-dedupe sh -c 'echo x>count_n' n & n=$!; nap 6; ok "script original enche o teto: novo espera" '[ ! -e count_n ]'; wait; ok "novo roda depois" '[ -e count_n ]'
echo 9 > $C/max-jobs
for l in "" "--lane fast"; do a=$(date +%s.%N); v $l --no-dedupe true; echo "latência ${l:-pesado}: $(echo "$(date +%s.%N)-$a"|bc)s"; done

# move e --priority mudam a ordem de início de verdade
echo 1 > $C/max-jobs; rm -f ordem
v --no-dedupe sh -c 'sleep 25' A & nap 3
v --no-dedupe sh -c 'echo B>>ordem' B & nap 3
v --no-dedupe sh -c 'echo C>>ordem' C & nap 5
c=$(v ls --json | python3 -c 'import json,sys;print(next(j["pid"] for j in json.load(sys.stdin)["jobs"] if j["command"].endswith(" C")))'); v move $c top; nap 2
v --priority --no-dedupe sh -c 'echo P>>ordem' P & wait
ok "ordem com move e --priority: P C B" '[ "$(tr -d "\n" < ordem)" = PCB ]'; echo "ordem: $(tr -d '\n' < ordem)"
echo 9 > $C/max-jobs
