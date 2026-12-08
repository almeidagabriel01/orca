#!/usr/bin/env bash
# E2E com o Mac de verdade: runtime de teste na VPS, `ssh mac` real, repositório descartável nos dois lados.
set -u
D=$(cd "$(dirname "$0")" && pwd); export R=$(cd "$D/../../../.." && pwd) T=$(mktemp -d)
MAC=${MAC:-mac}; MROOT=.cache/orca-offload-e2e
mkdir -p $T/home/.local/bin $T/home/.cache/vps-heavy/config $T/home/.config/orca-dev $T/work
cp $D/../vps-heavy $T/home/.local/bin/
printf '#!/bin/sh\nexec %s %s/out/cli/index.js "$@"\n' "$(command -v node)" "$R" > $T/orca-test; chmod +x $T/orca-test
cp $D/lib.sh $D/serve.sh $T/; . $T/lib.sh
trap 'stopserve TERM >/dev/null 2>&1; ssh $MAC "rm -rf ~/$MROOT ~/$MROOT-fora"' EXIT
git init -q -b main $T/work/repo; cd $T/work/repo; W=$T/work
printf 'uname -s > host.out; uname -s\nexit ${1:-0}\n' > test.sh; echo host.out > .gitignore
git add -A; git -c user.name=e2e -c user.email=e2e@example.invalid commit -qm e2e
git remote add origin https://example.invalid/orca/e2e.git; git update-ref refs/remotes/origin/main HEAD
git bundle create -q $T/e2e.bundle main
ssh $MAC "rm -rf ~/$MROOT && mkdir -p ~/$MROOT && cat > ~/$MROOT/b" < $T/e2e.bundle
ssh $MAC "cd ~/$MROOT && mkdir roots && git clone -q -b main b roots/repo && git -C roots/repo remote set-url origin git@example.invalid:orca/e2e.git && rm b"
echo "mac $MAC" > $C/peers; echo 1 > $C/max-jobs
echo "{\"orca\":\"$T/orca-test\",\"pollMs\":300,\"autoMax\":false,\"macMinS\":0,\"macExistsTtlS\":0,\"macLocks\":[\"~/$MROOT/trava\"],\"macRoots\":[\"~/$MROOT/roots\"],\"macMirrorRoot\":\"~/$MROOT/mirrors\"}" > $C/native.json
# o botão da VPS (queue.setOffload), pelo mesmo RPC do app
settings() { "${E[@]}" $(command -v node) -e 'const {RuntimeClient}=require(process.argv[1]); new RuntimeClient().call("queue.setOffload",{enabled:process.argv[2]==="on"}).then(r=>console.log("offload",r.result.enabled,"mac",r.result.macReachable))' $R/out/cli/runtime/client.js $1; }
bash $T/serve.sh; settings on
# ocupa a única vaga até `free`
busy() { rm -f $W/solta $Q/history.jsonl;  # sem histórico: a faixa curta não entra no meio do teste
  v --no-dedupe sh -c "while [ ! -e $W/solta ]; do sleep 1; done" ocupa & BUSY=$!; nap 6; }
free() { touch $W/solta; wait $BUSY; }
show() { echo "--- out"; tail -5 $W/out; echo "--- err"; tail -5 $W/err 2>/dev/null; }
job() { v --no-dedupe sh ./test.sh "$@" > $W/out 2>$W/err; rc=$?; }
busy; rm -f host.out; job 0
ok "VPS cheia: roda no Mac, saída e código" '[ $rc = 0 ] && grep -q Darwin $W/out && [ ! -e host.out ]'
v --no-dedupe sh ./test.sh 5 > $W/out 2>$W/err & p=$!; nap 40; free; wait $p; rc=$?
ok "erro no Mac: a VPS repete e o código volta igual" '[ $rc = 5 ] && grep -q Darwin $W/out && grep -q Linux $W/out'; show; rm -f host.out
busy; echo sujo-sem-commit > novo; job 0; ok "árvore suja: vai ao Mac sozinho" '[ $rc = 0 ] && grep -q Darwin $W/out' || show; free; rm -f novo
printf 'uname -s\n[ "$(uname -s)" = Linux ]\n' > test-so-linux.sh
busy; v --no-dedupe sh ./test-so-linux.sh > $W/out 2>$W/err & p=$!; nap 30; free; wait $p; rc=$?
ok "falhou só no Mac: a VPS dá o veredito" '[ $rc = 0 ] && grep -q Darwin $W/out && grep -q Linux $W/out && grep -q "conferindo na VPS" $W/err'; show
busy; ssh $MAC "mv ~/$MROOT/roots/repo ~/$MROOT-fora"
v --no-dedupe sh ./test.sh > $W/out 2>$W/err & p=$!; nap 25; free; wait $p; ok "projeto sem clone no Mac: roda na VPS" 'grep -q Linux $W/out'; show
ssh $MAC "mv ~/$MROOT-fora ~/$MROOT/roots/repo"; rm -f host.out
busy
printf '#!/bin/sh\ncase "$*" in *--moved-from*) echo caiu >&2; exit 255;; esac\nexec /usr/bin/ssh "$@"\n' > $H/.local/bin/ssh; chmod +x $H/.local/bin/ssh
v --no-dedupe sh ./test.sh > $W/out 2>$W/err & p=$!; nap 30; free; wait $p; rc=$?
ok "Mac caiu: volta à VPS e roda uma vez" '[ $rc = 0 ] && [ $(grep -c Linux $W/out) = 1 ] && grep -q "voltando para a VPS" $W/err'; show
rm $H/.local/bin/ssh
settings off; busy; rm -f host.out; v --no-dedupe sh ./test.sh > $W/out 2>$W/err & p=$!; nap 20; ok "botão desligado: espera a VPS" '[ ! -e host.out ]'; free; wait $p; ok "e roda na VPS" 'grep -q Linux $W/out'
