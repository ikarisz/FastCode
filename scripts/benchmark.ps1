<#
.SYNOPSIS
    Reproducible head-to-head benchmark comparing FastCode (Rust + OS WebView2 + Code-OSS)
    against Microsoft Visual Studio Code (Electron) on the same Windows machine and workspace.
.DESCRIPTION
    Measures:
      1. Primary executable size & total installed footprint on disk
      2. CLI cold invocation latency (--version, 5 runs)
      3. Time to First Visible Main Window (3 runs, isolated user-data-dir)
      4. Settled idle process count & full process-tree Working Set / Private Memory (8s after launch)
      5. Post-close orphan process check
    Outputs structured JSON + human-readable table.
#>
[CmdletBinding()]
param(
    [string]$FastCodeExe = (Join-Path $env:LOCALAPPDATA "Programs\FastCode\fastcode.exe"),
    [string]$FastCodeDir = (Join-Path $env:LOCALAPPDATA "Programs\FastCode"),
    [string]$VSCodeExe   = (Join-Path $env:LOCALAPPDATA "Programs\Microsoft VS Code\Code.exe"),
    [string]$VSCodeCmd   = (Join-Path $env:LOCALAPPDATA "Programs\Microsoft VS Code\bin\code.cmd"),
    [string]$VSCodeDir   = (Join-Path $env:LOCALAPPDATA "Programs\Microsoft VS Code"),
    [string]$Workspace   = "",
    [int]$LaunchRuns     = 3,
    [int]$CliRuns        = 5
)

$ErrorActionPreference = "Stop"
if (-not $Workspace) { $Workspace = Split-Path -Parent $PSScriptRoot }

Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public struct BM_RECT { public int Left; public int Top; public int Right; public int Bottom; }
public class BenchWin {
    public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out BM_RECT lpRect);
    public static bool HasLargeVisibleWindow(HashSet<uint> pids) {
        bool found = false;
        EnumWindows((h, l) => {
            uint p; GetWindowThreadProcessId(h, out p);
            if (pids.Contains(p) && IsWindowVisible(h)) {
                BM_RECT r;
                if (GetWindowRect(h, out r)) {
                    if ((r.Right - r.Left) > 500 && (r.Bottom - r.Top) > 300) {
                        found = true;
                        return false;
                    }
                }
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }
}
"@

function Get-DirSizeBytes([string]$Path) {
    $sum = (Get-ChildItem -Path $Path -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
    if (-not $sum) { return 0 }
    return [int64]$sum
}

function Get-ProcessTree([int]$RootPid) {
    $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, WorkingSetSize, PrivatePageCount
    $byParent = @{}
    $byId = @{}
    foreach ($p in $all) {
        $byId[[int]$p.ProcessId] = $p
        $pp = [int]$p.ParentProcessId
        if (-not $byParent.ContainsKey($pp)) { $byParent[$pp] = New-Object System.Collections.ArrayList }
        [void]$byParent[$pp].Add($p)
    }
    $result = New-Object System.Collections.ArrayList
    $queue = New-Object System.Collections.Queue
    if ($byId.ContainsKey($RootPid)) { $queue.Enqueue($byId[$RootPid]) }
    $seen = New-Object System.Collections.Generic.HashSet[int]
    while ($queue.Count -gt 0) {
        $cur = $queue.Dequeue()
        if ($seen.Add([int]$cur.ProcessId)) {
            [void]$result.Add($cur)
            if ($byParent.ContainsKey([int]$cur.ProcessId)) {
                foreach ($ch in $byParent[[int]$cur.ProcessId]) { $queue.Enqueue($ch) }
            }
        }
    }
    return $result
}

function Kill-ProcessTree([int]$RootPid) {
    $tree = Get-ProcessTree $RootPid
    # Kill root first for JobObject test, then any stragglers
    Stop-Process -Id $RootPid -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 600
    $survivors = @()
    foreach ($p in $tree) {
        if ([int]$p.ProcessId -ne $RootPid) {
            if (Get-Process -Id ([int]$p.ProcessId) -ErrorAction SilentlyContinue) {
                $survivors += [int]$p.ProcessId
            }
        }
    }
    $orphanCount = $survivors.Count
    foreach ($s in $survivors) { Stop-Process -Id $s -Force -ErrorAction SilentlyContinue }
    return $orphanCount
}

function Get-Median([double[]]$Values) {
    $sorted = $Values | Sort-Object
    $n = $sorted.Count
    if ($n -eq 0) { return 0 }
    if ($n % 2 -eq 1) { return [math]::Round($sorted[[int][math]::Floor($n / 2)], 1) }
    return [math]::Round(($sorted[$n / 2 - 1] + $sorted[$n / 2]) / 2.0, 1)
}

function Measure-Cli([string]$FilePath, [string[]]$CliArgs, [int]$Runs) {
    $times = @()
    for ($i = 0; $i -lt $Runs; $i++) {
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $null = & $FilePath @CliArgs 2>&1 | Out-String
        $sw.Stop()
        $times += $sw.Elapsed.TotalMilliseconds
    }
    return @{
        runs_ms   = @($times | ForEach-Object { [math]::Round($_, 1) })
        median_ms = Get-Median $times
        avg_ms    = [math]::Round(($times | Measure-Object -Average).Average, 1)
    }
}

function Measure-GuiApp([string]$Name, [string]$Exe, [string]$ProcName, [string[]]$BaseArgs, [int]$Runs) {
    $windowMs = @()
    $lastTreeSummary = $null
    $orphanTotals = 0

    for ($run = 1; $run -le $Runs; $run++) {
        $tmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("bench_" + $Name.ToLower() + "_" + [guid]::NewGuid().ToString("N").Substring(0, 8))
        New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null

        $prePids = New-Object System.Collections.Generic.HashSet[int]
        Get-Process -Name $ProcName -ErrorAction SilentlyContinue | ForEach-Object { [void]$prePids.Add($_.Id) }

        $argList = @("--user-data-dir", "`"$tmpDir`"") + $BaseArgs
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $proc = Start-Process -FilePath $Exe -ArgumentList ($argList -join " ") -PassThru

        $deadline = [DateTime]::UtcNow.AddSeconds(25)
        $seenWin = $false
        $trackedRoot = $proc.Id
        while ([DateTime]::UtcNow -lt $deadline) {
            $pidSet = New-Object System.Collections.Generic.HashSet[uint32]
            [void]$pidSet.Add([uint32]$proc.Id)
            Get-Process -Name $ProcName -ErrorAction SilentlyContinue | ForEach-Object {
                if (-not $prePids.Contains($_.Id)) { [void]$pidSet.Add([uint32]$_.Id) }
            }
            if ([BenchWin]::HasLargeVisibleWindow($pidSet)) {
                $sw.Stop()
                $seenWin = $true
                break
            }
            Start-Sleep -Milliseconds 20
        }
        if (-not $seenWin) { $sw.Stop() }
        $windowMs += $sw.Elapsed.TotalMilliseconds

        # Collect all newly spawned processes belonging to this run
        $runRootPids = New-Object System.Collections.Generic.HashSet[int]
        [void]$runRootPids.Add($proc.Id)
        Get-Process -Name $ProcName -ErrorAction SilentlyContinue | ForEach-Object {
            if (-not $prePids.Contains($_.Id)) { [void]$runRootPids.Add($_.Id) }
        }

        if ($run -eq $Runs) {
            Start-Sleep -Seconds 8
            $allTree = New-Object System.Collections.ArrayList
            $seenIds = New-Object System.Collections.Generic.HashSet[int]
            foreach ($rp in $runRootPids) {
                foreach ($node in (Get-ProcessTree $rp)) {
                    if ($seenIds.Add([int]$node.ProcessId)) { [void]$allTree.Add($node) }
                }
            }
            $totalWs = 0L
            $totalPriv = 0L
            $breakdown = @()
            foreach ($p in $allTree) {
                $ws = [int64]$p.WorkingSetSize
                $pr = [int64]$p.PrivatePageCount
                $totalWs += $ws
                $totalPriv += $pr
                $breakdown += @{
                    name       = $p.Name
                    pid        = [int]$p.ProcessId
                    ws_mb      = [math]::Round($ws / 1MB, 1)
                    private_mb = [math]::Round($pr / 1MB, 1)
                }
            }
            $lastTreeSummary = @{
                process_count  = $allTree.Count
                total_ws_mb    = [math]::Round($totalWs / 1MB, 1)
                total_priv_mb  = [math]::Round($totalPriv / 1MB, 1)
                processes      = $breakdown
            }
        }

        $orphanTotals += Kill-ProcessTree $proc.Id
        foreach ($rp in $runRootPids) {
            if ($rp -ne $proc.Id) {
                Stop-Process -Id $rp -Force -ErrorAction SilentlyContinue
            }
        }
        Start-Sleep -Milliseconds 500
        Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue
    }

    return @{
        window_visible_ms = @{
            runs_ms   = @($windowMs | ForEach-Object { [math]::Round($_, 1) })
            median_ms = Get-Median $windowMs
            avg_ms    = [math]::Round(($windowMs | Measure-Object -Average).Average, 1)
        }
        settled_memory    = $lastTreeSummary
        orphans_after_kill = $orphanTotals
    }
}

Write-Host "==> Gathering system info & disk footprints..." -ForegroundColor DarkYellow
$cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1)
$os  = (Get-CimInstance Win32_OperatingSystem)
$ramGb = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)

$fcExeBytes = (Get-Item $FastCodeExe).Length
$vsExeBytes = (Get-Item $VSCodeExe).Length
$fcDirBytes = Get-DirSizeBytes $FastCodeDir
$vsDirBytes = Get-DirSizeBytes $VSCodeDir

Write-Host "==> Measuring CLI --version latency ($CliRuns runs each)..." -ForegroundColor DarkYellow
$fcCli = Measure-Cli $FastCodeExe @("--version") $CliRuns
$vsCli = Measure-Cli $VSCodeCmd   @("--version") $CliRuns

Write-Host "==> Measuring FastCode --smoke-test backend boot (3 runs)..." -ForegroundColor DarkYellow
$smokeBoots = @()
for ($i = 0; $i -lt 3; $i++) {
    $out = & $FastCodeExe --smoke-test | Out-String
    $j = $out | ConvertFrom-Json
    $smokeBoots += [double]$j.boot_ms
}

Write-Host "==> Measuring FastCode GUI launch & settled RAM ($LaunchRuns runs)..." -ForegroundColor DarkYellow
$fcGui = Measure-GuiApp "FastCode" $FastCodeExe "fastcode" @("`"$Workspace`"") $LaunchRuns

Write-Host "==> Measuring VS Code GUI launch & settled RAM ($LaunchRuns runs)..." -ForegroundColor DarkYellow
$vsGui = Measure-GuiApp "VSCode" $VSCodeExe "Code" @("--new-window", "`"$Workspace`"") $LaunchRuns

$report = [ordered]@{
    timestamp = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ssK")
    system = [ordered]@{
        cpu       = $cpu.Name.Trim()
        cores     = "$($cpu.NumberOfCores)C/$($cpu.NumberOfLogicalProcessors)T"
        ram_gb    = $ramGb
        os        = "$($os.Caption.Trim()) (Build $($os.BuildNumber))"
    }
    fastcode = [ordered]@{
        exe_bytes        = $fcExeBytes
        exe_mb           = [math]::Round($fcExeBytes / 1MB, 2)
        install_dir_mb   = [math]::Round($fcDirBytes / 1MB, 1)
        cli_version      = $fcCli
        engine_boot_ms   = @{ runs = $smokeBoots; median_ms = Get-Median $smokeBoots }
        gui              = $fcGui
    }
    vscode = [ordered]@{
        exe_bytes        = $vsExeBytes
        exe_mb           = [math]::Round($vsExeBytes / 1MB, 2)
        install_dir_mb   = [math]::Round($vsDirBytes / 1MB, 1)
        cli_version      = $vsCli
        gui              = $vsGui
    }
}

$json = $report | ConvertTo-Json -Depth 8
$outFile = Join-Path (Split-Path -Parent $PSScriptRoot) "docs\benchmark-results.json"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $outFile) | Out-Null
Set-Content -Path $outFile -Value $json -Encoding UTF8
Write-Output $json
