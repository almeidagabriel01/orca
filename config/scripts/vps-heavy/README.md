# vps-heavy sobre a fila nativa do Orca

A fila do Orca (`orca queue lease`) decide a vez. O comando continua rodando no próprio `vps-heavy`:
saída, código, cwd, env, sinais, `ls`, `cancel`, `move-host` e `hold` não mudam, e reiniciar o
`orca-serve` não mata job. Sem resposta do Orca, o script volta sozinho à fila dele, no mesmo processo.

## Atualizar um host que já usa a fila nativa

1. Atualize o `orca-serve`. O máximo automático passa a valer nesse momento (para segurar, ponha
   `"autoMax": false` no `native.json` antes).
2. Depois, para o envio ao Mac, a faixa curta e as estimativas: `install -m 755 config/scripts/vps-heavy/vps-heavy ~/.local/bin/vps-heavy`.
   Antes, guarde a cópia: `cp ~/.local/bin/vps-heavy ~/.local/bin/vps-heavy.antes-mac`.

Voltar: `cp ~/.local/bin/vps-heavy.antes-mac ~/.local/bin/vps-heavy` ou `"offload": false`.

## Ativar do zero (só depois do `orca-serve` na versão com `queue.lease`)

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
| `moveTimeoutS`    | `60`   | espera ao repassar `move`/`run-now`            |
| `userDataPath`    | vazio  | perfil do Orca (testes)                        |

Teto (`vps-heavy slots`), `fast-slots` e `limits` continuam valendo.

## Máximo automático (lido pelo Orca no mesmo `native.json`, vale na hora)

O máximo de jobs pesados sobe e desce sozinho. O teto é sempre o de `vps-heavy slots`.

| chave                | padrão        | o que é                                          |
| -------------------- | ------------- | ------------------------------------------------ |
| `autoMax`            | `true`        | `false` volta ao teto fixo                       |
| `minJobs`            | `2`           | piso                                             |
| `maxJobs`            | `64`          | teto do ajuste, além do `vps-heavy slots`        |
| `cpuLow` / `cpuHigh` | `0.9`/`0.98`  | CPU ocupada (0 a 1): sobe até Low, desce em High |
| `raiseS` / `lowerS`  | `60`/`30`     | segundos entre um degrau e outro                 |
| `reserveMB`          | ajuste do app | memória que o ajuste deixa livre                 |

O interruptor "automático" nas Configurações do Orca também desliga.

## Faixa curta (ajuste nas Configurações do Orca, em Capacidade)

O `vps-heavy` manda à fila o que aprendeu do comando (duração, memória, núcleos). Comando curto e leve,
já rodado algumas vezes, entra mesmo com o máximo cheio, em vagas próprias, se sobrar memória. No `ls`
aparece como `curta`. Padrões: 2 vagas, até 90 s e 1 GB, 1,5 GB livre depois, 2 execuções anteriores.
0 vagas desliga.

## Envio automático ao Mac (botão da VPS)

Só vai ao Mac o projeto que já tem um clone do mesmo remoto em `macRoots`. A árvore como está (commits
sem push, alterados, novos não ignorados, deleções) é espelhada em `macMirrorRoot`; o clone original só
é lido; ignorados, `.env*` e chaves não vão; variáveis de ambiente também não. Dependências entram pelo
lockfile, só quando ele muda. Só vai verificação (teste, tipo, lint): deploy, release, build, instalação,
serviço desta VPS, simulador e caminho de `/tmp` ou do home ficam. A fila só manda quando preparar e
rodar lá termina antes de esperar aqui. Qualquer falha de preparo roda na VPS. Falhou no Mac: a VPS
repete e vale o resultado dela; se passar, esse comando não volta ao Mac por `macBadDays`.
Se o comando usar Docker (só com `macDeny` ajustado) e ele estiver parado, o OrbStack é ligado.

| chave                                  | padrão                                | o que é                                |
| -------------------------------------- | ------------------------------------- | -------------------------------------- |
| `offload`                              | `true`                                | `false` nunca manda                    |
| `macPeer`                              | `mac`                                 | nome no arquivo `peers`                |
| `macRoots` / `macScanDepth`            | `["~/orca/workspaces","~/DEV"]` / `5` | onde procurar o clone                  |
| `macAllow` / `macDeny`                 | ver `MAC_ALLOW`/`MAC_DENY` no script  | regex sobre o comando e os scripts     |
| `macMinS`                              | `60`                                  | mais curto que isso fica na VPS        |
| `macColdS`                             | `240`                                 | preparo estimado sem dependências lá   |
| `macVerifyFailure` / `macBadDays`      | `true` / `14`                         | repetir na VPS o que falhou no Mac     |
| `macLocks`                             | `~/.mac-sim-lock`, `~/.mac-emu-lock`  | ocupada: não vai                       |
| `macMirrorRoot`                        | `~/.cache/vps-heavy-mirrors`          | pasta dos espelhos                     |
| `macMirrorDays` / `macMirrorKeep`      | `7` / `8`                             | limpeza dos espelhos                   |
| `macMaxMB`                             | `200`                                 | máximo de arquivos alterados enviados  |
| `macExistsTtlS`                        | `600`                                 | validade da resposta "há clone no Mac" |
| `macCheckTimeoutS` / `macPrepTimeoutS` | `20` / `900`                          | prazos                                 |
| `macDockerWaitS`                       | `90`                                  | espera o Docker subir                  |
| `macRetryCodes`                        | `[126,127,255]`                       | códigos de falha de infraestrutura     |

## O que muda na saída

- `ls`: quem espera a fila do Orca aparece com "espera a vez na ordem" (`wait.code: order`), sem o
  motivo detalhado (memória, CPU, teto). O JSON ganha `nativeId`.
- Sem o Orca, uma linha no stderr: "fila do Orca indisponível; seguindo pela fila do script".
- Cada job comum paga a chamada do CLI para pedir e para devolver a vaga (segundos com a VPS cheia).
