# vps-heavy sobre a fila nativa do Orca

A fila do Orca (`orca queue lease`) decide a vez. O comando continua rodando no próprio `vps-heavy`:
saída, código, cwd, env, sinais, `ls`, `cancel`, `move-host` e `hold` não mudam, e reiniciar o
`orca-serve` não mata job. Sem resposta do Orca, o script volta sozinho à fila dele, no mesmo processo.

O Orca deu a vaga, mas o script barra o job (medição, reserva, freio, CPU): o job devolve a vaga na hora e
espera só no script. Assim, ele não segura vaga nem grupo. Quando o script deixar, ele pede de novo, no mesmo
lugar (`--queued-at-ms`). O `brake.log` grava `orca-back` (incidente de 21/12/2026, 03:11).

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

## Teto e limites pelo hardware

C = núcleos, R = RAM em MB (o limite de cgroup da raiz vale se for menor), lidos a cada decisão. Os números de
`TUNE_DEF` e `BRAKE_DEF` valem para 8 núcleos e 24028 MB; chave escrita no `native.json` vale como está.

- Memória: base × raiz(R / 24028). Quantidades (`guaranteeJobs`, `shortExtra`, `minRun`, vagas rápidas): base × C / 8,
  no mínimo 1 e no que a memória comporta. `diskMinGB`: base × disco / 312, entre 1 e 20.
- `vps-heavy slots` aceita `auto` (padrão) ou 1 a 999. Automático = menor entre (R − `marginMB`) / memória típica
  e C × `maxCpuPerCore` / CPU típica dos jobs pesados do histórico (mediana pelo tempo rodado, partindo de
  `slotPriorMB`/`slotPriorCpu`). Recalcula a cada `slotRecalcS`; com folga e gente esperando só pelo teto, sobe 1
  a cada `slotRaiseS`. Hardware novo vale na hora.
- O script grava o que calculou em `config/computed.json`; o app lê dali.

## Máximo automático (lido pelo Orca no mesmo `native.json`, vale na hora)

O máximo de jobs pesados sobe e desce sozinho. O teto é sempre o de `vps-heavy slots`.

| chave                | padrão                   | o que é                                          |
| -------------------- | ------------------------ | ------------------------------------------------ |
| `autoMax`            | `true`                   | `false` volta ao teto fixo                       |
| `minJobs`            | 60% dos núcleos (mín. 2) | piso: CPU cheia não desce abaixo                 |
| `maxJobs`            | `999`                    | teto do ajuste, além do `vps-heavy slots`        |
| `cpuLow` / `cpuHigh` | `0.9`/`0.98`             | CPU ocupada (0 a 1): sobe até Low, desce em High |
| `raiseS` / `lowerS`  | `60`/`30`                | segundos entre um degrau e outro                 |
| `reserveMB`          | ajuste do app            | memória que o ajuste deixa livre                 |

O interruptor "automático" nas Configurações do Orca também desliga.

## Faixa curta (ajuste nas Configurações do Orca, em Capacidade)

O `vps-heavy` manda à fila o que aprendeu do comando (duração, memória, núcleos). Comando curto e leve,
já rodado algumas vezes, entra mesmo com o máximo cheio, em vagas próprias, se sobrar memória. No `ls`
aparece como `curta`. Padrões: 2 vagas, até 300 s e 1 GB, 1,5 GB livre depois, 2 execuções anteriores.
0 vagas desliga.

## Envio automático ao Mac (botão da VPS)

O espelho sai do clone do mesmo remoto em `macRoots`; projeto sem clone lá também vai, com o espelho feito do
origin e de um bundle daqui (`macNoClone`; desligado, ele fica e nada é copiado). O disco que os espelhos usam
tem um teto total (`macMirrorMaxGB`). A árvore como está (commits sem push, alterados, novos não ignorados,
deleções) é espelhada em `macMirrorRoot`; o clone original só é lido; ignorados, `.env*` e chaves não vão; das variáveis de ambiente, só as do pedido (ver "Variáveis do pedido"). Dependências entram pelo
lockfile, só quando ele muda. **Tudo pode ir, menos uma lista curta** (ver "O que roda no Mac e o que não"). Script e
pasta de fora da worktree (`bash /tmp/x.sh`) vão juntos, com os caminhos trocados (ver "Mac livre" abaixo). Quem decide é a passada única (ver "Ida e
volta" abaixo). Espelhos são por repositório (`<repo>/s0`, `s1`...): qualquer worktree usa um livre, de preferência
um com as mesmas dependências já instaladas, então o preparo frio só acontece quando o lockfile muda ou o espelho saiu na limpeza. Falha de
preparo: espera na VPS e tenta o Mac de novo. Teste que falha no Mac é resultado: sai na hora, com uma linha no stderr. A VPS só
repete a falha de ambiente (ver "O que vale o resultado do Mac"). Se o comando usar Docker e ele estiver parado, o OrbStack é ligado.

| chave                                   | padrão                                | o que é                                                                    |
| --------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------- |
| `offload`                               | `true`                                | `false` nunca manda                                                        |
| `macPeer`                               | `mac`                                 | nome no arquivo `peers`                                                    |
| `macRoots` / `macScanDepth`             | `["~/orca/workspaces","~/DEV"]` / `5` | onde procurar o clone                                                      |
| `macDeny`                               | ver `MAC_DENY` no script              | palavras de publicação; em dúvida o job fica                               |
| `macColdS`                              | `240`                                 | preparo estimado sem dependências lá, até o primeiro medido no repositório |
| `macVerifyFailure`                      | `false`                               | `true`: repete aqui também o teste que falhou lá                           |
| `macBadH` / `macAgainS`                 | `6` / `300`                           | horas em que um comando fica aqui; s até o job que voltou poder ir de novo    |
| `macLateS`                              | `120`                                 | podia ir, havia lugar e esperou mais que isto: conta como falha da fila    |
| `macBackMaxMB`                          | `50`                                  | arquivos novos que voltam do Mac, somados                                  |
| `macFolderMaxMB`                        | `20`                                  | pasta de fora que vai junto                                                |
| `macPrepRetryS` / `macPrepRetryMaxS`    | `30` / `900`                          | espera depois de um preparo que falhou: dobra até o teto                   |
| `macLocks`                              | `~/.mac-sim-lock`, `~/.mac-emu-lock`  | ocupada: não vai                                                           |
| `macMirrorRoot`                         | `~/.cache/vps-heavy-mirrors`          | pasta dos espelhos                                                         |
| `macMirrorDays` / `macMirrorKeep`       | `7` / `0`                             | limpeza; espelhos por repo (0 = 2 × vagas do Mac)                          |
| `macMirrorMaxGB` / `macMirrorDiskShare` | `0` / `0.5`                           | teto de todos juntos; 0 = essa fração do disco que estaria livre sem eles  |
| `macMaxMB`                              | `200`                                 | máximo de arquivos alterados enviados                                      |
| `macExistsTtlS`                         | `600`                                 | validade da resposta "há clone no Mac"                                     |
| `macCheckTimeoutS` / `macPrepTimeoutS`  | `20` / `900`                          | prazos                                                                     |
| `macDockerWaitS`                        | `90`                                  | espera o Docker subir                                                      |
| `macRetryCodes`                         | `[126,127,255]`                       | códigos de falha de infraestrutura                                         |

- **E2E (`macMoveRepos`, `macMoveGroups`, padrão `["e2e"]`; 21/12/2026):** o e2e de um repo de `macMoveRepos` vai pelo espelho, e a falha de lá vale. A lista do que fica é a mesma dos outros jobs. As vagas do grupo no Mac são `capacity.groupMax` do `ls --json` de lá.
- **E2E roda onde termina antes (21/12/2026):** ao entrar na fila, o e2e de um repo de `macMoveRepos` compara os dois hosts mesmo com a VPS livre: espera + duração na VPS contra preparo do espelho + duração no Mac. A duração vem da mesma família em cada host; família nova usa a razão real Mac ÷ VPS das parecidas (mesma classe e projeto, depois mesma classe, depois todas). Nenhum número é fixo por máquina, e as proteções do Mac em uso valem. A decisão fica no `brake.log` (`ev: host`). `env A=b cmd` tem a família de `cmd`.
- **Ida e volta numa passada (`macMoveAll`, `macBack`, `macProbeGapS`; 24/12/2026):**
  - **Quem pode ir:** a fila calcula uma vez, na entrada (`mac_elig`), e grava os dados da ida (`mac`) ou o motivo de nunca sair (`macWhy`). Mudou `macMoveRepos` ou o filtro: vale para quem entra depois. `offload` e `macMoveAll` valem na hora.
  - **A ida:** a cada `macProbeGapS`, e logo que um job volta do Mac, um wrapper pergunta ao Mac uma vez por todos (`mac_pass`). Vão, na ordem da fila, todos os que esperam aqui e cabem lá. Exclusivo, sobrecarga, freio e ordem daqui não seguram a ida. Só não contam as esperas de segundos (`STAY_WAITS`), a vaga do Orca pedida há menos de `macProbeGapS` e a vez de um `--group` fora de `macMoveGroups` (é uma trava do dono: os dois rodariam juntos).
  - **Comparar o término:** só com previsão dos dois lados: histórico do comando e início previsto aqui, contra preparo + duração no Mac. Sem isso, ou com a VPS sobrecarregada, quem cabe no Mac vai.
  - **Sem histórico:** a conta usa a mediana do mesmo programa (ou da mesma classe), e o Mac desconta o que mede ao vivo. A estimativa vai junto com o job (`VH_EST`).
  - **Mac cheio só pela própria fila:** vai um sucessor por vaga, que prepara enquanto os outros rodam. Memória, CPU, simulador, grupo, porta, freio e exclusivo de lá continuam valendo. Simulador e contêiner vão um por vez; quem usa simulador confere as travas de novo depois do preparo.
  - **A volta:** na mesma passada, o job que ainda espera na fila do Mac volta quando a VPS o começaria já (a mesma conta da admissão, `vps_room`), salvo previsão de terminar antes lá. O Mac só devolve quem não começou (marca `backing`; sai com 76). No máximo uma ida e uma volta por job.
  - **No `ls`:** `[esperando no Mac (...)]`, `[rodando no Mac]`, `[voltou do Mac]`. O `brake.log` grava `host` e `mac-back`; o histórico `mac-run` guarda a duração de lá. Teste da cena completa: `python3 e2e/mac-puxa.py`.
- **Variáveis do pedido (24/12/2026):** o outro host não herda o ambiente. A fila compara o do job com o do agente que a chamou (sem agente acima, o job fica aqui: não dá para saber o que o pedido exportou) e olha só o que o pedido acrescentou, fora as de sessão e as que o shell do agente põe em todo comando. Valor simples (modo, número, lista curta) viaja pela entrada do ssh, nunca na linha de comando, no log ou no estado. Caminho, endereço, serviço daqui, `PATH` novo, ou nome ou valor com cara de segredo: o job fica aqui, e o motivo traz só o nome. Vale no envio automático e no `move-host`. Outro host com o script antigo: o job volta sem rodar lá (instale nos dois). Limite: `move-host` manual saindo de um macOS segue como antes. Teste: `python3 e2e/mac-env.py`.
- **O que volta do Mac (25/12/2026):** os arquivos novos, e os que foram com o job e mudaram lá, dentro da pasta do script ou da worktree (log, relatório), até `macBackMaxMB`. A troca é atômica e nada é apagado aqui. Nunca são tocados: código versionado, `.git`, arquivo com cara de segredo e link para fora dessas pastas. O arquivo que já existia aqui e não foi ao Mac só é trocado se o comando grava nele com `>` ou se é relatório que o programa refaz inteiro (json, html, imagem, `dist/`, `coverage/`...); a cópia antiga fica 1 dia em `~/.cache/vps-heavy/mac-back/<pid>`. Acumulado (`.jsonl`, banco, `.log`, texto) vence o de lá. O verde que não pôde voltar inteiro, ou que mudou código versionado no Mac, não vale: o job roda de novo aqui. O `move-host` do dono nunca repete por isso. Testes: `python3 e2e/mac-grava.py` e `mac-script.py`.
- **Ambiente Python (`.venv`; 24/12/2026):** um `.venv` daqui não vai. Se o comando ou um script dele cita um `.venv` da worktree, ou do clone principal do mesmo repositório (com os mesmos `requirements`), o preparo cria um no espelho com `uv`, na mesma versão de Python, a partir do `uv.lock` ou do `requirements.lock` versionado na pasta, e refaz quando esses arquivos mudam. O caminho citado vira o do espelho. Sem lock, com `requirements` diferentes, ou se o `uv` não instalar lá, o job fica aqui com o motivo (a falha marca só aquele ambiente, por `macBadH`). Teste: `python3 e2e/mac-venv.py`.
- **Pasta de fora (25/12/2026):** a pasta citada (`--root`, `cd`, `B=`) vai junto, até `macFolderMaxMB`, sem contar o `node_modules` ligado por link. Pasta maior só segura o job se ele a lê; só gravar nela não. Não vai com segredo, `.git` ou pasta de credenciais. Teste: `python3 e2e/mac-pasta.py`.
- **O par no outro host (`tune.pairGraceS`; 24/12/2026):**
  - **Parar:** `cancel` e `stop` do job daqui param também o de lá (preparando, esperando ou rodando), esperam a parada e soltam o espelho. O outro host não confirmou: o comando sai com erro e diz isso.
  - **Origem morta:** o job que a fila enviou termina quando o daqui morre. Ele vê a entrada fechar com a conexão de pé; a passada também para o par sem dono. O `move-host` do dono segue até o fim, como antes.
  - **Conexão caída:** nenhum dos dois para. O daqui pergunta a cada `macProbeGapS`, pega o código e a saída quando o de lá termina, e só roda de novo se ele não existe lá ou parou por falta de sinal. Sem pergunta por `pairGraceS` (600 s), o de lá para sozinho.
- **Job curto também vai ao Mac (22/12/2026):** a faixa rápida entra na mesma passada. O preparo previsto é o último medido num espelho com as mesmas dependências, livre agora, sem o tempo de instalação; sem espelho assim vale o último criado do zero no repositório, ou `macColdS`. A falha de lá vale como a dos outros jobs.
- **Recusado antes de sair:** variável do pedido que aponta para um serviço desta máquina (o motivo traz só o nome, nunca o valor), programa de uma venv que ninguém cria e caminho relativo para fora da worktree. Dois comandos do mesmo programa que falharam lá por ambiente, sem nenhum que passou, seguram os outros até a marca vencer (`macBadH`).
- **O espelho começa limpo (24/12/2026):** antes de cada job sai o que o git ignora e a instalação não criou (`.env`, endereço de banco, saída de build), e os repositórios criados dentro dele. A lista do que a instalação criou fica em `.git/vh-kept`; o espelho de uma versão antiga, sem a lista, instala de novo uma vez. Ficam `node_modules`, venv, `vendor`, `Pods`, `target` e as pastas de cache, mesmo dentro de uma saída (`.next/cache`). O que sai vai a `.lixo` na hora e é apagado depois, sem o job esperar.
- **Por que não foi ao Mac (24/12/2026):** a linha do histórico traz `macWhy`, a lista dos motivos que o job teve enquanto esperava. Cada motivo entra uma vez, sem contar a hora e os números. Nenhuma linha a mais é gravada. Testes: `python3 e2e/mac-curto.py`, `mac-grupo.py` e `mac-espelho.py`.
- **O que vale o resultado do Mac (25/12/2026):** código 0 vale. Teste que falha vale, e sai na hora com uma linha no stderr. A VPS repete só a falha de ambiente: porta ocupada, programa ou arquivo que não existe lá, códigos de `macRetryCodes`, preparo e saída que não volta, e morte por sinal 9. Depois de duas falhas assim o job termina aqui. A repetição entra na frente da fila. `--here` antes do comando roda só aqui, para conferir. O que falhou lá por ambiente e passou aqui fica nesta máquina por `macBadH` horas e depois tenta de novo.
- **Nada desliga o Mac para sempre (25/12/2026):** cada recusa aprendida tem prazo e aparece no `ls` com o motivo. Um job que voltou do Mac sem resultado pode ir de novo depois de `macAgainS`.
- **A fila confere a própria promessa (25/12/2026):** job que pode ir, com lugar no Mac, e que espera aqui há mais de `macLateS` grava `mac-late` no `brake.log` e `macLate` no histórico, com o motivo. O `ls` mostra quantos foram em 24 h e os minutos de espera por motivo de ficar.
- **Preparo que falha (22/12/2026):** o motivo é o passo e a última linha de erro da instalação (`ls`, histórico `mac-prep` e `decisions.jsonl`, código `mac-prep`). A falha conta por repositório em `mac-fail.json`: a espera começa em `macPrepRetryS`, dobra até `tune.waitS` e vale para todos os jobs do repositório. Com 2 falhas ou mais o `ls` mostra `Mac: o preparo do espelho de <repo> falhou N vezes desde ...`. Some quando um preparo passa; o `move-host` do dono tenta na hora. Trava ocupada não conta como falha.
- **Dono de contêiner só por prova (22/12/2026, `boxProof`, desligado por padrão):** desligado, o job fala com o Docker direto e nenhum contêiner tem dono: a fila nunca pausa nem para contêiner (a faxina só avisa), a memória e a CPU deles contam como de fora, e a estimativa do job soma o que o histórico mediu em contêiner (`dockerNeed`), para não entrar mais do que cabe. Job com docker na árvore não é dado como ocioso, e medição com docker conta como cega (segura a fila). Pausa herdada da versão antiga: o próximo laço da fila, ou `vps-heavy brake sample`, solta os contêineres. Ligado, cada job recebe em `DOCKER_HOST` um socket só dele (`boxes/<pid>.sock`), que repassa tudo ao Docker e anota em `boxes/<id>.json` cada contêiner que o job ligou. Cobre `docker run`, `docker compose`, `supabase start`, testcontainers e scripts filhos, porque todos ligam pela API. A anotação vale só para aquela ligada: contêiner já ligado antes do job, ou religado por fora, não tem dono; religado por outro job passa a ser dele. Se o socket não subir, o job usa o Docker direto. Sem dono, o contêiner nunca é pausado nem parado e a memória conta como de fora da fila. Ficam sem prova: hold de runner, Docker por tcp/ssh, `sudo docker`, `docker --context` e script com `/var/run/docker.sock` fixo. A pausa grava os contêineres antes de congelar; a retomada que falhar insiste (`boxes/<id>.thaw`), e `vps-heavy resume <pid>` vale com o wrapper já morto.
- **Docker do Mac (21/12/2026):** a VM do Docker é comparada só com o que o job põe em contêiner; a RAM do macOS, com a parte de fora mais o que a VM ainda pode crescer. Cada execução grava `dockerMB` (pico, na conta do `docker stats`), `stack` e `parts` (listas de arquivos no comando, uma pilha cada). Vale, nesta ordem: o medido neste comando (Mac, depois VPS), o medido em outro job da mesma pilha, `dockerDefaultMB` por parte; sempre no percentil `dockerPct`. Do livre saem `dockerMarginMB` e o que os jobs que acabaram de começar ainda vão usar. Não coube, ou sem leitura: fica na VPS, com o motivo. O lado do Mac é o comando interno `heavy mac-need`.
- **Morte por sinal 9 (`oomSwapPct`; 21/12/2026):** no Linux, com o swap usado abaixo disso, foi uma parada e não falta de memória: não multiplica por `failMemFactor`. Era a origem dos 10,3 GB estimados (6898 MB de uma execução de 2 partes parada × 1,5).
- **Preparo do Mac (24/12/2026):** com vaga aqui, o job comum roda aqui. Quem já saiu para o Mac termina o preparo e roda lá, mesmo que abra vaga aqui: largar gastaria os dois lados. O espelho recebe as dependências das pastas com lockfile da raiz até o cwd e das que têm `node_modules` na worktree daqui (um teste da raiz pode compilar um subprojeto que o comando não cita). A estimativa soma o que falta baixar: tamanho dos commits (`git rev-list --disk-usage`) pela velocidade medida nos envios. A sonda pergunta ao Mac quais dos nossos commits ele já tem. O prazo é 3 vezes a maior entre a estimativa e o preparo mais lento já medido no repositório, até `macPrepTimeoutS`. Os commits vão no pacote daqui; o origin só é usado acima de `macMaxMB` ou se já se mostrou mais rápido. Se baixar custa mais que um preparo comum, um job por repositório baixa, os outros ficam aqui, e os outros espelhos pegam dele. O `ls` diz `preparando o Mac há N s` (`mac-prep`), e esse job não conta como subindo. Ssh cortado encerra o git e a instalação do lado do Mac.
- **Mensagem do git inteira:** o preparo do espelho que falha mostra toda a saída de erro do git (linhas unidas por `/`), no `ls` e no `move-host`.
- **Espelho sem depender do clone do Mac (21/12/2026):** a trava do simulador só barra o preparo de job que usa o simulador; o envio automático continua conferindo as travas antes (regra de 15/12). Com a trava ocupada, o espelho não toca no clone de lá: sai do origin e do bundle daqui. Projeto sem clone no Mac também ganha espelho assim (`macNoClone`). Commit que falta no espelho vem pelo sha (do clone, com `uploadpack.allowAnySHA1InWant`, ou do origin): buscar `refs/*` do clone quebrava no APFS com refs que diferem só na caixa ("migrate to reftables").
- **`move-host` monta o espelho ele mesmo (21/12/2026):** o wrapper que já esperava roda o código de quando entrou; com o espelho montado pelo `move-host` (código instalado agora), ele só recebe o destino pronto. A trava do espelho fica com um processo do `move-host` até o job acabar.
- **Quantos espelhos e quanto disco (23/12/2026):** `macMirrorKeep` vale por repositório; 0 = 2 × as vagas da fila do Mac (um rodando e o sucessor). `macMirrorMaxGB` vale para todos juntos; 0 = `macMirrorDiskShare` × (livre + espelhos), que não muda quando os espelhos crescem. Passou do teto: sai o usado há mais tempo. O tamanho (`.git/vh-own`) conta só o que apagar libera: fica fora o que tem hardlink no clone e, no APFS, o que é clone de outro arquivo. Um espelho em uso nunca sai, mesmo acima do teto: a limpeza confere a trava do preparo (na pasta), a do job (`.git/vh-busy`) e a lista dos que a VPS segura. Preparo interrompido antes do checkout e pasta `tmp*` sem dono também saem. Escolher é parte do preparo; medir e apagar (`.lixo`) ficam para um processo solto, e o job não espera. O Mac devolve a lista dos que ficaram, e a VPS esquece os outros: um livre, mesmo de outro commit ou de outras dependências, vem antes de criar um novo.
- **Aviso ao enfileirar (25/12/2026):** o job que não pode ir ao Mac diz isso no stderr na hora, com o motivo e o conserto. Vale nos repositórios de `macMoveRepos`.
- **Exclusivo rodando (23/12/2026):** nada pesado nem simulador entra. Só começam a faixa rápida (menos simulador), o job chamado de dentro do próprio exclusivo e o job leve com histórico confiável (até `smallS`, 1 núcleo e `unknownMB`). Job sem histórico recebe palpite de duração e memória; o palpite não prova que é pequeno, então ele espera. Vale também com a árvore dele sem CPU (o trabalho pode estar em contêiner), e o outro host não manda job a um Mac com exclusivo. **Exclusivo esperando:** os pequenos passam até ele esperar a duração típica dele; depois ele reserva a vaga. `run-now --extra` continua furando, porque é ordem manual. **Exclusivo parado:** ele deixa de barrar quando não gasta CPU por `idleS` na árvore, em processo solto nem em contêiner, e não escreve nada. Onde a medição não é completa (sem escopo, ou contêiner que pode ser dele gastando pouco), ele também precisa passar do limite do histórico: a execução mais longa que deu certo vezes o quanto esta máquina costuma passar da estimativa. O `ls` mostra "parado há N min: não segura mais a fila". Ele não é encerrado e volta a barrar se voltar a trabalhar.
- **Janela dos exclusivos (`tune.exclusiveFromH` / `exclusiveToH`; 24/12/2026; desligada: início igual ao fim):** ligada, o `--exclusive` só começa entre essas horas (hora local; pode virar a meia-noite). Fora dela ele espera sem reservar nada: não segura os outros, não conta no teto da sessão nem pede vaga ao Orca. O `ls` diz a hora em que começa, `run-now` passa por cima e o prazo `waitS` conta a partir da abertura. **Longe da janela não espera (`tune.exclusiveMaxWaitS`, 3600):** se falta mais que isso, o pedido não entra na fila (ou sai dela, se a janela fechou na espera) com código **78**: não rodou, não é sucesso nem falha; quem chama por script deve tratar o 78 à parte e agendar o comando para a janela. `--no-window` no pedido fura a janela. Hold de runner não espera. Com a janela ligada, o mesmo exclusivo (comando, variáveis, pasta no repositório e commit, em qualquer worktree) roda uma vez: os seguintes recebem a saída e o código por 7 dias, **mesmo que tenha falhado**; `--no-dedupe` roda de novo. Parado por sinal ou sem partida não conta; num terminal não há resultado guardado. A chave é a do código que rodou. Limite: perto da janela, quem pediu precisa continuar vivo até ela abrir. Teste: `python3 e2e/janela.py`.
- **Motivo exato no `ls`:** job que não pode ir ao Mac mostra o porquê (`publica ou mexe fora daqui (git push)`, `muda o código daqui (--fix)`, `~/x/.env: parece segredo`, `exclusivo`, `medição`...).

## O que roda no Mac e o que não

Pode ir, salvo se o comando, um script dele ou o corpo de um script do `package.json`:

- **publica ou mexe fora daqui:** `git push`, `gh` que grava, `wrangler`, `eas`, `vercel` e parecidos, `npm publish`, banco em endereço de fora, `curl` que envia dados, `ssh` num script de fora do repositório, programa `.py` ou `.mjs` chamado que faz isso, ou uma palavra de `macDeny`. Em dúvida, fica;
- **tem o resultado nesta máquina:** só instala (`npm ci` sozinho; `npm ci && npm test` vai), só liga um serviço, muda o git ou o código (`--fix`, `--write`, `-u`, `black`);
- **usa algo daqui:** contêiner já ligado (`docker exec`), porta em que alguém escuta aqui e que o comando não sobe, `systemctl` e outros programas só desta máquina;
- **leva segredo:** chave escrita no comando, no script ou na pasta; `.env` e pastas de credenciais; programa que lê a chave do `.env`;
- **não cabe ou não volta:** arquivo acima de `macCopyMaxKB`, pasta lida acima de `macFolderMaxMB`, outro repositório git, saída fora da pasta do script e da worktree;
- é exclusivo, medição, sem git ou sem origin, ou e2e de repositório fora de `macMoveRepos`.

O teste `python3 e2e/mac-repasse.py` repassa os comandos reais de dois dias, com nomes trocados. Ele falha se a parcela que pode ir cair, ou
se um que tem de ficar passar a ir. A pasta `macMirrorRoot` é cache da fila; faxina de disco não precisa
apagá-la (os espelhos velhos saem por `macMirrorDays`, `macMirrorKeep` e `macMirrorMaxGB`).

### O que é e2e para a fila

O grupo `e2e` é de quem executa teste de tela (`tune.endToEndGroupRx`), no comando ou no script dos 3 primeiros argumentos. Não conta: `e2e` como pasta em `eslint`, `tsc`, `vitest` ou `prettier`; `playwright test --list`; os modos `leve` e `instalar` de qualquer `.sh`. A estimativa e o teto de CPU usam a mesma limpeza. O envio ao Mac (`macDeny`) segue mais rígido de propósito.

## O que muda na saída

- `ls`: quem espera a fila do Orca aparece com "espera a vez na ordem" (`wait.code: order`), sem o
  motivo detalhado (memória, CPU, teto). O JSON ganha `nativeId`.
- Sem o Orca, uma linha no stderr: "fila do Orca indisponível; seguindo pela fila do script".
- Cada job comum paga a chamada do CLI para pedir e para devolver a vaga (segundos com a VPS cheia).

## Freio de sobrecarga, cgroup, aprendizado e prioridade por projeto

Só Linux. Tudo vem de `native.json` (chave `brake`, vale na hora) e do painel (Configurações da fila > Freio).
`"brake": {"enabled": false}` liga/desliga o freio inteiro; desligado, o que estava pausado volta já.

**Instalar (nada disto foi instalado):** `cp ~/.local/bin/vps-heavy ~/.local/bin/vps-heavy.antes-freio && install -m 755 config/scripts/vps-heavy/vps-heavy ~/.local/bin/vps-heavy`.
Voltar: copiar a `.antes-freio`. O `orca-serve` precisa da versão nova para o painel, a prioridade na ordem e o teto sob freio; o script funciona sem ele.

- **Reserva (cgroup):** cada job roda em `systemd-run --user --scope` no slice `vpsheavy.slice` com `MemoryHigh` (= memória total − `memReserveMB`, só freia, nunca mata), `nice` (`nice`: 10) e `ionice -c2` (`ioNice`: 7). Filhos que escapam da árvore (daemon do gradle) ficam no escopo, e a memória/CPU do job passam a medir o escopo inteiro (corrige a estimativa baixa). Falha do systemd: roda o comando puro.
  - **Não cobre:** `CPUWeight`/`IOWeight` de verdade (o systemd do usuário só recebe `memory` e `pids`; liberar `cpu io` pede `Delegate=` em `user@.service.d` e reiniciar a sessão); contêineres docker, serviços systemd e processos de outros hosts ficam fora do escopo.
- **Freio:** sobrecarga sustentada (`sustainS`) = PSI de CPU (`cpuPsiHigh`), memória, disco, memória livre (`freeMemMB`) ou carga por núcleo (`loadPerCore`). Faz duas coisas: para de admitir (também o que o Orca já concedeu) e pausa, uma vez a cada `pauseGapS`, o job menos importante (o mais novo; projeto prioritário só sem comum rodando ou, no travamento, por último). Pausa = `cgroup.freeze` (ou SIGSTOP na árvore). Retoma, um por vez, quando tudo fica abaixo dos limiares baixos por `relieveS` (histerese). **Freio só de CPU** (motivos `CPU`/`carga`, nada mais) nunca barra o mínimo garantido (`guaranteeJobs`, padrão 4) se a memória cabe, e solta sozinho quando a CPU fica abaixo de `cpuPsiHigh` por `bandReleaseS` (a faixa entre `cpuPsiLow` e `cpuPsiHigh` não prende mais). Memória, disco e swap barram sempre. O `ls` mostra o sinal, os limiares e quanto falta para soltar. Os três limiares e o mínimo também estão no painel do Orca.
- **Fila por histórico:** com `cpuSoft`, comando com ≥ `knownSamples` execuções no histórico entra quando cabe na memória, mesmo com CPU alta (e mesmo sob freio só de CPU); sem histórico entra um por vez.
- **Travamento:** latência de um comando trivial ≥ `stallLatMs`, PSI full de memória/disco ou swap em disputa por `stallSustainS` = pausa na hora o menos importante e mais novo (também teste, `stallPauseTests`; nunca mata) e grava a combinação (meia-vida `stallHalfLifeH`, 30 dias). Não repete até haver `stallSlackMB` de memória disponível e CPU calma, e nunca bloqueia quem roda sozinho. O `ls` lista o que foi cortado e por quê.
  - **Nunca pausa:** exclusivo, medição (`--alone`), prioridade (`--priority`), faixa rápida e curtos, hold (runner), job com grupo/trava (`lockf`/`flock`), job com contêiner, líder de dedupe, o que casa `neverPause` (deploy, release...), teste (`pauseTests: false`; ver risco) e o último `minRunning` job. Nada fora da fila é tocado.
  - **Sem inanição e sem congelar para sempre:** no máximo `maxPauseS` por pausa, `maxPausesPerJob` por job, `immuneS` de imunidade ao retomar. Se o wrapper morrer, um guarda separado (`vps-heavy _guard`) descongela; o `orca-serve` não participa. `vps-heavy brake resume [pid]` retoma na hora; `stop` num pausado o encerra.
  - **Risco:** pausa congela o relógio de parede do job: timeouts de teste, health checks e conexões podem estourar depois de retomar. Por isso teste não é pausado por padrão. Pausa não libera memória.
- **Aprendizado:** ao confirmar uma sobrecarga, grava o que rodava junto (jobs da fila + classe dos pesados fora dela) em `combos.json`, com peso que decai (`comboHalfLifeH`). Combinação já vista não é admitida de novo enquanto os outros membros rodam, por no máximo `comboMaxWaitS` por job.
- **Fora da fila:** pesados fora da fila (`vitest`, `tsc`, `bun`, `gradle`...) contam como vaga ocupada na admissão (`countOutside`) e entram nas combinações. Só a CPU/memória/PSI do sistema inteiro dispara o freio.
- **Curto não espera o longo que sobe:** job curto e leve (`shortMaxS`, `shortMaxMB`, `shortMinSamples` execuções) ignora a reserva de rampa de memória dos longos recém-começados e pode passar o teto em até `shortExtra` vagas. Causa medida: a reserva (estimado − RSS por 180 s) de um build de 4 GB deixava 0,4 GB de teste esperando "memória".
- **Prioridade por projeto:** `vps-heavy priority set <projeto> [--for 2h] [--pause-others]`, `priority clear [<projeto>]`, `priority ls`, ou o painel. Os comandos do projeto, na fila e novos, vão para o topo da ordem na hora; persiste em `priorities.json`, vence sozinha. `--pause-others` também pausa o que roda de outros projetos (nunca deploy/release, hold, exclusivo, medição, grupo, docker) e retoma sozinho quando o projeto fica sem job. O `ls` mostra o motivo da posição.
- **Posição manual:** `vps-heavy move <pid> up|down|top|bottom|to <N>`. `to N` é atômico (não depende de quem chegou no meio). O job movido fica fixado: a ordenação por custo não passa na frente dele.
- **Ordem estável:** a posição só muda por evento (job entra ou sai, prioridade, `move`, `run-now`). A memória livre e a CPU do momento decidem quem começa, não a posição; no Orca, a posição do plano é a ordem de decisão, não o início previsto.
- `vps-heavy ls` mostra `PAUSADO` e o freio ativo; `ls --json` traz `brake` e `priorities`. Testes: `bash config/scripts/vps-heavy/e2e/freio.sh [caminho do vps-heavy]` (sem Orca, estado temporário) e `e2e/freio-velho.sh` (estado velho do freio, sem carga).

## Memória real no Mac, histórico confiável e emulador esquecido (incidente de 14/12/2026)

Tudo em `tune` (painel: Mac, Estimativas e Faixa curta).

- **Memória real (`macRealMem`, padrão ligado):** no macOS cada processo vale o `phys_footprint` (o número do Monitor de Atividade; conta memória comprimida e swap), lido por `proc_pid_rusage` no mesmo `ps` do laço (dezenas de ms). Job, histórico (`real: true`), reserva, vítima do freio e "fora da fila" usam esse número. Processo de outro usuário fica no RSS. A memória livre é a do `memory_pressure` (inativa, comprimível e purgável contam como livre, como o kernel; pedido do Gabriel em 21/12/2026). Com `macFreeActivity` ligado, vale a menor entre ela e a conta do Monitor de Atividade (total − apps − fixa − comprimida). No Linux o PSS passa a somar o `SwapPss`, e o escopo do cgroup soma `memory.swap.current`.
- **Histórico confiável:** só conta execução com memória medida de verdade (PSS ou `phys_footprint`) e depois da última mudança dos arquivos citados no comando que casam `staleFileRx`. A faixa curta exige `shortMinSamples` execuções confiáveis; o piso do freio por carga de fora exige `knownSamples` (job sem histórico confiável espera). O Orca recebe só as confiáveis em `--est-samples`, e o piso dele exige estimativa de histórico com confiança média ou alta.
- **Família:** comandos parecidos só emprestam duração se têm as mesmas opções e o mesmo valor nas que mudam o custo (`costArgRx`): `--frame` não empresta para `--seq`, `--samples 16` não para `--samples 40`.
- **Curta que estoura (`shortOverrun`, 3x):** rodando há mais que max(`shortMaxS`, 3 × estimativa), volta a ser pesada: ocupa vaga, barra o piso e pode ser pausada.
- **Emulador esquecido (`simIdleH`, 6 h; 0 desliga):** emulador ou simulador fora da fila sem uso visto por esse tempo é desligado (`adb emu kill` ou `simctl shutdown`; sem eles, SIGTERM) e gravado no `brake.log` (`sim-off`). Uso = processo que casa `simUseRx` (adb cliente, maestro, xcodebuild...), job da fila de teste, ou trava de `macLocks` segura ou mexida dentro do prazo. A primeira vez que a fila vê o aparelho conta como uso. Roda no laço do freio e no `ls` com a fila vazia.
- **Entrega na frente (`deliveryPauseRx`, `deliveryPauseS`; 21/12/2026):** entrega é o job com `--priority` ou de projeto com `priority set`. Ela passa à frente da medição que ainda não começou e da reserva do 1º da fila, até `strictMaxWaitS` de espera deles; medição rodando termina sozinha. Se um job `--priority` espera vaga, CPU ou grupo, a fila pausa um render ou ensaio por vez (`deliveryPauseRx`), nunca deploy, migração, banco, contêiner, teste, medição ou outra entrega. O pausado (pela entrega ou pelo dono) não ocupa vaga nem prende o grupo para a entrega; a memória dele segue contada. Ele volta quando a entrega não precisa mais do lugar, e o total parado nunca passa de `deliveryPauseS` (0 = a duração típica dele). No limite ele volta mesmo com a entrega do mesmo grupo rodando. A entrega pede a vaga ao Orca sem o grupo: quem confere o grupo é o script.
- **Duplicados (`dedupeIgnoreRx`, `reuseS`, `reuseRx`):** o mesmo comando, no mesmo cwd, no mesmo código (HEAD e árvore) e com as mesmas variáveis de ambiente, que só muda `--workers`, `--reporter`, timeouts ou verbosidade roda uma vez: os repetidos esperam o primeiro e recebem a mesma saída e o mesmo código. Teste/checagem que passou há menos de `reuseS` (900 s) no mesmo código devolve o resultado gravado sem entrar na fila. Nos dois casos o stderr do pedido diz "igual ao job #X ... Não lance de novo", e o histórico grava `session` e `repeats` (contador por sessão em `repeats.json`).
- **Variáveis na chave (24/12/2026):** entra todo o ambiente do pedido, menos o que muda por sessão de agente, terminal ou job e o da própria fila (`SESSION_ENV` no script); no `PATH` saem as pastas de uma sessão só. Só um resumo irreversível é usado: nenhum valor é gravado. Variável de sessão que falte na lista custa uma junção, nunca troca a saída. Teste: `python3 e2e/dedupe-env.py`.
- **Teto por sessão (`sessionMaxWaiting`, 4; 0 desliga):** sessão = o 1º ancestral agente (claude, codex...) do wrapper. Com o teto de jobs esperando atingido, o próximo da sessão espera fora da fila (avisa no stderr) e os das outras sessões passam à frente.
- **Freio aliviando:** com os sinais já abaixo do limiar e o freio esperando `relieveS`, o `ls` mostra "aliviando (motivo) ; solta em Ns" em vez de motivo vazio.
- **`move-host` para a cópia do `mac-job`:** além do clone achado pela varredura, aceita o caminho pedido se a raiz git dele fica dentro de `macRoots` e tem o mesmo remoto e o mesmo subdiretório (ex.: `~/DEV/.mac-wt/mj-*`). Outro remoto, fora das raízes ou outro subdiretório: recusa.

## Mac livre usado de verdade (incidente de 14/12/2026)

VPS com carga 33 e 10 esperando, Mac vazio, nada mandado para lá. Causas e o que mudou (painel: Mac; Admissão):

- **`/tmp` e home (`macCopyMaxKB`, 20 MB por arquivo):** o script citado e os arquivos que ele cita vão junto ao espelho,
  em `.git/vh-extra/` (o `git clean` não apaga). O caminho é trocado no argv e dentro da cópia, também os do próprio
  repo e os do `$HOME`. O argv, o comando e os arquivos originais não mudam (a VPS repete com eles).
- **Mac conferido (`macCheck`):** trava, simulador ou emulador ligado, freio, memória e CPU livres barram
  qualquer comando. Cliente do simulador (`simUseRx`: simctl, adb, xcodebuild...) só barra usando ao menos
  `macClientCpuPct` de CPU: um `simctl io` órfão parado há dias barrou todo envio de 15/12 a 17/12.
- **Nova tentativa (`macPrepRetryS` 30 s, dobra até `macPrepRetryMaxS`):** preparo que falhou não desiste do Mac;
  o job espera na VPS, no mesmo lugar da fila. Espelho ocupado não conta como falha.
- **Contagem igual:** cada linha rodando do `ls --json` traz `light` (extra, faixa rápida, curta, ocioso, parado
  na trava não ocupam vaga do teto), a mesma conta do admit. O Orca usa o campo; o `ls` mostra "pesados no teto".
- **Job muito acima da estimativa (`tune.overrunFactor` 2x o p90, `tune.overrunLogS`):** com fila esperando,
  o `ls` marca e o `brake.log` grava (`overrun`); se o Mac está livre e o job pode ir, sugere
  `vps-heavy move-host <pid> mac`. Nunca para job vivo (mover recomeça do zero).
- **`move-host` para o Mac:** só roda direto num clone do Mac com o mesmo HEAD e as duas árvores limpas. Senão
  (ou sem o cwd: `vps-heavy move-host <pid> mac`) vai pelo espelho no commit daqui, ou recusa com o motivo. Nunca
  instala nem compila no clone de trabalho. O `mac-probe` do Orca sai 4 nesse caso e o job fica na VPS.

Testes: `python3 e2e/mac-livre.py [caminho do vps-heavy]` (sem rede; o `ssh` falso roda o lado do Mac aqui).

## Faxina (`vps-heavy reap`)

Linux e macOS. Solta sozinha pelo laço do freio (wrappers e `ls`) a cada `tune.reapEveryS`, num processo à parte,
sem cron. `vps-heavy reap --dry-run` só lista (não mata, não grava). Cada ação vai para `~/.cache/vps-heavy/reap.log`
(o quê, por quê, pid, idade); o `ls` mostra a última e quantos avisos há. Limites no painel (Configurações da fila > Faxina).

| caso                                             | mata (regra certa)                                                                                                                                                                                                 | só avisa                                                                                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| dono de trava de `reapLocks`                     | árvore só de shell/sleep/lockf, adotada pelo init/launchd/systemd, mais velha que `reapLockS`                                                                                                                      | com trabalho embaixo ou dono vivo                                                                                                              |
| `lockf` sem `-k` (macOS apaga o arquivo ao sair) | quem espera um arquivo de trava que já foi apagado (rodaria junto com o dono novo)                                                                                                                                 | quem já roda na trava apagada                                                                                                                  |
| teste/build (`tune.outPat`) órfão                | mais velho que `reapOrphanS` e sem CPU (nem escrita, no Linux) por `reapIdleS`                                                                                                                                     | — (líder de grupo = serviço: ignora)                                                                                                           |
| órfão girando CPU, fora da fila                  | shell `-c` sem trabalho embaixo (só shell/sleep), com a pasta temporária que o comando cita (logo abaixo de `reapTempRoots`) apagada, órfão há `reapSpinAgeS`, CPU média acima de `reapSpinCpuPct` por `reapSpinS` | o mesmo sem a prova (pasta ainda existe, não é shell, tem trabalho embaixo) ou com `reapSpinKill` desligado (líder de grupo = serviço: ignora) |
| `tail -f/-F`                                     | o arquivo sumiu há `reapTailS` (mata só o tail)                                                                                                                                                                    | —                                                                                                                                              |
| job da fila                                      | agente que pediu (gravado na entrada) morreu: esperando há `reapWaitS` cancela; rodando sem CPU nem escrita por `reapIdleS` para                                                                                   | agente vivo ou sem registro (wrapper antigo)                                                                                                   |
| estado da fila (`move/`, `pause-meta/`, `*.tmp`) | dono morto há 10 min                                                                                                                                                                                               | —                                                                                                                                              |

**Contêiner de teste órfão** (`org.testcontainers=true`): `docker stop` (nunca rm nem volume) só se tudo valer: sem ryuk vivo da mesma sessão, mais velho que `reapContainerH` (6 h), sem conexão nas portas publicadas em duas passagens seguidas e com prova de que foi um job já encerrado da fila que o ligou (sem prova: só avisa). Outro contêiner com healthcheck abaixo de `reapHealthMinS` s: só avisa o nome. Sem docker ou sem daemon: nada, sem falhar. Teste: `bash e2e/faxina-conteiner.sh`.

Nunca toca: `reapProtectRx` (Orca, agentes, sshd, docker, OrbStack, runner, daemons do gradle/kotlin), emulador e
simulador (`SIM_PAT`, ficam com o `sim_sweep`), processo de outro usuário, o próprio reap e quem está dentro de um
job da fila (este só pela regra do job). Na regra do órfão girando, `reapProtectRx` vale sem distinguir maiúsculas e ignora a pasta
temporária citada (ela leva o nome do projeto). `reapWarnOnly` troca toda ação por aviso. Testes: `bash e2e/faxina.sh`.

### Por que o job parou

`vps-heavy stop <pid> --reason "texto"` grava o motivo e quem pediu. Todo job parado leva `stop` na linha do `history.jsonl`: `by` (`stop`, `ocioso`, `tempo esgotado`, `dono morto`, `medição inválida` ou `desconhecida`), `why`, `who`, `signal` e `to` (se o sinal chegou à fila ou só ao comando). O mesmo texto sai no stderr do job. O freio só pausa, nunca para: a pausa fica em `pausedS`. Job que falhou sozinho não leva o campo. Parado no Mac: a VPS grava `kind: mac-stop`.

## Medição por evidência, aprendizado e fila ociosa

- **Núcleos da medição (`tune.strictAlone: false`, padrão):** a medição reserva só os núcleos dela (a CPU do histórico ou a medida agora, a maior, arredondada para cima) e entra quando eles estão livres de verdade (o mínimo garantido não vale para ela). Roda uma medição por vez. Esperando núcleos, ela reserva na hora: pesado novo não passa à frente, a faixa rápida segue. Quem espera a medição pode ir ao Mac. Com `strictAlone: true` vale o modo antigo abaixo: a medição roda sozinha e segura a fila e a faixa rápida.
- **`--alone`** é explícito: segura a fila até acabar, sem afrouxar. O comando que casa `tune.strictRx` é "medição por texto" (`alone` + `aloneBy: "text"` no job): começa sem pesado rodando, mas só segura a fila enquanto há evidência de medição, isto é, um processo de `tune.measureRx` vivo na árvore do comando (a raiz não conta: ela carrega o texto), na árvore vigiada do hold ou nos contêineres que ele abriu. Sem evidência por `measureGraceS`, os outros entram; com evidência, ninguém novo entra e quem entrou durante a soltura é congelado (`pause`, por `medicao`) até a medição soltar a fila. Job que não dá para congelar (hold, já rodando antes) vira `meas.dirty` no `ls`.
- **Palavra no script (`mention`; 24/12/2026):** só citar (opção, comentário, rótulo) não prova: o job entra como comum. Uma linha que roda a medição (`node perf/medir.mjs`, `lighthouse <url>`, `npx lhci autorun`, `docker run … lighthouse`) faz ele esperar sozinho, como o comando (o script precisa citar `strictRx`, que por padrão não tem `lhci`). Nos dois casos, rodando, só segura a fila o processo que É a medição, na árvore ou num contêiner criado depois do job: navegador sem janela, docker e quem só cita o caminho (lint, teste, grep) não contam. Com `strictAlone`, quem entrou depois é congelado; quem já rodava **não** (pode ser o pai do job): o `ls` e o stderr dizem que o número não vale. A família que mediu fica gravada (`real`, não se apaga com rodada limpa; contêiner sem dono não grava) e da próxima vez espera a máquina livre. Não vai ao Mac. Limites: a linha atrás de um `if` espera sozinha mesmo desligada (solta a fila depois de `measureGraceS`); medição por biblioteca (só o navegador aparece) e contêiner no macOS não são vistos, esses pedem `--alone` ou `hold`.
- Prova de ausência: a leitura precisa ter menos de `measureFreshS`; sem leitura, leitura velha, job da versão antiga (sem `aloneBy`) ou docker na árvore sem escopo cgroup para olhar (macOS; não vale para `mention`), a medição segura. O `tick` relê a árvore sob o `control.lock` antes de soltar.
- **Hold de medição** só solta depois de ter medido e ficar `measureProveIdleS` sem processo de medição e sem CPU. Nunca vira família comum.
- **Aprendizado** (`Q/learn.json`): job por texto que acabou com código 0 sem nunca ter evidência, ou que abriu hold de medição na mesma pasta (`measureLinkS`), grava a família; da próxima vez entra como comum (`loose`). Se aparecer evidência, desfaz. Desliga com `tune.measureLearn: false`.
- **Fila ociosa**: espera há mais de `idleCaseS` por strict, group, lock, combo, order, ramp, exclusive ou cap com memória (`idleCaseFreeMB`) e CPU (`idleCaseCpuShare`) sobrando vira um caso (`Q/idle-cases.json`, log em `idle-cases.jsonl`), no `ls` (`ociosa:`, `idleCases` no JSON) e avisado uma vez no stderr de quem espera. Só registra: nunca fura trava, grupo, freio nem `--alone`.
- **Janela reservada (EASY backfill)**: a 1ª medição que só espera a máquina esvaziar ganha um horário T = maior fim previsto (início + p90) entre os que rodavam quando ela reservou; quem estourou o p90 conta `agora + strictOverrunFrac × tempo rodado`. Até T só entra job com histórico confiável (`brake.knownSamples`) cujo p90 termina antes de T. Job da faixa rápida sem histórico confiável usa o maior entre `fastMaxS` e o p90 dele ou dos parentes; se passar de T, a medição espera por ele, como espera quem já rodava (falta de amostra não prende a faixa rápida; `--priority` também: a prioridade só ordena o preenchimento; só `run-now --extra`, pedido explícito do dono, passa). T nunca é adiado por quem a fila admitiu depois; acabando os antigos antes, para de preencher e a medição começa antes. A medição só começa sem nada rodando (ociosos e pausados não contam). Presa por trava, freio, disco, grupo ou vaga do Orca, ela não reserva. Medições em sequência: até `strictChainMax` (2), depois a fila anda por `strictChainPauseS` (600 s). Espera prevista acima de `strictMaxWaitS` (3600 s): o motivo no `ls` diz o job que a causa. O `ls` mostra `medição reservada para HH:MM` e `espera a medição de HH:MM`.
- **Só começa calma** (os dois modos): PSI de CPU abaixo de `slowPsiOk`, PSI de IO abaixo de `slowIoPsiOk` e sem lentidão (CPU recebida). Esperando, segura o pesado novo (com `strictAlone`, vale a janela reservada) enquanto há pesado da fila para terminar (e por mais `measureBadS`), no máximo `measureCalmHoldS` (1800 s); com carga só de fora ninguém é segurado. Depois a fila anda e ela entra na próxima calma (ou sai 75 em `waitS`).
- **Ao lado da medição** (`strictAlone: false`): os núcleos dela seguem tomados mesmo nos vales; só entra quem acha a máquina calma e cabe nos núcleos (curto conhecido pela estimativa; os outros pela parte inteira, `procsPerJob`). Vale para a faixa rápida (só a calma). Motivo no `ls`: `meas-load`. `run-now --extra` passa.
- **Inválida por carga:** `critCpuPsi`, `critIoPsi` junto de `critLoadPerCore`, ou CPU recebida abaixo de `slowRatio` por `measureBadS` (90 s; queda curta não zera, calma zera) com outro gastando a máquina (job da fila, ou mais de `brake.outsideShare` da CPU ocupada fora da medição) e um processo de `measureRx` vivo (`--alone` explícito: sempre). Só a medição é encerrada: comando direto sai 79; hold manda SIGTERM ao `--watch` (ou `gh run cancel`) e o `release` sai 79 (contrato no `--help`). Grava `invalid-load` no `history.jsonl` e no `brake.log`; não entra na estimativa nem no reaproveitamento.
- Testes: `e2e/medicao.sh`, `e2e/medicao-espera.sh [caminho do vps-heavy]` (estado isolado), `python3 e2e/medicao-carga.py`, `python3 e2e/medicao-script.py`, `python3 e2e/reserva.py` (relógio falso; `--sim <script antigo>` compara com a regra anterior).

## Lentidão medida e calma do freio (tune.slow*, tune.flap*)

Com os jobs rodando recebendo menos que `slowRatio` (0,6) da CPU que a família precisa (`cpuPct`) (e PSI de CPU acima de `slowPsi`) por `slowSustainS`, a admissão não aceita pesado novo até a máquina aliviar (`slowRatioOk` ou PSI abaixo de `slowPsiOk`, por `slowReleaseS`). O curto conhecido sempre passa, e também qualquer pesado enquanto os da fila tomam menos de `slowKeepCores` núcleos (0 = `slowKeepJobs` × `procsPerJob`, até o orçamento de processos; 22/12/2026). O disco só conta quando a fila faz ao menos metade da gravação (`ioShare`), e a última razão medida expira em `slowWindowS`. Lentidão ligada zera a folga do teto automático (script) e o `brake-state.json` traz `slow` e `slowFactor` (1 ÷ razão: quantas vezes o normal os jobs levam); o teto (script e Orca) não sobe com `slow` ou PSI de CPU ≥ `slowPsi` e usa `slowFactor` para comparar a VPS com o Mac. O `brake.log` grava o caso (`slow`, com os jobs que rodavam). Ao ligar, o `slow-cases.jsonl` guarda o caso completo (sinais, jobs com `need`, `got`, `pace` e `normalCpu` da mesma chave, carga de fora) e o `factor` provável, a maior nota 0..1 entre `cpu-fila` (necessidade da fila ÷ núcleos), `cpu-fora`, `memoria`, `disco` e `combinacao` (2+ jobs da mesma classe, todos a mais de 1,5x o ritmo normal); `scores` traz todas. O freio que liga de novo dentro de `flapWindowS` segura a admissão por uma calma que dobra (`flapHoldS` até `flapHoldMaxS`). O `ls` mostra o motivo, o que falta e, em vez de um número chutado, a condição quando não há previsão. `waitNoticeS` avisa uma vez quem lançou. `macCheck` confere o Mac (travas, simulador, freio, memória) antes de espelhar e antes de iniciar. Teste: `python3 e2e/lentidao-leve.py [script]`.

Alívio (`reliefAfterS` 120, `reliefGapS` 120): com a lentidão ligada por `reliefAfterS` e ao menos `slowKeepJobs` pesados rodando, o pesado que entrou por último (empate: o de menor p50; prioritário só depois de todos os comuns, inclusive os sensíveis; na lentidão, só se não há comum rodando, porque no mesmo peso dos já aliviados ele perderia CPU para eles; na sobrecarga crítica o mais novo cede, e um job sempre fica inteiro; prioritário aliviado recebe o peso de volta quando chega um comum) vai a `nice` 19 em todos os processos do escopo, sem matar nem congelar; mais um a cada `reliefGapS`, no máximo metade dos pesados. Ao fim da lentidão o `nice` volta ao de `brake.nice`; sem permissão para baixar o `nice` (usuário comum), usa `sudo -n renice` e, se nem isso der, o job segue em 19 até terminar (log `relief-end` diz). Estado em `relief.json`, tag `aliviado (menos CPU)` no `ls`. Teste: `python3 e2e/alivio.py`.

## CPU na subida de job sem histórico (tune.cpuRampS, guaranteeCpuPerCore, unknownCpu*)

Vale só para job sem histórico (`samples == 0`), salvo o mínimo garantido abaixo.

- **Necessidade (`cpuPct`, todo job com histórico):** a CPU de uma família é o percentil `cpuPct` (0,75) das execuções dela, não a mediana. A mediana cai quando a máquina está disputada (portão: 16 min com 4,6 núcleos, 105 min com 1,1) e deixava entrar mais. O `ls` mostra a CPU usada e a pedida (fora da fila medida + o que a fila precisa).

- **Palpite:** a CPU esperada vem do percentil `unknownCpuPct` do que os jobs que entraram sem histórico e duraram `unknownCpuMinS` ou mais usaram nesta máquina (linhas de outra máquina são ajustadas). Com menos de `unknownCpuN` amostras o palpite `unknownCpu` completa a lista.
- **Reserva:** nos primeiros `cpuRampS`, o job reserva `max(0, esperada − CPU que já usa)`, caindo a 0 com o tempo e somada ao uso medido (o medido já tem o que ele usa: sem conta em dobro). O `ls` mostra a parte reservada e o motivo `esperando CPU`.
- **Mínimo garantido** (`minRun`, `guaranteeJobs`) continua ignorando carga de fora; mas um job (com ou sem histórico) só entra por ele se a CPU que a própria fila precisa (por job: o maior entre a necessidade e o medido, + reserva + o job novo) fica até `guaranteeCpuPerCore` × núcleos. Um job sozinho sempre entra.
- **Mac:** `cpuRampS` e `guaranteeCpuPerCore` valem 0 (desligados).
- Testes: `python3 e2e/cpu-reserva.py [script]` (o antigo falha no caso real). Simulação: `python3 e2e/sim-cpu.py <history.jsonl> <script> [--compress N --demand X --seeds S --hours H]` compara scripts com a admissão real, num modelo de CPU repartida; não prova o efeito na máquina.

## Escopo herdado, move na faixa rápida e vaga rápida ociosa

- O freio só congela (`cgroup.freeze`, `memory.high`) o escopo que é do próprio job: nunca um que contenha o wrapper ou quem pausa (fila dentro de fila herda o escopo do job de fora). Sem escopo próprio, pausa por SIGSTOP na árvore. Escopo do job congelado sem marcador de pausa desta fila é descongelado pelo wrapper e gravado no `brake.log` (`thaw`).
- `move <pid> up|down|top|bottom|to N` também reordena a faixa rápida (campo `fastAt` do job), sem entrar na ordem pesada.
- Job rápido ocioso (`tune.idleS` sem CPU) deixa de contar nas vagas rápidas e volta a contar se usar CPU; ninguém é morto por isso.
- Testes: `python3 e2e/correcoes.py`, `bash e2e/fila-dentro.sh` (dentro de um job da fila real).

## Peso de CPU: fila, agentes e CI (cgroup v2, drop-ins reversíveis)

- Causa: o controlador `cpu` para em `user.slice` (só `memory pids` delegados ao `user@<uid>.service`). Fila, agentes e app ficam num grupo só e dividem a CPU por `nice`; a fila roda em nice 10 e recebe ~1/9 de um agente em nice 0. Medido com 2 laços nice 0 no mesmo núcleo: 133 s em nice 10 contra 8,7 s com o slice da fila em peso 400 (7,5 s sozinho).
- O CI em Docker fica em `system.slice`, que divide a raiz com `user.slice` em 100:100. Peso em contêiner (`--cpu-shares`) só reordena dentro de `system.slice`; para o CI ceder, ele precisa de um slice próprio na raiz.
- `brake.cpuWeight` (painel, padrão 400): `CPUWeight` do `vpsheavy.slice`, aplicado junto com o `MemoryHigh`. Os slices dos agentes (`orca_ptys_*`) e o `app.slice` ficam em 100. Sem o passo 1 a chave não tem efeito.
- Contêineres em outro slice na raiz (`--cgroup-parent=<x>.slice`) continuam em "fora da fila" e no freio.

### Passo 1: delegar `cpu` ao usuário (vale na hora, sem reiniciar o `user@`)

```sh
U=$(id -u); D=/etc/systemd/system/user@$U.service.d
sudo -n mkdir -p $D && printf '[Service]\nDelegate=cpu cpuset io memory pids\n' | sudo -n tee $D/vps-heavy-cpu.conf
sudo -n systemctl daemon-reload && systemctl --user daemon-reexec
systemctl --user set-property --runtime vpsheavy.slice CPUWeight=400   # a fila faz isso a cada job; é o que liga o cpu no user@
cat /sys/fs/cgroup/user.slice/user-$U.slice/user@$U.service/cgroup.subtree_control   # deve ter cpu
```

Desfazer: `systemctl --user revert vpsheavy.slice && sudo -n rm $D/vps-heavy-cpu.conf && sudo -n systemctl daemon-reload && systemctl --user daemon-reexec` (para a fila não religar: `brake.cgroup` false, ou versão sem `cpuWeight`).

Medido em 18/12 00:49–00:57 (PSI cpu 65–80%, CI rodando): 2 processos de CPU fixa pela fila, rodadas intercaladas. Parte de um núcleo recebida por processo: 0,21–0,62 (mediana 0,38) sem cpu delegado; 0,54–0,80 (mediana 0,63) com. Pares seguidos: 22,7→15,8 s, 13,8→10,9 s, 16,0→11,2 s. Peso 100 e 400 deram o mesmo nessa hora: o ganho veio de tirar a disputa por nice.

### Passo 2: CI num slice de peso baixo (só com o OK do dono do CI)

```sh
printf '[Slice]\nCPUWeight=50\n' | sudo -n tee /etc/systemd/system/ci.slice && sudo -n systemctl daemon-reload
```

O script do CI cria os contêineres com `docker run --cgroup-parent=ci.slice ...`. Runners de serviço: drop-in `[Service]\nSlice=ci.slice` (vale no próximo início do runner; não reinicie job em andamento). Sob disputa o CI recebe 50/(50+100+100) da máquina; sem disputa usa toda a CPU livre.
Desfazer: tirar a opção do script, `sudo -n rm /etc/systemd/system/ci.slice && sudo -n systemctl daemon-reload` (contêineres em andamento terminam no slice antigo).

## Tempo total das tarefas e Mac sem PSI (18/12/2026)

- **Simulação com a VPS real** (`e2e/sim-cpu.py --outside`): CI no `system.slice`, agentes e app no `user.slice` em nice 0, fila no `user.slice` em nice 10 (o `user@` não tem o controlador `cpu` delegado: a fila disputa com os agentes só pelo nice). Cada job pede o p90 da CPU da mesma chave; pedindo mais do que recebe, perde `--thrash`. Mede o tempo total (soma de fim − chegada de cada tarefa). Rode com `PYTHONHASHSEED=0` e uma cópia fixa do `history.jsonl` (o arquivo vivo muda a janela a cada job e o resultado não se repete).
- **Resultado** (12 h do histórico, thrash 0,25, 3 sementes; cenário real: agentes 0,5–3, CI 2–6 com 50% sem CI; cheio: agentes 1–4, CI 3–6,5 com 40% sem CI), horas de tempo total por semente:

|                         | real                  | cheio                              |
| ----------------------- | --------------------- | ---------------------------------- |
| antigo (antes de 313-2) | 158,8 / 192,3 / 174,6 | 448,2 / 505,4 / 423,4              |
| instalado (313-2)       | 152,0 / 148,5 / 174,2 | 428,1 / 394,3 / 453,8 (pior na 3ª) |
| `ageS` 7200 (este)      | 132,8 / 136,0 / 141,6 | 338,9 / 354,6 / 339,4              |

Mediana da volta: 21,7 → 13,2 min (real) e 59,9 → 41,9 min (cheio); p90 66 → 60 e 198 → 130 min; PSI médio 8,6 → 5,3 e 15,9 → 12,9; tempo com a fila pedindo mais de 1,25× o que recebe 31% → 22% e 56% → 48%.

- **Com o cpu delegado** (`--qweight 400`, mesmo cenário real, 3 sementes): `ageS` 1200 → 129 h (137,4 / 130,8 / 117,7); `ageS` 7200 → 122 h (125,9 / 126,5 / 113,4), mediana da volta 11,5 → 10,1 min. A política continua certa, e o peso sozinho baixa de 137 para 122 h.
- **O que mudou:** `ageS` 1200 → 7200: o curto passa à frente do pesado que chegou há menos de 2 h (antes 20 min). Fila longa com o pesado à frente era o que alongava o tempo total.
- **Testado e descartado:** limitar a CPU pedida pela fila à que sobra dela (máquina − CPU de fora): a fila fica ociosa quando o CI para e o tempo total sobe 30–100%. `ageS` 14400 ganha um pouco mais no cenário cheio, mas deixa um pesado esperar 4 h.
- **Mac (sem PSI):** `cpu_psi()` usa a carga por núcleo (`os.getloadavg()[0] / núcleos`): até `macLoadOk` (1,0) vale 0, a partir de `macLoadHigh` (2,0) vale 100 (`slowPsi` 60 = 1,6 por núcleo; no `brake.log` do Mac, a partir de 1,5 por núcleo o freio ligado passa o calmo). A lentidão também liga pelo ritmo: pesado conhecido mediano acima de `macSlowPace` (1,5) vezes o p50, com CPU recebida baixa. Lentidão só pelo ritmo não cria regra de carga. Alívio e regras passam a atuar. Limite: a volta do nice 19 para 10 falha no Mac sem `sudo -n`; o job segue em 19 até acabar.
- **Desfazer:** no painel, `ageS` 1200 e `macLoadOk`/`macLoadHigh` altos (ex.: 99/100) desligam o efeito; ou reinstale o script anterior (`~/.local/bin/vps-heavy.antes-*`).

## Entrada pela CPU real e job sensível a tempo (noite de 18/12/2026)

Incidente: o portão do site (e2e com supabase local, sem histórico) entrou com 11,6 de 12 núcleos ocupados pelo mínimo garantido (`n < guaranteeJobs`) e com estimativa de 1,97 núcleo. Depois entraram mais pesados com a máquina em 93–98% (carga 30–42). Ele rodou 272 min e gastou ~870 núcleo-min (o normal: 150–260).

- **CPU real**: a admissão usa o maior entre o instante (`/proc/stat`, nice incluso) e a média móvel (`cpuAvgS`). Carga por núcleo ≥ `admitLoadPerCore` com PSI de CPU ≥ `admitPsi` é fila de CPU real: nenhum pesado entra. O mínimo garantido (`minRun`, `guaranteeJobs`) não passa mais por cima da CPU; só o piso (nada da fila rodando) segue deixando entrar um.
- **Memória de quem não tem histórico (23/12/2026):** vale o p90 (`tailPct`) das últimas execuções do mesmo programa pesado nesta máquina, achado no comando, nos scripts que ele chama (dois níveis) ou numa variável. Cada execução grava em `prog` o maior processo no pico; interpretador e shell não ensinam. Sem parecido, o palpite é `unknownMB`; com a memória livre abaixo do p90 do que os desconhecidos usaram aqui, o job espera. Nada pesado rodando: ele entra sozinho. O `ls` mostra `(usa N G)` quando o job passa da previsão. Teste: `python3 e2e/memoria-parecida.py [script]`.
- **Sem histórico**: a estimativa usa os parentes (mesmo projeto e prefixo) e, sem eles, o mesmo script na mesma pasta (`bash -lc` com texto que muda; falha no fim também mede o custo). A CPU é o maior entre o percentil `cpuPct` deles e `unknownCpu`. Rodando, a necessidade de um job é o maior entre a estimativa e a média que ele já usou: quem passa da estimativa sobe a reserva.
- **Sensível a tempo** (`sensitiveRx` como ponto de partida; aprendido quando o núcleo-min maior da família passa de `sensitiveInflate` × a mediana): enquanto um roda, nada entra se a soma das necessidades passar dos núcleos; ele roda em `sensitiveNice` e não é escolhido pelo alívio.
- **Lentidão pelo ritmo na VPS**: com fila de CPU real, decorrido ÷ p50 da família (ou núcleo-min ÷ o normal) acima de `slowPace`, na mediana ou em um job sensível, liga a lentidão.
- Testes: `python3 e2e/cpu-reserva.py [script]`.

## Job em leque e CPU real (noite de 20/12/2026)

Incidente: um `node --test` abriu 11 processos (concorrência padrão = núcleos − 1). A fila o contava pela estimativa (2,75 núcleos), a carga foi a 39–45, a sobrecarga crítica barrou 8 jobs de 1 núcleo e o `brake.log` culpou o disco (0,52 contra 0,23 da "cpu-fila", que usava a estimativa).

- **CPU real:** a CPU do job (`cpuNow`) é o maior entre a árvore e o `cpu.stat` do escopo. Filho de vida curta (`node --test`, `vitest`) some entre dois `ps`; o escopo não perde nada.
- **Espalhamento (`spreadLimit`, ligado):** ao começar, a fila exporta a parte do job (`procsPerJob`) nestes nomes, e só nestes: `VPS_HEAVY_CPUS`, `VITEST_MAX_WORKERS`, `VITEST_MAX_THREADS`, `VITEST_MAX_FORKS`, `TEST_MAX_WORKERS` (vitest e jest), `E2E_WORKERS` (playwright) e `TEST_CONCURRENCY` (node --test). Os projetos leem um destes nomes nos próprios configs. O valor que o dono já definiu vale. `node --test` digitado no comando ganha `--test-concurrency=<parte>` (`NODE_OPTIONS` não aceita essa opção). Script chamado por dentro não é reescrito: o limite abaixo cobre.
- **Limite (`cpuCap`, ligado; `capTol` 1,25; `capHoldS` 60):** com fila de CPU real (`cpu_queued`) ou sobrecarga crítica e alguém esperando, o job que usa mais que `capTol` × a parte, e ao menos 1 núcleo além dela, recebe `CPUQuota` = a parte no escopo (`systemctl --user set-property --runtime`, precisa do cpu delegado, passo 1 acima). A admissão conta o job pela cota. Ela sai quando ninguém espera CPU, quando o job não a usa toda e sobra CPU, ou quando a chave é desligada. Nunca recebem cota: job que casa `sensitiveRx` (e2e, playwright: a cota estouraria os timeouts) e job com contêiner. Exceção (21/12/2026): processo de build na árvore do job (`capBuildRx`: gradle, clang, cmake, ninja, `expo export`, make...) recebe a cota mesmo assim. O contêiner só conta quando a árvore roda docker, supabase ou podman como comando: uma URL `*.supabase.co` no script de build não marca o job. `spread_limit` também exporta `CMAKE_BUILD_PARALLEL_LEVEL` e `MAKEFLAGS=-j<parte>` (o que o dono escreveu vale), para o NDK seguir a parte. `brake.log`: `cap` (pid, CPU usada, parte) e `cap-end`; `ls`: `[CPU limitada a N]`.
- **Cota só sem CPU ociosa (`cpuFreeCores`, 0 = 1/8 dos núcleos, ao menos 1; 22/12/2026):** a cota só entra com menos núcleos ociosos que isso (`/proc/stat`, instante e média `cpuAvgS`). Com o dobro, depois de `capHoldS`, ela sobe pelo que sobra (`cap-raise`); não sai de uma vez, porque o job tomaria tudo e a cota voltaria. Desce à parte quando a máquina enche de novo ou quando chega um job que precisa de CPU. Só conta quem espera CPU (`CPU_WAITS`): vaga de e2e, trava e memória não. `--priority` e projeto com prioridade só cedem a outro com prioridade. Depois de sair, a cota não volta antes de `capHoldS`. A tarefa parada pela cota conta na PSI do kernel como esperando CPU; com cota em uso e núcleos ociosos, `cpu_psi` devolve 0, e isso vale para lentidão, freio, faixa rápida, sobrecarga crítica e medição. Caso que motivou: um build `--priority` preso a 3 núcleos com metade da máquina ociosa.
- **Teste de tela pelo processo vivo (`screenRx`; 22/12/2026):** só fica sem cota o job que tem agora um processo de Playwright, Cypress, emulador ou parecido (escopo ou árvore; processo de contêiner não conta, porque a cota não o alcança). Navegador sozinho conta só com contêiner ou palavra do `sensitiveRx` (render usa navegador e segue com cota). Palavra no script não conta mais. O teste de tela começou: a cota sai na volta seguinte e não retorna por `capHoldS`. A conta usa a CPU do escopo (`cpuNow` − `cpuBox`), porque a cota não alcança contêiner. Incidente: o 1503822 usou 7,73 núcleos com parte de 3, porque o script citava "e2e". O 1487430, sem a palavra, foi limitado.
- **`node --test` chamado por dentro de um script:** `NODE_OPTIONS` não aceita `--test-concurrency` (Node 22.23.5: erro 9). Com a cota já posta, o Node lê o cgroup e abre menos processos (300%: 2 em vez de 11). Quem já estava aberto só fica mais lento. No Mac não há cota.
- **Disco de fora não trava a fila (`critIoPsiAny` 60; 22/12/2026):** na sobrecarga crítica, na porta dela e na pressão da faixa rápida, a PSI de E/S só conta quando a fila faz ao menos metade da gravação (`ioShare`). A partir de `critIoPsiAny` ela conta seja de quem for; sem medida fresca, também. Gravação em contêiner conta como de fora. Incidente: fstrim e restic travaram toda admissão com IO PSI 30% e 3,5 núcleos livres.
- **Porta da sobrecarga (`critDoorLoadPerCore`, 6 por núcleo; 0 desliga; 22/12/2026):** sobrecarga crítica só de CPU, com 1 ou 2 jobs da fila acima da parte (ou já com cota): entram 1 curto (faixa rápida, ou histórico confiável até `shortMaxS`) e 1 `--priority` por vez, se cabem na memória e no teto. Fecha com E/S a partir de `critIoPsi`, travamento (latência, memória, swap), freio que não é só de CPU, carga acima do limite, culpado que é teste de tela, ou sem medida fresca. Testes: `cpu-teto.py` e `fast-lane.py`.
- **Diagnóstico:** o `slow-case` soma a CPU real, aponta o culpado (job acima da estimativa com metade ou mais da CPU da fila) e, com culpado, não aprende regra geral: a regra barraria todos e o limite já age nele.
- **Uma conta só (`procsPerJob`, 0 = pela máquina: raiz dos núcleos, no mínimo 2):** cada pesado recebe `procsPerJob` processos (limite injetado e parte da cota). Pesados que sempre cabem = (núcleos − 1) ÷ `procsPerJob`; o orçamento de processos é isso × `procsPerJob`. O teto conta processos: cada pesado vale a CPU dele (estimada, ou a medida quando passa), arredondada para cima, de 1 até `procsPerJob`. Um tsc de 1 núcleo ocupa 1; um job em leque ocupa a parte inteira. O teto de jobs é o orçamento, sem passar do limite de memória. Vagas rápidas (padrão de `fast-slots`) = os núcleos que sobram. 12 núcleos: 3 processos, orçamento de 9 (3 em leque, ou 1 em leque + 6 de 1 núcleo), 3 rápidas. `ls` diz `teto de 9 processos dos pesados: 9 em uso, este precisa 1`. `vps-heavy slots N` (teto fixo do dono) conta só jobs. `fast-slots N` segue valendo.
- **O Orca vê o mesmo teto:** `computed.json` publica `slots` = os jobs que cabem agora (rodando + processos livres, o próximo contado como 1) e `minJobs` = os pesados que sempre cabem. O Orca não concede mais vagas que o script; com o orçamento cheio, o próximo job fica na fila do Orca e pode ir ao Mac.
- **Grupo e2e (`endToEndGroupRx`):** o comando e os scripts citados (`bash sessao.sh`) entram no grupo `e2e` quando casam. Caminho de fonte ou dado citado como argumento (`eslint e2e/x.e2e.ts`) não conta; arquivo executado (`node e2e/x.js`) e script `.sh` contam. Vazio desliga; grupo pedido pelo dono vale.
- **E2E simultâneos (`endToEndMax`, 0 = automático; 21/12/2026):** os que rodam mais quantos ainda cabem nos núcleos permitidos agora, na RAM e, no Mac, na VM do Docker, pelo uso por e2e do histórico; mínimo 1. O histórico também compara a mesma tarefa sozinha e junto de outro e2e (`endToEndProofN` execuções juntas, ao menos): mediana acima de `endToEndSlowMax` × a de sozinha volta a um por vez. Na VPS (`endToEndNeedProof`), sem prova de que juntos andam bem, fica um por vez. Só conta como prova a execução gravada com `group: e2e`. Job de simulador ou emulador (`simUseRx`, `macLockRx`): um por vez. A conta fica em `e2e-stats.json`. Teste: `python3 e2e/mac-mao-dupla.py [script]`.
- **E2E com a mesma porta não rodam juntos (24/12/2026):** a fila mede as portas TCP que os processos do e2e escutam (`ss` ou `lsof`, a cada amostra) e grava `ports` no histórico. Ao entrar, o job recebe as portas que o mesmo comando abriu; sem elas, as do mesmo script com as mesmas variáveis. A variável com nome de porta (`E2E_PORT=4791`) faz parte da conta: com outra porta, os dois rodam juntos. As do terminal e do editor (`ORCA*`, `CLAUDE*`, `VSCODE*`) não contam. Porta que muda de uma execução para outra não conta. Dois do mesmo script ainda não medido rodam um por vez. Vale na VPS, no Mac e na escolha de host; o `ls` diz a porta e o job. Limite: dois scripts diferentes, nunca medidos, ainda podem colidir na primeira vez; porta de contêiner não é vista. Teste: `python3 e2e/portas.py [script]`.
- **Gradle pela fila:** `GRADLE_OPTS` ganha `-Dorg.gradle.daemon=false -Dkotlin.compiler.execution.strategy=in-process -Dorg.gradle.project.kotlin.compiler.execution.strategy=in-process -Dorg.gradle.workers.max=<parte>` (a propriedade de projeto vai no `GRADLE_OPTS`: variável com ponto no nome some no `sh`); o que o dono escreveu vale. O build inteiro (clang do NDK incluso) fica no escopo: o `cpu.stat` mede e o `CPUQuota` limita; nenhum daemon sobra depois. Daemon de fora ocioso (`gradleDaemonRx`, CPU abaixo de `outsideCpuPct`) não ocupa vaga só pela memória.
- **Histórico sem a máquina lotada (`histPsiMax` 60, `histLoadPerCore` 2,0, `histCutoffTs` 0):** cada execução grava `psiAvg`, `lpcAvg`, `lpcMax`; a CPU típica (estimativa por família e teto automático) ignora as lotadas (todas lotadas: usa todas). Linha antiga sem a carga, mais velha que `histCutoffTs`, conta como lotada.
- **1 processo vai à faixa rápida (`oneProcRx`):** comando que só roda tsc, eslint, `expo lint`, prettier, oxfmt, oxlint ou biome (com `cd`, `echo` e afins em volta) entra na faixa rápida sem depender de histórico. Também não é rebaixado por `fastMaxS`.
- **Lentidão só com falta de CPU (`slowCpuMax`, 0 = os núcleos):** a máquina lenta, o freio só de CPU, a fila de CPU e a regra aprendida de carga (`load-*`) seguram um pesado só quando a CPU usada mais o job passa de `slowCpuMax`. A PSI de um job em leque preso na cota não segura mais a fila. O teto de processos (pelas estimativas) também cede quando a CPU medida tem lugar para o job, e o `slots` que o Orca vê conta esses núcleos livres. A faixa rápida só sofre pressão de CPU ou de E/S (`fastPressureIoPsi`) sem núcleo livre; o `ls` do job rápido mostra o motivo real dele (pressão, sobrecarga, docker exec) ou `espera a vez na faixa rápida`, nunca a ordem dos pesados. A razão e o ritmo da lentidão ignoram os jobs com cota.
- **Previsão (`paceAfterS`, `paceRx`, `etaTailPct`; 21/12/2026):** o job que escreve `n/total` na saída é previsto pelo próprio ritmo depois de `paceAfterS`; o preparo antes da 1ª contagem fica fora. Sem isso, o `ls` e o aviso ao enfileirar dão uma faixa: o erro real das estimativas anteriores (real ÷ estimado, por número de amostras), só com as que duraram mais do que o job já rodou. Quem passou de tudo o que se conhece fica sem número. Para ter ritmo, o script precisa repassar o progresso à saída dele (o que vai só para um log próprio a fila não vê). `ls --json`: `etaRangeS`, `durRangeS`, `etaBy` (`ritmo` ou `histórico`).
- **`ls --json` em cache (`lsCacheS`, 3 s):** o começo do arquivo é shell. `ls --json` repete a saída de há menos de `lsCacheS` segundos sem abrir o python (compilar o script custava 0,5 s por chamada). Com 0, o cache fica desligado. No estado de teste, ele só liga com a chave escrita.
- **Regra aprendida só culpa a fila (21/12/2026):** só vira regra o caso com 2 ou mais pesados e com a CPU da fila acima da CPU de fora (`cpu-fora` nunca). O gatilho nunca fica abaixo do limiar de lentidão da máquina (`slowPsi` para CPU, `slowIoPsi` para disco), ao aprender e ao usar; regra antiga de 1 pesado não segura. Incidente: `io-12c` (IO PSI 5%, 1 pesado) e `load-12c` seguraram a fila com a carga vinda de agentes de fora.
- **Regra aprendida pelo que os dados sustentam (21/12/2026):** o limite de `load-*` e `io-*` é a mediana dos últimos 20 casos, não o menor já visto. Rodou no limite sem lentidão por `slowReleaseS`: o limite sobe 5 pontos; dano novo desfaz. A regra de disco só nasce e só vale quando a fila faz ao menos metade da gravação da máquina (`ioShare` em `slow.json`), e só segura job que grava em disco (`wMBs`, medido no histórico; sem medida, passa). Nenhuma regra vale abaixo do mínimo garantido (`slowKeepCores`), e entrega com núcleo livre não espera por regra. O motivo mostra o limite que vale e o valor de agora. Regras `load`/`io` de antes (versão 2, inclusive as anuladas com `hw: [0,0]`) são ignoradas e saem do arquivo sozinhas.
- **Reserva para o 1º da fila (`starveS`, 0 = a duração típica dele; noite de 21/12/2026):** o 1º que espera CPU, vaga ou memória há mais que o limite reserva a vaga. Só espera quem atrasaria a entrada dele (`ls`: `vaga reservada para o job N`): passa quem termina antes da hora prevista dele ou cabe ao lado, pela mesma janela e pelos mesmos prazos do `--priority` abaixo (23/12/2026). Medição e exclusivo esperando seguram todo pesado, como antes; a faixa rápida de 1 processo continua, e o resto da faixa rápida também, enquanto houver vaga rápida livre (ela usa os núcleos dela). No `decisions.jsonl`, o pid do job que reserva vai em `by`. Espera por grupo, trava, regra ou combinação não reserva.
- **CPU reservada para o 1º `--priority` (`prioReserveMaxS` 3600, `prioReserveGraceS` 300, `prioReservePauseS` 600; 22/12/2026):** o 1º `--priority` que espera só CPU ou vaga reserva na hora. A fila calcula a hora mais cedo em que ele cabe, pelos jobs que rodam. Outro job, pesado ou rápido, mesmo `--priority`, só entra se o histórico confiável (p90) mostra que termina antes, ou se os dois cabem juntos nessa hora. A hora é refeita a cada volta (23/12/2026: a promessa feita num vale de CPU não fica valendo depois dele). Job rodando que estourou o p90 conta pelo que o histórico mostra que ainda falta a quem passou daquele ponto. A reserva solta em `prioReserveMaxS`, ou `prioReserveGraceS` depois da hora prevista se nenhum job rodando explica a espera; a fila anda por `prioReservePauseS` e ele reserva de novo (`brake.log`: `prio-off`). Não reserva quem está preso em grupo, e2e, trava ou regra, ou indo ao Mac; preso por memória ou maior que a máquina, só depois do limite do `starveS`. Estado em `prio.json`. Na subida, um job rápido sem histórico reserva no máximo a parte de uma vaga rápida. Teste: `python3 e2e/prioridade.py [script]`.
- **Regras de antes do teto por processos não valem:** regra aprendida sem `"v": 2` (de antes do teto por processos e da CPU real) ou aprendida antes de `histCutoffTs` é ignorada. Ela some do arquivo quando a fila aprende a próxima.
- **Reserva dos rápidos no cgroup (`fastReserve`, desligada):** ligada, os pesados rodam em `vpsheavy-pesada.slice` com `CPUQuota` = teto × `procsPerJob`.
- **`move-host`:** espelho recusado mostra o motivo (trava do simulador, memória, `macDeny`...) em vez de "não ficou pronto".
- Testes: `python3 e2e/cpu-teto.py [script]` (com `systemd-run --user`, também a cota real e a CPU do escopo), `python3 e2e/cpu-reserva.py [script]` (teto por processos e o teto que o Orca vê), `python3 e2e/mac-rota.py [script]`.
