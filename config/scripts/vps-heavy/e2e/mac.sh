#!/usr/bin/env bash
# E2E com o Mac de verdade: runtime de teste na VPS, `ssh mac` real, repositório descartável nos dois lados.
set -u
D=$(cd "$(dirname "$0")" && pwd); export R=$(cd "$D/../../../.." && pwd) T=$(mktemp -d)
MAC=${MAC:-mac}; MROOT=.cache/orca-offload-e2e
mkdir -p $T/home/.local/bin $T/home/.cache/vps-heavy/config $T/home/.config/orca-dev $T/work
cp $D/../vps-heavy $T/home/.local/bin/
printf '#!/bin/sh\nexec %s %s/out/cli/index.js "$@"\n' "$(command -v node)" "$R" > $T/orca-test; chmod +x $T/orca-test
cp $D/lib.sh $D/serve.sh $T/; . $T/lib.sh
trap 'stopserve TERM >/dev/null 2>&1; ssh $MAC "rm -rf ~/$MROOT"' EXIT
git init -q -b main $T/work/repo; cd $T/work/repo; W=$T/work
printf 'uname -s > host.out; uname -s\nexit ${1:-0}\n' > mactest.sh; echo host.out > .gitignore
git add -A; git -c user.name=e2e -c user.email=e2e@example.invalid commit -qm e2e
git remote add origin https://example.invalid/orca/e2e.git; git update-ref refs/remotes/origin/main HEAD
git bundle create -q $T/e2e.bundle main
ssh $MAC "rm -rf ~/$MROOT && mkdir -p ~/$MROOT && cat > ~/$MROOT/b" < $T/e2e.bundle
ssh $MAC "cd ~/$MROOT && git clone -q -b main b repo && git -C repo remote set-url origin git@example.invalid:orca/e2e.git && rm b"
echo "mac $MAC" > $C/peers; echo 1 > $C/max-jobs
echo "{\"orca\":\"$T/orca-test\",\"pollMs\":300,\"autoMax\":false,\"macRoots\":[\"~/$MROOT\"]}" > $C/native.json
settings() { python3 - "$H/.config/orca-dev" "$1" <<'PY'
import json,sys,glob,os
files=glob.glob(sys.argv[1]+'/**/orca-data.json',recursive=True)
for f in files:
    d=json.load(open(f)); d.setdefault('settings',{})['jobScheduler']={'offloadEnabled':sys.argv[2]=='on','offloadRules':{'allow':['mactest'],'deny':[]}}
    json.dump(d,open(f,'w'))
print(len(files))
PY
}
bash $T/serve.sh; stopserve TERM; settings on; bash $T/serve.sh
busy() { v --no-dedupe sh -c 'sleep 60' ocupa & BUSY=$!; nap 5; }
job() { v --no-dedupe sh ./mactest.sh "$@" > $W/out 2>$W/err; rc=$?; }
busy; rm -f host.out; job 0
ok "VPS cheia: roda no Mac, saída e código" '[ $rc = 0 ] && grep -q Darwin $W/out && [ ! -e host.out ]'; cat $W/err
job 5; ok "código de erro do Mac volta igual, sem repetir na VPS" '[ $rc = 5 ] && grep -q Darwin $W/out && [ ! -e host.out ]'
echo sujo > novo; v --no-dedupe sh ./mactest.sh > $W/out 2>&1 & p=$!; nap 8; ok "árvore suja: espera a VPS" '[ ! -e host.out ]'; wait $BUSY; wait $p; ok "e roda na VPS" 'grep -q Linux $W/out'; rm novo
busy; rm -f host.out; ssh $MAC "mv ~/$MROOT/repo ~/$MROOT/fora && mkdir ~/$MROOT/repo"
v --no-dedupe sh ./mactest.sh > $W/out 2>&1 & p=$!; wait $BUSY; wait $p; ok "sem checkout no Mac: roda na VPS" 'grep -q Linux $W/out'
ssh $MAC "rmdir ~/$MROOT/repo && mv ~/$MROOT/fora ~/$MROOT/repo"
busy; rm -f host.out
printf '#!/bin/sh\ncase "$*" in *--moved-from*) echo caiu >&2; exit 255;; esac\nexec /usr/bin/ssh "$@"\n' > $H/.local/bin/ssh; chmod +x $H/.local/bin/ssh
v --no-dedupe sh ./mactest.sh > $W/out 2>$W/err & p=$!; wait $BUSY; wait $p; rc=$?
ok "Mac caiu: volta à VPS e roda uma vez" '[ $rc = 0 ] && grep -q Linux $W/out && [ $(grep -c Linux $W/out) = 1 ] && grep -q "voltando para a VPS" $W/err'
rm $H/.local/bin/ssh
stopserve TERM; settings off; bash $T/serve.sh; busy; rm -f host.out; v --no-dedupe sh ./mactest.sh > $W/out 2>&1; ok "botão desligado: fica na VPS" 'grep -q Linux $W/out'; wait
