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

| chave                | padrão                   | o que é                                          |
| -------------------- | ------------------------ | ------------------------------------------------ |
| `autoMax`            | `true`                   | `false` volta ao teto fixo                       |
| `minJobs`            | 60% dos núcleos (mín. 2) | piso: CPU cheia não desce abaixo                 |
| `maxJobs`            | `64`                     | teto do ajuste, além do `vps-heavy slots`        |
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

Só vai ao Mac o projeto que já tem um clone do mesmo remoto em `macRoots`. A árvore como está (commits
sem push, alterados, novos não ignorados, deleções) é espelhada em `macMirrorRoot`; o clone original só
é lido; ignorados, `.env*` e chaves não vão; variáveis de ambiente também não. Dependências entram pelo
lockfile, só quando ele muda. Só vai verificação (teste, tipo, lint): deploy, release, build, instalação,
serviço desta VPS e simulador ficam. Arquivo pequeno de `/tmp` ou do home citado no comando
(`bash /tmp/x.sh`) vai junto (ver "Mac livre" abaixo). A fila manda quando preparar e rodar lá termina
antes de esperar aqui, e sempre que a VPS está sem vaga e o Mac livre (`macWhenVpsFull`). Falha de
preparo: espera na VPS e tenta o Mac de novo. Falhou no Mac: a VPS repete e vale o resultado dela; se
passar, esse comando não volta ao Mac por `macBadDays`.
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

## Freio de sobrecarga, cgroup, aprendizado e prioridade por projeto

Só Linux. Tudo vem de `native.json` (chave `brake`, vale na hora) e do painel (Configurações da fila > Freio).
`"brake": {"enabled": false}` liga/desliga o freio inteiro; desligado, o que estava pausado volta já.

**Instalar (nada disto foi instalado):** `cp ~/.local/bin/vps-heavy ~/.local/bin/vps-heavy.antes-freio && install -m 755 config/scripts/vps-heavy/vps-heavy ~/.local/bin/vps-heavy`.
Voltar: copiar a `.antes-freio`. O `orca-serve` precisa da versão nova para o painel, a prioridade na ordem e o teto sob freio; o script funciona sem ele.

- **Reserva (cgroup):** cada job roda em `systemd-run --user --scope` no slice `vpsheavy.slice` com `MemoryHigh` (= memória total − `memReserveMB`, só freia, nunca mata), `nice` (`nice`: 10) e `ionice -c2` (`ioNice`: 7). Filhos que escapam da árvore (daemon do gradle) ficam no escopo, e a memória/CPU do job passam a medir o escopo inteiro (corrige a estimativa baixa). Falha do systemd: roda o comando puro.
  - **Não cobre:** `CPUWeight`/`IOWeight` de verdade (o systemd do usuário só recebe `memory` e `pids`; liberar `cpu io` pede `Delegate=` em `user@.service.d` e reiniciar a sessão); contêineres docker, serviços systemd e processos de outros hosts ficam fora do escopo.
- **Freio:** sobrecarga sustentada (`sustainS`) = PSI de CPU (`cpuPsiHigh`), memória, disco, memória livre (`freeMemMB`) ou carga por núcleo (`loadPerCore`). Faz duas coisas: para de admitir (também o que o Orca já concedeu) e pausa, uma vez a cada `pauseGapS`, o job menos importante (o mais novo; projeto prioritário por último). Pausa = `cgroup.freeze` (ou SIGSTOP na árvore). Retoma, um por vez, quando tudo fica abaixo dos limiares baixos por `relieveS` (histerese). **Freio só de CPU** (motivos `CPU`/`carga`, nada mais) nunca barra o mínimo garantido (`guaranteeJobs`, padrão 4) se a memória cabe, e solta sozinho quando a CPU fica abaixo de `cpuPsiHigh` por `bandReleaseS` (a faixa entre `cpuPsiLow` e `cpuPsiHigh` não prende mais). Memória, disco e swap barram sempre. O `ls` mostra o sinal, os limiares e quanto falta para soltar. Os três limiares e o mínimo também estão no painel do Orca.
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

- **Memória real (`macRealMem`, padrão ligado):** no macOS cada processo vale o `phys_footprint` (o número do Monitor de Atividade; conta memória comprimida e swap), lido por `proc_pid_rusage` no mesmo `ps` do laço (dezenas de ms). Job, histórico (`real: true`), reserva, vítima do freio e "fora da fila" usam esse número. Processo de outro usuário fica no RSS. A memória livre é a menor entre o `memory_pressure` e a conta do Monitor de Atividade (total − apps − fixa − comprimida). No Linux o PSS passa a somar o `SwapPss`, e o escopo do cgroup soma `memory.swap.current`.
- **Histórico confiável:** só conta execução com memória medida de verdade (PSS ou `phys_footprint`) e depois da última mudança dos arquivos citados no comando que casam `staleFileRx`. A faixa curta exige `shortMinSamples` execuções confiáveis; o piso do freio por carga de fora exige `knownSamples` (job sem histórico confiável espera). O Orca recebe só as confiáveis em `--est-samples`, e o piso dele exige estimativa de histórico com confiança média ou alta.
- **Família:** comandos parecidos só emprestam duração se têm as mesmas opções e o mesmo valor nas que mudam o custo (`costArgRx`): `--frame` não empresta para `--seq`, `--samples 16` não para `--samples 40`.
- **Curta que estoura (`shortOverrun`, 3x):** rodando há mais que max(`shortMaxS`, 3 × estimativa), volta a ser pesada: ocupa vaga, barra o piso e pode ser pausada.
- **Emulador esquecido (`simIdleH`, 6 h; 0 desliga):** emulador ou simulador fora da fila sem uso visto por esse tempo é desligado (`adb emu kill` ou `simctl shutdown`; sem eles, SIGTERM) e gravado no `brake.log` (`sim-off`). Uso = processo que casa `simUseRx` (adb cliente, maestro, xcodebuild...), job da fila de teste, ou trava de `macLocks` segura ou mexida dentro do prazo. A primeira vez que a fila vê o aparelho conta como uso. Roda no laço do freio e no `ls` com a fila vazia.
- **Duplicados (`dedupeIgnoreRx`, `reuseS`, `reuseRx`):** o mesmo comando, no mesmo cwd e no mesmo código (HEAD e árvore), que só muda `--workers`, `--reporter`, timeouts ou verbosidade roda uma vez: os repetidos esperam o primeiro e recebem a mesma saída e o mesmo código. Teste/checagem que passou há menos de `reuseS` (900 s) no mesmo código devolve o resultado gravado sem entrar na fila. Nos dois casos o stderr do pedido diz "igual ao job #X ... Não lance de novo", e o histórico grava `session` e `repeats` (contador por sessão em `repeats.json`).
- **Teto por sessão (`sessionMaxWaiting`, 4; 0 desliga):** sessão = o 1º ancestral agente (claude, codex...) do wrapper. Com o teto de jobs esperando atingido, o próximo da sessão espera fora da fila (avisa no stderr) e os das outras sessões passam à frente.
- **Freio aliviando:** com os sinais já abaixo do limiar e o freio esperando `relieveS`, o `ls` mostra "aliviando (motivo) ; solta em Ns" em vez de motivo vazio.
- **`move-host` para a cópia do `mac-job`:** além do clone achado pela varredura, aceita o caminho pedido se a raiz git dele fica dentro de `macRoots` e tem o mesmo remoto e o mesmo subdiretório (ex.: `~/DEV/.mac-wt/mj-*`). Outro remoto, fora das raízes ou outro subdiretório: recusa.

## Mac livre usado de verdade (incidente de 14/12/2026)

VPS com carga 33 e 10 esperando, Mac vazio, nada mandado para lá. Causas e o que mudou (painel: Mac; Admissão):

- **`/tmp` e home (`macCopyMaxKB`, 1024 KB):** arquivo comum citado no comando vai junto ao espelho, em
  `.git/vh-extra/` (o `git clean` não apaga), e o caminho é trocado no argv e dentro da cópia (também os
  caminhos do próprio repo, que viram o espelho). Fica na VPS: pasta, arquivo maior, caminho que não existe,
  saída (`-o`, `--output*`, `--outputFile=`), cara de segredo, e script que cita outro caminho daqui ou usa `$HOME`.
  O argv e o comando originais não mudam (a VPS repete com eles). `supabase`/`docker`/`localhost` seguem em `macDeny`.
- **Trava do simulador (`macLockRx`):** `macLocks` só barra o comando que casa a regex (simctl, emulador,
  maestro, xcodebuild...). Antes, simulador ligado barrava todo espelho.
- **Nova tentativa (`macPrepRetries` 6, `macPrepRetryS` 30 s, dobra):** preparo que falhou não desiste do Mac;
  o job espera na VPS e pede de novo, no mesmo lugar da fila (`orca queue lease --queued-at-ms`).
- **VPS cheia (`macWhenVpsFull`, lido pelo Orca):** sem vaga na VPS agora e Mac livre, o job conferido pelo
  script (`--mac-capable`) vai ao Mac já, na ordem. O Orca aceita o que o script conferiu mesmo fora da
  heurística dele (`bash /tmp/x.sh`).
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

Nunca toca: `reapProtectRx` (Orca, agentes, sshd, docker, OrbStack, runner, daemons do gradle/kotlin), emulador e
simulador (`SIM_PAT`, ficam com o `sim_sweep`), processo de outro usuário, o próprio reap e quem está dentro de um
job da fila (este só pela regra do job). Na regra do órfão girando, `reapProtectRx` vale sem distinguir maiúsculas e ignora a pasta
temporária citada (ela leva o nome do projeto). `reapWarnOnly` troca toda ação por aviso. Testes: `bash e2e/faxina.sh`.

## Medição por evidência, aprendizado e fila ociosa

- **`--alone`** é explícito: segura a fila até acabar, sem afrouxar. O que só casa `tune.strictRx` (texto) é "medição por texto" (`alone` + `aloneBy: "text"` no job): começa sem pesado rodando, mas só segura a fila enquanto há evidência de medição, isto é, um processo de `tune.measureRx` vivo na árvore do comando (a raiz não conta: ela carrega o texto), na árvore vigiada do hold ou nos contêineres que ele abriu. Sem evidência por `measureGraceS`, os outros entram; com evidência, ninguém novo entra e quem entrou durante a soltura é congelado (`pause`, por `medicao`) até a medição soltar a fila. Job que não dá para congelar (hold, já rodando antes) vira `meas.dirty` no `ls`.
- Prova de ausência: a leitura precisa ter menos de `measureFreshS`; sem leitura, leitura velha, job da versão antiga (sem `aloneBy`) ou docker na árvore sem escopo cgroup para olhar (macOS), a medição segura. O `tick` relê a árvore sob o `control.lock` antes de soltar.
- **Hold de medição** só solta depois de ter medido e ficar `measureProveIdleS` sem processo de medição e sem CPU. Nunca vira família comum.
- **Aprendizado** (`Q/learn.json`): job por texto que acabou com código 0 sem nunca ter evidência, ou que abriu hold de medição na mesma pasta (`measureLinkS`), grava a família; da próxima vez entra como comum (`loose`). Se aparecer evidência, desfaz. Desliga com `tune.measureLearn: false`.
- **Fila ociosa**: espera há mais de `idleCaseS` por strict, group, lock, combo, order, ramp, exclusive ou cap com memória (`idleCaseFreeMB`) e CPU (`idleCaseCpuShare`) sobrando vira um caso (`Q/idle-cases.json`, log em `idle-cases.jsonl`), no `ls` (`ociosa:`, `idleCases` no JSON) e avisado uma vez no stderr de quem espera. Só registra: nunca fura trava, grupo, freio nem `--alone`.
- **Medição esperando sem fim**: a medição (texto ou `--alone`) só começa com a fila vazia e fica no fim da ordem. Depois de `tune.strictWaitS` (padrão 1200 s; 0 desliga) a fila para de admitir pesado novo (motivo `strict` com `starve`; curto conhecido e faixa rápida passam) até ela começar. O detector de ociosidade avisa antes, em `idleCaseS`.
- Testes: `e2e/medicao.sh` e `e2e/medicao-espera.sh [caminho do vps-heavy]` (estado isolado).

## Reserva de núcleos para a medição

- **Um único escritor:** `vps-heavy reserve-daemon`, numa unit transitória do systemd (`vps-heavy-reserve`, nome fixo: só um) iniciada por `sudo -n systemd-run` a partir de uma cópia root-only do script em `/run/vps-heavy-reserve`. Nenhum wrapper muda cgroup. O tick de quem espera só dispara o daemon (sem esperar) quando há medição por texto esperando ou rodando e ele não responde.
- **O que ele faz a cada 2 s**, enquanto há medição com dono vivo: confina `tune.measureReserveUnits` (padrão `user.slice`, `actions.runner*`, `docker.service`, `containerd.service`; o root só aceita nomes dessa lista conhecida) aos núcleos do resto (`measureCpuShare` fica para a medição, núcleos físicos inteiros) com `systemctl set-property --runtime AllowedCPUs=`; prende o job da medição com `taskset -a`; e prende só os contêineres dela, provados por processo de `measureRx` dentro do cgroup do contêiner ou pelo nome de um `docker run` na árvore vigiada. **Contêiner de terceiro nunca é tocado.** Escreve `reserve.json` (`off|applying|active|undoing|failed`, heartbeat, `proven`, `intruders`, `dirty`, `why`) de forma atômica; só ele escreve.
- **Se alguma unit já tem `AllowedCPUs` de outro agente** (valor diferente do total e do dele), ele não reserva e o estado fica `failed` com o motivo. Sem medição por `measureReserveIdleS` (ou por SIGTERM, ou por `ExecStopPost=… reserve-undo` depois de SIGKILL) ele devolve todos os núcleos às units que confinou e confere em `cpuset.cpus.effective`; se não conseguir, fica `undoing` e tenta de novo. Tudo é `--runtime`: o reboot limpa.
- **Os wrappers só leem.** A fila só solta com `active`, heartbeat com menos de `measureReserveFreshS` e `proven` (a medição só alcança os núcleos reservados, conferido em `Cpus_allowed_list`). Enquanto a reserva não está `active`, ninguém novo entra e a medição não começa. Qualquer outro caso (sem sudo/Linux/núcleos, `failed`, daemon mudo por duas tentativas, job dentro de unit confinada, hold com medição fora de contêiner e fora dos reservados) é o modo exclusivo com `strictWaitS` e `measureHoldMaxS`, e o `ls` diz o motivo. Uma medição por vez; `--alone` explícito segue exclusivo.
- A admissão conta só o resto (teto e CPU ocupada pelas linhas `cpuN`); memória, freio e disco valem como sempre. Sob `HEAVY_STATE_DIR` a reserva só liga se `measureReserveUnits` estiver no native.json, e comandos simulados (`VPS_HEAVY_SYSTEMCTL`, `_DOCKER`) só valem nesse modo.
- `ls` mostra o estado da reserva e os "invasores dos núcleos reservados" (processo de fora da medição que gasta `measureIntruderPct` de um núcleo ali, de qualquer slice); só aparecem, nada é confinado por isso.
- Testes: `e2e/reserva-sim.sh` e `e2e/reserva-sim.py` (systemctl e docker simulados, sem carga, sem sudo); `e2e/reserva.sh` (cgroup de verdade, só slices `vhtestN*`) e `e2e/ruido-lh.sh` (Lighthouse sozinho e com vizinhos) são testes de carga: recusam sozinhos se há medição real rodando.

## Lentidão medida e calma do freio (tune.slow*, tune.flap*)

Com os jobs rodando recebendo menos que `slowRatio` da CPU normal da família (e PSI de CPU acima de `slowPsi`) por `slowSustainS`, a admissão não aceita pesado novo até a máquina aliviar (`slowRatioOk` ou PSI abaixo de `slowPsiOk`, por `slowReleaseS`). `slowKeepJobs` pesados e o curto conhecido sempre passam. O freio que liga de novo dentro de `flapWindowS` segura a admissão por uma calma que dobra (`flapHoldS` até `flapHoldMaxS`). O `ls` mostra o motivo, o que falta e, em vez de um número chutado, a condição quando não há previsão. `waitNoticeS` avisa uma vez quem lançou. `macCheck` confere o Mac (travas, simulador, freio, memória) antes de espelhar e antes de iniciar. Teste: `python3 e2e/lentidao-leve.py [script]`.
