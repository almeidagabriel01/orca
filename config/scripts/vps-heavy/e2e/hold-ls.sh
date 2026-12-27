#!/usr/bin/env bash
# `ls` com um hold do Actions que vigia um processo vivo (watch): mede a árvore vigiada sem quebrar. Fila isolada, sem Orca.
# Uso: bash hold-ls.sh [caminho do vps-heavy]
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d) || exit 1; mkdir -p $T/config $T/home; echo 3 > $T/config/max-jobs
V=${1:-$D/../vps-heavy}; F=0; O=$(mktemp) || exit 1; trap 'pkill -P $$; kill -9 $(grep -lsF "HEAVY_STATE_DIR=$T" /proc/[0-9]*/environ | cut -d/ -f3) 2>/dev/null; sleep 0.2; [ -n "${KEEP:-}" ] || rm -rf $T $O' EXIT
v() { env HOME=$T/home HEAVY_STATE_DIR=$T VPS_HEAVY_NATIVE=0 python3 $V "$@"; }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }
sleep 120 & W=$!
v hold --key k1 --label "actions 1" --cwd /tmp --watch $W >/dev/null 2>&1; ok "hold com watch pegou a vaga" '[ $? = 0 ]'
ok "ls não quebra com o hold" 'v ls --json >/dev/null 2>$O; [ $? = 0 ] && ! grep -q Error $O'
ok "ls --json mede a árvore vigiada" 'v ls --json 2>/dev/null | python3 -c "import json,sys;assert any(j.get(\"hold\") and \"rssMB\" in j for j in json.load(sys.stdin)[\"jobs\"])"'
v release --key k1 >/dev/null 2>&1; kill $W 2>/dev/null
exit $F
