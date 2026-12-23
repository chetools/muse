#!/usr/bin/env python3
"""WSL2 suite driver for Methanol Synthesis Hero 3x3 ChemCAD NXT parity.

Runs inside Agent Bridge local WSL2 runner (lg-laptop or nvidia4060):
1. Downloads read-only donor masters sim_ab_srk.ccsim and sim_c_nrtl.ccsim
   from Google Drive using ~/.config/agent-bridge/drive-sa.json.
2. Stages chemcad_hero3x3_win.py into C:\\ChemCAD-scratch\\methanol-parity\\.
3. Resolves a win32com-capable Windows Python interpreter.
4. Runs the Windows worker serialized under Global\\ChemCAD_COM_Mutex in
   interactive Session 1 via an ad-hoc schtasks /IT job, streaming @@PROGRESS.
5. Prints the full verified JSON payload to stdout (captured in test.log).
"""
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import zipfile

DONORS = {
    "sim_ab_srk.ccsim": "1hKA85gzAvpPgSurBipEvsvylsYZmnWpW",
    "sim_c_nrtl.ccsim": "1-bNE_KqDfHN7IN7iMEItAP3qrMm__G_M",
}
MASTERS_WSL = "/mnt/c/ChemCAD-scratch/methanol-masters"
PARITY_WSL = "/mnt/c/ChemCAD-scratch/methanol-parity"
MUTEX_WSL = "/mnt/c/ChemCAD-scratch/chemcad_mutex_run.py"
MUTEX_WIN = r"C:\ChemCAD-scratch\chemcad_mutex_run.py"
PARITY_WIN = r"C:\ChemCAD-scratch\methanol-parity"
CMD_EXE = "/mnt/c/Windows/System32/cmd.exe"
SCHTASKS_EXE = "/mnt/c/Windows/System32/schtasks.exe"
TASK_NAME = "MethanolHero3x3Parity"

WIN_PYTHON_CANDIDATES = [
    r"C:\Python312-32\python.exe",
    r"C:\Users\carlo\miniconda3\python.exe",
    r"C:\Users\carlo\anaconda3\python.exe",
    r"C:\Python312\python.exe",
    r"C:\Python311\python.exe",
]


def progress(done, total, step):
    print(f"@@PROGRESS {json.dumps({'done': done, 'total': total, 'step': step})}", flush=True)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def get_drive_sa_token(sa_path: str) -> str:
    sa = json.load(open(sa_path, encoding="utf-8"))
    now = int(time.time())
    header = _b64url(json.dumps({"alg": "RS256", "typ": "JWT"}, separators=(",", ":")).encode())
    claims = _b64url(json.dumps({
        "iss": sa["client_email"],
        "scope": "https://www.googleapis.com/auth/drive.readonly",
        "aud": sa.get("token_uri", "https://oauth2.googleapis.com/token"),
        "iat": now,
        "exp": now + 3600,
    }, separators=(",", ":")).encode())
    signing_input = f"{header}.{claims}".encode("ascii")
    with tempfile.NamedTemporaryFile("w", delete=False) as kf:
        kf.write(sa["private_key"])
        key_file = kf.name
    try:
        sig = subprocess.check_output(
            ["openssl", "dgst", "-sha256", "-sign", key_file],
            input=signing_input,
        )
    finally:
        os.remove(key_file)
    jwt = f"{header}.{claims}.{_b64url(sig)}"
    body = urllib.parse.urlencode({
        "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
        "assertion": jwt,
    }).encode("ascii")
    req = urllib.request.Request(
        sa.get("token_uri", "https://oauth2.googleapis.com/token"),
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode())["access_token"]


def download_donors():
    os.makedirs(MASTERS_WSL, exist_ok=True)
    sa_path = os.environ.get("DRIVE_SA_KEY_FILE") or os.path.expanduser("~/.config/agent-bridge/drive-sa.json")
    token = None
    for name, fid in DONORS.items():
        dst = os.path.join(MASTERS_WSL, name)
        if os.path.exists(dst) and os.path.getsize(dst) > 50000 and zipfile.is_zipfile(dst):
            print(f"[stage] {name} already staged ({os.path.getsize(dst)} bytes)", flush=True)
            continue
        if token is None:
            token = get_drive_sa_token(sa_path)
        url = f"https://www.googleapis.com/drive/v3/files/{fid}?alt=media"
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = resp.read()
        tmp = dst + ".tmp"
        with open(tmp, "wb") as f:
            f.write(data)
        if not zipfile.is_zipfile(tmp):
            os.remove(tmp)
            raise RuntimeError(f"Downloaded {name} ({len(data)} bytes) is not a valid ZIP")
        os.replace(tmp, dst)
        print(f"[stage] downloaded {name} ({len(data)} bytes)", flush=True)


def resolve_win_python() -> str:
    for cand in WIN_PYTHON_CANDIDATES:
        wsl_cand = "/mnt/c/" + cand[3:].replace("\\", "/")
        if not os.path.exists(wsl_cand):
            continue
        p = subprocess.run(
            [CMD_EXE, "/c", cand, "-c", "import win32com.client, pythoncom; print('WIN32COM_OK')"],
            capture_output=True, text=True, timeout=30,
        )
        if p.returncode == 0 and "WIN32COM_OK" in p.stdout:
            print(f"[python] resolved Windows Python: {cand}", flush=True)
            return cand
    raise RuntimeError(f"No win32com-capable Windows Python found among {WIN_PYTHON_CANDIDATES}")


def main() -> int:
    progress(0, 20, "Staging donor .ccsim masters")
    download_donors()

    os.makedirs(PARITY_WSL, exist_ok=True)
    here = os.path.dirname(os.path.abspath(__file__))
    win_worker_src = os.path.join(here, "chemcad_hero3x3_win.py")
    win_worker_dst = os.path.join(PARITY_WSL, "chemcad_hero3x3_win.py")
    shutil.copyfile(win_worker_src, win_worker_dst)

    win_py = resolve_win_python()
    log_wsl = os.path.join(PARITY_WSL, "hero3x3.log")
    done_wsl = os.path.join(PARITY_WSL, "hero3x3_done.flag")
    res_wsl = os.path.join(PARITY_WSL, "hero3x3_result.json")
    bat_wsl = os.path.join(PARITY_WSL, "run_hero3x3.bat")
    for p in (log_wsl, done_wsl, res_wsl):
        if os.path.exists(p):
            os.remove(p)

    if os.path.exists(MUTEX_WSL):
        cmd_line = f'"{win_py}" "{MUTEX_WIN}" "{win_py}" "{PARITY_WIN}\\chemcad_hero3x3_win.py"'
    else:
        cmd_line = f'"{win_py}" "{PARITY_WIN}\\chemcad_hero3x3_win.py"'
    with open(bat_wsl, "w", encoding="utf-8", newline="\r\n") as f:
        f.write("@echo off\n")
        f.write(f'{cmd_line} > "{PARITY_WIN}\\hero3x3.log" 2>&1\n')
        f.write(f'echo EXIT_CODE=%ERRORLEVEL% >> "{PARITY_WIN}\\hero3x3.log"\n')

    progress(1, 20, "Launching Session-1 scheduled task on Windows host")
    bat_win = f"{PARITY_WIN}\\run_hero3x3.bat"
    subprocess.run(
        [SCHTASKS_EXE, "/Create", "/TN", TASK_NAME, "/TR", bat_win, "/SC", "ONCE", "/ST", "00:00", "/IT", "/F"],
        check=True,
    )
    try:
        subprocess.run([SCHTASKS_EXE, "/Run", "/TN", TASK_NAME], check=True)
        seen_lines = 0
        deadline = time.time() + 900.0
        while time.time() < deadline:
            if os.path.exists(log_wsl):
                lines = open(log_wsl, encoding="utf-8", errors="replace").read().splitlines()
                for ln in lines[seen_lines:]:
                    print(ln, flush=True)
                seen_lines = len(lines)
            if os.path.exists(done_wsl):
                break
            time.sleep(4.0)
        else:
            raise TimeoutError("Timed out waiting 900s for MethanolHero3x3Parity to finish")
        # Flush any trailing log lines
        if os.path.exists(log_wsl):
            lines = open(log_wsl, encoding="utf-8", errors="replace").read().splitlines()
            for ln in lines[seen_lines:]:
                print(ln, flush=True)
    finally:
        subprocess.run([SCHTASKS_EXE, "/Delete", "/TN", TASK_NAME, "/F"], capture_output=True)

    if not os.path.exists(res_wsl):
        raise RuntimeError("hero3x3_result.json was not written")
    data = json.load(open(res_wsl, encoding="utf-8"))
    print("=== HERO3X3_JSON_BEGIN ===", flush=True)
    print(json.dumps(data, indent=2), flush=True)
    print("=== HERO3X3_JSON_END ===", flush=True)
    all_pass = bool(data.get("summary", {}).get("all_pass"))
    progress(20, 20, "PASS" if all_pass else "FAIL")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())

