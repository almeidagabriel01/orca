#!/usr/bin/env bash
# E2E isolado: runtime de teste (HOME e perfil próprios) + cópia do script. Não toca a fila nem o Orca em uso.
# Antes: pnpm build:cli && node config/scripts/desktop-build/execution/run-electron-vite-build.mjs
set -u
D=$(cd "$(dirname "$0")" && pwd); export R=$(cd "$D/../../../.." && pwd) T=$(mktemp -d)
mkdir -p $T/home/.local/bin $T/home/.cache/vps-heavy $T/work $T/old-bin
cp $D/../vps-heavy $T/home/.local/bin/
# "esquema antigo": o script de antes desta mudança
git -C $R log --format=%H --reverse -- config/scripts/vps-heavy/vps-heavy | head -1 | { read c; git -C $R show $c:config/scripts/vps-heavy/vps-heavy > $T/old-bin/vps-heavy; }
chmod +x $T/old-bin/vps-heavy
printf '#!/bin/sh\nexec %s %s/out/cli/index.js "$@"\n' "$(command -v node)" "$R" > $T/orca-test; chmod +x $T/orca-test
echo 30000 > $T/home/.cache/vps-heavy/fake-mem; echo 1 > $T/home/.cache/vps-heavy/fake-cpu
cp $D/lib.sh $D/serve.sh $D/paridade.sh $D/restart.sh $D/vagas.sh $D/auto.sh $T/
. $T/lib.sh
trap 'stopserve TERM >/dev/null 2>&1' EXIT
bash $T/serve.sh && for s in ${SUITES:-paridade restart vagas auto}; do bash $T/$s.sh; done
