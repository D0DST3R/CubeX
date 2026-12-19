use serde_json::json;
use std::io::{Read, Write};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const DEFAULT_DISCORD_APP_ID: &str = "1583427237674483816";

#[cfg(target_os = "windows")]
type IpcConn = std::fs::File;
#[cfg(unix)]
type IpcConn = std::os::unix::net::UnixStream;

#[derive(Default)]
pub struct DiscordState {
    conn: Mutex<Option<IpcConn>>,
}

fn send_frame(conn: &mut IpcConn, opcode: u32, payload: &serde_json::Value) -> std::io::Result<()> {
    let body = serde_json::to_vec(payload)?;
    let mut packet = Vec::with_capacity(8 + body.len());
    packet.extend_from_slice(&opcode.to_le_bytes());
    packet.extend_from_slice(&(body.len() as u32).to_le_bytes());
    packet.extend_from_slice(&body);
    conn.write_all(&packet)?;
    conn.flush()?;
    let mut resp_hdr = [0u8; 8];
    if conn.read_exact(&mut resp_hdr).is_ok() {
        let len = u32::from_le_bytes([resp_hdr[4], resp_hdr[5], resp_hdr[6], resp_hdr[7]]) as usize;
        if len > 0 && len < 65536 {
            let mut trash = vec![0u8; len];
            let _ = conn.read_exact(&mut trash);
        }
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn open_discord_ipc() -> Option<IpcConn> {
    for i in 0..10 {
        let path = format!(r"\\.\pipe\discord-ipc-{i}");
        if let Ok(mut f) = std::fs::OpenOptions::new().read(true).write(true).open(&path) {
            let hs = json!({
                "v": 1,
                "client_id": DEFAULT_DISCORD_APP_ID
            });
            if send_frame(&mut f, 0, &hs).is_ok() {
                return Some(f);
            }
        }
    }
    None
}

#[cfg(unix)]
fn open_discord_ipc() -> Option<IpcConn> {
    let mut dirs = Vec::new();
    for key in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
        if let Ok(v) = std::env::var(key) {
            if !v.is_empty() {
                dirs.push(v);
            }
        }
    }
    dirs.push("/tmp".to_string());

    for dir in dirs {
        let base = dir.trim_end_matches('/');
        for i in 0..10 {
            let candidates = [
                format!("{base}/discord-ipc-{i}"),
                format!("{base}/app/com.discordapp.Discord/discord-ipc-{i}"),
                format!("{base}/snap.discord/discord-ipc-{i}"),
            ];
            for path in candidates {
                if let Ok(mut s) = std::os::unix::net::UnixStream::connect(&path) {
                    let _ = s.set_read_timeout(Some(std::time::Duration::from_millis(500)));
                    let hs = json!({
                        "v": 1,
                        "client_id": DEFAULT_DISCORD_APP_ID
                    });
                    if send_frame(&mut s, 0, &hs).is_ok() {
                        return Some(s);
                    }
                }
            }
        }
    }
    None
}

pub fn update_presence(state: &DiscordState, enabled: bool, details: &str, state_text: &str) {
    let mut guard = match state.conn.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if !enabled {
        *guard = None;
        return;
    }
    if guard.is_none() {
        *guard = open_discord_ipc();
    }
    let Some(ref mut conn) = *guard else {
        return;
    };

    let now_sec = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let nonce = format!("cubex-{now_sec}");
    let cmd = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": {
                "details": details,
                "state": state_text,
                "timestamps": {
                    "start": now_sec
                },
                "assets": {
                    "large_image": "cubex_logo",
                    "large_text": "CubeX Launcher"
                }
            }
        },
        "nonce": nonce
    });

    if send_frame(conn, 1, &cmd).is_err() {
        *guard = None;
    }
}

pub fn clear_presence(state: &DiscordState) {
    if let Ok(mut guard) = state.conn.lock() {
        *guard = None;
    }
}
