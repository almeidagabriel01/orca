#!/bin/bash
# Estado velho do freio (fila vazia, ninguém reescreve) não aparece; PID morto não conta como pausado.
# Uso: bash freio-velho.sh [caminho do vps-heavy]
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/s/config; cp "$SRC" $T/vps-heavy; V=$T/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0; trap '[ -n "${KEEP:-}" ] || rm -rf $T' EXIT
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }; F=0
state() { echo "{\"ts\":$(($(date +%s) - $1)),\"enabled\":true,\"over\":true,\"since\":1,\"why\":[\"CPU\"],\"paused\":[{\"pid\":999999999,\"at\":1}]}" > $T/s/config/brake-state.json; }
state 1500
ok "ls ignora estado velho" 'o=$($V ls) && echo "$o" | grep -q "fila vazia" && ! echo "$o" | grep -q "freio ATIVO"'
ok "ls --json ignora estado velho" '$V ls --json | grep -q "\"over\": false"'
state 0
echo '{"ts":'$(date +%s)'}' > "$T/s/brake.json"
ok "ls mostra estado fresco sem o PID morto" '$V ls | grep -q "freio ATIVO.*pausados: 0"'
exit $F
