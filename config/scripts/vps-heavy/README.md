# vps-heavy sobre a fila nativa do Orca

A fila do Orca (`orca queue lease`) decide a vez. O comando continua rodando no próprio `vps-heavy`:
saída, código, cwd, env, sinais, `ls`, `cancel`, `move-host` e `hold` não mudam, e reiniciar o
`orca-serve` não mata job. Sem resposta do Orca, o script volta sozinho à fila dele, no mesmo processo.

## Ativar (só depois do `orca-serve` na versão com `queue.lease`)

```sh
sha256sum ~/.local/bin/vps-heavy   # base desta versão: 92241619d759...; se mudou, junte as mudanças antes
orca queue lease --help            # precisa existir
cp ~/.local/bin/vps-heavy ~/.local/bin/vps-heavy.antes-fila-nativa
install -m 755 config/scripts/vps-heavy/vps-heavy ~/.local/bin/vps-heavy
# caminho absoluto: runner, ssh e systemd não veem o `orca` das sessões do Orca
echo '{"orca":"/usr/bin/orca-ide"}' > ~/.config/vps-heavy/native.json
```

O script do Mac (`ssh mac`) não muda.

## Voltar

- Na hora: `rm ~/.config/vps-heavy/native.json` (ou `VPS_HEAVY_NATIVE=0` numa chamada).
- Script anterior: `cp ~/.local/bin/vps-heavy.antes-fila-nativa ~/.local/bin/vps-heavy`.

Jobs já em andamento terminam como começaram.

## `native.json` (tudo opcional)

| chave             | padrão | o que é                                        |
| ----------------- | ------ | ---------------------------------------------- |
| `orca`            | `orca` | caminho do CLI                                 |
| `priority`        | `100`  | prioridade nativa de um job `--priority`       |
| `pollMs`          | `1000` | intervalo de consulta da vaga                  |
| `connectTimeoutS` | `30`   | sem resposta nesse tempo, usa a fila do script |
| `releaseTimeoutS` | `5`    | espera ao devolver a vaga                      |
| `moveTimeoutS`    | `15`   | espera ao repassar `move`/`run-now`            |
| `userDataPath`    | vazio  | perfil do Orca (testes)                        |

Teto (`vps-heavy slots`), `fast-slots` e `limits` continuam valendo.

## O que muda na saída

- `ls`: quem espera a fila do Orca aparece com "espera a vez na ordem" (`wait.code: order`), sem o
  motivo detalhado (memória, CPU, teto). O JSON ganha `nativeId`.
- Sem o Orca, uma linha no stderr: "fila do Orca indisponível; seguindo pela fila do script".
- Cada job comum paga a chamada do CLI para pedir e para devolver a vaga (segundos com a VPS cheia).
