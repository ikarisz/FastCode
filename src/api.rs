use serde::Deserialize;
use serde_json::json;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use crate::graph::build_workspace_graph;
use crate::projects::scan_projects;
use crate::sysinfo::{kill_process_by_pid, list_listening_ports, query_system_metrics};
use crate::win32::crypto_random_hex;

const PREFERRED_API_PORT: u16 = 45820;

#[derive(Clone)]
pub struct ApiContext {
    pub token: String,
    pub engine_dir: PathBuf,
    pub protected_ports: Arc<Mutex<Vec<u16>>>,
    pub protected_pids: Arc<Mutex<Vec<u32>>>,
    pub on_open_folder: Arc<dyn Fn(PathBuf) + Send + Sync>,
}

pub struct NativeApiServer {
    pub port: u16,
    pub token: String,
    pub ctx: ApiContext,
}

impl NativeApiServer {
    pub fn start(
        engine_dir: PathBuf,
        on_open_folder: Arc<dyn Fn(PathBuf) + Send + Sync>,
    ) -> Result<Self, String> {
        let listener = TcpListener::bind(("127.0.0.1", PREFERRED_API_PORT))
            .or_else(|_| TcpListener::bind("127.0.0.1:0"))
            .map_err(|e| format!("Failed binding FastCode native API: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed reading native API port: {e}"))?
            .port();
        let token = crypto_random_hex(24)?;

        let protected_ports = Arc::new(Mutex::new(vec![port]));
        let protected_pids = Arc::new(Mutex::new(vec![std::process::id()]));

        let ctx = ApiContext {
            token: token.clone(),
            engine_dir,
            protected_ports,
            protected_pids,
            on_open_folder,
        };

        let srv_ctx = ctx.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let c = srv_ctx.clone();
                std::thread::spawn(move || handle_client(stream, c));
            }
        });

        Ok(Self { port, token, ctx })
    }

    pub fn register_engine(&self, engine_port: u16, engine_pid: u32) {
        if let Ok(mut ports) = self.ctx.protected_ports.lock() {
            if !ports.contains(&engine_port) {
                ports.push(engine_port);
            }
        }
        if let Ok(mut pids) = self.ctx.protected_pids.lock() {
            if !pids.contains(&engine_pid) {
                pids.push(engine_pid);
            }
        }
    }

    pub fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }
}

#[derive(Deserialize)]
struct KillReq {
    pid: u32,
}

#[derive(Deserialize)]
struct OpenFolderReq {
    path: String,
}

fn handle_client(mut stream: TcpStream, ctx: ApiContext) {
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(3)));

    let mut reader = BufReader::new(&mut stream);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() || request_line.is_empty() {
        return;
    }

    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return;
    }
    let method = parts[0];
    let raw_target = parts[1];

    let mut content_length: usize = 0;
    let mut req_token = String::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() || line.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            let kl = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if kl == "content-length" {
                content_length = val.parse().unwrap_or(0).min(64 * 1024);
            } else if kl == "x-fastcode-token" {
                req_token = val.to_string();
            }
        }
    }

    let mut body = vec![0u8; content_length];
    if content_length > 0 && reader.read_exact(&mut body).is_err() {
        return;
    }

    let stream = reader.into_inner();

    if method == "OPTIONS" {
        write_json(stream, 204, "");
        return;
    }

    let (path, query) = raw_target
        .split_once('?')
        .unwrap_or((raw_target, ""));

    // Serve static Code-OSS WebView pre-bootstrap files locally over *.localhost (zero external CDN)
    if method == "GET" && path.starts_with("/webview-pre/") {
        serve_webview_pre(stream, &ctx.engine_dir, &path["/webview-pre/".len()..]);
        return;
    }

    if req_token != ctx.token {
        write_json(stream, 401, &json!({"error": "unauthorized"}).to_string());
        return;
    }

    match (method, path) {
        ("GET", "/api/health") => {
            write_json(
                stream,
                200,
                &json!({
                    "ok": true,
                    "version": env!("CARGO_PKG_VERSION"),
                    "pid": std::process::id(),
                    "epoch": crate::projects::now_epoch_secs()
                })
                .to_string(),
            );
        }
        ("GET", "/api/metrics") => {
            let m = query_system_metrics();
            write_json(stream, 200, &serde_json::to_string(&m).unwrap_or_default());
        }
        ("GET", "/api/ports") => {
            let p_ports = ctx.protected_ports.lock().map(|g| g.clone()).unwrap_or_default();
            let p_pids = ctx.protected_pids.lock().map(|g| g.clone()).unwrap_or_default();
            let ports = list_listening_ports(&p_ports, &p_pids);
            write_json(
                stream,
                200,
                &json!({"ports": ports}).to_string(),
            );
        }
        ("POST", "/api/ports/kill") => match serde_json::from_slice::<KillReq>(&body) {
            Ok(req) => {
                let p_pids = ctx.protected_pids.lock().map(|g| g.clone()).unwrap_or_default();
                match kill_process_by_pid(req.pid, &p_pids) {
                    Ok(()) => write_json(stream, 200, &json!({"ok": true, "pid": req.pid}).to_string()),
                    Err(e) => write_json(stream, 400, &json!({"ok": false, "error": e}).to_string()),
                }
            }
            Err(e) => write_json(
                stream,
                400,
                &json!({"ok": false, "error": format!("Invalid payload: {e}")}).to_string(),
            ),
        },
        ("GET", "/api/projects") => {
            let q = extract_query_param(query, "q").unwrap_or_default();
            let projects = scan_projects(&q, &[]);
            write_json(
                stream,
                200,
                &json!({"projects": projects}).to_string(),
            );
        }
        ("GET", "/api/graph") => {
            let root = extract_query_param(query, "root").unwrap_or_default();
            let root_path = PathBuf::from(&root);
            if root.is_empty() || !root_path.is_dir() {
                write_json(
                    stream,
                    400,
                    &json!({"error": "Missing or invalid ?root=<dir> parameter"}).to_string(),
                );
            } else {
                let g = build_workspace_graph(&root_path);
                write_json(stream, 200, &serde_json::to_string(&g).unwrap_or_default());
            }
        }
        ("POST", "/api/open") => match serde_json::from_slice::<OpenFolderReq>(&body) {
            Ok(req) => {
                let p = PathBuf::from(&req.path);
                if p.exists() {
                    (ctx.on_open_folder)(p);
                    write_json(stream, 200, &json!({"ok": true}).to_string());
                } else {
                    write_json(
                        stream,
                        404,
                        &json!({"ok": false, "error": "Path does not exist"}).to_string(),
                    );
                }
            }
            Err(e) => write_json(
                stream,
                400,
                &json!({"ok": false, "error": format!("Invalid payload: {e}")}).to_string(),
            ),
        },
        _ => write_json(stream, 404, &json!({"error": "not found"}).to_string()),
    }
}

fn extract_query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(percent_decode(v));
            }
        }
    }
    None
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(b) = u8::from_str_radix(hex, 16) {
                    out.push(b);
                    i += 3;
                    continue;
                }
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn serve_webview_pre(stream: &mut TcpStream, engine_dir: &std::path::Path, rel_name: &str) {
    let clean = rel_name.trim_start_matches('/');
    let (file_name, content_type) = match clean {
        "" | "index.html" => ("index.html", "text/html; charset=utf-8"),
        "fake.html" => ("fake.html", "text/html; charset=utf-8"),
        "service-worker.js" => ("service-worker.js", "application/javascript; charset=utf-8"),
        _ => {
            write_json(stream, 404, &json!({"error": "unknown webview asset"}).to_string());
            return;
        }
    };

    let full = engine_dir
        .join("out")
        .join("vs")
        .join("workbench")
        .join("contrib")
        .join("webview")
        .join("browser")
        .join("pre")
        .join(file_name);

    match std::fs::read(&full) {
        Ok(bytes) => {
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nService-Worker-Allowed: /\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
                bytes.len()
            );
            let _ = stream.write_all(header.as_bytes());
            let _ = stream.write_all(&bytes);
        }
        Err(_) => {
            write_json(stream, 404, &json!({"error": "webview asset missing"}).to_string());
        }
    }
}

fn write_json(stream: &mut TcpStream, status: u16, body: &str) {
    let reason = match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        _ => "Error",
    };
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Content-Type, X-FastCode-Token\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
}
