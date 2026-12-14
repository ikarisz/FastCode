<p align="center">
  <img src="assets/fastcode-256.png" width="116" height="116" alt="FastCode Logo" />
</p>

<h1 align="center">FastCode</h1>

<p align="center">
  <strong>Zero-Electron, Rust-native Code-OSS IDE for Windows.</strong><br/>
  Full VS Code feature &amp; extension compatibility via OS WebView2, Win32 Job Objects, and an authenticated loopback Code-OSS engine.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F74C00?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/rust-1.92%2B-F74C00?style=flat-square&logo=rust&logoColor=white" alt="Rust 1.92+" />
  <img src="https://img.shields.io/badge/platform-Windows%20x64-191A1B?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/binary-0.84%20MB-E04400?style=flat-square" alt="0.84 MB Rust Binary" />
  <img src="https://img.shields.io/badge/extensions-Open%20VSX%20%2B%20VSIX-2B2B2B?style=flat-square" alt="Open VSX and VSIX" />
</p>

<p align="center">
  <img src="docs/screenshot-dark.png" alt="FastCode Rust Dark IDE Screenshot" width="960" />
</p>

---

## Overview

**FastCode** replaces VS Code's bundled Electron runtime (~226 MB `Code.exe`, duplicate Chromium/V8 stack, telemetry, and proprietary sign-in hooks) with a **0.84 MB native Rust desktop shell** (`tao` + `wry` backed by Windows OS WebView2) supervising a patched, MIT-licensed **Code-OSS (REH-Web)** backend on an authenticated `127.0.0.1` loopback socket.

Because the real Code-OSS Workbench and Node Extension Host power the editor, FastCode preserves **100% VS Code feature parity**—Monaco editor, ripgrep search, Git/SCM, DAP debugger, integrated terminal, notebooks, split/diff editors, keybindings, webviews, and real `.vsix` / Open VSX extensions—while drastically cutting binary size, disk footprint, CLI startup latency, time-to-first-window, and idle memory consumption.

---

## Benchmarks: FastCode vs. Microsoft VS Code

All measurements were recorded head-to-head on the same machine and workspace using [`scripts/benchmark.ps1`](scripts/benchmark.ps1). Raw JSON results are stored in [`docs/benchmark-results.json`](docs/benchmark-results.json).

**Test Environment**
- **CPU:** AMD Ryzen 5 5600G (6C / 12T)
- **RAM:** 7.8 GB usable
- **OS:** Microsoft Windows 11 Pro (Build 26300)
- **Targets:** FastCode `1.0.0` (Rust `1.94.0`, LTO + strip, Code-OSS `1.143.17232`) vs. Microsoft VS Code `1.148.0` (Electron)
- **Methodology:** Isolated clean `--user-data-dir` per run opening the `FastCode` repository; CLI `--version` over 5 runs; cold GUI window visibility over 3 runs; full recursive process-tree memory sampled 8 seconds after launch.

| Metric | Microsoft VS Code `1.148.0` | FastCode `1.0.0` | Improvement |
|---|---:|---:|---:|
| **Primary Executable Size** | `225.96 MB` (`Code.exe`) | **`0.84 MB`** (`fastcode.exe`) | **269x smaller** |
| **Total Installed Footprint** | `1,223.7 MB` | **`289.5 MB`** | **-76.3% (4.2x smaller)** |
| **CLI `--version` Latency (median, 5 runs)** | `112.9 ms` (avg `171.1 ms`) | **`18.3 ms`** (avg `20.9 ms`) | **6.2x faster** |
| **Time to First Visible Window (median, 3 runs)** | `420.0 ms` (avg `515.1 ms`) | **`59.7 ms`** (avg `80.7 ms`) | **7.0x faster** |
| **Loopback Engine Ready (`--smoke-test`, 3 runs)** | N/A | **`335.0 ms`** (`321–359 ms`) | Sub-0.35s backend boot |
| **Main Shell Private Memory** | `122.2 MB` (`Code.exe` main) | **`6.5 MB`** (`fastcode.exe`) | **-94.7% (18.8x lower)** |
| **Full Process-Tree Private Memory (8s idle)** | `1,764.7 MB` (12 processes) | **`822.3 MB`** (11 processes) | **-53.4% (-942.4 MB)** |
| **Full Process-Tree Working Set (8s idle)** | `1,741.5 MB` | **`999.0 MB`** | **-42.6% (-742.5 MB)** |
| **Orphan Processes After Force-Kill** | `2` surviving children | **`0`** (Win32 Job Object) | **Deterministic cleanup** |

> **Notes on memory accounting:** The full process-tree measurement includes *every* spawned child process—for FastCode that counts `fastcode.exe` (6.5 MB private), all shared `msedgewebview2.exe` processes (429.6 MB private), and the Code-OSS `node.exe` server + extension host (385.2 MB private). On the same clean workspace, VS Code spawns 12 processes totaling 1,764.7 MB private memory, including `copilot-runtime.exe` (115.7 MB private). Reproduce locally with:
>
> ```powershell
> powershell -ExecutionPolicy Bypass -File .\scripts\benchmark.ps1
> ```

---

## Architecture

```mermaid
flowchart LR
    CLI["CLI / Explorer / Shortcut<br/>fastcode [paths...]"] -->|Win32 Named Pipe IPC| Shell
    subgraph Rust["fastcode.exe — 0.84 MB Native Rust Shell"]
        Shell["tao Event Loop +<br/>Multi-Window Manager"]
        Chrome["Win32 DWM Dark Chrome +<br/>Rust-Orange Border"]
        WV2["wry WebView2 Host<br/>(Browser Accelerators Disabled)"]
        Job["Win32 Job Object<br/>(KILL_ON_JOB_CLOSE)"]
        CNG["Windows CNG<br/>256-bit Token"]
    end
    Shell --> Chrome
    Shell --> WV2
    Shell --> Job
    CNG --> Engine
    Job -->|Owns Lifecycle| Engine
    subgraph Engine["MIT Code-OSS Engine (127.0.0.1:ephemeral)"]
        HTTP["Loopback HTTP/WS Server<br/>+ FastCode Rust Themes"]
        ExtHost["Node.js Extension Host<br/>(Open VSX + Local .vsix)"]
    end
    WV2 <-->|Authenticated Loopback| HTTP
    HTTP <--> ExtHost
```

### Core Engineering Decisions

- **Zero Electron Bloat:** Delegates rendering to the OS-installed Microsoft Edge WebView2 runtime rather than shipping a private Chromium distribution.
- **Single-Process Multi-Window IPC:** The first `fastcode.exe` instance acquires `Local\FastCode_PrimaryInstance_v1` and listens on `\\.\pipe\fastcode-ide-ipc-v1`. Secondary CLI invocations (`fastcode C:\other\repo`) forward arguments over the pipe in milliseconds and open additional native windows sharing one Code-OSS backend.
- **Zero Orphan Processes:** The local engine process is immediately assigned to a Win32 Job Object configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. Even on crash or Task Manager termination, Windows tears down the entire backend tree atomically.
- **Full Desktop Hotkey Fidelity:** Disables WebView2 browser accelerator keys (`with_browser_accelerator_keys(false)`), allowing `Ctrl+W`, `Ctrl+N`, `Ctrl+P`, `Ctrl+Shift+P`, `Ctrl+F`, `F5`, and `Ctrl+Shift+I` to route directly into VS Code.
- **Zero Frame-0 Blue Flash:** Patches both the built-in `FastCode Rust Dark` / `FastCode Rust Light` themes and the Frame-0 inline color registry inside `workbench.js` / `workbench.css` so the UI opens directly in dark `#121314` + Rust orange (`#F74C00`) with zero blue flash.
- **Privacy & Open Source by Default:** Telemetry is hardcoded `off`, proprietary Microsoft/Copilot sign-in hooks and auto-updates are removed, user data is isolated under `%LOCALAPPDATA%\FastCode`, and the Extensions Marketplace points to the open-source [Open VSX Registry](https://open-vsx.org) with full offline `.vsix` support.

---

## Build & Self-Install (Windows x64)

### Prerequisites

- **Rust toolchain** (`rustc >= 1.92`, `cargo`, `x86_64-pc-windows-msvc` + MSVC Build Tools)
- **Python 3.10+** (with `Pillow` only if regenerating icons from scratch)
- **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 10/11)

### Build from Source

```powershell
# 1. Clone repository
git clone https://github.com/ikarisz/FastCode.git
cd FastCode

# 2. Download, SHA-256 verify, extract, and rebrand the MIT Code-OSS engine
powershell -ExecutionPolicy Bypass -File .\scripts\setup_engine.ps1

# 3. Compile optimized Rust native shell (LTO + strip -> ~0.84 MB)
cargo build --release

# 4. Run unit tests & headless live engine smoke test
cargo test
.\target\release\fastcode.exe --smoke-test

# 5. Self-install to %LOCALAPPDATA%\Programs\FastCode (no admin required)
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

The self-installer performs a clean per-user installation:
- Copies `fastcode.exe`, versioned `.ico` assets (busting Windows Explorer's icon cache), and the patched MIT Code-OSS engine to `%LOCALAPPDATA%\Programs\FastCode`
- Adds `%LOCALAPPDATA%\Programs\FastCode\bin` to User `PATH` (`fastcode` CLI)
- Creates Start Menu and Desktop shortcuts
- Registers Windows Explorer context menu entries (`Open with FastCode` on files, folders, and directory backgrounds) and the `fastcode://` URI scheme

### Uninstall

```powershell
# Remove application, PATH entry, shortcuts, and registry entries (keep settings/extensions)
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1

# Full removal including user settings and installed extensions
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -PurgeUserData
```

---

## CLI Reference

```powershell
fastcode .                                          # Open current directory
fastcode C:\path\to\project                         # Open folder in FastCode
fastcode -n C:\path\to\main.rs                      # Open file in a new window
fastcode --install-extension rust-lang.rust-analyzer
fastcode --install-extension .\custom-plugin.vsix   # Install local VSIX directly
fastcode --list-extensions --show-versions
fastcode --uninstall-extension <publisher.name>
fastcode --update-extensions
fastcode --smoke-test                               # Verify engine boot & Open VSX health (JSON)
fastcode --version
fastcode --help
```

---

## Repository Structure

```text
FastCode/
├── Cargo.toml                  # Rust crate manifest & LTO/strip release profile
├── build.rs                    # Windows PE icon, version metadata & PerMonitorV2 manifest
├── src/
│   ├── main.rs                 # tao/wry multi-window event loop, IPC routing, smoke-test runner
│   ├── engine.rs               # Engine discovery, CNG token, loopback readiness, extension CLI
│   ├── win32.rs                # DWM dark chrome, Win32 Job Object, Named Pipe IPC, ShellExecute
│   ├── cli.rs                  # Zero-dependency VS Code-compatible CLI argument parser
│   └── splash.rs               # Instant <25ms dark + Rust-orange vector SVG boot surface
├── assets/                     # Multi-resolution .ico, .png (16..512), .svg & raw .rgba icons
├── scripts/
│   ├── setup_engine.ps1        # Fetches & SHA-256 verifies MIT Code-OSS REH-Web engine
│   ├── patch_engine.py         # Installs Rust themes, patches Frame-0 colors, Open VSX, SVGs
│   ├── generate_icons.py       # Generates recolored & rotated icon set from source geometry
│   ├── install.ps1             # Per-user self-installer (PATH, shortcuts, Explorer menu)
│   ├── uninstall.ps1           # Clean uninstaller
│   └── benchmark.ps1           # Reproducible FastCode vs. VS Code benchmark suite
├── docs/
│   ├── screenshot-dark.png     # Live capture of FastCode Rust Dark
│   └── benchmark-results.json  # Raw benchmark telemetry from benchmark.ps1
└── LICENSE                     # MIT License
```

---

## Security & Isolation Model

- **Loopback-Only Binding:** The Code-OSS backend binds strictly to `127.0.0.1` on an OS-allocated ephemeral port—never `0.0.0.0`.
- **Cryptographic Per-Launch Token:** Every launch generates a fresh 256-bit hex secret via Windows CNG (`BCryptGenRandom` with `BCRYPT_USE_SYSTEM_PREFERRED_RNG`) required on HTTP and WebSocket connections.
- **External Navigation Guard:** WebView2 navigation is pinned to the local loopback origin; external `http://` / `https://` links are handed off to the system default browser via `ShellExecuteW`.
- **Isolated Storage:** Settings, extensions, and WebView2 cache live under `%LOCALAPPDATA%\FastCode\data`, never modifying existing VS Code or VSCodium installations.

---

## License

Released under the [MIT License](LICENSE). Built on top of the open-source Code-OSS / VSCodium ecosystem, `tao`, and `wry`.
