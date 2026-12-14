<p align="center">
  <img src="assets/fastcode-256.png" width="116" height="116" alt="FastCode Logo" />
</p>

<h1 align="center">FastCode</h1>

<p align="center">
  <strong>Zero-Electron, Rust-native Code-OSS IDE for Windows — supercharged with built-in Rust developer tools.</strong><br/>
  Full VS Code feature &amp; extension parity via OS WebView2, Win32 Job Objects, an authenticated loopback Code-OSS engine, and 6 native developer superpowers out of the box.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F74C00?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/version-2.0.0-F74C00?style=flat-square" alt="Version 2.0.0" />
  <img src="https://img.shields.io/badge/rust-1.92%2B-F74C00?style=flat-square&logo=rust&logoColor=white" alt="Rust 1.92+" />
  <img src="https://img.shields.io/badge/platform-Windows%20x64-191A1B?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/binary-0.97%20MB-E04400?style=flat-square" alt="0.97 MB Rust Binary" />
  <img src="https://img.shields.io/badge/extensions-Open%20VSX%20%2B%20VSIX-2B2B2B?style=flat-square" alt="Open VSX and VSIX" />
</p>

<p align="center">
  <img src="docs/screenshot-dark.png" alt="FastCode v2.0 Rust Dark IDE Screenshot with Toolkit Sidebar and Live Rust HUD" width="960" />
</p>

---

## Overview

**FastCode** replaces VS Code's bundled Electron runtime (~226 MB `Code.exe`, duplicate Chromium/V8 stack, telemetry, and proprietary sign-in hooks) with a **0.97 MB native Rust desktop shell** (`tao` + `wry` backed by Windows OS WebView2) supervising a patched, MIT-licensed **Code-OSS (REH-Web)** backend on an authenticated `127.0.0.1` loopback socket.

Because the real Code-OSS Workbench and Node Extension Host power the editor, FastCode preserves **100% VS Code feature parity**—Monaco editor, ripgrep search, Git/SCM, DAP debugger, integrated terminal, notebooks, split/diff editors, keybindings, webviews, and real `.vsix` / Open VSX extensions—while adding **6 built-in, zero-login Rust-accelerated developer tools** directly into the IDE.

---

## Built-in FastCode Toolkit (v2.0)

Accessible from the dedicated **FastCode Toolkit** Activity Bar sidebar, Status Bar HUD, and global/editor keybindings—zero external plugins or accounts required:

| Feature | Keybinding | How It Works |
|---|---|---|
| **Dev Port Radar & Live HUD** | Status Bar / Sidebar | Scans live IPv4 listening sockets directly via Win32 `GetExtendedTcpTable` (<2 ms) and CPU/RAM via `GetSystemTimes` + `GlobalMemoryStatusEx`. Open preview, copy URL, or 1-click kill stuck dev ports (`:3000`, `:5173`, `:8000`, etc.) with built-in self-protection so FastCode cannot kill itself. |
| **Global Quick Project Switcher** | `Alt+Shift+Space` (OS-wide) / `Ctrl+Alt+P` | Borderless always-on-top Rust overlay triggered from anywhere on Windows. Indexes Git, Rust, Node/TS, Python, Go, and C/C++ repositories across user folders, reads `.git/HEAD` branch directly without spawning `git.exe`, fuzzy-ranks results, and opens workspaces in milliseconds. |
| **Instant Scratchpad & Multi-Lang Runner** | `Ctrl+Alt+N` / `Ctrl+Alt+R` | Spawns persistent scratchpads in `%LOCALAPPDATA%\FastCode\scratchpads` (zero clutter in your repo) and runs active Rust (`cargo run` or `rustc -O`), Python, JavaScript, TypeScript (`node --experimental-strip-types`), PowerShell, Batch, or Go files with live output streaming and millisecond timing. |
| **Auto Project Command Bar** | `Ctrl+Alt+B` / Sidebar | Watches `Cargo.toml`, `package.json` (auto-detects `pnpm`/`yarn`/`bun`/`npm`), `pyproject.toml` (`uv`/`pytest`/`ruff`), `Makefile`, and `docker-compose.yml` to surface 1-click commands in dedicated Integrated Terminals with clickable error links. |
| **Local AI Sidebar & Inline Diff Edit** | `Ctrl+Alt+I` / Sidebar | Zero-login streaming AI chat and selection refactorer. Auto-probes local **Ollama** (`:11434`) and **LM Studio** (`:1234/v1`) or any custom BYOK OpenAI-compatible endpoint. Inline refactors always open a real side-by-side VS Code Diff Preview (`Original ↔ Proposed`) before applying edits. |
| **1-Click Safe Git Snapshots** | `Ctrl+Alt+S` / Sidebar | Captures full working-tree + untracked file snapshots using low-level Git plumbing (`GIT_INDEX_FILE` + `write-tree` + `commit-tree`) stored under isolated `refs/fastcode/snapshots/*`. Never pollutes `git log`, branches, or `git stash`; supports side-by-side file diffing and auto-backup restore. |

---

## Benchmarks: FastCode vs. Microsoft VS Code

All measurements were recorded head-to-head on the same machine and workspace using [`scripts/benchmark.ps1`](scripts/benchmark.ps1). Raw JSON results are stored in [`docs/benchmark-results.json`](docs/benchmark-results.json).

**Test Environment**
- **CPU:** AMD Ryzen 5 5600G (6C / 12T)
- **RAM:** 7.8 GB usable
- **OS:** Microsoft Windows 11 Pro (Build 26300)
- **Targets:** FastCode (Rust `1.94.0`, LTO + strip, Code-OSS `1.143.17232`) vs. Microsoft VS Code `1.148.0` (Electron)
- **Methodology:** Isolated clean `--user-data-dir` per run opening the `FastCode` repository; CLI `--version` over 5 runs; cold GUI window visibility over 3 runs; full recursive process-tree memory sampled 8 seconds after launch.

| Metric | Microsoft VS Code `1.148.0` | FastCode (Rust + WebView2) | Improvement |
|---|---:|---:|---:|
| **Primary Executable Size** | `225.96 MB` (`Code.exe`) | **`0.97 MB`** (`fastcode.exe` v2.0) | **233x smaller** |
| **Total Installed Footprint** | `1,223.7 MB` | **`289.5 MB`** | **-76.3% (4.2x smaller)** |
| **CLI `--version` Latency (median, 5 runs)** | `112.9 ms` (avg `171.1 ms`) | **`18.3 ms`** (avg `20.9 ms`) | **6.2x faster** |
| **Time to First Visible Window (median, 3 runs)** | `420.0 ms` (avg `515.1 ms`) | **`59.7 ms`** (avg `80.7 ms`) | **7.0x faster** |
| **Loopback Engine Ready (`--smoke-test`, 3 runs)** | N/A | **`335.0 ms`** (`321–359 ms`) | Sub-0.35s backend boot |
| **Main Shell Private Memory** | `122.2 MB` (`Code.exe` main) | **`6.5 MB`** (`fastcode.exe`) | **-94.7% (18.8x lower)** |
| **Full Process-Tree Private Memory (8s idle)** | `1,764.7 MB` (12 processes) | **`822.3 MB`** (11 processes) | **-53.4% (-942.4 MB)** |
| **Full Process-Tree Working Set (8s idle)** | `1,741.5 MB` | **`999.0 MB`** | **-42.6% (-742.5 MB)** |
| **Orphan Processes After Force-Kill** | `2` surviving children | **`0`** (Win32 Job Object) | **Deterministic cleanup** |

> **Memory accounting note:** Full process-tree memory sums *every* child process—including `fastcode.exe`, all shared `msedgewebview2.exe` processes, and the Code-OSS `node.exe` backend + extension host. On the same clean workspace, VS Code spawns 12 processes totaling 1,764.7 MB private memory, including `copilot-runtime.exe` (115.7 MB private). Reproduce locally with:
>
> ```powershell
> powershell -ExecutionPolicy Bypass -File .\scripts\benchmark.ps1
> ```

---

## Architecture

```mermaid
flowchart LR
    CLI["CLI / Explorer / Shortcut<br/>fastcode [paths...]"] -->|Win32 Named Pipe IPC| Shell
    HK["Windows Global Hotkey<br/>Alt+Shift+Space"] -->|RegisterHotKey| Launcher["Borderless Rust<br/>Quick Project Switcher"]
    Launcher -->|Open Workspace| Shell

    subgraph Rust["fastcode.exe — 0.97 MB Native Rust Shell"]
        Shell["tao Event Loop +<br/>Multi-Window Manager"]
        Chrome["Win32 DWM Dark Chrome +<br/>Rust-Orange Border"]
        WV2["wry WebView2 Host<br/>(Browser Accelerators Disabled)"]
        Job["Win32 Job Object<br/>(KILL_ON_JOB_CLOSE)"]
        API["Loopback Native API<br/>GetExtendedTcpTable / Metrics / Projects"]
    end

    Shell --> Chrome
    Shell --> WV2
    Shell --> Job
    Job -->|Owns Lifecycle| Engine

    subgraph Engine["MIT Code-OSS Engine (127.0.0.1:ephemeral)"]
        HTTP["Loopback HTTP/WS Server<br/>+ Frame-0 Rust Orange Theme"]
        ExtHost["Node.js Extension Host<br/>(fastcode-powerpack + Open VSX + .vsix)"]
    end

    WV2 <-->|Authenticated Loopback| HTTP
    HTTP <--> ExtHost
    ExtHost <-->|X-FastCode-Token| API
```

### Core Engineering Highlights

- **Zero Electron Bloat:** Uses Windows' OS-native WebView2 runtime rather than shipping a private Chromium distribution.
- **Single-Process Multi-Window IPC:** The primary `fastcode.exe` holds `Local\FastCode_PrimaryInstance_v1` and listens on `\\.\pipe\fastcode-ide-ipc-v1`. Secondary CLI invocations (`fastcode C:\other\repo` or `fastcode --launcher`) forward messages in milliseconds and share one Code-OSS backend.
- **Zero Orphan Processes:** The engine child process is bound to a Win32 Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, guaranteeing atomic kernel cleanup even on crash or force-kill.
- **Full Desktop Hotkey Fidelity:** Disables WebView2 browser accelerator keys (`with_browser_accelerator_keys(false)`) so `Ctrl+W`, `Ctrl+N`, `Ctrl+P`, `Ctrl+Shift+P`, `Ctrl+F`, `F5`, and `Ctrl+Shift+I` route natively into VS Code.
- **Zero Frame-0 Blue Flash:** Patches both the built-in `FastCode Rust Dark` / `FastCode Rust Light` themes and the Frame-0 inline color registry in `workbench.js` / `workbench.css` so the editor paints directly in `#121314` + Rust orange (`#F74C00`) from frame zero.
- **Privacy & Open Source by Default:** Telemetry is hardcoded `off`, proprietary Microsoft/Copilot sign-in hooks are stripped, user data is isolated under `%LOCALAPPDATA%\FastCode`, and the Extensions Marketplace uses [Open VSX](https://open-vsx.org) with offline `.vsix` support.

---

## Build & Self-Install (Windows x64)

### Prerequisites

- **Rust toolchain** (`rustc >= 1.92`, `cargo`, `x86_64-pc-windows-msvc` + MSVC Build Tools)
- **Python 3.10+** (`Pillow` only if regenerating icons from scratch)
- **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 10/11)

### Build from Source

```powershell
# 1. Clone repository
git clone https://github.com/ikarisz/FastCode.git
cd FastCode

# 2. Download, SHA-256 verify, extract, and patch MIT Code-OSS engine + fastcode-powerpack
powershell -ExecutionPolicy Bypass -File .\scripts\setup_engine.ps1

# 3. Compile optimized Rust native shell (LTO + strip -> ~0.97 MB)
cargo build --release

# 4. Run Rust unit tests (14 tests) & live headless smoke test
cargo test
.\target\release\fastcode.exe --smoke-test

# 5. Self-install to %LOCALAPPDATA%\Programs\FastCode (no admin required)
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

### Uninstall

```powershell
# Remove application, PATH entry, shortcuts, and registry entries (keep settings/extensions)
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1

# Full removal including user settings, scratchpads, and installed extensions
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -PurgeUserData
```

---

## CLI Reference

```powershell
fastcode .                                          # Open current directory
fastcode C:\path\to\project                         # Open folder in FastCode
fastcode -n C:\path\to\main.rs                      # Open file in a new window
fastcode --launcher                                 # Open Rust Quick Project Switcher overlay
fastcode --install-extension rust-lang.rust-analyzer
fastcode --install-extension .\custom-plugin.vsix   # Install local VSIX directly
fastcode --list-extensions --show-versions
fastcode --uninstall-extension <publisher.name>
fastcode --update-extensions
fastcode --smoke-test                               # Verify engine + Rust native telemetry (JSON)
fastcode --version
fastcode --help
```

---

## Repository Structure

```text
FastCode/
├── Cargo.toml                           # Rust v2.0 manifest & LTO/strip release profile
├── build.rs                             # Windows PE icon, version metadata & PerMonitorV2 manifest
├── src/
│   ├── main.rs                          # tao/wry multi-window event loop, IPC, launcher, smoke test
│   ├── api.rs                           # Authenticated 127.0.0.1 HTTP/JSON sidecar API
│   ├── sysinfo.rs                       # Win32 GetExtendedTcpTable Port Radar + CPU/RAM telemetry
│   ├── projects.rs                      # Parallel Rust repo scanner, .git/HEAD reader & fuzzy scorer
│   ├── launcher.rs                      # Borderless floating Quick Project Switcher UI
│   ├── engine.rs                        # Engine discovery, CNG token, loopback probe, extension CLI
│   ├── win32.rs                         # DWM chrome, Job Object, Named Pipe IPC, RegisterHotKey
│   ├── cli.rs                           # Zero-dependency VS Code-compatible CLI parser
│   └── splash.rs                        # Instant <25ms dark + Rust-orange vector SVG boot surface
├── extensions/
│   └── fastcode-powerpack/              # Built-in extension powering all 6 FastCode Toolkit features
│       ├── package.json
│       ├── media/fastcode-sidebar.svg
│       └── src/
│           ├── extension.js             # Entry point & Quick Project Switcher command
│           ├── nativeApi.js             # Authenticated Rust loopback client
│           ├── portRadar.js             # Dev Port Radar TreeView + Status Bar CPU/RAM HUD
│           ├── projectCommands.js       # Auto Cargo/npm/pyproject/Makefile/Docker command bar
│           ├── scratchpadRunner.js      # Instant Scratchpads + Multi-Language Code Runner
│           ├── snapshots.js             # Isolated Git plumbing Safe Snapshots + Diff + Restore
│           └── localAi.js               # Streaming Local AI Sidebar + Inline Diff Refactor
├── assets/                              # Multi-resolution .ico, .png, .svg & raw .rgba icons
├── scripts/                             # setup_engine, patch_engine, generate_icons, install, uninstall, benchmark
├── docs/                                # Live IDE screenshot & raw benchmark telemetry JSON
└── LICENSE                              # MIT License
```

---

## Security & Isolation Model

- **Loopback-Only Binding:** Both the Code-OSS backend and the Rust Native API bind strictly to `127.0.0.1` on OS-allocated ephemeral ports—never `0.0.0.0`.
- **Cryptographic Per-Launch Tokens:** Every launch generates fresh Windows CNG (`BCryptGenRandom`) secrets for both the Code-OSS server (`vscode-tkn`) and the Rust Native API (`X-FastCode-Token`).
- **PID Self-Protection:** `/api/ports/kill` rejects Windows system PIDs (`<= 4`) as well as FastCode's own shell and engine PIDs.
- **External Navigation Guard:** WebView2 navigation is pinned to the local loopback origin; external `http://` / `https://` links open in the system default browser via `ShellExecuteW`.
- **Isolated Storage:** Settings, scratchpads, extensions, and WebView2 state live under `%LOCALAPPDATA%\FastCode`, never touching existing VS Code or VSCodium profiles.

---

## License

Released under the [MIT License](LICENSE). Built on top of the open-source Code-OSS / VSCodium ecosystem, `tao`, and `wry`.
