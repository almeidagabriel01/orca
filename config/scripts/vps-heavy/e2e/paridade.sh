. $T/lib.sh; cd $W; rm -f count*; on
# 1 feliz: saída, stderr, código, cwd, env, stdin, aspas
out=$(echo in | "${E[@]}" FOO=bar $V sh -c 'read x; echo "$x $FOO $PWD a  b"; echo e >&2; exit 7' 2>err); rc=$?
ok "saida/env/cwd/stdin/rc" '[ "$out" = "in bar $W a  b" ] && [ $rc = 7 ] && [ "$(cat err)" = e ]'
ok "passou pela fila nativa e liberou" 'stat_ | grep -q ":failed"'
# 2 sinal
v sh -c 'kill -9 $$'; ok "morte por sinal = 137" '[ $? = 137 ]'
v nao-existe 2>/dev/null; ok "comando inexistente = 127" '[ $? = 127 ]'
# 3 teto 2: ls, cancel, move, run-now --extra
echo 2 > $C/max-jobs
for n in 1 2 3 4; do v --no-dedupe sh -c "echo x >> count$n; sleep 12; true" j$n > out$n 2>&1 & eval p$n=$!; nap 1; done
nap 2; ok "ls mostra rodando e esperando" 'v ls | grep -q "^waiting"'; v ls | head -8; echo; stat_; echo
w=$(v ls --json | python3 -c 'import json,sys;print(" ".join(str(j["pid"]) for j in json.load(sys.stdin)["jobs"] if j["status"]=="waiting"))'); set -- $w
echo "esperando: $w"
[ -n "$2" ] && { v move $2 top; ok "move top" '[ $? = 0 ]'; }
[ -n "$1" ] && { v cancel $1; wait $1 2>/dev/null; }
nap 1; [ -n "$2" ] && { v run-now $2 --extra; until_ 'v ls | grep -q " extra "' 30; ok "run-now --extra" 'v ls | grep -q " extra "'; }
wait; v ls; stat_; echo; wc -l count*; echo 9 > $C/max-jobs
ok "cada comando no maximo 1 vez" '[ $(cat count* | wc -l) = $(ls count* | wc -l) ]'
# 4 teto do script vale mesmo com a fila nativa concedendo
echo 1 > $C/max-jobs; rm -f count*
v --no-dedupe sh -c 'sleep 6' a & nap 3; v --no-dedupe sh -c 'echo x>count_b' b & nap 3
ok "teto 1 segura o segundo" '[ ! -e count_b ]'; v ls | head -4; wait; ok "e roda depois" '[ -e count_b ]'
echo 9 > $C/max-jobs
# 5 faixa rapida e exclusivo
v --lane fast true; ok "lane fast" '[ $? = 0 ]'; v --exclusive true; ok "exclusive" '[ $? = 0 ]'; v --priority true; ok "priority" '[ $? = 0 ]'
v hold --key k1 --label l --cwd $W; ok "hold" '[ $? = 0 ] && v ls | grep -q running'; v release --key k1; nap 2; ok "release do hold libera a vaga nativa" '! stat_ | grep -q ":running"'
# 6 interruptor
before=$(o queue ls --json | grep -c finishedAtMs); "${E[@]}" VPS_HEAVY_NATIVE=0 $V true; rm $C/native.json; v true
ok "interruptor (env e arquivo)" '[ $(o queue ls --json | grep -c finishedAtMs) = $before ]'; on
# 7 Orca antigo (instalado, sem lease) e Orca ausente
echo '{"orca":"/usr/bin/orca-ide"}' > $C/native.json; printf '#!/bin/sh\necho "Unknown command: queue lease" >&2; exit 1\n' > $T/old; chmod +x $T/old
for bin in $T/old /nao/existe; do echo "{\"orca\":\"$bin\"}" > $C/native.json; rm -f count; v sh -c 'echo x>>count; exit 5' 2>err; rc=$?; ok "fallback $bin" '[ $rc = 5 ] && [ $(wc -l <count) = 1 ]'; done
printf '#!/bin/sh\nsleep 100\n' > $T/hang; chmod +x $T/hang; echo "{\"orca\":\"$T/hang\",\"connectTimeoutS\":3}" > $C/native.json; v true 2>err; ok "Orca travado: fallback" '[ $? = 0 ] && grep -q indisponível err'; on
