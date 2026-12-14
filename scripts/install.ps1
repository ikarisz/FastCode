<#
.SYNOPSIS
    Self-installs FastCode into %LOCALAPPDATA%\Programs\FastCode (zero admin required).
    Adds `fastcode` CLI to User PATH, creates Start Menu & Desktop shortcuts,
    and registers Explorer "Open with FastCode" context menus + fastcode:// protocol.
#>
[CmdletBinding()]
param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "Programs\FastCode"),
    [switch]$SkipDesktopShortcut,
    [switch]$SkipContextMenu
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ReleaseExe = Join-Path $RepoRoot "target\release\fastcode.exe"
$EngineSrc = Join-Path $RepoRoot "engine"
$IconSrc = Join-Path $RepoRoot "assets\fastcode.ico"

if (-not (Test-Path $ReleaseExe)) {
    throw "Release binary not found at $ReleaseExe. Run `cargo build --release` first."
}
if (-not (Test-Path (Join-Path $EngineSrc "out\server-main.js"))) {
    throw "Patched Code-OSS engine not found at $EngineSrc."
}

Write-Host "==> Installing FastCode to $InstallDir" -ForegroundColor DarkYellow
$running = Get-Process -Name "fastcode" -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "==> Closing running FastCode instance before updating..." -ForegroundColor DarkYellow
    $running | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
}
New-Item -ItemType Directory -Force -Path $InstallDir, (Join-Path $InstallDir "bin"), (Join-Path $InstallDir "assets") | Out-Null

# 1. Copy Rust native executable & content-hashed icon (busts Windows Explorer icon cache immediately)
Copy-Item -Force $ReleaseExe (Join-Path $InstallDir "fastcode.exe")
$AssetsDst = Join-Path $InstallDir "assets"
Get-ChildItem -Path $AssetsDst -Filter "fastcode*.ico" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
$IconHash = (Get-FileHash -Algorithm SHA256 -Path $IconSrc).Hash.Substring(0, 8).ToLower()
$VersionedIconName = "fastcode-$IconHash.ico"
Copy-Item -Force $IconSrc (Join-Path $AssetsDst "fastcode.ico")
Copy-Item -Force $IconSrc (Join-Path $AssetsDst $VersionedIconName)
Copy-Item -Force (Join-Path $RepoRoot "LICENSE") (Join-Path $InstallDir "LICENSE")

# 2. Mirror patched MIT Code-OSS engine cleanly using robocopy
$EngineDst = Join-Path $InstallDir "engine"
Write-Host "==> Syncing Code-OSS engine..." -ForegroundColor DarkYellow
$null = robocopy $EngineSrc $EngineDst /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:1
if ($LASTEXITCODE -ge 8) {
    throw "robocopy failed syncing engine (exit code $LASTEXITCODE)"
}

# Invalidate stale built-in extension cache & WebView2 HTTP static cache (preserves user settings/IndexedDB)
$BuiltinCacheDir = Join-Path $env:LOCALAPPDATA "FastCode\data\user-data\CachedProfilesData"
if (Test-Path $BuiltinCacheDir) {
    Get-ChildItem -Path $BuiltinCacheDir -Recurse -Filter "extensions.builtin*.cache" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
}
foreach ($wvCache in @(
    (Join-Path $env:LOCALAPPDATA "FastCode\data\webview2\EBWebView\Default\Cache"),
    (Join-Path $env:LOCALAPPDATA "FastCode\data\webview2\EBWebView\Default\Code Cache")
)) {
    if (Test-Path $wvCache) {
        Remove-Item -Recurse -Force $wvCache -ErrorAction SilentlyContinue
    }
}

# Ensure security.workspace.trust.enabled default is seeded cleanly for local desktop workflows
foreach ($settingsFile in @(
    (Join-Path $env:LOCALAPPDATA "FastCode\data\user-data\User\settings.json"),
    (Join-Path $env:LOCALAPPDATA "FastCode\data\server-data\data\Machine\settings.json"),
    (Join-Path $env:LOCALAPPDATA "FastCode\data\server-data\data\User\settings.json")
)) {
    if (Test-Path $settingsFile) {
        try {
            $cfg = Get-Content $settingsFile -Raw | ConvertFrom-Json
            if ($null -eq $cfg.PSObject.Properties["security.workspace.trust.enabled"]) {
                $cfg | Add-Member -NotePropertyName "security.workspace.trust.enabled" -NotePropertyValue $false
                $cfg | ConvertTo-Json -Depth 10 | Set-Content -Path $settingsFile -Encoding UTF8
            }
        } catch {}
    }
}

# 3. Create CLI wrapper `bin\fastcode.cmd`
$BinDir = Join-Path $InstallDir "bin"
$CliWrapper = @"
@echo off
setlocal
"%~dp0..\fastcode.exe" %*
endlocal
"@
Set-Content -Path (Join-Path $BinDir "fastcode.cmd") -Value $CliWrapper -Encoding Ascii

# 4. Add bin\ to User PATH if not already present
$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
$PathEntries = @($UserPath -split ';' | Where-Object { $_ -and $_.Trim() -ne "" })
if ($PathEntries -notcontains $BinDir) {
    $NewPath = ($PathEntries + $BinDir) -join ';'
    [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
    Write-Host "[OK] Added $BinDir to User PATH"
} else {
    Write-Host "[OK] $BinDir already in User PATH"
}

# 5. Create Start Menu and Desktop shortcuts with content-hashed icon path for instant Explorer refresh
$WshShell = New-Object -ComObject WScript.Shell
$ExeInstalled = Join-Path $InstallDir "fastcode.exe"
$IcoInstalled = Join-Path $InstallDir "assets\$VersionedIconName"

$StartMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\FastCode"
New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
$StartLnkPath = Join-Path $StartMenuDir "FastCode.lnk"
if (Test-Path $StartLnkPath) { Remove-Item -Force $StartLnkPath }
$StartLnk = $WshShell.CreateShortcut($StartLnkPath)
$StartLnk.TargetPath = $ExeInstalled
$StartLnk.IconLocation = "$IcoInstalled,0"
$StartLnk.Description = "FastCode — Rust-Accelerated Code-OSS IDE"
$StartLnk.WorkingDirectory = $env:USERPROFILE
$StartLnk.Save()
Write-Host "[OK] Created Start Menu shortcut"

$DeskLnkPath = $null
if (-not $SkipDesktopShortcut) {
    $DesktopDir = [Environment]::GetFolderPath("Desktop")
    $DeskLnkPath = Join-Path $DesktopDir "FastCode.lnk"
    if (Test-Path $DeskLnkPath) { Remove-Item -Force $DeskLnkPath }
    $DeskLnk = $WshShell.CreateShortcut($DeskLnkPath)
    $DeskLnk.TargetPath = $ExeInstalled
    $DeskLnk.IconLocation = "$IcoInstalled,0"
    $DeskLnk.Description = "FastCode — Rust-Accelerated Code-OSS IDE"
    $DeskLnk.WorkingDirectory = $env:USERPROFILE
    $DeskLnk.Save()
    Write-Host "[OK] Created Desktop shortcut ($VersionedIconName)"
}

# 6. Register HKCU Explorer context menu ("Open with FastCode") & fastcode:// URI handler
# Use .NET Registry API directly so literal '*' in Software\Classes\*\shell is never glob-expanded.
if (-not $SkipContextMenu) {
    $hkcu = [Microsoft.Win32.Registry]::CurrentUser
    $MenuSpecs = @(
        @{ SubKey = "Software\Classes\*\shell\FastCode"; Cmd = "`"$ExeInstalled`" `"%1`"" },
        @{ SubKey = "Software\Classes\Directory\shell\FastCode"; Cmd = "`"$ExeInstalled`" `"%V`"" },
        @{ SubKey = "Software\Classes\Directory\Background\shell\FastCode"; Cmd = "`"$ExeInstalled`" `"%V`"" }
    )
    foreach ($spec in $MenuSpecs) {
        $k = $hkcu.CreateSubKey($spec.SubKey)
        $k.SetValue("", "Open with FastCode")
        $k.SetValue("Icon", $IcoInstalled)
        $k.Close()

        $kc = $hkcu.CreateSubKey("$($spec.SubKey)\command")
        $kc.SetValue("", $spec.Cmd)
        $kc.Close()
    }

    # fastcode:// protocol handler
    $pk = $hkcu.CreateSubKey("Software\Classes\fastcode")
    $pk.SetValue("", "URL:FastCode Protocol")
    $pk.SetValue("URL Protocol", "")
    $pk.Close()

    $pIcon = $hkcu.CreateSubKey("Software\Classes\fastcode\DefaultIcon")
    $pIcon.SetValue("", "`"$IcoInstalled`",0")
    $pIcon.Close()

    $pCmd = $hkcu.CreateSubKey("Software\Classes\fastcode\shell\open\command")
    $pCmd.SetValue("", "`"$ExeInstalled`" `"%1`"" )
    $pCmd.Close()
    Write-Host "[OK] Registered Explorer context menus and fastcode:// protocol"
}

# 7. Notify Windows Shell to refresh Desktop & Start Menu icons immediately
Add-Type -Namespace FastCodeShell -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("shell32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern void SHChangeNotify(int wEventId, uint uFlags, string dwItem1, string dwItem2);
'@ -ErrorAction SilentlyContinue
if ($DeskLnkPath) {
    [FastCodeShell.Native]::SHChangeNotify(0x00002000, 0x0005, $DeskLnkPath, $null)
}
[FastCodeShell.Native]::SHChangeNotify(0x08000000, 0x0000, $null, $null)
Start-Process -FilePath "ie4uinit.exe" -ArgumentList "-show" -NoNewWindow -ErrorAction SilentlyContinue

Write-Host "`nFastCode installed successfully!" -ForegroundColor Green
Write-Host "Launch via Start Menu, Desktop shortcut, Explorer right-click, or: fastcode <folder>"
exit 0
