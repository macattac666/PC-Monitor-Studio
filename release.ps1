<#
.SYNOPSIS
  Builds the files for a GitHub release into dist\release: the signed app, Studio as a zip, and SHA256SUMS.txt.
  Needs the release key (see app/build.gradle.kts), the .NET 10 SDK and the Android SDK.
#>
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$out = Join-Path $root 'dist\release'
$version = [regex]::Match((Get-Content "$root\app\build.gradle.kts" -Raw), 'versionName = "([^"]+)"').Groups[1].Value

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
$stage = Join-Path $out "PCMonitorStudio-$version"
New-Item -ItemType Directory -Force $stage | Out-Null

# --- app ---
& "$root\gradlew.bat" -p $root assembleRelease -q
if ($LASTEXITCODE) { throw 'The app did not build.' }
$apk = Join-Path $out "PCMonitor-$version.apk"
Copy-Item "$root\app\build\outputs\apk\release\app-release.apk" $apk

$sdk = @($env:ANDROID_HOME, "$env:LOCALAPPDATA\Android\Sdk") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
$signer = Get-ChildItem "$sdk\build-tools\*\apksigner.bat" | Sort-Object FullName | Select-Object -Last 1
$cert = & $signer.FullName verify --print-certs $apk
if ($LASTEXITCODE -or "$cert" -match 'Android Debug') { throw 'The app is not signed with the release key.' }

# --- Studio, with .NET included ---
dotnet publish "$root\studio" -c Release -r win-x64 --self-contained -o $stage -v q --nologo `
    -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true `
    -p:EnableCompressionInSingleFile=true -p:DebugType=none
if ($LASTEXITCODE) { throw 'Studio did not build.' }
Get-ChildItem $stage -File | Where-Object { $_.Extension -ne '.exe' } | Remove-Item -Force
New-Item -ItemType Directory "$stage\adb-watcher" | Out-Null
Copy-Item "$root\adb-watcher\*.ps1" "$stage\adb-watcher"
Copy-Item "$root\LICENSE", "$root\THIRD_PARTY.md" $stage

$zip = "$stage.zip"
Compress-Archive -Path $stage -DestinationPath $zip
Remove-Item $stage -Recurse -Force

$sums = Get-ChildItem $out -File | Get-FileHash | ForEach-Object { '{0}  {1}' -f $_.Hash.ToLower(), (Split-Path $_.Path -Leaf) }
[IO.File]::WriteAllText("$out\SHA256SUMS.txt", (($sums -join "`n") + "`n")) # LF, so that sha256sum -c can read it
Get-ChildItem $out | Select-Object Name, Length
