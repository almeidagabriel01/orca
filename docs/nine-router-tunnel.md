# 9router tunnel (Mac)

9router runs on the VPS (`127.0.0.1:20128`, user service `9router`). Chats using the "9router" provider
need that port on the Mac's own `127.0.0.1:20128`. The key is never in this repo or in the tunnel: Orca reads
it from `~/.9router/api-key` (chmod 600) on the host only.

## Run it

```sh
export NINE_ROUTER_SSH_HOST=<vps-ssh-alias>        # ssh alias or user@host
export NINE_ROUTER_SSH_KEY=~/.ssh/id_ed25519_9router   # dedicated key (default)
config/scripts/fork/nine-router-tunnel.sh
```

Restrict the dedicated key on the VPS to the forward, e.g. in `authorized_keys`:
`restrict,port-forwarding,permitopen="127.0.0.1:20128" ssh-ed25519 AAAA...`.

## Optional: launchd (keeps it up)

Save as `~/Library/LaunchAgents/com.orca.nine-router-tunnel.plist`, set the two paths and host, then
`launchctl load -w` it:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.orca.nine-router-tunnel</string>
  <key>ProgramArguments</key><array><string>/path/to/orca-ref/config/scripts/fork/nine-router-tunnel.sh</string></array>
  <key>EnvironmentVariables</key><dict>
    <key>NINE_ROUTER_SSH_HOST</key><string>vps-alias</string>
  </dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
</dict></plist>
```

## UI warning

With 9router selected, the composer shows "9router unreachable on 127.0.0.1:20128" when the port does not
answer (probed every 15 s). Start the tunnel and it clears by itself.

## Agents and settings

"9router" (Claude Code) and "9router Codex" (Codex CLI) are their own agents in Settings > Agents and in the
"+" menu (as rows under Claude and Codex). Each starts the real CLI with the router's endpoint and the key
read from `~/.9router/api-key` on the machine that runs the terminal; the key is never in the command line.
Codex runs only as a terminal. The address is the `nineRouterBaseUrl` setting (Settings > Appearance > Status
bar; empty = `http://127.0.0.1:20128`); the Codex model is `cx/gpt-5.6-sol` unless the agent's Arguments name
one (`-m ...`).

## Limits on the status bar chips

The Claude and Codex chips Orca already shows take their 5h and weekly usage from the 9router
(`GET /api/usage/summary`) when it serves that account; otherwise they keep their native reading
(router down, option off, no match, or no windows: Codex has none today). No chip is added.

There is no shared account id, and the summary never carries an email (a label with `@` arrives
masked). So an account matches by provider plus the normalized name (lowercase, no accents or
punctuation) it has in both, and only when that name is unique on both sides. A masked, empty or
duplicated name never matches. Name the 9router connection like the Orca account to pair them.

While the 9router serves a saved Claude account, Orca does not also read that login natively
(the on-open read of inactive accounts skips it). The selected account's own poll is unchanged.
Settings > Appearance > Status bar > "9router limits" turns this off.
