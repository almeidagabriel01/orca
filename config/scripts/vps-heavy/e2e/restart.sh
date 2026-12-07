. $T/lib.sh; cd $W
for SIG in TERM KILL; do
  rm -f count*; on; echo 2 > $C/max-jobs
  until_ 'o queue ls >/dev/null 2>&1' || bash $T/serve.sh
  v --no-dedupe sh -c 'echo x>>count1; sleep 25; echo fim1; exit 3' >o1 2>e1 & p1=$!; nap 2
  v --no-dedupe sh -c 'echo x>>count2; sleep 25; echo fim2' >o2 2>e2 & p2=$!; nap 2
  v --no-dedupe sh -c 'echo x>>count3; echo fim3' >o3 2>e3 & p3=$!; nap 3
  echo "marcas: $(echo count*)"; v ls | head -5; o queue ls | tail -4
  ok "$SIG: 1+ rodando e 1+ esperando antes" '[ -e count1 ] && v ls | grep -q "^waiting" && v ls | grep -q "^running"'
  stopserve $SIG; ok "$SIG: serve caiu" '! o queue ls >/dev/null 2>&1'
  wait $p1; r1=$?; wait $p2; r2=$?; wait $p3; r3=$?
  ok "$SIG: codigos e saida" '[ $r1 = 3 ] && [ $r2 = 0 ] && [ $r3 = 0 ] && grep -q fim1 o1 && grep -q fim3 o3'
  ok "$SIG: cada um rodou 1 vez" '[ $(cat count* | wc -l) = 3 ]'
  cat e3
  bash $T/serve.sh
done
# vagas cheias por jobs do esquema antigo: o novo espera
echo 2 > $C/max-jobs; rm -f count*
for n in 1 2; do "${E[@]}" VPS_HEAVY_NATIVE=0 $V --no-dedupe sh -c 'sleep 12' & nap 1; done
v --no-dedupe sh -c 'echo x>count_n' & nap 5; ok "antigos enchem o teto: novo espera" '[ ! -e count_n ]'; wait $!; wait; ok "novo roda depois" '[ -e count_n ]'
echo 9 > $C/max-jobs
