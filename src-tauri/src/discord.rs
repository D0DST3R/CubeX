use serde_json::json;
use std::io::{Read, Write};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const DEFAULT_DISCORD_APP_ID: &str = "1583427237674483816";

#[derive(Default)]
pub struct DiscordState {
    #[cfg(target_os = "windows")]
    pipe: Mutex<Option<std::fs::File>>,
    #[cfg(not(target_os = "windows"))]
    _phantom: Mutex<()>,
}

#[cfg(target_os = "windows")]
fn send_frame(file: &mut std::fs::File, opcode: u32, payload: &serde_json::Value) -> std::io::Result<()> {
    let body = serde_json::to_vec(payload)?;
    let mut packet = Vec::with_capacity(8 + body.len());
    packet.extend_from_slice(&opcode.to_le_bytes());
    packet.extend_from_slice(&(body.len() as u32).to_le_bytes());
    packet.extend_from_slice(&body);
    file.write_all(&packet)?;
    file.flush()?;
    let mut resp_hdr = [0u8; 8];
    if file.read_exact(&mut resp_hdr).is_ok() {
        let len = u32::from_le_bytes([resp_hdr[4], resp_hdr[5], resp_hdr[6], resp_hdr[7]]) as usize;
        if len > 0 && len < 65536 {
            let mut trash = vec![0u8; len];
            let _ = file.read_exact(&mut trash);
        }
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn open_discord_pipe() -> Option<std::fs::File> {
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

pub fn update_presence(state: &DiscordState, enabled: bool, details: &str, state_text: &str) {
    #[cfg(target_os = "windows")]
    {
        let mut guard = match state.pipe.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        if !enabled {
            *guard = None;
            return;
        }
        if guard.is_none() {
            *guard = open_discord_pipe();
        }
        let Some(ref mut file) = *guard else {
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

        if send_frame(file, 1, &cmd).is_err() {
            *guard = None;
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (state, enabled, details, state_text);
    }
}

pub fn clear_presence(state: &DiscordState) {
    #[cfg(target_os = "windows")]
    {
        if let Ok(mut guard) = state.pipe.lock() {
            *guard = None;
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = state;
    }
}
