#!/usr/bin/env bash
# `move top` e `run-now` com a fila do Orca sem responder: precisam avisar, nunca falhar calados. Sem Orca de verdade.
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d) || exit 1; mkdir -p $T/config; trap 'pkill -P $$; kill -9 $(grep -lsF "HEAVY_STATE_DIR=$T" /proc/[0-9]*/environ | cut -d/ -f3) 2>/dev/null; sleep 0.2; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
printf '#!/bin/sh\n[ "$2" = lease ] && { echo "{\\"id\\":\\"x\\",\\"status\\":\\"waiting\\"}"; exec sleep 60; }\n[ "$2" = move ] && exit 1\nexit 0\n' > $T/orca; chmod +x $T/orca
echo "{\"orca\":\"$T/orca\"}" > $T/config/native.json
v() { env HEAVY_STATE_DIR=$T python3 $D/../vps-heavy "$@"; }
env HEAVY_STATE_DIR=$T python3 $D/../vps-heavy --no-dedupe true & p=$!; read -t 4 <> <(:)
for c in "move $p top" "run-now $p"; do
  out=$(v $c 2>&1); rc=$?
  [ $rc = 1 ] && echo "$out" | grep -q "não recebeu" && echo "PASS $c avisa" || echo "FAIL $c: $rc $out"
done
# Espelhado com o Orca respondendo: a posição pedida chega à fila do Orca.
sed -i "s|\[ \"\$2\" = move \] && exit 1|[ \"\$2\" = move ] \&\& { echo \"\$*\" >> $T/moves; exit 0; }|" $T/orca
v move $p to 1 >/dev/null 2>&1; rc=$?
[ $rc = 0 ] && grep -q "move --job x --to" $T/moves && echo "PASS move espelhado chega ao Orca" || echo "FAIL espelhado: $rc $(cat $T/moves 2>/dev/null)"
v cancel $p >/dev/null; wait $p; exit 0
