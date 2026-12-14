use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::path::PathBuf;

use windows_sys::Win32::Foundation::{
    CloseHandle, GENERIC_WRITE, HANDLE, HWND, INVALID_HANDLE_VALUE,
};
use windows_sys::Win32::Graphics::Dwm::{
    DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE, DwmSetWindowAttribute,
};
use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FlushFileBuffers, OPEN_EXISTING, PIPE_ACCESS_INBOUND, ReadFile, WriteFile,
};
use windows_sys::Win32::System::Console::{ATTACH_PARENT_PROCESS, AttachConsole};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject,
};
use windows_sys::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PIPE_READMODE_BYTE, PIPE_TYPE_BYTE,
    PIPE_UNLIMITED_INSTANCES, PIPE_WAIT,
};
use windows_sys::Win32::System::Threading::{
    CreateMutexW, OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    MOD_ALT, MOD_NOREPEAT, MOD_SHIFT, RegisterHotKey, UnregisterHotKey, VK_SPACE,
};
use windows_sys::Win32::UI::Shell::ShellExecuteW;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetMessageW, MB_ICONERROR, MB_OK, MSG, MessageBoxW, SW_SHOWNORMAL, WM_HOTKEY,
};

const IPC_PIPE_NAME: &str = r"\\.\pipe\fastcode-ide-ipc-v1";
const INSTANCE_MUTEX_NAME: &str = r"Local\FastCode_PrimaryInstance_v1";

fn to_wide_null(s: &str) -> Vec<u16> {
    OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

/// Attach to parent console when invoked from terminal (PowerShell / cmd) in GUI subsystem mode.
pub fn attach_parent_console() {
    unsafe {
        let _ = AttachConsole(ATTACH_PARENT_PROCESS);
    }
}

/// Display a native Win32 error dialog if startup fails in GUI mode.
pub fn show_error_dialog(title: &str, message: &str) {
    let w_title = to_wide_null(title);
    let w_msg = to_wide_null(message);
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            w_msg.as_ptr(),
            w_title.as_ptr(),
            MB_OK | MB_ICONERROR,
        );
    }
}

/// Apply Windows 10/11 dark titlebar matching FastCode `#191A1B` + subtle Rust-orange border.
pub fn apply_fastcode_window_chrome(hwnd: isize) {
    let hwnd_ptr = hwnd as HWND;
    unsafe {
        let dark: i32 = 1;
        let _ = DwmSetWindowAttribute(
            hwnd_ptr,
            DWMWA_USE_IMMERSIVE_DARK_MODE as u32,
            &dark as *const i32 as *const _,
            std::mem::size_of::<i32>() as u32,
        );

        // COLORREF is 0x00BBGGRR: FastCode titlebar #191A1B -> 0x001B1A19
        let caption_color: u32 = 0x001B_1A19;
        let _ = DwmSetWindowAttribute(
            hwnd_ptr,
            DWMWA_CAPTION_COLOR as u32,
            &caption_color as *const u32 as *const _,
            std::mem::size_of::<u32>() as u32,
        );

        // Subtle Rust-orange active border #CE422B -> BGR 0x002B42CE
        let border_color: u32 = 0x002B_42CE;
        let _ = DwmSetWindowAttribute(
            hwnd_ptr,
            DWMWA_BORDER_COLOR as u32,
            &border_color as *const u32 as *const _,
            std::mem::size_of::<u32>() as u32,
        );
    }
}

/// Generate cryptographically secure lowercase hex bytes using Windows CNG (`BCryptGenRandom`).
pub fn crypto_random_hex(num_bytes: usize) -> Result<String, String> {
    let mut buf = vec![0u8; num_bytes];
    let status = unsafe {
        BCryptGenRandom(
            std::ptr::null_mut(),
            buf.as_mut_ptr(),
            buf.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status != 0 {
        return Err(format!("BCryptGenRandom failed with NTSTATUS 0x{status:08x}"));
    }
    let mut out = String::with_capacity(num_bytes * 2);
    for b in buf {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    Ok(out)
}

/// Open an external `http://`, `https://`, or `mailto:` URL in the system default browser.
pub fn open_external_url(url: &str) {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:"))
    {
        return;
    }
    let verb = to_wide_null("open");
    let target = to_wide_null(url);
    unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        );
    }
}

/// Win32 Job Object that guarantees child engine processes terminate immediately when FastCode exits.
pub struct JobObject {
    handle: HANDLE,
}

unsafe impl Send for JobObject {}
unsafe impl Sync for JobObject {}

impl JobObject {
    pub fn new_kill_on_close() -> Result<Self, String> {
        unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return Err("CreateJobObjectW failed".to_string());
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if ok == 0 {
                CloseHandle(handle);
                return Err("SetInformationJobObject failed".to_string());
            }
            Ok(Self { handle })
        }
    }

    pub fn assign_pid(&self, pid: u32) -> Result<(), String> {
        unsafe {
            let proc_handle = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
            if proc_handle.is_null() {
                return Err(format!("OpenProcess failed for PID {pid}"));
            }
            let ok = AssignProcessToJobObject(self.handle, proc_handle);
            CloseHandle(proc_handle);
            if ok == 0 {
                return Err(format!("AssignProcessToJobObject failed for PID {pid}"));
            }
            Ok(())
        }
    }
}

impl Drop for JobObject {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe {
                CloseHandle(self.handle);
            }
        }
    }
}

/// Holds the named mutex for the primary FastCode instance.
pub struct PrimaryInstanceMutex {
    handle: HANDLE,
}

impl PrimaryInstanceMutex {
    /// Returns `Some(guard)` if this process became the primary instance, or `None` if one is already running.
    pub fn try_acquire() -> Option<Self> {
        let name = to_wide_null(INSTANCE_MUTEX_NAME);
        unsafe {
            let handle = CreateMutexW(std::ptr::null(), 1, name.as_ptr());
            if handle.is_null() {
                return None;
            }
            const ERROR_ALREADY_EXISTS: i32 = 183;
            let last_err = std::io::Error::last_os_error().raw_os_error().unwrap_or(0);
            if last_err == ERROR_ALREADY_EXISTS {
                CloseHandle(handle);
                return None;
            }
            Some(Self { handle })
        }
    }
}

impl Drop for PrimaryInstanceMutex {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe {
                CloseHandle(self.handle);
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IpcOpenRequest {
    pub targets: Vec<PathBuf>,
    pub new_window: bool,
    #[serde(default)]
    pub toggle_launcher: bool,
}

/// Register Windows global hotkey `Alt+Shift+Space` on a dedicated message thread.
pub fn spawn_global_hotkey_listener<F>(on_trigger: F)
where
    F: Fn() + Send + 'static,
{
    std::thread::spawn(move || {
        const HOTKEY_ID: i32 = 0xFC01;
        unsafe {
            let ok = RegisterHotKey(
                std::ptr::null_mut(),
                HOTKEY_ID,
                MOD_ALT | MOD_SHIFT | MOD_NOREPEAT,
                VK_SPACE as u32,
            );
            if ok == 0 {
                return;
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY && msg.wParam as i32 == HOTKEY_ID {
                    on_trigger();
                }
            }
            let _ = UnregisterHotKey(std::ptr::null_mut(), HOTKEY_ID);
        }
    });
}

/// Attempt to forward open-window args to an already-running primary FastCode instance.
pub fn try_send_ipc_request(req: &IpcOpenRequest) -> bool {
    let payload = match serde_json::to_vec(req) {
        Ok(bytes) => bytes,
        Err(_) => return false,
    };
    let pipe_name = to_wide_null(IPC_PIPE_NAME);
    unsafe {
        let handle = CreateFileW(
            pipe_name.as_ptr(),
            GENERIC_WRITE,
            0,
            std::ptr::null(),
            OPEN_EXISTING,
            0,
            std::ptr::null_mut(),
        );
        if handle == INVALID_HANDLE_VALUE || handle.is_null() {
            return false;
        }
        let mut written: u32 = 0;
        let ok = WriteFile(
            handle,
            payload.as_ptr(),
            payload.len() as u32,
            &mut written,
            std::ptr::null_mut(),
        );
        let _ = FlushFileBuffers(handle);
        CloseHandle(handle);
        ok != 0 && written as usize == payload.len()
    }
}

/// Spawn background IPC listener thread for secondary CLI launches (`fastcode <folder>`).
pub fn spawn_ipc_listener<F>(on_request: F)
where
    F: Fn(IpcOpenRequest) + Send + 'static,
{
    std::thread::spawn(move || {
        let pipe_name = to_wide_null(IPC_PIPE_NAME);
        loop {
            unsafe {
                let pipe = CreateNamedPipeW(
                    pipe_name.as_ptr(),
                    PIPE_ACCESS_INBOUND,
                    PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                    PIPE_UNLIMITED_INSTANCES,
                    0,
                    16 * 1024,
                    0,
                    std::ptr::null(),
                );
                if pipe == INVALID_HANDLE_VALUE || pipe.is_null() {
                    std::thread::sleep(std::time::Duration::from_millis(250));
                    continue;
                }
                let connected = ConnectNamedPipe(pipe, std::ptr::null_mut());
                let last_err = std::io::Error::last_os_error().raw_os_error().unwrap_or(0);
                const ERROR_PIPE_CONNECTED: i32 = 535;
                if connected != 0 || last_err == ERROR_PIPE_CONNECTED {
                    let mut all = Vec::with_capacity(512);
                    let mut chunk = [0u8; 4096];
                    loop {
                        let mut read: u32 = 0;
                        let ok = ReadFile(
                            pipe,
                            chunk.as_mut_ptr(),
                            chunk.len() as u32,
                            &mut read,
                            std::ptr::null_mut(),
                        );
                        if read > 0 {
                            all.extend_from_slice(&chunk[..read as usize]);
                        }
                        if ok == 0 || read == 0 {
                            break;
                        }
                    }
                    let _ = DisconnectNamedPipe(pipe);
                    if let Ok(req) = serde_json::from_slice::<IpcOpenRequest>(&all) {
                        on_request(req);
                    }
                }
                CloseHandle(pipe);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_random_hex_tokens() {
        let a = crypto_random_hex(32).unwrap();
        let b = crypto_random_hex(32).unwrap();
        assert_eq!(a.len(), 64);
        assert_eq!(b.len(), 64);
        assert_ne!(a, b);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn creates_job_object_cleanly() {
        let job = JobObject::new_kill_on_close().unwrap();
        drop(job);
    }
}
