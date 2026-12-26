use std::net::UdpSocket;
use std::path::PathBuf;
use std::process::Command;

use serde::Serialize;
use sysinfo::{Pid, System};

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Build a Command that never flashes a console window on Windows.
fn quiet_command(program: &str, args: &[&str]) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    command.args(args);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Open a URL, file or folder with the Windows shell (xdg-open / open elsewhere).
pub fn launch(target: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        // explorer.exe opens files, folders, .lnk shortcuts and URLs with spaces,
        // '&' and '?' safely. cmd /C start breaks those paths and URLs.
        let clean = target.trim().trim_matches('"');
        quiet_command("explorer.exe", &[clean])
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not open: {e}"))
    }
    #[cfg(target_os = "macos")]
    {
        quiet_command("open", &[target])
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not open: {e}"))
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        quiet_command("xdg-open", &[target])
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not open: {e}"))
    }
}

#[tauri::command]
pub fn open_target(target: String) -> Result<(), String> {
    let target = target.trim().to_string();
    if target.is_empty() {
        return Err("Nothing to open".into());
    }
    let is_url = target.starts_with("http://") || target.starts_with("https://");
    if !is_url && !PathBuf::from(&target).exists() {
        return Err(format!("Path not found: {target}"));
    }
    launch(&target)
}

/* ------------------------------- IP info ------------------------------- */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IpInfo {
    pub local: String,
    pub public: Option<String>,
    pub error: Option<String>,
}

fn local_ip() -> String {
    if let Ok(ip) = local_ip_address::local_ip() {
        return ip.to_string();
    }
    // Fallback: let the OS pick the outbound interface. No packets are sent.
    (|| -> std::io::Result<String> {
        let socket = UdpSocket::bind("0.0.0.0:0")?;
        socket.connect("8.8.8.8:80")?;
        Ok(socket.local_addr()?.ip().to_string())
    })()
    .unwrap_or_else(|_| "Unavailable".into())
}

fn public_ip() -> Result<String, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .user_agent("TalonBar/0.1")
        .build()
        .map_err(|e| e.to_string())?;
    for url in ["https://api.ipify.org", "https://ifconfig.me/ip"] {
        if let Ok(response) = client.get(url).send() {
            if response.status().is_success() {
                if let Ok(text) = response.text() {
                    let ip = text.trim().to_string();
                    if !ip.is_empty() && ip.len() < 64 {
                        return Ok(ip);
                    }
                }
            }
        }
    }
    Err("No internet connection or the IP service did not answer".into())
}

#[tauri::command]
pub async fn get_ip_info() -> IpInfo {
    tauri::async_runtime::spawn_blocking(|| {
        let local = local_ip();
        match public_ip() {
            Ok(public) => IpInfo {
                local,
                public: Some(public),
                error: None,
            },
            Err(error) => IpInfo {
                local,
                public: None,
                error: Some(error),
            },
        }
    })
    .await
    .unwrap_or_else(|e| IpInfo {
        local: "Unavailable".into(),
        public: None,
        error: Some(e.to_string()),
    })
}

/* ------------------------------ Port & kill ------------------------------ */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortInfo {
    pub port: u16,
    pub pid: u32,
    pub process: String,
}

fn process_name(pid: u32) -> String {
    let system = System::new_all();
    system
        .process(Pid::from_u32(pid))
        .map(|process| process.name().to_string_lossy().to_string())
        .unwrap_or_else(|| format!("PID {pid}"))
}

#[cfg(target_os = "windows")]
fn check_port_sync(port: u16) -> Result<PortInfo, String> {
    let output = quiet_command("netstat", &["-ano"])
        .output()
        .map_err(|e| format!("netstat failed: {e}"))?;
    let text = String::from_utf8_lossy(&output.stdout);
    let needle = format!(":{port}");
    let mut pid: Option<u32> = None;

    for line in text.lines() {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 4 {
            continue;
        }
        let proto = cols[0].to_uppercase();
        if !proto.starts_with("TCP") && !proto.starts_with("UDP") {
            continue;
        }
        // Local endpoint is "address:port" (IPv4 or [IPv6]).
        if !cols[1].ends_with(&needle) {
            continue;
        }
        let listening = if proto.starts_with("TCP") {
            // Listening TCP sockets have a foreign endpoint of 0.0.0.0:0 or [::]:0.
            cols.get(2).map(|foreign| foreign.ends_with(":0")).unwrap_or(false)
        } else {
            true
        };
        if !listening {
            continue;
        }
        if let Ok(found) = cols[cols.len() - 1].parse::<u32>() {
            if found > 0 {
                pid = Some(found);
                break;
            }
        }
    }

    let pid = pid.ok_or_else(|| format!("Nothing is listening on port {port}"))?;
    Ok(PortInfo {
        port,
        pid,
        process: process_name(pid),
    })
}

#[cfg(not(target_os = "windows"))]
fn check_port_sync(port: u16) -> Result<PortInfo, String> {
    let output = quiet_command(
        "sh",
        &["-c", &format!("lsof -nP -iTCP:{port} -sTCP:LISTEN -t 2>/dev/null | head -1")],
    )
    .output()
    .map_err(|e| e.to_string())?;
    let pid: u32 = String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse()
        .map_err(|_| format!("Nothing is listening on port {port}"))?;
    Ok(PortInfo {
        port,
        pid,
        process: process_name(pid),
    })
}

#[tauri::command]
pub async fn check_port(port: u16) -> Result<PortInfo, String> {
    if port == 0 {
        return Err("Port must be between 1 and 65535".into());
    }
    tauri::async_runtime::spawn_blocking(move || check_port_sync(port))
        .await
        .map_err(|e| e.to_string())?
}

pub fn kill_pid_sync(pid: u32) -> Result<(), String> {
    if pid == 0 || pid == std::process::id() {
        return Err("Refusing to kill this process".into());
    }
    #[cfg(target_os = "windows")]
    {
        let output = quiet_command("taskkill", &["/PID", &pid.to_string(), "/F", "/T"])
            .output()
            .map_err(|e| format!("taskkill failed: {e}"))?;
        if output.status.success() {
            Ok(())
        } else {
            let error = String::from_utf8_lossy(&output.stderr).trim().to_string();
            Err(if error.is_empty() {
                format!("Could not kill PID {pid}")
            } else {
                error
            })
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let output = quiet_command("kill", &["-9", &pid.to_string()])
            .output()
            .map_err(|e| e.to_string())?;
        if output.status.success() {
            Ok(())
        } else {
            Err(format!("Could not kill PID {pid}"))
        }
    }
}

#[tauri::command]
pub async fn kill_pid(pid: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || kill_pid_sync(pid))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn kill_process(name: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let wanted = name.trim().trim_end_matches(".exe").to_lowercase();
        if wanted.is_empty() {
            return Err("Usage: >kill <process>".into());
        }
        let system = System::new_all();
        let me = std::process::id();
        let mut killed: Vec<String> = Vec::new();
        for process in system.processes().values() {
            let process_name = process.name().to_string_lossy().to_string();
            let base = process_name.trim_end_matches(".exe").to_lowercase();
            let pid = process.pid().as_u32();
            if pid == me || pid == 0 {
                continue;
            }
            if base == wanted || base.starts_with(&wanted) {
                if kill_pid_sync(pid).is_ok() {
                    killed.push(process_name);
                }
            }
        }
        if killed.is_empty() {
            Err(format!("No running process matches \"{name}\""))
        } else {
            Ok(killed)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ----------------------------- System actions ---------------------------- */

#[tauri::command]
pub async fn system_action(action: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || system_action_sync(&action))
        .await
        .map_err(|e| e.to_string())?
}

fn system_action_sync(action: &str) -> Result<(), String> {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = action;
        Err("Lock, sleep and Recycle Bin actions are only supported on Windows".into())
    }
    #[cfg(target_os = "windows")]
    {
        let (program, args): (&str, Vec<&str>) = match action {
            "lock" => ("rundll32.exe", vec!["user32.dll,LockWorkStation"]),
            "sleep" => (
                "rundll32.exe",
                vec!["powrprof.dll,SetSuspendState", "0,1,0"],
            ),
            "empty-bin" => (
                "powershell.exe",
                vec![
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "Clear-RecycleBin -Force -ErrorAction SilentlyContinue",
                ],
            ),
            other => return Err(format!("Unknown system action: {other}")),
        };
        quiet_command(program, &args)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Action failed: {e}"))
    }
}

/* -------------------------- Clipboard image copy ------------------------- */

#[tauri::command]
pub async fn copy_image_to_clipboard(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || copy_image_sync(&path))
        .await
        .map_err(|e| e.to_string())?
}

fn copy_image_sync(path: &str) -> Result<(), String> {
    let file = PathBuf::from(path);
    if !file.is_file() {
        return Err(format!("File not found: {path}"));
    }
    #[cfg(target_os = "windows")]
    {
        let escaped = path.replace('\'', "''");
        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; \
             $img = [System.Drawing.Image]::FromFile('{escaped}'); \
             [System.Windows.Forms.Clipboard]::SetImage($img); $img.Dispose()"
        );
        let output = quiet_command(
            "powershell.exe",
            &["-NoProfile", "-NonInteractive", "-STA", "-Command", &script],
        )
        .output()
        .map_err(|e| format!("Could not copy image: {e}"))?;
        if output.status.success() {
            Ok(())
        } else {
            let error = String::from_utf8_lossy(&output.stderr).trim().to_string();
            Err(if error.is_empty() {
                "Could not copy the image to the clipboard".into()
            } else {
                error
            })
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Copying images to the clipboard is only supported on Windows".into())
    }
}
