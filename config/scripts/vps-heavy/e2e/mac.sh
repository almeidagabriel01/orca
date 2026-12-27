#!/usr/bin/env bash
# E2E com o Mac de verdade: runtime de teste na VPS, `ssh mac` real, repositório descartável nos dois lados.
set -u
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d) || exit 1; export T R=$(cd "$D/../../../.." && pwd)
# --fake exercita o script e o executor da fila sem runtime, rede ou Mac real.
if [[ ${1:-} == --fake ]]; then
  set -e
  . "$D/lib.sh"
  E+=(ORCA_BACKGROUND_LAUNCH=1)
  trap 'if [[ -n ${wrapper:-} ]]; then kill "$wrapper" 2>/dev/null || true; wait "$wrapper" || true; fi; rm -rf "$T"' EXIT
  mkdir -p "$H/.local/bin" "$C" "$Q/jobs" "$W/repo/sub" "$W/roots"
  cp "$D/../vps-heavy" "$V"
  ln -s vps-heavy "$H/.local/bin/heavy"
  echo "mac mac-fake" > "$C/peers"
  printf '{"macRoots":["%s"],"macExistsTtlS":0,"offload":true}\n' "$W/roots" > "$C/native.json"
  cat > "$H/.local/bin/ssh" <<'SSH'
#!/usr/bin/env bash
[[ " $* " == *" mac-fake "* ]] || exit 255
case "${!#}" in
  "python3 -c "*) echo probe >> "$HEAVY_STATE_DIR/log"; exec bash -c "${!#}" ;;
  true) exit 0 ;;
  *) echo job >> "$HEAVY_STATE_DIR/log"; exit 255 ;;
esac
SSH
  chmod +x "$H/.local/bin/ssh"
  git init -q "$W/repo"
  git -C "$W/repo" -c user.name=e2e -c user.email=e2e@example.invalid commit -qm e2e --allow-empty
  git -C "$W/repo" remote add origin https://example.invalid/orca/e2e.git
  (exec -a vps-heavy sleep 120) & wrapper=$!
  printf '{"pid":%s,"status":"waiting","argv":["true"],"cwd":"%s"}\n' "$wrapper" "$W/repo/sub" > "$Q/jobs/$wrapper.json"
  rc=0
  v move-host "$wrapper" mac "$W/roots/repo/sub" 2>"$T/error" || rc=$?
  cat "$T/error"
  [[ $rc == 1 && ! -e "$Q/move/$wrapper" && $(cat "$Q/log") == probe ]]
  kill -0 "$wrapper"
  kill "$wrapper"
  wait "$wrapper" || true
  unset wrapper
  echo "PASS move-host recusou projeto sem clone e preservou o job"
  rc=0
  v mac-probe "$W/repo/sub" || rc=$?
  [[ $rc == 3 ]]
  echo "PASS mac-probe sem clone"
  : > "$Q/log"
  (cd "$R" && ORCA_BACKGROUND_LAUNCH=1 ORCA_VITEST_ISOLATE_EVERY_FILE=1 ORCA_TEST_MAC_FIXTURE="$T" \
    pnpm test src/main/job-scheduler/queue-mac-probe.test.ts --maxWorkers=2 -t 'real script and no clone')
  [[ $(cat "$Q/log") == probe ]]
  echo "PASS queue run ficou na VPS sem lançar o comando no Mac"
  git clone -q "$W/repo" "$W/roots/repo"
  git -C "$W/roots/repo" remote set-url origin git@example.invalid:orca/e2e.git
  mkdir "$W/roots/repo/sub"
  v mac-probe "$W/repo/sub" > "$T/found"
  cat "$T/found"
  grep -Fq "$W/roots/repo/sub" "$T/found"
  echo "PASS mac-probe encontrou o mesmo remoto e subdiretório"
  # cópia do mac-job: worktree em pasta oculta dentro das raízes; o move-host aceita se remoto e subdiretório batem
  git -C "$W/roots/repo" worktree add -q --detach "$W/roots/.mac-wt/mj-x"
  mkdir -p "$W/roots/.mac-wt/mj-x/sub" "$W/fora"
  git -C "$W/roots/repo" worktree add -q --detach "$W/fora/mj-y"; mkdir -p "$W/fora/mj-y/sub"
  git init -q "$W/roots/.mac-wt/outro"; git -C "$W/roots/.mac-wt/outro" remote add origin https://example.invalid/orca/outro.git; mkdir -p "$W/roots/.mac-wt/outro/sub"
  (exec -a vps-heavy sleep 120) & wrapper=$!
  printf '{"pid":%s,"status":"waiting","argv":["true"],"cwd":"%s","queuedAt":1}\n' "$wrapper" "$W/repo/sub" > "$Q/jobs/$wrapper.json"
  mv_() { rc=0; v move-host "$wrapper" mac "$1" 2>"$T/error" || rc=$?; cat "$T/error"; }
  for bad in "$W/roots/.mac-wt/outro/sub" "$W/fora/mj-y/sub" "$W/roots/.mac-wt/mj-x"; do
    mv_ "$bad"; [[ $rc == 1 ]] && grep -q "sem clone confirmado" "$T/error" && [[ ! -e $Q/move/$wrapper ]]
  done
  echo "PASS move-host recusa outro remoto, cópia fora das raízes e subdiretório errado"
  mv_ "$W/roots/.mac-wt/mj-x/sub"
  ! grep -q "sem clone confirmado" "$T/error"
  grep -q "não respondeu ao pedido de mover" "$T/error"  # passou a conferência; o wrapper de mentira não troca de host
  kill "$wrapper"; wait "$wrapper" || true; unset wrapper
  echo "PASS move-host aceita a cópia do mac-job em ~/DEV/.mac-wt (mesmo remoto e subdiretório)"
  exit 0
fi
MAC=${MAC:-mac}; MROOT=.cache/orca-offload-e2e
mkdir -p $T/home/.local/bin $T/home/.cache/vps-heavy/config $T/home/.config/orca-dev $T/work
cp $D/../vps-heavy $T/home/.local/bin/
printf '#!/bin/sh\nexec %s %s/out/cli/index.js "$@"\n' "$(command -v node)" "$R" > $T/orca-test; chmod +x $T/orca-test
cp $D/lib.sh $D/serve.sh $T/; . $T/lib.sh
trap 'stopserve TERM >/dev/null 2>&1; ssh $MAC "rm -rf ~/$MROOT ~/$MROOT-fora"; [ -n "${KEEP:-}" ] || rm -rf $T' EXIT
git init -q -b main $T/work/repo; cd $T/work/repo; W=$T/work
printf 'uname -s > host.out; uname -s\nexit ${1:-0}\n' > test.sh; echo host.out > .gitignore
git add -A; git -c user.name=e2e -c user.email=e2e@example.invalid commit -qm e2e
git remote add origin https://example.invalid/orca/e2e.git; git update-ref refs/remotes/origin/main HEAD
git bundle create -q $T/e2e.bundle main
ssh $MAC "rm -rf ~/$MROOT && mkdir -p ~/$MROOT && cat > ~/$MROOT/b" < $T/e2e.bundle
ssh $MAC "cd ~/$MROOT && mkdir roots && git clone -q -b main b roots/repo && git -C roots/repo remote set-url origin git@example.invalid:orca/e2e.git && rm b"
echo "mac $MAC" > $C/peers; echo 1 > $C/max-jobs
echo "{\"orca\":\"$T/orca-test\",\"pollMs\":300,\"autoMax\":false,\"macExistsTtlS\":0,\"macLocks\":[\"~/$MROOT/trava\"],\"macRoots\":[\"~/$MROOT/roots\"],\"macMirrorRoot\":\"~/$MROOT/mirrors\",\"userDataPath\":\"$T/home/.config/orca-dev\"}" > $C/native.json
# o botão da VPS (queue.setOffload), pelo mesmo RPC do app
settings() { "${E[@]}" $(command -v node) -e 'const {RuntimeClient}=require(process.argv[1]); new RuntimeClient().call("queue.setOffload",{enabled:process.argv[2]==="on"}).then(r=>console.log("offload",r.result.enabled,"mac",r.result.macReachable))' $R/out/cli/runtime/client.js $1; }
bash $T/serve.sh; settings on
# ocupa a única vaga até `free`
busy() { rm -f $W/solta $Q/history.jsonl;  # sem histórico: a faixa curta não entra no meio do teste
  v --no-dedupe --here sh -c "while [ ! -e $W/solta ]; do sleep 1; done" ocupa & BUSY=$!; nap 6; }
free() { touch $W/solta; wait $BUSY; }
show() { echo "--- out"; tail -5 $W/out; echo "--- err"; tail -5 $W/err 2>/dev/null; }
job() { v --no-dedupe sh ./test.sh "$@" > $W/out 2>$W/err; rc=$?; }
busy; rm -f host.out; job 0
ok "VPS cheia: roda no Mac, saída e código" '[ $rc = 0 ] && grep -q Darwin $W/out && grep -q Darwin host.out'
v --no-dedupe sh ./test.sh 5 > $W/out 2>$W/err & p=$!; nap 40; free; wait $p; rc=$?
ok "teste que falha no Mac: vale, e a VPS não repete" '[ $rc = 5 ] && grep -q Darwin $W/out && ! grep -q Linux $W/out'; show; rm -f host.out
busy; echo sujo-sem-commit > novo; job 0; ok "árvore suja: vai ao Mac sozinho" '[ $rc = 0 ] && grep -q Darwin $W/out' || show; free; rm -f novo
printf 'uname -s\ngetent passwd root > /dev/null\n' > test-so-linux.sh
busy; v --no-dedupe sh ./test-so-linux.sh > $W/out 2>$W/err & p=$!; nap 30; free; wait $p; rc=$?
ok "programa que só existe aqui: a VPS dá o veredito" '[ $rc = 0 ] && grep -q Darwin $W/out && grep -q Linux $W/out'; show
busy; ssh $MAC "mv ~/$MROOT/roots/repo ~/$MROOT-fora"
v --no-dedupe sh ./test.sh > $W/out 2>$W/err & p=$!; nap 25; free; wait $p; ok "projeto sem clone no Mac: roda lá, no espelho" 'grep -q Darwin $W/out'; show
ssh $MAC "mv ~/$MROOT-fora ~/$MROOT/roots/repo"; rm -f host.out
busy
printf '#!/bin/sh\ncase "$*" in *--moved-from*) echo caiu >&2; exit 255;; esac\nexec /usr/bin/ssh "$@"\n' > $H/.local/bin/ssh; chmod +x $H/.local/bin/ssh
v --no-dedupe sh ./test.sh > $W/out 2>$W/err & p=$!; nap 30; free; wait $p; rc=$?
ok "Mac caiu: volta à VPS e roda uma vez" '[ $rc = 0 ] && [ $(grep -c Linux $W/out) = 1 ] && grep -q "repetindo aqui" $W/err'; show
rm $H/.local/bin/ssh
settings off; busy; rm -f host.out; v --no-dedupe sh ./test.sh > $W/out 2>$W/err & p=$!; nap 20; ok "botão desligado: espera a VPS" '[ ! -e host.out ]'; free; wait $p; ok "e roda na VPS" 'grep -q Linux $W/out'
