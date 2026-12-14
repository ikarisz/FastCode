#![cfg_attr(not(test), windows_subsystem = "windows")]

mod api;
mod cli;
mod engine;
mod graph;
mod launcher;
mod projects;
mod splash;
mod sysinfo;
mod win32;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use serde::Deserialize;
use serde_json::json;
use tao::dpi::{LogicalPosition, LogicalSize};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy, EventLoopWindowTarget};
use tao::platform::windows::WindowExtWindows;
use tao::window::{Icon, Window, WindowBuilder, WindowId};
use wry::{NewWindowResponse, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows};

use crate::api::NativeApiServer;
use crate::cli::{Command, LaunchOptions, help_text, parse_args};
use crate::engine::{EngineHandle, FastCodePaths, run_extension_cli};
use crate::projects::scan_projects;
use crate::win32::{
    IpcOpenRequest, PrimaryInstanceMutex, apply_fastcode_window_chrome, attach_parent_console,
    open_external_url, show_error_dialog, spawn_global_hotkey_listener, spawn_ipc_listener,
    try_send_ipc_request,
};

#[derive(Debug)]
enum UserEvent {
    EngineReady(Result<Arc<EngineHandle>, String>),
    OpenUrlInNewWindow(String),
    OpenFolderPath(PathBuf),
    IpcOpen(IpcOpenRequest),
    UpdateWindowTitle(WindowId, String),
    ToggleLauncher,
    CloseLauncher,
}

struct FastCodeWindow {
    window: Window,
    webview: WebView,
}

#[derive(Deserialize)]
struct LauncherMessage {
    #[serde(rename = "type")]
    kind: String,
    path: Option<String>,
}

fn is_loopback_url(url: &str) -> bool {
    if url.starts_with("http://127.0.0.1:") || url.starts_with("http://localhost:") {
        return true;
    }
    if let Some(rest) = url.strip_prefix("http://") {
        let host_port = rest.split('/').next().unwrap_or("");
        let host = host_port.split(':').next().unwrap_or("");
        if host == "localhost" || host.ends_with(".localhost") || host == "127.0.0.1" {
            return true;
        }
    }
    false
}

fn load_embedded_icon() -> Option<Icon> {
    let rgba = include_bytes!("../assets/fastcode-32.rgba").to_vec();
    Icon::from_rgba(rgba, 32, 32).ok()
}

fn create_window_with_webview(
    target: &EventLoopWindowTarget<UserEvent>,
    web_context: &mut WebContext,
    proxy: EventLoopProxy<UserEvent>,
    initial_url: Option<&str>,
    allowed_origin: Option<String>,
) -> Result<(WindowId, FastCodeWindow), String> {
    let mut wb = WindowBuilder::new()
        .with_title("FastCode")
        .with_inner_size(LogicalSize::new(1400.0, 900.0))
        .with_min_inner_size(LogicalSize::new(640.0, 420.0));

    if let Some(icon) = load_embedded_icon() {
        wb = wb.with_window_icon(Some(icon));
    }

    let window = wb
        .build(target)
        .map_err(|e| format!("Failed creating native window: {e}"))?;

    apply_fastcode_window_chrome(window.hwnd());
    let win_id = window.id();

    let title_proxy = proxy.clone();
    let new_win_proxy = proxy.clone();
    let nav_origin = allowed_origin.clone();
    let pop_origin = allowed_origin;

    let mut builder = WebViewBuilder::new_with_web_context(web_context)
        .with_background_color((18, 19, 20, 255))
        .with_browser_accelerator_keys(false)
        .with_devtools(true)
        .with_document_title_changed_handler(move |title| {
            let clean = if title.trim().is_empty() {
                "FastCode".to_string()
            } else {
                title
            };
            let _ = title_proxy.send_event(UserEvent::UpdateWindowTitle(win_id, clean));
        })
        .with_new_window_req_handler(move |url, _features| {
            let is_local = url.starts_with("http://127.0.0.1:")
                || url.starts_with("http://localhost:")
                || pop_origin
                    .as_deref()
                    .is_some_and(|origin| url.starts_with(origin));
            if is_local {
                let _ = new_win_proxy.send_event(UserEvent::OpenUrlInNewWindow(url));
            } else {
                open_external_url(&url);
            }
            NewWindowResponse::Deny
        })
        .with_navigation_handler(move |url| {
            if url.starts_with("about:")
                || url.starts_with("data:")
                || url.starts_with("blob:")
                || is_loopback_url(&url)
            {
                return true;
            }
            if let Some(origin) = nav_origin.as_deref() {
                if url.starts_with(origin) {
                    return true;
                }
            }
            open_external_url(&url);
            false
        });

    builder = match initial_url {
        Some(url) => builder.with_url(url),
        None => builder.with_html(splash::splash_html()),
    };

    let webview = builder
        .build(&window)
        .map_err(|e| format!("Failed initializing WebView2: {e}"))?;

    Ok((win_id, FastCodeWindow { window, webview }))
}

fn create_launcher_window(
    target: &EventLoopWindowTarget<UserEvent>,
    web_context: &mut WebContext,
    proxy: EventLoopProxy<UserEvent>,
) -> Result<(WindowId, FastCodeWindow), String> {
    let projects = scan_projects("", &[]);
    let projects_json = serde_json::to_string(&projects).unwrap_or_else(|_| "[]".to_string());
    let html = launcher::launcher_html(&projects_json);

    let width = 680.0;
    let height = 450.0;
    let mut wb = WindowBuilder::new()
        .with_title("FastCode Quick Switcher")
        .with_inner_size(LogicalSize::new(width, height))
        .with_decorations(false)
        .with_resizable(false)
        .with_always_on_top(true);

    if let Some(monitor) = target.primary_monitor() {
        let scale = monitor.scale_factor();
        let size = monitor.size().to_logical::<f64>(scale);
        let x = ((size.width - width) / 2.0).max(0.0);
        let y = ((size.height - height) * 0.28).max(40.0);
        wb = wb.with_position(LogicalPosition::new(x, y));
    }

    if let Some(icon) = load_embedded_icon() {
        wb = wb.with_window_icon(Some(icon));
    }

    let window = wb
        .build(target)
        .map_err(|e| format!("Failed creating launcher window: {e}"))?;
    let win_id = window.id();

    let ipc_proxy = proxy.clone();
    let webview = WebViewBuilder::new_with_web_context(web_context)
        .with_background_color((20, 21, 23, 255))
        .with_html(html)
        .with_ipc_handler(move |req| {
            let body = req.body();
            if let Ok(msg) = serde_json::from_str::<LauncherMessage>(body) {
                match msg.kind.as_str() {
                    "open" => {
                        if let Some(p) = msg.path {
                            let _ = ipc_proxy.send_event(UserEvent::OpenFolderPath(PathBuf::from(p)));
                        }
                        let _ = ipc_proxy.send_event(UserEvent::CloseLauncher);
                    }
                    "close" => {
                        let _ = ipc_proxy.send_event(UserEvent::CloseLauncher);
                    }
                    _ => {}
                }
            }
        })
        .build(&window)
        .map_err(|e| format!("Failed building launcher WebView2: {e}"))?;

    window.set_focus();
    Ok((win_id, FastCodeWindow { window, webview }))
}

fn run_smoke_test(engine_dir: Option<PathBuf>, user_data_dir: Option<PathBuf>) -> i32 {
    let start = std::time::Instant::now();
    let paths = match FastCodePaths::resolve(engine_dir.as_deref(), user_data_dir.as_deref(), None)
    {
        Ok(p) => p,
        Err(err) => {
            eprintln!("SMOKE_FAIL: {err}");
            return 1;
        }
    };

    let api_server = match NativeApiServer::start(paths.engine_dir.clone(), Arc::new(|_| {})) {
        Ok(s) => s,
        Err(err) => {
            eprintln!("SMOKE_FAIL: {err}");
            return 1;
        }
    };

    let engine = match EngineHandle::start(&paths, Some(&api_server.base_url()), Some(&api_server.token))
    {
        Ok(e) => e,
        Err(err) => {
            eprintln!("SMOKE_FAIL: {err}");
            return 1;
        }
    };
    api_server.register_engine(engine.port, engine.pid());
    let boot_ms = start.elapsed().as_millis();

    let html = match engine.fetch_root_html() {
        Ok(h) => h,
        Err(err) => {
            eprintln!("SMOKE_FAIL: fetch_root_html failed: {err}");
            return 1;
        }
    };

    let has_fastcode_title = html.contains("<title>FastCode</title>");
    let has_workbench_cfg = html.contains("vscode-workbench-web-configuration");
    let has_open_vsx = html.contains("open-vsx.org");
    let has_dark_bg = html.contains("#121314");

    // Verify native Rust APIs live
    let metrics = sysinfo::query_system_metrics();
    let ports = sysinfo::list_listening_ports(&[api_server.port, engine.port], &[std::process::id(), engine.pid()]);
    let projects = scan_projects("", &[]);

    let native_api_ok = metrics.ram_total_gb > 0.5 && api_server.port > 0;
    let passed = has_fastcode_title && has_workbench_cfg && has_open_vsx && native_api_ok;

    let report = json!({
        "status": if passed { "PASS" } else { "FAIL" },
        "fastcode_version": env!("CARGO_PKG_VERSION"),
        "engine_version": paths.engine_version(),
        "engine_pid": engine.pid(),
        "port": engine.port,
        "native_api_port": api_server.port,
        "boot_ms": boot_ms,
        "native_telemetry": {
            "ram_used_gb": metrics.ram_used_gb,
            "ram_total_gb": metrics.ram_total_gb,
            "shell_mb": metrics.fastcode_shell_mb,
            "listening_ports_found": ports.len(),
            "projects_indexed": projects.len()
        },
        "checks": {
            "fastcode_title": has_fastcode_title,
            "workbench_config": has_workbench_cfg,
            "open_vsx_gallery": has_open_vsx,
            "dark_boot_bg": has_dark_bg,
            "native_api_ok": native_api_ok
        }
    });
    println!("{}", serde_json::to_string_pretty(&report).unwrap());

    drop(engine);
    if passed { 0 } else { 1 }
}

fn run_gui(opts: LaunchOptions) -> Result<(), String> {
    let paths = FastCodePaths::resolve(
        opts.engine_dir.as_deref(),
        opts.user_data_dir.as_deref(),
        opts.extensions_dir.as_deref(),
    )?;

    // Single-instance reuse: forward targets or launcher toggle to primary FastCode via Named Pipe.
    let primary_guard = PrimaryInstanceMutex::try_acquire();
    if primary_guard.is_none() {
        let req = IpcOpenRequest {
            targets: opts.targets.clone(),
            new_window: opts.new_window || !opts.reuse_window,
            toggle_launcher: opts.open_launcher,
        };
        if try_send_ipc_request(&req) {
            return Ok(());
        }
    }

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let api_open_proxy = proxy.clone();
    let api_server = Arc::new(NativeApiServer::start(
        paths.engine_dir.clone(),
        Arc::new(move |folder| {
            let _ = api_open_proxy.send_event(UserEvent::OpenFolderPath(folder));
        }),
    )?);

    if primary_guard.is_some() {
        let ipc_proxy = proxy.clone();
        spawn_ipc_listener(move |req| {
            let _ = ipc_proxy.send_event(UserEvent::IpcOpen(req));
        });

        let hk_proxy = proxy.clone();
        spawn_global_hotkey_listener(move || {
            let _ = hk_proxy.send_event(UserEvent::ToggleLauncher);
        });
    }

    let mut web_context = WebContext::new(Some(paths.webview2_data_dir.clone()));

    let (first_id, first_win) = create_window_with_webview(
        &event_loop,
        &mut web_context,
        proxy.clone(),
        None,
        None,
    )?;

    let mut windows: HashMap<WindowId, FastCodeWindow> = HashMap::new();
    windows.insert(first_id, first_win);

    let mut launcher_win: Option<(WindowId, FastCodeWindow)> = None;
    if opts.open_launcher {
        if let Ok(lw) = create_launcher_window(&event_loop, &mut web_context, proxy.clone()) {
            launcher_win = Some(lw);
        }
    }

    // Boot local MIT Code-OSS engine in background thread with FastCode Native API credentials.
    let bg_paths = paths.clone();
    let bg_proxy = proxy.clone();
    let bg_api = Arc::clone(&api_server);
    std::thread::spawn(move || {
        let res = EngineHandle::start(
            &bg_paths,
            Some(&bg_api.base_url()),
            Some(&bg_api.token),
        )
        .map(|eng| {
            bg_api.register_engine(eng.port, eng.pid());
            Arc::new(eng)
        });
        let _ = bg_proxy.send_event(UserEvent::EngineReady(res));
    });

    let initial_targets = opts.targets;
    let mut engine_state: Option<Arc<EngineHandle>> = None;
    let mut queued_ipc: Vec<IpcOpenRequest> = Vec::new();
    let _keep_mutex = primary_guard;
    let _keep_api = api_server;

    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::UserEvent(UserEvent::EngineReady(Ok(engine))) => {
                let origin = engine.base_origin();
                let first_target = initial_targets.first().map(|p| p.as_path());
                let url = engine.build_url(first_target);

                if let Some(fw) = windows.get(&first_id) {
                    let _ = fw.webview.load_url(&url);
                }

                for extra_path in initial_targets.iter().skip(1) {
                    let extra_url = engine.build_url(Some(extra_path.as_path()));
                    if let Ok((id, win)) = create_window_with_webview(
                        target,
                        &mut web_context,
                        proxy.clone(),
                        Some(&extra_url),
                        Some(origin.clone()),
                    ) {
                        windows.insert(id, win);
                    }
                }

                for req in queued_ipc.drain(..) {
                    if req.toggle_launcher {
                        let _ = proxy.send_event(UserEvent::ToggleLauncher);
                        continue;
                    }
                    let targets_to_open: Vec<Option<&std::path::Path>> = if req.targets.is_empty() {
                        vec![None]
                    } else {
                        req.targets.iter().map(|p| Some(p.as_path())).collect()
                    };
                    for t in targets_to_open {
                        let req_url = engine.build_url(t);
                        if let Ok((id, win)) = create_window_with_webview(
                            target,
                            &mut web_context,
                            proxy.clone(),
                            Some(&req_url),
                            Some(origin.clone()),
                        ) {
                            windows.insert(id, win);
                        }
                    }
                }

                engine_state = Some(engine);
            }
            Event::UserEvent(UserEvent::EngineReady(Err(err))) => {
                show_error_dialog("FastCode — Engine Startup Failed", &err);
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(UserEvent::OpenUrlInNewWindow(url)) => {
                let origin = engine_state.as_ref().map(|e| e.base_origin());
                if let Ok((id, win)) = create_window_with_webview(
                    target,
                    &mut web_context,
                    proxy.clone(),
                    Some(&url),
                    origin,
                ) {
                    windows.insert(id, win);
                }
            }
            Event::UserEvent(UserEvent::OpenFolderPath(path)) => {
                if let Some(engine) = engine_state.as_ref() {
                    let url = engine.build_url(Some(path.as_path()));
                    let origin = engine.base_origin();
                    if let Ok((id, win)) = create_window_with_webview(
                        target,
                        &mut web_context,
                        proxy.clone(),
                        Some(&url),
                        Some(origin),
                    ) {
                        win.window.set_focus();
                        windows.insert(id, win);
                    }
                } else {
                    queued_ipc.push(IpcOpenRequest {
                        targets: vec![path],
                        new_window: true,
                        toggle_launcher: false,
                    });
                }
            }
            Event::UserEvent(UserEvent::ToggleLauncher) => {
                if launcher_win.is_some() {
                    launcher_win = None;
                } else if let Ok(lw) =
                    create_launcher_window(target, &mut web_context, proxy.clone())
                {
                    launcher_win = Some(lw);
                }
            }
            Event::UserEvent(UserEvent::CloseLauncher) => {
                launcher_win = None;
            }
            Event::UserEvent(UserEvent::IpcOpen(req)) => {
                if req.toggle_launcher {
                    let _ = proxy.send_event(UserEvent::ToggleLauncher);
                    return;
                }
                if let Some(engine) = engine_state.as_ref() {
                    let origin = engine.base_origin();
                    if req.targets.is_empty() && !req.new_window {
                        if let Some(win) = windows.values().next() {
                            win.window.set_focus();
                        }
                    } else {
                        let items: Vec<Option<&std::path::Path>> = if req.targets.is_empty() {
                            vec![None]
                        } else {
                            req.targets.iter().map(|p| Some(p.as_path())).collect()
                        };
                        for item in items {
                            let url = engine.build_url(item);
                            if let Ok((id, win)) = create_window_with_webview(
                                target,
                                &mut web_context,
                                proxy.clone(),
                                Some(&url),
                                Some(origin.clone()),
                            ) {
                                windows.insert(id, win);
                            }
                        }
                    }
                } else {
                    queued_ipc.push(req);
                }
            }
            Event::UserEvent(UserEvent::UpdateWindowTitle(win_id, title)) => {
                if let Some(fw) = windows.get(&win_id) {
                    fw.window.set_title(&title);
                }
            }
            Event::WindowEvent {
                window_id,
                event: WindowEvent::Focused(false),
                ..
            } => {
                if launcher_win.as_ref().is_some_and(|(id, _)| *id == window_id) {
                    launcher_win = None;
                }
            }
            Event::WindowEvent {
                window_id,
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if launcher_win.as_ref().is_some_and(|(id, _)| *id == window_id) {
                    launcher_win = None;
                    return;
                }
                windows.remove(&window_id);
                if windows.is_empty() {
                    launcher_win = None;
                    engine_state.take();
                    *control_flow = ControlFlow::Exit;
                }
            }
            _ => {}
        }
    });
}

fn main() {
    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    let parsed = match parse_args(raw_args) {
        Ok(cmd) => cmd,
        Err(err) => {
            attach_parent_console();
            eprintln!("error: {err}");
            std::process::exit(2);
        }
    };

    match parsed {
        Command::Help => {
            attach_parent_console();
            println!("{}", help_text());
        }
        Command::Version(engine_dir) => {
            attach_parent_console();
            let engine_ver = FastCodePaths::resolve(engine_dir.as_deref(), None, None)
                .map(|p| p.engine_version())
                .unwrap_or_else(|_| "not-found".to_string());
            println!(
                "FastCode {} (Rust native WebView2 shell + Native API)\nCode-OSS Engine: {} (MIT Open Source)\nArchitecture: x86_64-pc-windows-msvc",
                env!("CARGO_PKG_VERSION"),
                engine_ver
            );
        }
        Command::ExtensionCli(ext_args, engine_dir, user_data_dir, extensions_dir) => {
            attach_parent_console();
            match FastCodePaths::resolve(
                engine_dir.as_deref(),
                user_data_dir.as_deref(),
                extensions_dir.as_deref(),
            ) {
                Ok(paths) => match run_extension_cli(&paths, &ext_args) {
                    Ok(code) => std::process::exit(code),
                    Err(err) => {
                        eprintln!("error: {err}");
                        std::process::exit(1);
                    }
                },
                Err(err) => {
                    eprintln!("error: {err}");
                    std::process::exit(1);
                }
            }
        }
        Command::SmokeTest {
            engine_dir,
            user_data_dir,
        } => {
            attach_parent_console();
            let code = run_smoke_test(engine_dir, user_data_dir);
            std::process::exit(code);
        }
        Command::LaunchGui(opts) => {
            if let Err(err) = run_gui(opts) {
                show_error_dialog("FastCode — Startup Error", &err);
                std::process::exit(1);
            }
        }
    }
}
