# Fila nativa: execução local e no Mac

Nota do papel B. Contrato de tipos: `src/shared/job-scheduler/job-scheduler-types.ts`. Código: `src/main/job-scheduler/`.

## Como o fork alcança as máquinas hoje

- **VPS (local do scheduler):** o main roda o comando com `runProcess` (`@orca/process-host`) ou `child_process`, sem terminal.
- **Mac:** dois caminhos já existentes.
  1. **ssh por alias** (o `vps-heavy move-host <pid> <peer> <cwd>` usa `peers` do script; a VPS alcança o Mac pelo túnel reverso/alias ssh). É o caminho de execução de comando sem UI: `ssh <alias> -- sh -lc '<cmd>'`.
  2. **Ambiente pareado** (`orca --environment <nome> ...`, `callRuntimeEnvironment` em `src/main/ipc/runtime-environments/requests/`): RPC `terminal.create` (com `command`), `terminal.wait` (`for: 'exit'`), `terminal.read`, `terminal.close`. Serve para comando visível num terminal do Mac, mas não devolve código de saída nem métricas e depende de worktree; por isso é o plano B.
- Não existe RPC genérica de "executar processo" no host pareado. O executor remoto fala por um `RemoteTransport` (padrão: ssh); trocar o transporte não muda o resto.

## Saída, código, cancelamento, métricas

| Item                | Local                                                                        | Mac (ssh)                                                              |
| ------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Saída               | pipes stdout/stderr, cauda limitada (`maxOutputBytes`)                       | idem, via stdout do ssh                                                |
| Código de saída     | evento `close`                                                               | código do ssh (255 = conexão caiu → `host-lost`)                       |
| Cancelamento        | SIGTERM no grupo, SIGKILL após `killGraceMs`                                 | mata o ssh; o remoto roda com `-tt`/grupo próprio e morre com a sessão |
| Pico de memória/CPU | `ps -eo pid,ppid,rss,pcpu` a cada `metricsIntervalMs`, soma da árvore do job | mesmo `ps`, executado pelo transporte no Mac                           |
| Disponibilidade     | n/a                                                                          | sonda `true` com `macProbeTimeoutMs`, cache `macProbeCacheMs`          |

## Falha do Mac no meio

O resultado do executor remoto distingue `exited` (o comando terminou, com qualquer código) de `host-lost` (ssh caiu, sonda falhou, timeout de conexão). `host-lost` devolve o job à fila com `host: 'vps'` e `attempt + 1`; nunca vira falha do comando. Um job que terminou com código ≠ 0 não é refeito.

## Parâmetros (todos editáveis)

`ExecutionSettings` em `src/main/job-scheduler/execution-settings.ts`, com padrão razoável: `macAlias`, `macProbeTimeoutMs`, `macProbeCacheMs`, `metricsIntervalMs`, `killGraceMs`, `maxOutputBytes`, `maxHostLostRetries`, `shell`.
