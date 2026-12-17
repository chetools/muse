#!/bin/sh
# chemcad-vault/run_extract_remote.sh — host-portable ChemCAD batch extraction.
#
# Usage: run_extract_remote.sh <ssh-target> <ids-csv>
#   e.g. run_extract_remote.sh carlo@lg-ssh.stemunleashed.org 1,2,46,47,48,49,62,98,117
#
# Env (host-side Windows paths to the turn's scratch copies):
#   CHEMCAD_MASTER   scratch .ccsim copy   (default: C:\ChemCAD-scratch\master.ccsim)
#   CHEMCAD_PPDB     hydrated .ppdb        (default: C:\ChemCAD-scratch\master.ppdb)
#   CHEMCAD_OUT      output JSON           (default: C:\ChemCAD-scratch\batch-suite.json)
#
# The master .ccsim and the hydrated .ppdb are per-turn artefacts.
# When either is absent the wrapper creates them at step 4 via the
# staged host_seed_hydrate.py (copy-only donor seeding from a shipped
# example .ccsim + Session-1 COM hydration under the host COM mutex);
# CHEMCAD_DONOR overrides the donor path per host. If they still do
# not exist afterwards, the wrapper fails loudly, naming the files.
#
# Why this wrapper exists (t44/t45, 2026-12-17): the previous suite
# command hardcoded C:\Users\carlo\miniconda3\python.exe (absent on
# lg-laptop) and a relative script path chemcad-vault\host_extract_batch.py
# that contradicts the repo layout (chemcad-vault/vault/host_extract_batch.py)
# and assumed host staging that was never present. Both produced
# "The system cannot find the path specified.", exit 1. Note the suite
# DEFINITION is read from origin/main:.agent-bridge/suites.yaml by the
# runner — a branch-only fix to suites.yaml does not take effect.
#
# What it does, in order:
#   1. Ensures the host staging dirs exist (profile chemcad-vault\vault
#      and C:\ChemCAD-scratch).
#   2. Stages the whole vault package from THIS checkout (the script
#      loads its schema maps from beside itself and may import sibling
#      modules, so the package is staged whole).
#   3. Resolves Python on the host by TESTING candidates with a
#      win32com import — never by `where python`, whose first hit on
#      lg-laptop is the Microsoft Store stub. Order: miniconda3
#      (nvidia4060), C:\Python312-32 (lg-laptop), anaconda3,
#      C:\Python312, then the py launcher forms.
#   4. Seeds + hydrates any missing --master / --ppdb via the staged
#      host_seed_hydrate.py, then verifies both exist.
#   5. Runs the extraction in one ssh call and propagates its exit code.
set -eu

TARGET="${1:?usage: run_extract_remote.sh <ssh-target> <ids-csv>}"
IDS="${2:?usage: run_extract_remote.sh <ssh-target> <ids-csv>}"
SSH="ssh -o BatchMode=yes"
SCP="scp -o BatchMode=yes"

VAULT_DIR='C:\Users\carlo\chemcad-vault\vault'
SCRATCH='C:\ChemCAD-scratch'
MASTER="${CHEMCAD_MASTER:-$SCRATCH\\master.ccsim}"
PPDB="${CHEMCAD_PPDB:-$SCRATCH\\master.ppdb}"
OUT="${CHEMCAD_OUT:-$SCRATCH\\batch-suite.json}"

# Directory of this script in the runner-side checkout.
SELF_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

# 1. Ensure host directories exist (cmd `if not exist ... mkdir` is idempotent).
$SSH "$TARGET" "if not exist \"$VAULT_DIR\" mkdir \"$VAULT_DIR\" & if not exist \"$SCRATCH\" mkdir \"$SCRATCH\""

# 2. Stage the vault package whole from this checkout.
$SCP "$SELF_DIR"/vault/* "$TARGET:chemcad-vault/vault/"

# 3. Resolve Python on the host: first candidate that imports win32com.
PY=""
for cand in \
  'C:\Users\carlo\miniconda3\python.exe' \
  'C:\Python312-32\python.exe' \
  'C:\Users\carlo\anaconda3\python.exe' \
  'C:\Python312\python.exe'
do
  if $SSH "$TARGET" "\"$cand\" -c \"import win32com.client\" 2>nul" >/dev/null 2>&1; then
    PY="$cand"
    break
  fi
done
if [ -z "$PY" ]; then
  if $SSH "$TARGET" "py -3.12-32 -c \"import win32com.client\" 2>nul" >/dev/null 2>&1; then
    PY="py -3.12-32"
  elif $SSH "$TARGET" "py -3 -c \"import win32com.client\" 2>nul" >/dev/null 2>&1; then
    PY="py -3"
  fi
fi
if [ -z "$PY" ]; then
  echo "run_extract_remote: no Python with pywin32 found on $TARGET" >&2
  exit 1
fi

# 4. Seed + hydrate any missing scratch inputs, then verify.
host_exists() { $SSH "$TARGET" "if exist \"$1\" (exit 0) else (exit 1)"; }
if ! host_exists "$MASTER" || ! host_exists "$PPDB"; then
  SEED="$VAULT_DIR\\host_seed_hydrate.py"
  DONOR_ARG=""
  if [ -n "${CHEMCAD_DONOR:-}" ]; then
    DONOR_ARG=" --donor \"$CHEMCAD_DONOR\""
  fi
  case "$PY" in
    py*) SEED_CMD="$PY \"$SEED\" --ids $IDS --master \"$MASTER\" --ppdb-out \"$PPDB\"$DONOR_ARG" ;;
    *)   SEED_CMD="\"$PY\" \"$SEED\" --ids $IDS --master \"$MASTER\" --ppdb-out \"$PPDB\"$DONOR_ARG" ;;
  esac
  $SSH "$TARGET" "$SEED_CMD"
fi
MISSING=""
for f in "$MASTER" "$PPDB"; do
  if ! host_exists "$f"; then
    MISSING="$MISSING $f"
  fi
done
if [ -n "$MISSING" ]; then
  echo "run_extract_remote: scratch input(s) still missing on $TARGET after seed+hydrate:$MISSING" >&2
  exit 1
fi

# 5. Run the extraction (absolute script path; no cwd dependence).
SCRIPT="$VAULT_DIR\\host_extract_batch.py"
case "$PY" in
  py*) REMOTE="$PY \"$SCRIPT\" --ids $IDS --master \"$MASTER\" --ppdb \"$PPDB\" --out \"$OUT\"" ;;
  *)   REMOTE="\"$PY\" \"$SCRIPT\" --ids $IDS --master \"$MASTER\" --ppdb \"$PPDB\" --out \"$OUT\"" ;;
esac
exec $SSH "$TARGET" "$REMOTE"
