#!/usr/bin/env bash
# Mac -> VPS tunnel for 9router: local 127.0.0.1:20128 -> VPS 127.0.0.1:20128. No secrets here.
# Env: NINE_ROUTER_SSH_HOST (required, ssh alias or user@host of the VPS),
#      NINE_ROUTER_SSH_KEY (default ~/.ssh/id_ed25519_9router, the dedicated key).
set -euo pipefail
host="${NINE_ROUTER_SSH_HOST:?set NINE_ROUTER_SSH_HOST to the VPS ssh alias or user@host}"
key="${NINE_ROUTER_SSH_KEY:-$HOME/.ssh/id_ed25519_9router}"
exec ssh -N -i "$key" -o IdentitiesOnly=yes -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
  -L 127.0.0.1:20128:127.0.0.1:20128 "$host"
