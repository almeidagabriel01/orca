# Fork releases

This fork publishes its own macOS and Linux builds from `fork-main` and never touches upstream's
release pipeline. Installed fork builds learn about new versions from upstream (`stablyai/orca`)
but install only the fork's build of them, so an official build never replaces the fork's features.

## Version scheme

`<upstream version>-fork.<n>`, for example `1.4.271-fork.1`. The base is the upstream release the
fork is built on; `fork.n` counts the fork's own releases. Orca orders `1.4.271 < 1.4.271-fork.1 <
1.4.271-fork.2 < 1.4.272`, so a fork build counts as newer than the official build of its base and
keeps that build's data and settings (same app id and user data folder).

## Publish a version

1. Bump and commit on `fork-main`:

   ```sh
   node config/scripts/fork/fork-version.mjs                # 1.4.271-fork.1 -> 1.4.271-fork.2
   node config/scripts/fork/fork-version.mjs --base 1.4.272 # after merging upstream v1.4.272
   git commit -am "chore(release): 1.4.271-fork.2" && git push fork fork-main
   ```

2. Run `Fork release`: `gh workflow run fork-release.yml --ref fork-main -f publish=true`. It
   builds the macOS arm64 DMG and zip and the Linux x64 `.deb` and AppImage, then creates release
   `v<version>` with `latest-mac.yml` and `latest-linux.yml`. With `publish=false` it only
   attaches the files to the run; pushing to `fork-release-check` does the same. It refuses a version
   that is not `X.Y.Z-fork.N` or whose release exists. Release notes list the `feat`, `fix`/`perf`
   and `merge` commit subjects since the previous release.

## How updates reach the apps

The workflow bakes `ORCA_DESKTOP_UPDATE_REPOSITORY` (this repo) into the build. Every release
feed, download and build picker then reads this repo only.

On macOS the build is self-signed, and Squirrel.Mac installs only Developer ID builds. When the
fork has a newer release, the update button reads **Download fork build** and opens the release
page; download the DMG and drag Orca over the installed app. Nothing installs on its own.

When upstream has a newer stable release that the fork has not built yet, Settings → Updates and
the update card say "Orca X is out. The fork build is being made". If the open `upstream-sync` issue
names that version, or the latest `Fork upstream sync` or `Fork release` run failed, they say the
fork build failed and link to it instead. If `gh` is signed in, the app also dispatches the sync
workflow.

The Linux server package updates from this repo's `latest-linux.yml` like an official one.

## Upstream sync

`Fork upstream sync` (`.github/workflows/fork-sync.yml`) runs hourly and on demand. When
upstream's latest stable release is newer than the fork's base, it merges upstream `main` into
`fork-main`. A conflict on the `package.json` version line resolves to ours. The workflow then
typechecks (`pnpm tc`), runs the test files the fork adds or changes, bumps to
`<upstream>-fork.1`, pushes and starts `Fork release`.

Conflicts in `src/renderer/src/i18n/locales/*.json` and `mobile/src/i18n/locales/*.json` resolve
themselves (`config/scripts/fork/merge-locale-json.mjs`): union of keys, and a key both sides changed
takes upstream's value; a deletion on one side never removes a key the other still has. The two
React Compiler baselines and the `package.json` version line keep their own rules.

On a conflict or a failing check nothing is pushed or released. An issue labelled `upstream-sync`,
titled `Sync com o Orca original falhou: vX`, lists the upstream version and commit, the
conflicting files or the failed step, and the run link. A second failure for the same version
comments on the open issue. A later run that pushes vX, or finds `fork-main` already on it, closes
the issue, and so does any older open `upstream-sync` issue (the merge takes all of upstream `main`, so
it covers older versions); a newer issue also closes the older ones. The issue lists each conflict that
needs a person with how many fork commits touched the file since the last merge (above 0 means the file
is the fork's) and its latest subject. Every `gh` call acts on this repo through `GH_REPO`: the merge adds an `upstream`
remote, which `gh` would otherwise pick.

Every run also disables any active workflow other than `fork-release.yml`, `fork-sync.yml` and
`fork-ci.yml`, since workflows that arrive from upstream start out enabled.

Schedules run only on the default branch, so `fork-main` must be the default branch. GitHub runs
the hourly schedule only on a best-effort basis here: on 2026-11-24 it fired twice in 22 hours. So
the VPS also dispatches the sync every hour with a systemd user timer (`fork-sync-dispatch.timer`,
running `gh workflow run fork-sync.yml -R almeidagabriel01/orca --ref fork-main`), and an installed
app with `gh` signed in dispatches it when it sees a new upstream release. The concurrency group
queues overlapping runs.

A run with no newer upstream release exits in seconds: it compares versions through the API before
checking anything out, and the full-history checkout runs only when there is something to merge.

Each sync first re-enables `fork-release.yml` if anything disabled it, and says so in the run summary.

Before merging, a sync checks that `release/fork-next` (where fork work may wait before it reaches
`fork-main`) is already in `fork-main`. If it is not, nothing is merged, pushed or released, and the
`upstream-sync` issue says so: merge `release/fork-next` into `fork-main`, then run the sync again.
On 2026-11-24 a sync released `1.4.273-fork.1` from a `fork-main` that lacked that branch's work.

When upstream updates the Linux floor smoke step in `.github/workflows/release-cut.yml`, keep the
matching step in `.github/workflows/fork-release.yml` aligned (in particular
`ORCA_NODE_PTY_FLOOR_APT_MIRROR=http://azure.archive.ubuntu.com/ubuntu` and the `nick-fields/retry`
wrapper, since `archive.ubuntu.com` and `security.ubuntu.com` stall or fail to connect from x64
GitHub runners).

## CI do fork e verificações locais

A suíte completa de testes e checagens pesadas roda nos runners públicos gratuitos do GitHub Actions
(`.github/workflows/fork-ci.yml`), não na VPS:

- **Na VPS (desenvolvimento, sync e resolução de conflitos):** rode apenas `pnpm tc` (~45 s) e os
  testes direcionados dos arquivos do fork ou dos arquivos em conflito (`pnpm test <arquivo> --maxWorkers=2`,
  ~2–4 min). **Nunca** rode `pnpm check:changed` contra `origin/main` na VPS — o diff acumulado do
  fork varre mais de 1.000 arquivos e consome ~2 horas na máquina.
- **No GitHub Actions (`fork-ci.yml`):** roda automaticamente em `push` e `pull_request` para
  `fork-main`, no agendamento noturno diário (`0 6 * * *` UTC = 03:00 BRT) e sob demanda via
  `workflow_dispatch` (`mode: full | affected`, padrão `full`). Executa em paralelo em `ubuntu-24.04-arm`:
  - `typecheck` (`pnpm run tc`)
  - `lint` (`oxlint` e `oxfmt --check`)
  - `unit-tests` (suíte unitária completa em 8 shards paralelos; ou `unit-tests-affected` quando
    disparado com `mode=affected`)
  - `vps-heavy-e2e` (suítes Python em `config/scripts/vps-heavy/e2e/` e testes Vitest de
    `job-scheduler`)

Todos os jobs usam `if: github.repository != 'stablyai/orca'` para nunca rodarem no upstream.

## GitHub secrets

Add these under Settings → Secrets and variables → Actions, with `gh secret set NAME` or the web
UI. Never paste them into a chat or commit them.

| Secret                      | Value                                                                      |
| --------------------------- | -------------------------------------------------------------------------- |
| `FORK_MAC_SIGNING_P12`      | Base64 of a self-signed code signing .p12 (`base64 -i cert.p12 \| pbcopy`) |
| `FORK_MAC_SIGNING_PASSWORD` | Its .p12 password                                                          |
| `FORK_SYNC_TOKEN`           | Fine-grained token for this repo with Contents and Workflows write         |

`FORK_SYNC_TOKEN` is needed because `GITHUB_TOKEN` may not push merges that change
`.github/workflows`, and upstream changes them often. Without it those syncs fail at the push and
open an issue.

macOS ties permission grants (Screen Recording, Accessibility, Full Disk Access) to the signing
certificate, so every release must use the same one. A certificate needs no Apple account:
`openssl req -x509 -newkey rsa:3072 -nodes -days 9125` with `extendedKeyUsage=critical,codeSigning`,
then `openssl pkcs12 -export -legacy`. Keep the .p12 safe: secrets cannot be read back. A new
certificate costs one more round of permission prompts.

## Por que o sync conflita

Medido no merge de upstream v1.4.293 (fork-main em v1.4.292): upstream mexeu em 563 arquivos, o fork em
1087, e 44 arquivos foram tocados pelos dois; 18 conflitaram.

- **Catálogos de i18n (11 locales do desktop, 11 do mobile).** Upstream e fork acrescentam chaves na
  mesma região do JSON a cada release, então o merge textual do git conflita em todos os idiomas ao
  mesmo tempo. Era a maior parte dos conflitos (11 de 18 na v1.4.293, dezenas nas v1.4.291 e v1.4.292).
  Agora o workflow faz o merge por chave.
- **Telas de contas em `settings/accounts/**`** (apelidos globais, lápis de renomear, Antigravity),
  **`runtime-client-settings.ts`** e **`host-owned-settings.ts`**. O fork reescreveu partes de arquivos
  que o upstream também altera quase todo dia (contas, configurações, agent session). Esses não têm
  solução automática: o conflito é de lógica. Para reduzir, novas funções do fork devem ir em
  arquivos próprios do fork, com o mínimo de linhas nos arquivos do upstream.
- **Baselines gerados** (`react-compiler-*`, `main-blocking-helper-baseline.txt`) e a linha de versão do
  `package.json`: já tratados no workflow (pegar o do upstream e regenerar; manter a versão do fork).
- **Merge mais frequente não ajuda.** O upstream publica 1 a 3 releases por dia e cada merge já cobre
  ~90 commits; os arquivos em conflito são os mesmos, e cada merge a mais repetiria install,
  typecheck e testes, abriria mais issues e disputaria `fork-main` com os PRs dos workers.
- **Issue antiga ficava aberta** quando um merge era feito à mão (caso da v1.4.291): o workflow só
  fechava a issue da versão que ele mesmo empurrava.
