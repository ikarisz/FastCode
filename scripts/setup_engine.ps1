<#
.SYNOPSIS
    Downloads, SHA256-verifies, extracts, and patches the open-source MIT Code-OSS
    REH-Web engine for FastCode (zero Electron, zero telemetry, Open VSX enabled).
#>
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$DownloadsDir = Join-Path $RepoRoot "downloads"
$EngineDir = Join-Path $RepoRoot "engine"

New-Item -ItemType Directory -Force -Path $DownloadsDir, $EngineDir | Out-Null

$rel = Invoke-RestMethod -Uri "https://api.github.com/repos/VSCodium/vscodium/releases/latest" -Headers @{"User-Agent"="FastCode"}
$asset = $rel.assets | Where-Object { $_.name -match "^vscodium-reh-web-win32-x64-.*\.tar\.gz$" } | Select-Object -First 1
$shaAsset = $rel.assets | Where-Object { $_.name -eq ($asset.name + ".sha256") } | Select-Object -First 1

$tarPath = Join-Path $DownloadsDir $asset.name
$shaPath = Join-Path $DownloadsDir $shaAsset.name

if (-not (Test-Path $tarPath)) {
    Write-Host "==> Downloading $($asset.name) ($([math]::Round($asset.size/1MB,2)) MB)..."
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $tarPath
}
Invoke-WebRequest -Uri $shaAsset.browser_download_url -OutFile $shaPath

$expected = ((Get-Content $shaPath -Raw).Trim() -split '\s+')[0].ToLower()
$actual = (Get-FileHash -Algorithm SHA256 -Path $tarPath).Hash.ToLower()
if ($expected -ne $actual) {
    throw "SHA-256 verification failed! Expected $expected, got $actual"
}
Write-Host "[OK] SHA-256 verified: $actual"

tar -xzf $tarPath -C $EngineDir
python (Join-Path $RepoRoot "scripts\patch_engine.py")
Write-Host "[OK] FastCode engine ready at $EngineDir"
