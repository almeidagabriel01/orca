. $T/lib.sh
"${E[@]}" ELECTRON_DISABLE_SANDBOX=1 setsid xvfb-run -a $R/node_modules/electron/dist/electron --no-sandbox $R --serve --serve-no-pairing > $T/serve.log 2>&1 &
echo $! > $T/serve.pid
for i in $(seq 60); do "${E[@]}" $T/orca-test queue ls >/dev/null 2>&1 && { echo up; exit 0; }; read -t 1 <> <(:) ; done; echo FAIL; tail -20 $T/serve.log
