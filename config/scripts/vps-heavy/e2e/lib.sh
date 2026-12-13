E=(env -i ORCA_BACKGROUND_LAUNCH=1 VPS_HEAVY_UNKNOWN_GAP_S=0 HOME=$T/home PATH=$T/home/.local/bin:/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 ORCA_USER_DATA_PATH=$T/home/.config/orca-dev HEAVY_STATE_DIR=$T/home/.cache/vps-heavy)
H=$T/home; Q=$H/.cache/vps-heavy; C=$Q/config; V=$H/.local/bin/vps-heavy; W=$T/work
v() { "${E[@]}" $V "$@"; }
o() { "${E[@]}" $T/orca-test "$@"; }
nap() { read -t $1 <> <(:); }
on() { mkdir -p $C; echo "{\"orca\":\"$T/orca-test\",\"pollMs\":300,${TUNE:-\"autoMax\":false}}" > $C/native.json; echo 9 > $C/max-jobs; }
until_() { for i in $(seq ${2:-100}); do eval "$1" && return 0; nap 0.2; done; return 1; }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fi; }
stat_() { o queue ls --json | python3 -c 'import json,sys;print(" ".join(j["command"].split()[-1]+":"+j["status"] for j in json.load(sys.stdin)["result"]["jobs"]))'; }
stopserve() { pkill -$1 -f "electron --no-sandbox $R --serve" ; nap 1; pkill -9 -f "electron --no-sandbox $R" ; pkill -f "xvfb-run -a $R" ; nap 1; }
