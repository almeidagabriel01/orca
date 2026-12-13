. $T/lib.sh; cd $W; rm -f c_*; on; echo 9 > $C/max-jobs
curto() { v --no-dedupe sh -c 'echo x>>c_curto' curto; }
curto; curto
echo '{"c_curto":{"samples":2,"durationS":90,"memMB":2400}}' > "$Q/fake-est.json"
echo 8192 > "$Q/fake-mem"
echo 1 > $C/max-jobs; rm -f c_curto
v --no-dedupe sh -c 'sleep 40' longo & l=$!; nap 6
v --no-dedupe sh -c 'echo x>c_novo' desconhecido & n=$!
curto & p=$!; nap 12; v ls | head -5
ok "teto cheio: o curto aprendido entra" '[ -e c_curto ]'
ok "comando sem histórico continua esperando" '[ ! -e c_novo ]'
wait
rm -f "$Q/fake-est.json"
echo 30000 > "$Q/fake-mem"
echo 9 > $C/max-jobs
