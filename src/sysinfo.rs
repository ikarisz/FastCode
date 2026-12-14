use serde::Serialize;
use std::collections::HashSet;
use std::sync::Mutex;

use windows_sys::Win32::Foundation::{CloseHandle, ERROR_INSUFFICIENT_BUFFER, FILETIME, NO_ERROR};
use windows_sys::Win32::NetworkManagement::IpHelper::{
    GetExtendedTcpTable, MIB_TCP_STATE_LISTEN, MIB_TCPTABLE_OWNER_PID,
    TCP_TABLE_OWNER_PID_LISTENER,
};
use windows_sys::Win32::Networking::WinSock::AF_INET;
use windows_sys::Win32::System::ProcessStatus::{
    GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
};
use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows_sys::Win32::System::Threading::{
    GetCurrentProcess, GetSystemTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    PROCESS_TERMINATE, QueryFullProcessImageNameW, TerminateProcess,
};

#[derive(Debug, Clone, Serialize)]
pub struct ListeningPort {
    pub port: u16,
    pub pid: u32,
    pub process_name: String,
    pub address: String,
    pub is_dev_port: bool,
    pub is_fastcode_internal: bool,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SystemMetrics {
    pub cpu_percent: f32,
    pub ram_used_gb: f32,
    pub ram_total_gb: f32,
    pub ram_percent: u32,
    pub fastcode_shell_mb: f32,
}

#[derive(Default)]
struct CpuSample {
    idle: u64,
    kernel: u64,
    user: u64,
    initialized: bool,
}

static LAST_CPU: Mutex<CpuSample> = Mutex::new(CpuSample {
    idle: 0,
    kernel: 0,
    user: 0,
    initialized: false,
});

fn filetime_to_u64(ft: FILETIME) -> u64 {
    ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
}

pub fn query_system_metrics() -> SystemMetrics {
    let cpu_percent = unsafe {
        let mut idle = FILETIME {
            dwLowDateTime: 0,
            dwHighDateTime: 0,
        };
        let mut kernel = FILETIME {
            dwLowDateTime: 0,
            dwHighDateTime: 0,
        };
        let mut user = FILETIME {
            dwLowDateTime: 0,
            dwHighDateTime: 0,
        };
        if GetSystemTimes(&mut idle, &mut kernel, &mut user) != 0 {
            let i = filetime_to_u64(idle);
            let k = filetime_to_u64(kernel);
            let u = filetime_to_u64(user);
            let mut prev = LAST_CPU.lock().unwrap();
            let pct = if prev.initialized {
                let di = i.saturating_sub(prev.idle);
                let dk = k.saturating_sub(prev.kernel);
                let du = u.saturating_sub(prev.user);
                let total = dk.saturating_sub(0) + du;
                if total > 0 {
                    let busy = total.saturating_sub(di);
                    ((busy as f64 / total as f64) * 100.0).clamp(0.0, 100.0) as f32
                } else {
                    0.0
                }
            } else {
                0.0
            };
            prev.idle = i;
            prev.kernel = k;
            prev.user = u;
            prev.initialized = true;
            (pct * 10.0).round() / 10.0
        } else {
            0.0
        }
    };

    let (ram_used_gb, ram_total_gb, ram_percent) = unsafe {
        let mut mem: MEMORYSTATUSEX = std::mem::zeroed();
        mem.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        if GlobalMemoryStatusEx(&mut mem) != 0 {
            let total = mem.ullTotalPhys as f64 / (1024.0 * 1024.0 * 1024.0);
            let avail = mem.ullAvailPhys as f64 / (1024.0 * 1024.0 * 1024.0);
            let used = (total - avail).max(0.0);
            (
                ((used * 10.0).round() / 10.0) as f32,
                ((total * 10.0).round() / 10.0) as f32,
                mem.dwMemoryLoad,
            )
        } else {
            (0.0, 0.0, 0)
        }
    };

    let fastcode_shell_mb = unsafe {
        let mut pmc: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
        pmc.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
        if GetProcessMemoryInfo(GetCurrentProcess(), &mut pmc, pmc.cb) != 0 {
            let mb = pmc.WorkingSetSize as f64 / (1024.0 * 1024.0);
            ((mb * 10.0).round() / 10.0) as f32
        } else {
            0.0
        }
    };

    SystemMetrics {
        cpu_percent,
        ram_used_gb,
        ram_total_gb,
        ram_percent,
        fastcode_shell_mb,
    }
}

fn process_name_from_pid(pid: u32) -> String {
    if pid == 0 {
        return "System Idle".to_string();
    }
    if pid == 4 {
        return "System".to_string();
    }
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return format!("pid-{pid}");
        }
        let mut buf = vec![0u16; 512];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(h);
        if ok != 0 && len > 0 {
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            std::path::Path::new(&full)
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or(full)
        } else {
            format!("pid-{pid}")
        }
    }
}

fn is_known_dev_process_or_port(port: u16, proc_name: &str) -> bool {
    let lower = proc_name.to_ascii_lowercase();
    let dev_proc = matches!(
        lower.as_str(),
        "node.exe"
            | "deno.exe"
            | "bun.exe"
            | "python.exe"
            | "python3.exe"
            | "uvicorn.exe"
            | "cargo.exe"
            | "rustc.exe"
            | "go.exe"
            | "java.exe"
            | "javaw.exe"
            | "dotnet.exe"
            | "php.exe"
            | "ruby.exe"
            | "caddy.exe"
            | "nginx.exe"
            | "vite.exe"
            | "esbuild.exe"
            | "hugo.exe"
            | "ollama.exe"
            | "lm studio.exe"
            | "postgres.exe"
            | "mysqld.exe"
            | "redis-server.exe"
            | "mongod.exe"
    );
    let dev_port = matches!(
        port,
        80 | 443
            | 1234
            | 3000..=3010
            | 4000..=4010
            | 4200
            | 4321
            | 5000..=5010
            | 5173..=5180
            | 5432
            | 6379
            | 8000..=8090
            | 8888
            | 9000..=9010
            | 11434
            | 27017
    );
    dev_proc || dev_port
}

/// Enumerate listening IPv4 TCP ports directly via Win32 `GetExtendedTcpTable` (<2 ms).
pub fn list_listening_ports(protected_ports: &[u16], protected_pids: &[u32]) -> Vec<ListeningPort> {
    let mut size: u32 = 0;
    unsafe {
        let rc = GetExtendedTcpTable(
            std::ptr::null_mut(),
            &mut size,
            1,
            AF_INET as u32,
            TCP_TABLE_OWNER_PID_LISTENER,
            0,
        );
        if rc != ERROR_INSUFFICIENT_BUFFER && rc != NO_ERROR {
            return Vec::new();
        }
        // Add slack in case new sockets appear between probe and read
        let mut buf = vec![0u8; (size as usize) + 4096];
        let mut buf_len = buf.len() as u32;
        let rc2 = GetExtendedTcpTable(
            buf.as_mut_ptr() as *mut _,
            &mut buf_len,
            1,
            AF_INET as u32,
            TCP_TABLE_OWNER_PID_LISTENER,
            0,
        );
        if rc2 != NO_ERROR {
            return Vec::new();
        }

        let table = &*(buf.as_ptr() as *const MIB_TCPTABLE_OWNER_PID);
        let count = table.dwNumEntries as usize;
        let rows_ptr = table.table.as_ptr();
        let rows = std::slice::from_raw_parts(rows_ptr, count);

        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for row in rows {
            if row.dwState != MIB_TCP_STATE_LISTEN as u32 {
                continue;
            }
            let port = u16::from_be((row.dwLocalPort & 0xFFFF) as u16);
            let pid = row.dwOwningPid;
            if port == 0 || !seen.insert((port, pid)) {
                continue;
            }
            let ip_bytes = row.dwLocalAddr.to_ne_bytes();
            let addr = format!(
                "{}.{}.{}.{}",
                ip_bytes[0], ip_bytes[1], ip_bytes[2], ip_bytes[3]
            );
            let is_fastcode_internal =
                protected_ports.contains(&port) || protected_pids.contains(&pid);
            let proc_name = process_name_from_pid(pid);

            // Skip Windows core OS ports (RPC/SMB/WinRM) unless it's a dev server
            if pid <= 4 || proc_name.eq_ignore_ascii_case("svchost.exe") || proc_name.eq_ignore_ascii_case("lsass.exe") || proc_name.eq_ignore_ascii_case("services.exe") {
                continue;
            }
            if is_fastcode_internal {
                continue;
            }

            let is_dev_port = is_known_dev_process_or_port(port, &proc_name);
            let url = if addr == "0.0.0.0" {
                format!("http://127.0.0.1:{port}")
            } else {
                format!("http://{addr}:{port}")
            };
            out.push(ListeningPort {
                port,
                pid,
                process_name: proc_name,
                address: addr,
                is_dev_port,
                is_fastcode_internal,
                url,
            });
        }

        // Prioritize dev servers first, then ascending port order
        out.sort_by(|a, b| {
            b.is_dev_port
                .cmp(&a.is_dev_port)
                .then_with(|| a.port.cmp(&b.port))
        });
        out
    }
}

/// Terminate a non-protected user process cleanly by PID.
pub fn kill_process_by_pid(pid: u32, protected_pids: &[u32]) -> Result<(), String> {
    if pid <= 4 {
        return Err("Refusing to terminate Windows system process".to_string());
    }
    if protected_pids.contains(&pid) {
        return Err("Refusing to terminate active FastCode process".to_string());
    }
    unsafe {
        let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
        if h.is_null() {
            return Err(format!(
                "Cannot open PID {pid} for termination (access denied or process already exited)"
            ));
        }
        let ok = TerminateProcess(h, 1);
        CloseHandle(h);
        if ok == 0 {
            return Err(format!("TerminateProcess failed for PID {pid}"));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn detects_listening_loopback_socket() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let ports = list_listening_ports(&[], &[]);
        assert!(
            ports.iter().any(|p| p.port == port && p.pid == std::process::id()),
            "expected listening port {port} in port table"
        );
        drop(listener);
    }

    #[test]
    fn protects_fastcode_pids_from_kill() {
        let me = std::process::id();
        assert!(kill_process_by_pid(me, &[me]).is_err());
        assert!(kill_process_by_pid(4, &[]).is_err());
    }

    #[test]
    fn queries_real_system_metrics() {
        let m = query_system_metrics();
        assert!(m.ram_total_gb > 0.5);
        assert!(m.fastcode_shell_mb > 0.5);
    }
}
