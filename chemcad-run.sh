#!/usr/bin/env bash
# chemcad-run.sh — serialized, copy-only ChemCAD runs on a named host profile.
#
# Usage:
#   chemcad-run.sh <master.ccsim on host> <snippet.ps1>
#
# Host profiles (CHEMCAD_PROFILE, default lg-laptop):
#   lg-laptop   primary: carlo@100.75.101.57 (Tailscale)
#               fallback: carlo@lg-ssh.stemunleashed.org via Cloudflare
#               Tunnel ProxyCommand (cloudflared access ssh; no socat)
#   nvidia4060  carlo@100.126.222.83 (Tailscale, socat proxy only)
# CHEMCAD_HOST / CHEMCAD_USER / CHEMCAD_KEY override the profile values.
# Every run logs its transport (tailscale|cloudflare-tunnel) to the log.
#
# Guarantees:
#   * One ChemCAD run at a time (local flock, 1 h wait, then fail).
#   * The master .ccsim is never opened; the host copies it into
#     C:\ChemCAD-scratch\<timestamp>-<name>.ccsim first and the snippet
#     runs against the copy ($env:CHEMCAD_SCRATCH, echoed as SCRATCH=).
#   * Runs are logged locally with EST timestamps.
set -euo pipefail

PROFILE="${CHEMCAD_PROFILE:-lg-laptop}"
case "$PROFILE" in
  lg-laptop)
    PROFILE_HOST="100.75.101.57"
    TUNNEL_HOST="lg-ssh.stemunleashed.org"
    ;;
  nvidia4060)
    PROFILE_HOST="100.126.222.83"
    TUNNEL_HOST=""
    ;;
  *)
    echo "chemcad-run: unknown CHEMCAD_PROFILE: $PROFILE" >&2
    exit 64
    ;;
esac

HOST="${CHEMCAD_HOST:-$PROFILE_HOST}"
HOST_USER="${CHEMCAD_USER:-carlo}"
KEY="${CHEMCAD_KEY:-/home/hatch/.ssh/id_ed25519}"
HERE="$(cd "$(dirname "$0")" && pwd)"
LOCK="$HERE/chemcad-run.lock"
LOG="${CHEMCAD_RUN_LOG:-$HERE/chemcad-run.log}"

# Transport builders. Tailscale reaches the host through the runtime
# proxy (socat, proxyport 3130). The Cloudflare Tunnel fallback uses
# cloudflared only — no socat.
tailscale_proxy_cmd() {
  local creds phost
  creds="$(printf '%s' "${HTTPS_PROXY:-}" | sed 's|^https\?://||; s|@.*$||')"
  phost="$(printf '%s' "${HTTPS_PROXY:-}" | sed 's|^https\?://||; s|^[^@]*@||; s|[:/].*$||')"
  printf 'socat - PROXY:%s:%%h:%%p,proxyport=3130,proxyauth=%s' "$phost" "$creds"
}
tunnel_proxy_cmd() { printf 'cloudflared access ssh --hostname %%h'; }

if [ "${CHEMCAD_RUN_DRY_CONFIG:-}" = "1" ]; then
  echo "profile=$PROFILE"
  echo "host=$HOST"
  echo "user=$HOST_USER"
  echo "transport_primary=tailscale proxy=$(tailscale_proxy_cmd)"
  if [ -n "$TUNNEL_HOST" ]; then
    echo "transport_fallback=cloudflare-tunnel host=$TUNNEL_HOST proxy=$(tunnel_proxy_cmd)"
  else
    echo "transport_fallback=none"
  fi
  exit 0
fi

if [ $# -ne 2 ]; then
  echo "usage: chemcad-run.sh <master.ccsim on host> <snippet.ps1>" >&2
  exit 64
fi
MASTER="$1"
SNIPPET_FILE="$2"
[ -f "$SNIPPET_FILE" ] || { echo "chemcad-run: snippet not found: $SNIPPET_FILE" >&2; exit 66; }

stamp() { TZ=America/New_York date '+%Y-%m-%d %H:%M:%S EST'; }

exec 9>"$LOCK"
if ! flock -w 3600 9; then
  echo "chemcad-run: could not take the ChemCAD lock within 1 h" >&2
  exit 75
fi

PREAMBLE=$(cat <<PS
\$ErrorActionPreference = 'Stop'
\$scratchDir = 'C:\ChemCAD-scratch'
New-Item -ItemType Directory -Force \$scratchDir | Out-Null
\$dst = Join-Path \$scratchDir ((Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [IO.Path]::GetFileName('$MASTER'))
Copy-Item '$MASTER' \$dst
\$env:CHEMCAD_SCRATCH = \$dst
Write-Output "SCRATCH=\$dst"
PS
)
REMOTE_PS="$PREAMBLE
$(cat "$SNIPPET_FILE")"
ENCODED="$(printf '%s' "$REMOTE_PS" | iconv -f UTF-8 -t UTF-16LE | base64 -w0)"

run_ssh() { # $1=target host, $2=proxy command
  ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes \
      -o StrictHostKeyChecking=accept-new -o ConnectTimeout=25 \
      -o ProxyCommand="$2" \
      "$HOST_USER@$1" "powershell -NoProfile -EncodedCommand $ENCODED"
}

echo "[$(stamp)] start profile=$PROFILE master=$MASTER snippet=$SNIPPET_FILE transport=tailscale" >>"$LOG"
set +e
run_ssh "$HOST" "$(tailscale_proxy_cmd)"
RC=$?
TRANSPORT="tailscale"
if [ $RC -ne 0 ] && [ -n "$TUNNEL_HOST" ]; then
  echo "[$(stamp)] tailscale ssh failed (exit=$RC); retrying via cloudflare-tunnel host=$TUNNEL_HOST" >>"$LOG"
  run_ssh "$TUNNEL_HOST" "$(tunnel_proxy_cmd)"
  RC=$?
  TRANSPORT="cloudflare-tunnel"
fi
set -e
echo "[$(stamp)] end profile=$PROFILE transport=$TRANSPORT master=$MASTER exit=$RC" >>"$LOG"
exit $RC
