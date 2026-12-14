use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::win32::{JobObject, crypto_random_hex};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Stable loopback port so VS Code remembers recent folders, open tabs, and Workspace Trust
/// across restarts (falls back to an OS ephemeral port if already in use).
const PREFERRED_ENGINE_PORT: u16 = 45819;

#[derive(Debug, Clone)]
pub struct FastCodePaths {
    pub engine_dir: PathBuf,
    pub user_data_dir: PathBuf,
    pub server_data_dir: PathBuf,
    pub extensions_dir: PathBuf,
    pub webview2_data_dir: PathBuf,
}

impl FastCodePaths {
    pub fn resolve(
        engine_override: Option<&Path>,
        user_data_override: Option<&Path>,
        extensions_override: Option<&Path>,
    ) -> Result<Self, String> {
        let engine_dir = discover_engine_dir(engine_override)?;

        let app_root = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| std::env::temp_dir())
            .join("FastCode");

        let user_data_dir = user_data_override
            .map(PathBuf::from)
            .unwrap_or_else(|| app_root.join("data").join("user-data"));
        let server_data_dir = user_data_dir
            .parent()
            .unwrap_or(&app_root)
            .join("server-data");
        let extensions_dir = extensions_override
            .map(PathBuf::from)
            .unwrap_or_else(|| app_root.join("data").join("extensions"));
        let webview2_data_dir = app_root.join("data").join("webview2");

        for d in [
            &user_data_dir,
            &server_data_dir,
            &extensions_dir,
            &webview2_data_dir,
        ] {
            std::fs::create_dir_all(d)
                .map_err(|e| format!("Failed to create directory {}: {e}", d.display()))?;
        }

        Ok(Self {
            engine_dir,
            user_data_dir,
            server_data_dir,
            extensions_dir,
            webview2_data_dir,
        })
    }

    pub fn node_exe(&self) -> PathBuf {
        self.engine_dir.join("node.exe")
    }

    pub fn server_main_js(&self) -> PathBuf {
        self.engine_dir.join("out").join("server-main.js")
    }

    pub fn engine_version(&self) -> String {
        let product_path = self.engine_dir.join("product.json");
        std::fs::read_to_string(product_path)
            .ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .and_then(|v| v.get("version").and_then(Value::as_str).map(String::from))
            .unwrap_or_else(|| "unknown".to_string())
    }
}

pub fn discover_engine_dir(explicit: Option<&Path>) -> Result<PathBuf, String> {
    if let Some(dir) = explicit {
        if is_valid_engine_dir(dir) {
            return Ok(dir.to_path_buf());
        }
        return Err(format!(
            "Specified --engine-dir is missing node.exe or out/server-main.js: {}",
            dir.display()
        ));
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join("engine"));
            if let Some(p1) = exe_dir.parent() {
                candidates.push(p1.join("engine"));
                if let Some(p2) = p1.parent() {
                    candidates.push(p2.join("engine"));
                }
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("engine"));
    }

    for candidate in &candidates {
        if is_valid_engine_dir(candidate) {
            return Ok(candidate.clone());
        }
    }

    let tried = candidates
        .iter()
        .map(|p| format!("  - {}", p.display()))
        .collect::<Vec<_>>()
        .join("\n");
    Err(format!(
        "FastCode engine directory not found. Checked:\n{tried}"
    ))
}

fn is_valid_engine_dir(dir: &Path) -> bool {
    dir.join("node.exe").is_file() && dir.join("out").join("server-main.js").is_file()
}

/// Seed default Rust-orange theme and privacy settings on first launch without overwriting user edits.
pub fn ensure_default_settings(paths: &FastCodePaths) -> Result<(), String> {
    let default_settings = json!({
        "workbench.colorTheme": "FastCode Rust Dark",
        "workbench.preferredDarkColorTheme": "FastCode Rust Dark",
        "workbench.preferredLightColorTheme": "FastCode Rust Light",
        "telemetry.telemetryLevel": "off",
        "update.mode": "none",
        "security.workspace.trust.enabled": false,
        "window.menuBarVisibility": "classic",
        "workbench.startupEditor": "welcomePage"
    });

    for settings_dir in [
        paths.user_data_dir.join("User"),
        paths.server_data_dir.join("data").join("Machine"),
        paths.server_data_dir.join("data").join("User"),
    ] {
        std::fs::create_dir_all(&settings_dir)
            .map_err(|e| format!("Failed creating {}: {e}", settings_dir.display()))?;
        let file = settings_dir.join("settings.json");
        if !file.exists() {
            let text = serde_json::to_string_pretty(&default_settings)
                .map_err(|e| format!("JSON serialize error: {e}"))?;
            std::fs::write(&file, text)
                .map_err(|e| format!("Failed writing {}: {e}", file.display()))?;
        }
    }
    Ok(())
}

pub struct EngineHandle {
    pub port: u16,
    pub token: String,
    child: Child,
    _job: JobObject,
}

impl std::fmt::Debug for EngineHandle {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("EngineHandle")
            .field("port", &self.port)
            .field("pid", &self.child.id())
            .finish()
    }
}

impl EngineHandle {
    pub fn start(
        paths: &FastCodePaths,
        api_url: Option<&str>,
        api_token: Option<&str>,
    ) -> Result<Self, String> {
        ensure_default_settings(paths)?;

        let listener = TcpListener::bind(("127.0.0.1", PREFERRED_ENGINE_PORT))
            .or_else(|_| TcpListener::bind("127.0.0.1:0"))
            .map_err(|e| format!("Failed to allocate loopback port: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed reading bound port: {e}"))?
            .port();
        drop(listener);

        let token = crypto_random_hex(32)?;
        let job = JobObject::new_kill_on_close()?;

        let mut cmd = Command::new(paths.node_exe());
        cmd.arg(paths.server_main_js())
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(port.to_string())
            .arg("--connection-token")
            .arg(&token)
            .arg("--accept-server-license-terms")
            .arg("--telemetry-level")
            .arg("off")
            .arg("--user-data-dir")
            .arg(&paths.user_data_dir)
            .arg("--server-data-dir")
            .arg(&paths.server_data_dir)
            .arg("--extensions-dir")
            .arg(&paths.extensions_dir)
            .arg("--log")
            .arg("warn")
            .current_dir(&paths.engine_dir)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);

        if let Some(url) = api_url {
            cmd.env("FASTCODE_API_URL", url);
        }
        if let Some(tok) = api_token {
            cmd.env("FASTCODE_API_TOKEN", tok);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn Code-OSS engine: {e}"))?;

        if let Err(err) = job.assign_pid(child.id()) {
            let _ = child.kill();
            return Err(err);
        }

        let mut handle = Self {
            port,
            token,
            child,
            _job: job,
        };
        handle.wait_until_ready(Duration::from_secs(20))?;
        Ok(handle)
    }

    fn wait_until_ready(&mut self, timeout: Duration) -> Result<(), String> {
        let deadline = Instant::now() + timeout;
        let addr = format!("127.0.0.1:{}", self.port);
        let probe_req = format!(
            "GET / HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nCookie: vscode-tkn={}\r\nConnection: close\r\n\r\n",
            self.port, self.token
        );

        while Instant::now() < deadline {
            if let Ok(Some(status)) = self.child.try_wait() {
                return Err(format!(
                    "Code-OSS engine exited prematurely with status {status}"
                ));
            }
            if let Ok(mut stream) = TcpStream::connect_timeout(
                &addr.parse().expect("valid loopback addr"),
                Duration::from_millis(120),
            ) {
                let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
                let _ = stream.set_write_timeout(Some(Duration::from_millis(200)));
                if stream.write_all(probe_req.as_bytes()).is_ok() {
                    let mut buf = [0u8; 256];
                    if let Ok(n) = stream.read(&mut buf) {
                        let head = String::from_utf8_lossy(&buf[..n]);
                        if head.starts_with("HTTP/1.1 200")
                            || head.starts_with("HTTP/1.0 200")
                            || head.starts_with("HTTP/1.1 302")
                        {
                            return Ok(());
                        }
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(25));
        }

        Err(format!(
            "Timed out waiting for FastCode engine on 127.0.0.1:{}",
            self.port
        ))
    }

    pub fn base_origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    pub fn build_url(&self, target: Option<&Path>) -> String {
        build_workspace_url(self.port, &self.token, target)
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    /// Fetch the rendered root workbench HTML directly over loopback for verification.
    pub fn fetch_root_html(&self) -> Result<String, String> {
        let addr = format!("127.0.0.1:{}", self.port);
        let mut stream =
            TcpStream::connect(&addr).map_err(|e| format!("Connect failed: {e}"))?;
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let req = format!(
            "GET / HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nCookie: vscode-tkn={}\r\nConnection: close\r\n\r\n",
            self.port, self.token
        );
        stream
            .write_all(req.as_bytes())
            .map_err(|e| format!("Write failed: {e}"))?;
        let mut body = String::new();
        stream
            .read_to_string(&mut body)
            .map_err(|e| format!("Read failed: {e}"))?;
        Ok(body)
    }
}

impl Drop for EngineHandle {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Delegate CLI extension operations (`--install-extension`, `--list-extensions`, etc.) to Code-OSS CLI.
pub fn run_extension_cli(paths: &FastCodePaths, extra_args: &[String]) -> Result<i32, String> {
    ensure_default_settings(paths)?;
    let status = Command::new(paths.node_exe())
        .arg(paths.server_main_js())
        .arg("--accept-server-license-terms")
        .arg("--telemetry-level")
        .arg("off")
        .arg("--user-data-dir")
        .arg(&paths.user_data_dir)
        .arg("--server-data-dir")
        .arg(&paths.server_data_dir)
        .arg("--extensions-dir")
        .arg(&paths.extensions_dir)
        .args(extra_args)
        .current_dir(&paths.engine_dir)
        .status()
        .map_err(|e| format!("Failed executing Code-OSS extension CLI: {e}"))?;

    Ok(status.code().unwrap_or(1))
}

/// Format a VS Code REH-Web URL for an optional local Windows folder, `.code-workspace`, or file.
pub fn build_workspace_url(port: u16, token: &str, target: Option<&Path>) -> String {
    let base = format!("http://127.0.0.1:{port}/?tkn={token}");
    let Some(path) = target else {
        return base;
    };

    if path.is_file() {
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase());
        if ext.as_deref() == Some("code-workspace") {
            let encoded = encode_vscode_remote_path(path);
            return format!("{base}&workspace={encoded}");
        }
        // Open containing directory as workspace + pass openFile payload for the target file
        let file_uri = format!(
            "vscode-remote://127.0.0.1:{port}{}",
            encode_vscode_remote_path(path)
        );
        let payload = serde_json::to_string(&vec![vec!["openFile", file_uri.as_str()]])
            .unwrap_or_default();
        let enc_payload = percent_encode(&payload, false);
        if let Some(parent) = path.parent() {
            let encoded_parent = encode_vscode_remote_path(parent);
            return format!("{base}&folder={encoded_parent}&payload={enc_payload}");
        }
        return format!("{base}&payload={enc_payload}");
    }

    let encoded = encode_vscode_remote_path(path);
    format!("{base}&folder={encoded}")
}

/// Convert `C:\Users\Demo\My Project` -> `/C:/Users/Demo/My%20Project` (preserving `/` separators).
pub fn encode_vscode_remote_path(path: &Path) -> String {
    let raw = path.to_string_lossy().replace('\\', "/");
    let with_slash = if raw.starts_with('/') {
        raw
    } else {
        format!("/{raw}")
    };
    percent_encode(&with_slash, true)
}

pub fn percent_encode(input: &str, keep_slashes: bool) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    for b in input.bytes() {
        let safe = b.is_ascii_alphanumeric()
            || matches!(b, b'-' | b'_' | b'.' | b'~' | b':')
            || (keep_slashes && b == b'/');
        if safe {
            out.push(b as char);
        } else {
            use std::fmt::Write;
            let _ = write!(&mut out, "%{b:02X}");
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_windows_folder_url() {
        let url = build_workspace_url(
            41234,
            "deadbeef",
            Some(Path::new(r"C:\Users\USER\Desktop\My Projects\FastCode")),
        );
        assert_eq!(
            url,
            "http://127.0.0.1:41234/?tkn=deadbeef&folder=/C:/Users/USER/Desktop/My%20Projects/FastCode"
        );
    }

    #[test]
    fn encodes_empty_target_as_root() {
        let url = build_workspace_url(41234, "abc123", None);
        assert_eq!(url, "http://127.0.0.1:41234/?tkn=abc123");
    }
}
