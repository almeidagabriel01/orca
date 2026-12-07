. $T/lib.sh; cd $W; rm -f count*; mkdir -p $C; echo 6 > $C/max-jobs
# máximo automático: sobe com folga, desce sob pressão (limiares editados na hora), volta ao fixo
tune() { mkdir -p $C; echo "{\"orca\":\"$T/orca-test\",\"pollMs\":300,\"raiseS\":3,\"lowerS\":3,\"minJobs\":2$1}" > $C/native.json; }
auto() { o queue ls | sed -n 's/^Automatic maximum: //p'; }
runn() { v ls --json | python3 -c 'import json,sys;print(sum(j["status"]=="running" for j in json.load(sys.stdin)["jobs"]))'; }
tune ',"cpuLow":1.0,"cpuHigh":1.01'
for n in $(seq 12); do v --no-dedupe sh -c "echo x>>count$n; sleep 45" a$n >/dev/null 2>&1 & nap 0.3; done
nap 12; early=$(auto); until_ '[ "$(auto)" = 6 ]' 200; ok "sobe sozinho até o teto de slots (de $early a $(auto))" '[ "$(auto)" = 6 ] && [ "$early" -lt 6 ]'
until_ '[ "$(runn)" = 6 ]' 150; ok "6 rodando, nunca mais que o teto" '[ "$(runn)" = 6 ]'
tune ',"cpuLow":0.0,"cpuHigh":0.0001'; until_ '[ "$(auto)" = 2 ]' 200; ok "desce com carga de CPU até o mínimo" '[ "$(auto)" = 2 ]'
tune ',"cpuLow":1.0,"cpuHigh":1.01'; until_ '[ "$(auto)" -gt 2 ]' 100; ok "volta a subir" '[ "$(auto)" -gt 2 ]'
tune ',"cpuLow":1.0,"cpuHigh":1.01,"reserveMB":10000000'; until_ '[ "$(auto)" = 2 ]' 200; ok "desce quando falta memória" '[ "$(auto)" = 2 ]'
tune ',"autoMax":false'; nap 8; ok "autoMax false volta ao fixo" '[ -z "$(auto)" ]'
wait; ok "12 jobs, cada um 1 vez" '[ $(cat count* | wc -l) = 12 ]'
echo 9 > $C/max-jobs
