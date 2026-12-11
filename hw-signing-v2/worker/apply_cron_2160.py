#!/usr/bin/env python3
"""Apply the 2.16.0 Cron Trigger schedule to the live hw-grading
Worker and verify it by reading the schedule back.

Why this script exists: production deployment (deploy.py) uploads
worker.js through the Cloudflare API content endpoint with no
bindings or settings metadata, which deliberately preserves the
Worker's existing settings — so the [triggers] section in
wrangler.toml, which records the intended schedule, applies
nothing by itself. This script sets the schedule through the
dedicated schedules endpoint and then reads it back; it exits
non-zero unless the read-back matches exactly.

The schedule is one hourly cron, "0 * * * *", invoking the
Worker's scheduled() handler, which prunes the housekeeping
stores of the current-semester database (see worker.js 2.16.0).

Uses the registered custom.cloudflare credential surrogate, like
deploy.py; no token value is read or printed. Idempotent: safe
to re-run.

Usage: python3 apply_cron_2160.py
"""
import json, sys, urllib.request, urllib.error
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_response_body

ACCOUNT = "8d4f9c220c09468e237d76c25678d87d"
SCRIPT = "hw-grading"
BASE = "https://api.cloudflare.com/client/v4"
EXPECTED_CRONS = ["0 * * * *"]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused")


def call(method, path, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(BASE + path, method=method, data=data)
    req.add_header("Accept", "application/json")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    add_surrogate_to_request(req, "custom.cloudflare",
                             allowed_hosts=["api.cloudflare.com"])
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as resp:
            raw = read_response_body(resp)
            return resp.status, json.loads(raw.decode()) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw.decode()) if raw else {}
        except Exception:
            return e.code, {"raw": raw.decode(errors="replace")}


def crons_of(body):
    result = body.get("result") or {}
    schedules = result.get("schedules") or []
    return sorted(s.get("cron") for s in schedules if s.get("cron"))


def main():
    path = f"/accounts/{ACCOUNT}/workers/scripts/{SCRIPT}/schedules"
    # The schedules endpoint takes a bare JSON array of schedule
    # objects as its PUT body (Cloudflare API: "Update Worker
    # Script Schedules"); wrapping it in an object is rejected
    # with code 10026, "Could not parse request body". The
    # response, by contrast, wraps the list as
    # result.schedules, which crons_of() above reads.
    status, d = call("PUT", path,
                     [{"cron": c} for c in EXPECTED_CRONS])
    if status != 200 or not d.get("success"):
        print(f"PUT schedules FAILED -> http {status} {d.get('errors')}")
        return 1
    print(f"PUT schedules: http {status}, success={d.get('success')}, "
          f"returned crons={crons_of(d)}")
    status, d = call("GET", path)
    if status != 200 or not d.get("success"):
        print(f"GET schedules FAILED -> http {status} {d.get('errors')}")
        return 1
    got = crons_of(d)
    print(f"GET schedules read-back: crons={got}")
    if got != sorted(EXPECTED_CRONS):
        print(f"MISMATCH: expected {sorted(EXPECTED_CRONS)}")
        return 1
    print("OK: live schedule matches wrangler.toml [triggers].")
    return 0


if __name__ == "__main__":
    sys.exit(main())
