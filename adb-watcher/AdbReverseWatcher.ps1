<#
.SYNOPSIS
  Keeps `adb reverse tcp:<port> tcp:<port>` applied to every connected Android device.

.DESCRIPTION
  Loops every few seconds. For each device in state "device" it checks
  `adb reverse --list` and re-applies any missing mapping (they disappear after
  a replug, a phone reboot, PC sleep/wake or an adb server restart).
  Only one copy runs at a time (named mutex). Logs to watcher.log next to the script.

.PARAMETER Ports     Comma-separated ports to forward. Default "8085,8086"
                     (LibreHardwareMonitor and PC Monitor Studio).
.PARAMETER Interval  Seconds between checks. Default 3.
.PARAMETER AdbPath   Explicit path to adb.exe. Otherwise: adb.exe next to this script,
                     then PATH, then the Android SDK default location.
.PARAMETER Once      Run a single pass and exit (for testing).
#>
param(
    [string]$Ports = '8085,8086',
    [int]$Port,
    [int]$Interval = 3,
    [string]$AdbPath,
    [switch]$Once
)

$ErrorActionPreference = 'Continue'
$here    = Split-Path -Parent $MyInvocation.MyCommand.Path
$logFile = Join-Path $here 'watcher.log'
$portList = @($Ports -split '[,; ]+' | Where-Object { $_ -match '^\d+$' } | ForEach-Object { [int]$_ })
if ($Port) { $portList = @($portList + $Port | Select-Object -Unique) }   # old -Port argument

function Write-Log([string]$msg) {
    $line = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $msg
    try {
        if ((Test-Path $logFile) -and (Get-Item $logFile).Length -gt 1MB) {
            Move-Item $logFile "$logFile.old" -Force
        }
        Add-Content -Path $logFile -Value $line -Encoding utf8
    } catch {}
    if ($Once) { Write-Host $line }
}

function Find-Adb {
    if ($AdbPath -and (Test-Path $AdbPath)) { return (Resolve-Path $AdbPath).Path }
    foreach ($c in @((Join-Path $here 'adb.exe'), (Join-Path $here 'platform-tools\adb.exe'))) {
        if (Test-Path $c) { return $c }
    }
    $cmd = Get-Command adb.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($root in @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, "$env:LOCALAPPDATA\Android\Sdk")) {
        if ($root) {
            $p = Join-Path $root 'platform-tools\adb.exe'
            if (Test-Path $p) { return $p }
        }
    }
    return $null
}

# Run adb and return stdout lines (adb writes some status to stderr; ignore it).
function Invoke-Adb([string[]]$adbArgs) {
    $out = & $script:adb @adbArgs 2>$null
    return @($out | Where-Object { $_ -ne $null } | ForEach-Object { "$_".Trim() })
}

function Test-Reverse([string[]]$list, [int]$p) {
    $m = [regex]::Escape("tcp:$p tcp:$p") + '$'
    return [bool]($list | Where-Object { $_ -match $m })
}

# --- single instance --------------------------------------------------------
$mutex = New-Object System.Threading.Mutex($false, 'Global\AdbReverseWatcher')
if (-not $Once) {
    if (-not $mutex.WaitOne(0)) { exit 0 }   # another copy is already running
}

$script:adb = Find-Adb
if (-not $script:adb) {
    Write-Log "adb.exe not found. Put it next to this script, on PATH, or pass -AdbPath."
    exit 1
}
Write-Log "Started. adb=$script:adb ports=$($portList -join ',') interval=${Interval}s"

$lastState = @{}   # "serial:port" or serial -> last logged state, so the log only records changes

while ($true) {
    try {
        $lines   = Invoke-Adb @('devices')
        $devices = @{}
        foreach ($l in $lines) {
            if ($l -match '^(\S+)\s+(device|unauthorized|offline|recovery|sideload|no permissions.*)$') {
                $devices[$Matches[1]] = $Matches[2]
            }
        }

        foreach ($serial in $devices.Keys) {
            $state = $devices[$serial]
            if ($state -ne 'device') {
                if ($lastState[$serial] -ne $state) {
                    $hint = if ($state -eq 'unauthorized') { ' (accept the USB debugging prompt on the phone and tick "Always allow")' } else { '' }
                    Write-Log "$serial is $state$hint"
                    $lastState[$serial] = $state
                }
                continue
            }
            $lastState[$serial] = 'device'

            $list = Invoke-Adb @('-s', $serial, 'reverse', '--list')
            foreach ($p in $portList) {
                $key = "${serial}:$p"
                if (Test-Reverse $list $p) {
                    if ($lastState[$key] -ne 'reversed') {
                        if ($Once) { Write-Log "$serial reverse tcp:$p already in place" }
                        $lastState[$key] = 'reversed'
                    }
                    continue
                }
                $null = Invoke-Adb @('-s', $serial, 'reverse', "tcp:$p", "tcp:$p")
                if (Test-Reverse (Invoke-Adb @('-s', $serial, 'reverse', '--list')) $p) {
                    Write-Log "$serial reverse tcp:$p tcp:$p applied"
                    $lastState[$key] = 'reversed'
                } elseif ($lastState[$key] -ne 'failed') {
                    Write-Log "$serial reverse tcp:$p tcp:$p FAILED (will keep retrying)"
                    $lastState[$key] = 'failed'
                }
            }
        }

        foreach ($gone in @($lastState.Keys | Where-Object { $_ -notmatch ':' -and -not $devices.ContainsKey($_) })) {
            Write-Log "$gone disconnected"
            foreach ($k in @($lastState.Keys | Where-Object { $_ -eq $gone -or $_ -like "${gone}:*" })) { $lastState.Remove($k) }
        }
        if ($Once -and $devices.Count -eq 0) { Write-Log "No devices connected." }
    } catch {
        Write-Log "Error: $($_.Exception.Message)"
    }

    if ($Once) { break }
    Start-Sleep -Seconds $Interval
}
