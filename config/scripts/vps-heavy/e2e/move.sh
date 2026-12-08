#!/usr/bin/env bash
# `move top` e `run-now` com a fila do Orca sem responder: precisam avisar, nunca falhar calados. Sem Orca de verdade.
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); mkdir -p $T/config
printf '#!/bin/sh\n[ "$2" = lease ] && { echo "{\\"id\\":\\"x\\",\\"status\\":\\"waiting\\"}"; exec sleep 60; }\n[ "$2" = move ] && exit 1\nexit 0\n' > $T/orca; chmod +x $T/orca
echo "{\"orca\":\"$T/orca\"}" > $T/config/native.json
v() { env HEAVY_STATE_DIR=$T python3 $D/../vps-heavy "$@"; }
env HEAVY_STATE_DIR=$T python3 $D/../vps-heavy --no-dedupe true & p=$!; read -t 4 <> <(:)
for c in "move $p top" "run-now $p"; do
  out=$(v $c 2>&1); rc=$?
  [ $rc = 1 ] && echo "$out" | grep -q "não recebeu" && echo "PASS $c avisa" || echo "FAIL $c: $rc $out"
done
v cancel $p >/dev/null; wait $p; rm -rf $T
