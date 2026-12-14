<p align="center">
  <img src="assets/fastcode-256.png" width="116" height="116" alt="FastCode Logo" />
</p>

<h1 align="center">FastCode</h1>

<p align="center">
  <strong>Zero-Electron, Rust-native Code-OSS IDE for Windows — combining full VS Code compatibility with Rust developer tools and Obsidian-class knowledge workflows.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F74C00?style=flat-square" alt="MIT License" /></a>
  <a href="https://github.com/ikarisz/FastCode/releases/latest"><img src="https://img.shields.io/badge/release-v2.1.0-F74C00?style=flat-square" alt="Release v2.1.0" /></a>
  <img src="https://img.shields.io/badge/rust-1.92%2B-F74C00?style=flat-square&logo=rust&logoColor=white" alt="Rust 1.92+" />
  <img src="https://img.shields.io/badge/platform-Windows%20x64-191A1B?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/binary-0.99%20MB-E04400?style=flat-square" alt="0.99 MB Rust Binary" />
  <img src="https://img.shields.io/badge/extensions-Open%20VSX%20%2B%20GitHub%20Registry-2B2B2B?style=flat-square" alt="Open VSX and GitHub Registry" />
</p>

<p align="center">
  <img src="docs/screenshot-dark.png" alt="FastCode v2.1 Rust Dark IDE with Toolkit Sidebar and Live Rust HUD" width="960" />
</p>

---

## Overview

**FastCode** replaces VS Code's bundled Electron runtime (~226 MB `Code.exe`, duplicate Chromium/V8 stack, telemetry, and proprietary sign-in hooks) with a **0.99 MB native Rust desktop shell** (`tao` + `wry` backed by Windows OS WebView2) supervising a patched, MIT-licensed **Code-OSS (REH-Web)** backend on an authenticated `127.0.0.1` loopback socket.

FastCode delivers **100% VS Code feature & `.vsix` extension compatibility** while shipping **10 built-in, zero-login developer superpowers**—from Win32 Dev Port Radar and Local AI to an interactive Code + Notes Knowledge Graph, JSON Canvas 1.0 whiteboard, Daily Dev Journal, and a zero-server GitHub Community Registry.

---

## Built-in FastCode Toolkit (v2.1)

Accessible from the **FastCode Toolkit** Activity Bar sidebar, Status Bar HUD, and keybindings—zero accounts or third-party servers required:

### Developer Velocity Suite
| Feature | Keybinding | How It Works |
|---|---|---|
| **Dev Port Radar & Live HUD** | Status Bar / Sidebar | Scans live IPv4 listening sockets directly via Win32 `GetExtendedTcpTable` (<2 ms) and CPU/RAM via `GetSystemTimes` + `GlobalMemoryStatusEx`. Open preview, copy URL, or 1-click kill dev ports (`:3000`, `:5173`, `:8000`, etc.) with built-in self-protection. |
| **Global Quick Project Switcher** | `Alt+Shift+Space` (OS-wide) / `Ctrl+Alt+P` | Borderless always-on-top Rust overlay triggered from anywhere on Windows. Indexes Git, Rust, Node/TS, Python, Go, and C/C++ repos, reads `.git/HEAD` directly with zero subprocesses, fuzzy-ranks results, and opens workspaces instantly. |
| **Instant Scratchpad & Multi-Lang Runner** | `Ctrl+Alt+N` / `Ctrl+Alt+R` | Creates persistent scratchpads in `%LOCALAPPDATA%\FastCode\scratchpads` and runs active Rust (`cargo run` / `rustc -O`), Python, JS, TS (`node --experimental-strip-types`), PowerShell, Batch, or Go files with live streaming output and ms timing. |
| **Auto Project Command Bar** | `Ctrl+Alt+B` / Sidebar | Auto-detects `Cargo.toml`, `package.json` (`pnpm`/`yarn`/`bun`/`npm`), `pyproject.toml` (`uv`/`pytest`/`ruff`), `Makefile`, and `docker-compose.yml` scripts and runs them in named Integrated Terminals. |
| **Local AI Sidebar & Inline Diff Edit** | `Ctrl+Alt+I` / Sidebar | Zero-login streaming AI chat and code refactorer. Auto-probes local **Ollama** (`:11434`) and **LM Studio** (`:1234/v1`) or any custom BYOK OpenAI-compatible API. Inline refactors open a side-by-side VS Code Diff Preview (`Original ↔ Proposed`) before applying. |
| **1-Click Safe Git Snapshots** | `Ctrl+Alt+S` / Sidebar | Saves full working-tree + untracked snapshots via low-level Git plumbing (`GIT_INDEX_FILE` + `write-tree` + `commit-tree`) under isolated `refs/fastcode/snapshots/*`. Never pollutes `git log`, branches, or `git stash`; supports side-by-side diff and auto-backup restore. |

### Knowledge & Architecture Suite (Obsidian-Compatible)
| Feature | Keybinding | How It Works |
|---|---|---|
| **Code + Notes Knowledge Graph & Wiki-Links** | `Ctrl+Alt+G` / Sidebar | Native Rust indexer (`src/graph.rs`, `/api/graph`) scans Markdown `[[wiki-links]]`, `[links](rel.md)`, and static Rust/JS/TS/Python imports in milliseconds. Provides `[[` autocomplete, `Ctrl+Click` / `F12` jumps to notes or code symbols (`[[src/main.rs#run_gui]]`), live **Knowledge Backlinks**, and an interactive force-directed HTML5 Graph View. |
| **JSON Canvas 1.0 Whiteboard (`.canvas`)** | `Ctrl+Alt+C` / Open `*.canvas` | Built-in Custom Editor implementing the open [JSON Canvas 1.0](https://jsoncanvas.org) spec—100% compatible with Obsidian `.canvas` files. Drag/resize Markdown cards, pin live workspace code files, connect directed Bezier arrows, and commit clean JSON alongside source code (see [`docs/architecture.canvas`](docs/architecture.canvas)). |
| **Zero-Server GitHub Community Registry** | Sidebar / `Browse Registry` | Pulls curated [`registry/community-plugins.json`](registry/community-plugins.json) and [`registry/community-themes.json`](registry/community-themes.json) directly from GitHub (inspired by `obsidian-releases`), installing `.vsix` assets from GitHub Releases or Open VSX without any central server or login. |
| **Daily Dev Journal & Obsidian Vault Mode** | `Ctrl+Alt+J` / `Open Vault` | Opens/creates `notes/YYYY-MM-DD.md` pre-populated with today's Git commits, active branch, changed files (`[[wiki-links]]`), and FastCode Safe Snapshots—or opens any existing `.obsidian/` Vault directly in FastCode. |

<p align="center">
  <img src="docs/screenshot-canvas.png" alt="FastCode Built-in JSON Canvas 1.0 Interactive Architecture Whiteboard" width="960" />
</p>

---

## Benchmarks: FastCode vs. Microsoft VS Code

All measurements were recorded head-to-head on the same machine and workspace using [`scripts/benchmark.ps1`](scripts/benchmark.ps1). Raw JSON results are stored in [`docs/benchmark-results.json`](docs/benchmark-results.json).

**Test Environment**
- **CPU:** AMD Ryzen 5 5600G (6C / 12T) · **RAM:** 7.8 GB usable · **OS:** Windows 11 Pro (Build 26300)
- **Targets:** FastCode (Rust `1.94.0`, LTO + strip, Code-OSS `1.143.17232`) vs. Microsoft VS Code `1.148.0` (Electron)

| Metric | Microsoft VS Code `1.148.0` | FastCode (Rust + WebView2) | Improvement |
|---|---:|---:|---:|
| **Primary Executable Size** | `225.96 MB` (`Code.exe`) | **`0.99 MB`** (`fastcode.exe` v2.1) | **228x smaller** |
| **Total Installed Footprint** | `1,223.7 MB` | **`289.5 MB`** | **-76.3% (4.2x smaller)** |
| **CLI `--version` Latency (median, 5 runs)** | `112.9 ms` (avg `171.1 ms`) | **`18.3 ms`** (avg `20.9 ms`) | **6.2x faster** |
| **Time to First Visible Window (median, 3 runs)** | `420.0 ms` (avg `515.1 ms`) | **`59.7 ms`** (avg `80.7 ms`) | **7.0x faster** |
| **Loopback Engine Ready (`--smoke-test`, 3 runs)** | N/A | **`335.0 ms`** (`321–359 ms`) | Sub-0.35s backend boot |
| **Main Shell Private Memory** | `122.2 MB` (`Code.exe` main) | **`6.5 MB`** (`fastcode.exe`) | **-94.7% (18.8x lower)** |
| **Full Process-Tree Private Memory (8s idle)** | `1,764.7 MB` (12 processes) | **`822.3 MB`** (11 processes) | **-53.4% (-942.4 MB)** |
| **Full Process-Tree Working Set (8s idle)** | `1,741.5 MB` | **`999.0 MB`** | **-42.6% (-742.5 MB)** |
| **Orphan Processes After Force-Kill** | `2` surviving children | **`0`** (Win32 Job Object) | **Deterministic cleanup** |

> **Reproduce locally:** `powershell -ExecutionPolicy Bypass -File .\scripts\benchmark.ps1`

---

## Architecture

```mermaid
flowchart LR
    CLI["CLI / Explorer / Shortcut<br/>fastcode [paths...]"] -->|Win32 Named Pipe IPC| Shell
    HK["Windows Global Hotkey<br/>Alt+Shift+Space"] -->|RegisterHotKey| Launcher["Borderless Rust<br/>Quick Project Switcher"]
    Launcher -->|Open Workspace| Shell

    subgraph Rust["fastcode.exe — 0.99 MB Native Rust Shell"]
        Shell["tao Event Loop +<br/>Multi-Window Manager"]
        Chrome["Win32 DWM Dark Chrome +<br/>Rust-Orange Border"]
        WV2["wry WebView2 Host<br/>(Browser Accelerators Disabled)"]
        Job["Win32 Job Object<br/>(KILL_ON_JOB_CLOSE)"]
        API["Loopback Native API<br/>Ports · Metrics · Projects · Graph"]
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

---

## Quick Install (Prebuilt Release)

Download `fastcode-v2.1.0-win32-x64.zip` from [GitHub Releases](https://github.com/ikarisz/FastCode/releases/latest), extract it, and run:

```powershell
# Fetches MIT Code-OSS engine (SHA-256 verified), applies FastCode themes/toolkit, and installs per-user
powershell -ExecutionPolicy Bypass -File .\scripts\setup_engine.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

## Build from Source (Windows x64)

Prerequisites: **Rust (`>= 1.92`)**, **Python 3.10+**, **Windows 10/11 WebView2 Runtime**.

```powershell
git clone https://github.com/ikarisz/FastCode.git
cd FastCode

# 1. Download, SHA-256 verify, and patch MIT Code-OSS engine + fastcode-powerpack
powershell -ExecutionPolicy Bypass -File .\scripts\setup_engine.ps1

# 2. Build optimized Rust native shell (LTO + strip -> ~0.99 MB)
cargo build --release

# 3. Run Rust unit tests (16 tests) & live headless smoke test
cargo test
.\target\release\fastcode.exe --smoke-test

# 4. Self-install to %LOCALAPPDATA%\Programs\FastCode (no admin required)
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

Uninstall cleanly anytime:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1                 # Keep settings & extensions
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -PurgeUserData  # Full removal
```

---

## Submitting Plugins & Themes to the Community Registry

FastCode uses a zero-server GitHub registry model (inspired by `obsidian-releases`). To list an open-source plugin or theme:
1. Publish a `.vsix` asset on GitHub Releases (or publish on Open VSX).
2. Open a Pull Request adding an entry (`id`, `name`, `author`, `description`, `repo`, `openVsxId`, `tags`) to [`registry/community-plugins.json`](registry/community-plugins.json) or [`registry/community-themes.json`](registry/community-themes.json).

---

## CLI Reference

```powershell
fastcode .                                          # Open current folder
fastcode C:\path\to\project                         # Open folder in FastCode
fastcode -n C:\path\to\file.rs                      # Open file in a new window
fastcode --launcher                                 # Open Rust Quick Project Switcher overlay
fastcode --install-extension rust-lang.rust-analyzer
fastcode --install-extension .\custom-plugin.vsix   # Install local VSIX directly
fastcode --list-extensions --show-versions
fastcode --smoke-test                               # Verify engine + Rust native telemetry (JSON)
fastcode --version
fastcode --help
```

---

## Security & Isolation Model

- **Loopback-Only Binding:** Both the Code-OSS backend and Rust Native API bind strictly to `127.0.0.1` on OS-allocated ephemeral ports.
- **Cryptographic Per-Launch Tokens:** Every launch generates fresh Windows CNG (`BCryptGenRandom`) secrets (`vscode-tkn` and `X-FastCode-Token`).
- **PID Self-Protection:** `/api/ports/kill` refuses Windows system PIDs (`<= 4`) and FastCode's own shell/engine PIDs.
- **Isolated Storage:** User settings, scratchpads, extensions, and WebView2 state live under `%LOCALAPPDATA%\FastCode`.

---

## License

Released under the [MIT License](LICENSE). Built on top of the open-source Code-OSS / VSCodium ecosystem, `tao`, `wry`, and the open [JSON Canvas 1.0](https://jsoncanvas.org) specification.
