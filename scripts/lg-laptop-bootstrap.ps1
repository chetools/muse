# lg-laptop-bootstrap.ps1 — Stage-1 genesis for LG-laptop (Session 1 host).
# Benign wrt ChemCAD: never starts/stops CCNXT.exe; no vault extraction;
# no held ChemCAD extraction/CR jobs are launched.
# Idempotent: installs only what is absent.
#   - Python 3.12 32-bit (matching 32-bit ChemCAD NXT COM) -> C:\Python312-32
#   - pywin32 + pyodbc via pip
#   - Microsoft Access Database Engine 2016 ACE OLEDB 16.0/12.0 (32-bit) if not registered
# Registers ChemCAD-Session1-Runner (interactive Session 1, C:\ChemCAD-scratch)
# and runs a benign non-ChemCAD smoke check (python --version + imports).
$ErrorActionPreference = 'Stop'
$scratch = 'C:\ChemCAD-scratch'
New-Item -ItemType Directory -Force $scratch | Out-Null
$log = Join-Path $scratch 'bootstrap.log'
function Note($m) { $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m; Write-Output $line; Add-Content $log $line }
Note "bootstrap start on $env:COMPUTERNAME; CCNXT untouched"

# --- 32-bit Python ---
# NOTE: Get-Command can return the Microsoft Store stub
# (%LOCALAPPDATA%\Microsoft\WindowsApps\python.exe), which prints
# "Python was not found" yet exits 0. Never accept a WindowsApps path,
# and verify every native call with $LASTEXITCODE + captured output.
$py = 'C:\Python312-32\python.exe'
if (-not (Test-Path $py)) {
  $cmd = Get-Command python.exe -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -notlike '*\Microsoft\WindowsApps\*' } | Select-Object -First 1
  if ($cmd) { $py = $cmd.Source }
}
if (-not (Test-Path $py)) {
  $installer = Join-Path $scratch 'python-3.12.10.exe'
  Note 'Python absent; downloading Python 3.12.10 32-bit installer'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest 'https://www.python.org/ftp/python/3.12.10/python-3.12.10.exe' -OutFile $installer
  Start-Process $installer -ArgumentList '/quiet','InstallAllUsers=1','TargetDir=C:\Python312-32','PrependPath=0','Include_pip=1' -Wait -NoNewWindow
  $py = 'C:\Python312-32\python.exe'
}
if (-not (Test-Path $py)) { throw "32-bit Python still not found at $py" }
$ver = & $py --version 2>&1
if ($LASTEXITCODE -ne 0 -or "$ver" -notmatch '^Python 3\.') { throw "python --version failed: $ver" }
Note "python: $ver"
& $py -c "import struct; assert struct.calcsize('P')*8 == 32, 'need 32-bit python'"
if ($LASTEXITCODE -ne 0) { throw 'python is not 32-bit' }
Note '32-bit Python confirmed'

# --- pywin32 + pyodbc ---
& $py -m pip install --upgrade pywin32 pyodbc
if ($LASTEXITCODE -ne 0) { throw 'pip install pywin32 pyodbc failed' }
& $py -c "import win32com.client, pyodbc; print('win32com ok'); print(pyodbc.drivers())"
if ($LASTEXITCODE -ne 0) { throw 'win32com/pyodbc import failed' }
Note 'pywin32 + pyodbc imports ok'

# --- ACE OLEDB 12.0 / 16.0 (32-bit) ---
# 32-bit providers register under WOW6432Node on 64-bit Windows.
# ACE 2016 registers Microsoft.ACE.OLEDB.16.0; ACE 2010 registers 12.0.
# Either satisfies the extraction dependency, so accept both.
function Test-Ace { (Test-Path 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Classes\Microsoft.ACE.OLEDB.12.0') -or (Test-Path 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Classes\Microsoft.ACE.OLEDB.12.0') -or (Test-Path 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Classes\Microsoft.ACE.OLEDB.16.0') -or (Test-Path 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Classes\Microsoft.ACE.OLEDB.16.0') }
$ace = Test-Ace
if (-not $ace) {
  $aceExe = Join-Path $scratch 'AccessDatabaseEngine.exe'
  Note 'ACE OLEDB 12.0/16.0 absent; downloading Access Database Engine 2016 (32-bit)'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  try {
    Invoke-WebRequest 'https://download.microsoft.com/download/3/5/C/35C84C36-661A-44E6-9324-8786B8DBE231/accessdatabaseengine.exe' -OutFile $aceExe
    Start-Process $aceExe -ArgumentList '/quiet','/norestart' -Wait -NoNewWindow
    $ace = Test-Ace
  } catch { Note "ACE download/install attempt failed: $($_.Exception.Message)" }
  if (-not $ace) {
    Note 'ACE still not registered; trying winget fallback (Microsoft.AccessDatabaseEngine.2016, x86)'
    try {
      winget install -e --id Microsoft.AccessDatabaseEngine.2016 --architecture x86 --accept-package-agreements --accept-source-agreements
      $ace = Test-Ace
    } catch { Note "ACE winget fallback failed: $($_.Exception.Message)" }
  }
}
if ($ace) { Note 'ACE OLEDB 12.0/16.0 registered' } else { Note 'WARNING: ACE OLEDB 12.0/16.0 still not registered' }
& $py -c "import pyodbc; print('access drivers:', [d for d in pyodbc.drivers() if 'Access' in d or 'ACE' in d])"

# --- Session-1 runner task (interactive, C:\ChemCAD-scratch), benign action ---
$action  = New-ScheduledTaskAction -Execute $py -Argument '--version'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'ChemCAD-Session1-Runner' -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
Get-ScheduledTask -TaskName 'ChemCAD-Session1-Runner' | Select-Object TaskName, State
Note 'ChemCAD-Session1-Runner registered; bootstrap done'
