#!/bin/bash
# Roda as suítes do vps-heavy em série e dá um resumo. Uso: bash config/scripts/vps-heavy/e2e/serie.sh [suíte ...]
# Sem lista: a do CI mais freio, medição, faxina, simulação e o teste de parâmetros. Fora: o que pede o app do Orca compilado (run.sh) ou o Mac de verdade (mac.sh, mac-tmp.sh).
# Teste de parâmetros: usa o node_modules do repo ou o de NODE_MODULES=<pasta>. Saída de cada suíte em LOGS (padrão ~/.cache/vps-heavy-serie/<hora>).
set -u
D=$(cd "$(dirname "$0")" && pwd); R=$(cd "$D/../../../.." && pwd); LOGS=${LOGS:-$HOME/.cache/vps-heavy-serie/$(date +%m%d-%H%M%S)}; mkdir -p "$LOGS"
ci=$(sed -n '/suites=(/,/^ *)/p' "$R/.github/workflows/fork-ci.yml" | grep -oE '[a-z-]+\.(py|sh)')
[ $# -gt 0 ] || set -- $ci mac-portao.py freio.sh medicao.sh medicao-espera.sh faxina-conteiner.sh sim-cpu.py replay.py params
link=; trap '[ -z "$link" ] || rm -f "$link"' EXIT; trap 'exit 143' TERM INT
[ -e "$R/node_modules" ] || [ ! -d "${NODE_MODULES:-}" ] || { link=$R/node_modules; ln -s "$NODE_MODULES" "$link"; }
run() {
  case $1 in
    params) [ -e "$R/node_modules" ] || { echo "FAIL sem node_modules: passe NODE_MODULES=<pasta>"; return 1; }
      cd "$R" && ORCA_BACKGROUND_LAUNCH=1 timeout 600 node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/main/job-scheduler/vps-heavy-params.test.ts --maxWorkers=2 ;;
    sim-cpu.py) timeout 600 python3 "$D/$1" "$HIST" "$D/../vps-heavy" --seeds 1 --hours 12 ;;
    replay.py) timeout 600 python3 "$D/$1" "$HIST" ;;
    *.py) timeout 600 python3 "$D/$1" ;;
    *) timeout 600 bash "$D/$1" ;;
  esac
}
HIST=${HIST:-$HOME/.cache/vps-heavy/history.jsonl}; bad=0; sum=
for s in "$@"; do
  t=$(date +%s); echo "== $s"; ( run "$s" ) > "$LOGS/$s.log" 2>&1; rc=$?
  n=$(grep -c '^FAIL' "$LOGS/$s.log"); [ $rc = 0 ] && [ "$n" = 0 ] && r=ok || { r=FALHOU; bad=$((bad + 1)); }
  line="$r $s rc=$rc $(($(date +%s) - t))s"; echo "$line"; sum+="$line"$'\n'
  [ $r = ok ] || { grep '^FAIL' "$LOGS/$s.log" || tail -5 "$LOGS/$s.log"; } | cut -c1-300
done
printf '\nRESUMO (%s de %s falharam; saídas em %s)\n%s' "$bad" "$#" "$LOGS" "$sum"
exit $((bad > 0))
