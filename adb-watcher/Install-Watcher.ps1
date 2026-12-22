<#
.SYNOPSIS
  Installs AdbReverseWatcher as a hidden scheduled task that starts at logon.

  Copies the watcher (and adb.exe + its DLLs if found next to this script) to
  %LOCALAPPDATA%\AdbReverseWatcher, registers the task for the current user
  (no admin needed) and starts it right away.

  Run in your own PowerShell:
    powershell -ExecutionPolicy Bypass -File .\Install-Watcher.ps1
#>
param(
    [string]$Ports = '8085,8086',
    [string]$AdbPath,
    [string]$InstallDir = "$env:LOCALAPPDATA\AdbReverseWatcher",
    [string]$TaskName = 'AdbReverseWatcher'
)
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $MyInvocation.MyCommand.Path

# Stop a running copy first (it holds the single-instance mutex and the old script).
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -like '*AdbReverseWatcher.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item (Join-Path $src 'AdbReverseWatcher.ps1') $InstallDir -Force
# Optional bundled adb: copy adb.exe, AdbWinApi.dll, AdbWinUsbApi.dll if present next to the installer.
foreach ($f in 'adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll') {
    $p = Join-Path $src $f
    if (Test-Path $p) { Copy-Item $p $InstallDir -Force }
}

$script = Join-Path $InstallDir 'AdbReverseWatcher.ps1'
$psArgs = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -Ports $Ports"
if ($AdbPath) { $psArgs += " -AdbPath `"$AdbPath`"" }

# conhost --headless gives PowerShell no visible console window at all (no flash at logon).
$action    = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" `
                 -Argument "--headless powershell.exe $psArgs" -WorkingDirectory $InstallDir
$trigger   = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
                 -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
                 -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal `
    -Settings $settings -Description "Keeps adb reverse applied for ports $Ports (phone stats display)." -Force | Out-Null

Start-ScheduledTask -TaskName $TaskName
Write-Host "Installed to $InstallDir and started task '$TaskName'."
Write-Host "Log: $(Join-Path $InstallDir 'watcher.log')"
