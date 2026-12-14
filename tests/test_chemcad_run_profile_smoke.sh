#!/usr/bin/env bash
# chemcad-run-profile-smoke: profile/transport configuration checks.
# No SSH is performed (CHEMCAD_RUN_DRY_CONFIG=1 short-circuits).
set -u
cd "$(dirname "$0")/.."
PASS=0; FAIL=0
check() { # $1=desc $2=haystack $3=needle
  if printf '%s' "$2" | grep -qF "$3"; then PASS=$((PASS+1)); echo "ok - $1";
  else FAIL=$((FAIL+1)); echo "FAIL - $1 (missing: $3)"; fi
}
bash -n chemcad-run.sh && { PASS=$((PASS+1)); echo "ok - bash -n"; } || { FAIL=$((FAIL+1)); echo "FAIL - bash -n"; }

LG="$(CHEMCAD_RUN_DRY_CONFIG=1 bash chemcad-run.sh)"
check "lg profile is default/primary" "$LG" "profile=lg-laptop"
check "lg tailscale host" "$LG" "host=100.75.101.57"
check "lg fallback is cloudflare-tunnel" "$LG" "transport_fallback=cloudflare-tunnel host=lg-ssh.stemunleashed.org"
check "lg fallback proxy is cloudflared" "$LG" "cloudflared access ssh"
NV="$(CHEMCAD_PROFILE=nvidia4060 CHEMCAD_RUN_DRY_CONFIG=1 bash chemcad-run.sh)"
check "nvidia profile host" "$NV" "host=100.126.222.83"
check "nvidia has no tunnel fallback" "$NV" "transport_fallback=none"
# The tunnel retry path in the source must not use socat.
TUNNEL_LINE="$(grep -F 'tunnel_proxy_cmd()' chemcad-run.sh)"
check "tunnel proxy cmd has no socat" "$TUNNEL_LINE" "cloudflared"
if printf '%s' "$TUNNEL_LINE" | grep -q socat; then FAIL=$((FAIL+1)); echo "FAIL - tunnel line uses socat"; else PASS=$((PASS+1)); echo "ok - tunnel line socat-free"; fi
check "transport is logged per run" "$(cat chemcad-run.sh)" 'transport=$TRANSPORT'
echo "passed=$PASS failed=$FAIL"
[ "$FAIL" -eq 0 ]
