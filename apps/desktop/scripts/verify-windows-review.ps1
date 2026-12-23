$ErrorActionPreference = "Stop"
$out = Join-Path $PWD "apps/desktop/out"
$unpacked = @(Get-ChildItem $out -Directory | Where-Object { $_.Name -match '^win.*-unpacked$' })
if ($unpacked.Count -ne 1) { throw "Expected one packaged Windows application." }
node apps/desktop/scripts/verify-desktop-review.cjs $unpacked[0].FullName
if ($LASTEXITCODE -ne 0) { throw "Packaged application verification failed." }
$installers = @(Get-ChildItem $out -Filter "*.exe" -File)
if ($installers.Count -ne 1) { throw "Expected one NSIS installer." }
if (!(Test-Path (Join-Path $out "$($installers[0].Name).blockmap"))) { throw "Windows installer blockmap was not created." }
if (!(Test-Path (Join-Path $out "latest.yml"))) { throw "Windows latest.yml was not created." }
$version = node -p 'require("./apps/desktop/package.json").version'
if ((Get-Content -Raw (Join-Path $out "latest.yml")) -notmatch "(?m)^version: $([regex]::Escape($version))\r?$") {
  throw "Windows latest.yml does not name version $version."
}
if ((Get-AuthenticodeSignature $installers[0].FullName).Status -ne "NotSigned") { throw "Unexpected signature on test installer." }
$target = Join-Path $env:RUNNER_TEMP "alma-review-installed"
$process = Start-Process -FilePath $installers[0].FullName -ArgumentList @("/S", "/D=$target") -Wait -PassThru
if ($process.ExitCode -ne 0) { throw "NSIS silent test install failed: $($process.ExitCode)" }
$installed = Join-Path $target "ALMA.exe"
if (!(Test-Path $installed)) { throw "Installer did not create ALMA.exe." }
if ((Get-FileHash $installed).Hash -ne (Get-FileHash (Join-Path $unpacked[0].FullName "ALMA.exe")).Hash) { throw "Installed executable mismatch." }
node apps/desktop/scripts/verify-desktop-review.cjs $target
if ($LASTEXITCODE -ne 0) { throw "Installed application verification failed." }
New-Item artifacts -ItemType Directory -Force | Out-Null
$name = "ALMA-$version-$env:TARGET_CPU-test-only-Setup.exe"
Copy-Item $installers[0].FullName (Join-Path artifacts $name)
"$env:GITHUB_SHA $env:TARGET_CPU test-only" | Set-Content artifacts/verification.txt
"NSIS test installation and installed executable and Koffi verified. Unsigned; not published." | Add-Content artifacts/verification.txt
$hash = (Get-FileHash (Join-Path artifacts $name) -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $name" | Set-Content artifacts/SHA256SUMS -Encoding ascii
