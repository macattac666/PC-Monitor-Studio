param(
    [string]$InstallDir = "$env:LOCALAPPDATA\AdbReverseWatcher",
    [string]$TaskName = 'AdbReverseWatcher'
)
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
# The task stops conhost; make sure the PowerShell child is gone too.
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -like '*AdbReverseWatcher.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if (Test-Path $InstallDir) { Remove-Item $InstallDir -Recurse -Force }
Write-Host "Removed task '$TaskName' and $InstallDir."
