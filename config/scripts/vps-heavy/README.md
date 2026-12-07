# vps-heavy sobre a fila nativa do Orca

A fila do Orca (`orca queue lease`) decide a vez. O comando continua rodando no próprio `vps-heavy`:
saída, código, cwd, env, sinais, `ls`, `cancel`, `move-host` e `hold` não mudam, e reiniciar o
`orca-serve` não mata job. Sem resposta do Orca, o script volta sozinho à fila dele, no mesmo processo.

## Ativar (só depois do `orca-serve` com `orca queue lease`)

```sh
orca queue lease --help                                   # precisa existir
cp ~/.local/bin/vps-heavy ~/.local/bin/vps-heavy.antes-fila-nativa
install -m 755 config/scripts/vps-heavy/vps-heavy ~/.local/bin/vps-heavy
echo '{}' > ~/.config/vps-heavy/native.json
```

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
| `userDataPath`    | vazio  | perfil do Orca (testes)                        |

Teto (`vps-heavy slots`), `max-jobs`, `fast-slots` e `limits` continuam valendo.
