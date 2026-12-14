<#
.SYNOPSIS
    Cleanly uninstalls FastCode from %LOCALAPPDATA%\Programs\FastCode,
    removes User PATH entry, shortcuts, context menus, and protocol registration.
#>
[CmdletBinding()]
param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "Programs\FastCode"),
    [switch]$PurgeUserData
)

$ErrorActionPreference = "Stop"

# Stop running FastCode shell if active
Get-Process -Name "fastcode" -ErrorAction SilentlyContinue | Stop-Process -Force

# 1. Remove User PATH entry
$BinDir = Join-Path $InstallDir "bin"
$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
$Filtered = @($UserPath -split ';' | Where-Object { $_ -and ($_ -ne $BinDir) })
[Environment]::SetEnvironmentVariable("Path", ($Filtered -join ';'), "User")

# 2. Remove shortcuts
$StartMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\FastCode"
if (Test-Path $StartMenuDir) { Remove-Item -Recurse -Force $StartMenuDir }
$DeskLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "FastCode.lnk"
if (Test-Path $DeskLnk) { Remove-Item -Force $DeskLnk }

# 3. Remove HKCU Explorer context menus & protocol handler (literal '*' via .NET Registry API)
$hkcu = [Microsoft.Win32.Registry]::CurrentUser
foreach ($sub in @(
    "Software\Classes\*\shell\FastCode",
    "Software\Classes\Directory\shell\FastCode",
    "Software\Classes\Directory\Background\shell\FastCode",
    "Software\Classes\fastcode"
)) {
    $hkcu.DeleteSubKeyTree($sub, $false)
}

# 4. Remove install directory
if (Test-Path $InstallDir) {
    Remove-Item -Recurse -Force $InstallDir
}

if ($PurgeUserData) {
    $DataDir = Join-Path $env:LOCALAPPDATA "FastCode"
    if (Test-Path $DataDir) { Remove-Item -Recurse -Force $DataDir }
}

Write-Host "FastCode uninstalled cleanly." -ForegroundColor Green
