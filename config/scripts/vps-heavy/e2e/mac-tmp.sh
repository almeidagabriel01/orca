#!/usr/bin/env bash
# Mac de verdade (`ssh mac`): `bash /tmp/x.sh` de um projeto que existe no Mac roda lá e devolve saída e código.
# Repositório descartável nos dois lados; a vaga vem de um Orca falso que manda ao Mac (sem runtime).
set -u
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); X=$(mktemp -d /tmp/vh-mac-tmp-XXXX); MAC=${MAC:-mac}; M=.cache/orca-offload-e2e-tmp
V=${1:-$D/../vps-heavy}
trap 'ssh $MAC "rm -rf ~/$M"; rm -rf $T $X' EXIT
g() { git -c user.name=e2e -c user.email=e2e@example.invalid "$@"; }
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; FAILED=1; fi; }
FAILED=0
mkdir -p $T/state/config; echo "mac $MAC" > $T/state/config/peers
cat > $T/orca <<'SH'
#!/usr/bin/env bash
[ "$2" = lease ] || exit 0
echo '{"id":"r1","status":"waiting"}'
case " $* " in *" --mac-capable "*) echo '{"id":"r1","status":"running","host":"mac"}'; exit 0;; esac
exec sleep 600
SH
chmod +x $T/orca
git init -q -b main $T/repo; cd $T/repo
echo do-repo > a.txt; g add -A; g commit -qm base; git remote add origin https://example.invalid/orca/e2e-tmp.git
git bundle create -q $T/b main
ssh $MAC "rm -rf ~/$M && mkdir -p ~/$M/roots && cat > ~/$M/b" < $T/b
ssh $MAC "cd ~/$M && git clone -q -b main b roots/repo && git -C roots/repo remote set-url origin git@example.invalid:orca/e2e-tmp.git && rm b"
printf '{"orca":"%s","pollMs":200,"autoMax":false,"macMinS":0,"macExistsTtlS":0,"macVerifyFailure":false,"macRoots":["~/%s/roots"],"macMirrorRoot":"~/%s/mirrors"}\n' \
  "$T/orca" "$M" "$M" > $T/state/config/native.json
printf 'echo test; uname -s; cat %s/a.txt; echo "arg=$1"; exit ${2:-0}\n' "$T/repo" > $X/x.sh
run() { env HEAVY_STATE_DIR=$T/state VPS_HEAVY_NATIVE=1 VPS_HEAVY_WAIT=600 $V --no-dedupe bash $X/x.sh "$@" > $T/out 2> $T/err; rc=$?; }
run um 0
ok "bash /tmp/x.sh rodou no Mac com a saída daqui" '[ $rc = 0 ] && grep -qx Darwin $T/out && grep -qx do-repo $T/out && grep -qx arg=um $T/out'
run dois 7
ok "código de saída do Mac volta igual" '[ $rc = 7 ] && grep -qx Darwin $T/out'
ok "x.sh original intacto e o clone do Mac sem mudança" 'grep -q "$T/repo/a.txt" $X/x.sh && [ -z "$(ssh $MAC "git -C ~/$M/roots/repo status --porcelain")" ]'
[ $FAILED = 0 ] || { echo "--- out"; cat $T/out; echo "--- err"; cat $T/err; }
exit $FAILED
