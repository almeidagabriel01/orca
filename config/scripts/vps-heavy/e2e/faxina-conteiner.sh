#!/bin/bash
# Faxina de contêiner de teste órfão, com docker e ss de mentira (nada real é tocado). Uso: bash faxina-conteiner.sh [caminho do vps-heavy]
set -u
SRC=${1:-$(dirname "$0")/../vps-heavy}; T=$(mktemp -d) || exit 1; mkdir -p $T/bin $T/w $T/s/config $T/fake; cp "$SRC" $T/bin/vps-heavy; V=$T/bin/vps-heavy
export HEAVY_STATE_DIR=$T/s VPS_HEAVY_NATIVE=0; C=$T/s/config; cd $T/w; trap '[ -n "${KEEP:-}" ] || rm -rf $T' EXIT
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }; F=0
echo '{"brake":{"enabled":false},"tune":{"reapEnabled":false,"boxProof":true}}' > $C/native.json; echo $T > $T/s/reap-scope; touch $T/s/reap-docker
cat > $T/fake/docker <<'P'
#!/usr/bin/env python3
import json, os, sys
d = os.environ["FAKE"]; cs = json.load(open(d + "/cs.json")); a = sys.argv[1:]
if a[0] == "ps": print("\n".join(c["Id"] for c in cs if c["running"]))
elif a[0] == "inspect": print(json.dumps([c for c in cs if c["Id"] in a[1:]]))
elif a[0] == "stop": open(d + "/stopped", "a").write(a[1] + "\n")
else: sys.exit(1)
P
cat > $T/fake/ss <<'P'
#!/bin/sh
cat "$FAKE/ss.txt"
P
chmod +x $T/fake/*; export FAKE=$T/fake PATH=$T/fake:$PATH
python3 - <<P
import json, time
def c(i, name, age_h, labels, image="postgres:16", ports=None, hc=0):
    t = time.strftime("%Y-%m-%dT%H:%M:%S.123456789Z", time.gmtime(time.time() - age_h * 3600))
    return {"Id": i * 64, "Name": "/" + name, "Created": t, "running": True, "State": {"StartedAt": t},
            "Config": {"Image": image, "Labels": labels, "Healthcheck": {"Interval": hc} if hc else None},
            "NetworkSettings": {"Ports": {"5432/tcp": [{"HostIp": "0.0.0.0", "HostPort": str(ports)}]} if ports else {}}}
tc = lambda s: {"org.testcontainers": "true", "org.testcontainers.session-id": s}
cs = [c("a", "orfao", 30, tc("s1"), ports=40001, hc=250_000_000), c("b", "com-ryuk", 30, tc("s2"), ports=40002), c("c", "ryuk-s2", 30, tc("s2"), "testcontainers/ryuk:0.5"),
      c("d", "conectado", 30, tc("s3"), ports=40004), c("e", "novo", 1, tc("s4"), ports=40005), c("9", "sem-prova", 30, tc("s9"), ports=40009), c("f", "sem-rotulo", 30, {}, ports=40006), c("1", "rapido-alheio", 30, {}, hc=300_000_000)]
json.dump(cs, open("$T/fake/cs.json", "w"))
import os; os.makedirs("$T/s/boxes")
for x in cs:  # ligados por um job da fila que já acabou; o "sem-prova" não
    if x["Name"] != "/sem-prova": json.dump({"job": "1-1", "at": x["State"]["StartedAt"], "ino": 0}, open("$T/s/boxes/" + x["Id"][:12] + ".json", "w"))
P
printf '0 0 127.0.0.1:40004 127.0.0.1:50000\n' > $T/fake/ss.txt
stopped() { cat $T/fake/stopped 2>/dev/null | wc -l; }
n=$($V reap --dry-run | grep -c .); ok "dry-run lista e não para" '[ $(stopped) = 0 ] && $V reap --dry-run | grep -q orfao'
$V reap >/dev/null 2>&1; ok "1ª passagem: não para ninguém" '[ $(stopped) = 0 ] && [ -e $T/s/reap.json ]'
ok "dry-run depois da 1ª passagem mostra que vai parar" '$V reap --dry-run | grep -q "para.*orfao" && [ $(stopped) = 0 ]'
$V reap >/dev/null 2>&1
ok "2ª passagem: para só o órfão" '[ $(stopped) = 1 ] && grep -qx "$(printf a%.0s $(seq 64))" $T/fake/stopped'
ok "sem prova de que foi a fila: só avisa" '$V reap --dry-run | grep -q "avisa.*sem-prova" && ! grep -q 9999 $T/fake/stopped'
ok "reap.log registra o contêiner" 'grep "\"act\": \"stop\"" $T/s/reap.log | grep -q "\"ref\": \"orfao\""'
ok "contêiner rápido alheio: só avisa o nome" '$V reap --dry-run | grep -q "avisa.*healthcheck.*rapido-alheio" && ! grep -q 1111 $T/fake/stopped'
ok "ls mostra a faxina" '$V ls | grep -q "faxina.*parou orfao"'
# o órfão perde o ryuk e a conexão some: segue valendo só depois de duas passagens
printf "" > $T/fake/ss.txt; rm -f $T/fake/stopped
$V reap >/dev/null 2>&1; ok "conexão some: 1ª passagem não para o conectado" '! grep -qx "$(printf d%.0s $(seq 64))" $T/fake/stopped'
$V reap >/dev/null 2>&1; ok "conexão some: 2ª passagem para o conectado e o do ryuk não" '[ $(stopped) -ge 1 ] && grep -qx "$(printf d%.0s $(seq 64))" $T/fake/stopped && ! grep -qx "$(printf b%.0s $(seq 64))" $T/fake/stopped && ! grep -qx "$(printf e%.0s $(seq 64))" $T/fake/stopped && ! grep -qx "$(printf f%.0s $(seq 64))" $T/fake/stopped'
mkdir $T/nodock; for x in python3 ps; do ln -s $(command -v $x) $T/nodock/$x; done; rm -f $T/fake/stopped  # PATH sem docker: nunca o docker de verdade
ok "sem docker: não faz nada e não falha" 'PATH=$T/nodock $V reap >/dev/null 2>&1 && PATH=$T/nodock $V reap --dry-run >/dev/null 2>&1 && [ $(stopped) = 0 ]'
exit $F
