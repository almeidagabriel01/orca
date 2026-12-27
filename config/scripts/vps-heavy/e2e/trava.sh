#!/usr/bin/env bash
# Fila isolada: `ls` responde com o control.lock preso, e `move` vale para cada tipo de job que espera.
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d) || exit 1; mkdir -p $T/config $T/home; trap 'pkill -P $$; kill -9 $(grep -lsF "HEAVY_STATE_DIR=$T" /proc/[0-9]*/environ | cut -d/ -f3) 2>/dev/null; sleep 0.2; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
echo 30000 > $T/fake-mem; echo 1 > $T/fake-cpu; echo 1 > $T/config/max-jobs
v() { env HOME=$T/home HEAVY_STATE_DIR=$T VPS_HEAVY_NATIVE=0 python3 $D/../vps-heavy "$@"; }
nap() { read -t $1 <> <(:); }
order() { v ls --json | python3 -c 'import json,sys;print(" ".join(j["command"].split()[-1] for j in json.load(sys.stdin)["jobs"] if j["status"]=="waiting" and j["ordered"]))'; }
v --exclusive sleep 60 & nap 3
v --no-dedupe sleep 61 & nap 1
v --priority --no-dedupe sleep 62 & nap 1
v hold --key k1 --label "actions 63" --cwd /tmp >/dev/null 2>&1 & nap 1
v --no-dedupe sleep 64 & nap 3
echo "ordem: $(order)"
for name in 61 62 63 64; do
  pid=$(v ls --json | python3 -c 'import json,sys;print(next(j["pid"] for j in json.load(sys.stdin)["jobs"] if j["status"]=="waiting" and j["command"].split()[-1]==sys.argv[1]))' $name)
  v move $pid to 1; first=$(order | cut -d' ' -f1)
  [ "$first" = $name ] && echo "PASS move $name" || echo "FAIL move $name: $(order)"
done
python3 -c 'import fcntl,sys,time;f=open(sys.argv[1],"w");fcntl.flock(f,fcntl.LOCK_EX);time.sleep(40)' $T/control.lock & L=$!; nap 1
s=$(date +%s); n=$(order | wc -w); el=$(($(date +%s) - s))
[ $n = 4 ] && [ $el -lt 30 ] && echo "PASS ls com a trava presa (${el}s)" || echo "FAIL ls com a trava presa: $n jobs, ${el}s"
kill $L
for pid in $(ls $T/jobs | sed 's/.json//'); do v cancel $pid >/dev/null 2>&1 || v stop $pid >/dev/null 2>&1; done
v release --key k1 >/dev/null 2>&1; wait
