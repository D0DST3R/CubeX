use chrono::Local;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};
use tokio::io::copy_bidirectional;
use tokio::net::{TcpListener, TcpStream, UdpSocket as TokioUdpSocket};
use tokio::task::AbortHandle;
use uuid::Uuid;

use crate::error::{AppResult, LauncherError};
use crate::servers::get_server;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FirewallPortRule {
    pub id: String,
    pub listen_port: u16,
    pub target_port: u16,
    pub protocol: String,
    pub open: bool,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FirewallIpRule {
    pub id: String,
    pub ip: String,
    pub action: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FirewallConfig {
    pub enabled: bool,
    pub default_policy: String,
    pub ports: Vec<FirewallPortRule>,
    pub ip_rules: Vec<FirewallIpRule>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkInfo {
    pub local_ip: String,
    pub config: FirewallConfig,
    pub active_forwards: Vec<u16>,
    pub allowed_count: u64,
    pub blocked_count: u64,
    pub recent_events: Vec<String>,
}

#[derive(Default)]
struct ServerFwRuntime {
    handles: Vec<AbortHandle>,
    active_forwards: Vec<u16>,
    allowed_count: u64,
    blocked_count: u64,
    recent_events: Vec<String>,
}

#[derive(Default)]
pub struct FirewallManagerState(Mutex<HashMap<String, ServerFwRuntime>>);

static CACHED_LAN_IP: std::sync::OnceLock<String> = std::sync::OnceLock::new();

fn detect_lan_ip_blocking() -> String {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = std::process::Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-Command",
            "Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' -and $_.InterfaceAlias -notmatch 'Radmin|Hamachi|ZeroTier|Tailscale|WireGuard|OpenVPN|vEthernet|Hyper-V|WSL|VirtualBox|VMware|TAP|TUN|xray|sing-box|Loopback' } | ForEach-Object { $_.IPv4Address.IPAddress } | Select-Object -First 1",
        ]);
        cmd.creation_flags(0x08000000);
        if let Ok(out) = cmd.output() {
            let ip = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !ip.is_empty() && ip.parse::<IpAddr>().is_ok() {
                return ip;
            }
        }
    }
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                return addr.ip().to_string();
            }
        }
    }
    "127.0.0.1".to_string()
}

pub fn warmup_lan_ip() {
    std::thread::spawn(|| {
        let ip = detect_lan_ip_blocking();
        let _ = CACHED_LAN_IP.set(ip);
    });
}

pub fn get_local_lan_ip() -> String {
    if let Some(ip) = CACHED_LAN_IP.get() {
        return ip.clone();
    }
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                let ip = addr.ip().to_string();
                let _ = CACHED_LAN_IP.set(ip.clone());
                return ip;
            }
        }
    }
    "127.0.0.1".to_string()
}

fn default_firewall_config(server_port: u16) -> FirewallConfig {
    FirewallConfig {
        enabled: true,
        default_policy: "allow".to_string(),
        ports: vec![FirewallPortRule {
            id: "main".to_string(),
            listen_port: server_port,
            target_port: server_port,
            protocol: "TCP/UDP".to_string(),
            open: true,
            note: crate::i18n::tr("Основной порт сервера", "Main server port").to_string(),
        }],
        ip_rules: Vec::new(),
    }
}

pub fn load_firewall_config(server_dir: &Path, server_port: u16) -> FirewallConfig {
    let path = server_dir.join("firewall.json");
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(cfg) = serde_json::from_str::<FirewallConfig>(&raw) {
            return cfg;
        }
    }
    let def = default_firewall_config(server_port);
    let _ = save_firewall_config(server_dir, &def);
    def
}

pub fn save_firewall_config(server_dir: &Path, cfg: &FirewallConfig) -> AppResult<()> {
    fs::create_dir_all(server_dir)?;
    fs::write(
        server_dir.join("firewall.json"),
        serde_json::to_string_pretty(cfg)?,
    )?;
    Ok(())
}

fn push_fw_event(mgr: &FirewallManagerState, server_id: &str, allowed: bool, msg: String) {
    let mut guard = mgr.0.lock().unwrap();
    let rt = guard.entry(server_id.to_string()).or_default();
    if allowed {
        rt.allowed_count += 1;
    } else {
        rt.blocked_count += 1;
    }
    let ts = Local::now().format("%H:%M:%S");
    rt.recent_events.push(format!("[{ts}] {msg}"));
    if rt.recent_events.len() > 50 {
        let drain = rt.recent_events.len() - 50;
        rt.recent_events.drain(0..drain);
    }
}

fn is_ip_allowed(cfg: &FirewallConfig, ip: IpAddr) -> bool {
    if !cfg.enabled {
        return true;
    }
    let ip_str = ip.to_string();
    for rule in &cfg.ip_rules {
        let pattern = rule.ip.trim();
        if pattern.is_empty() {
            continue;
        }
        let matched = if pattern.ends_with('.') || pattern.ends_with(':') {
            ip_str.starts_with(pattern)
        } else {
            ip_str == pattern
        };
        if matched {
            return rule.action != "block";
        }
    }
    cfg.default_policy != "deny"
}

pub fn stop_server_firewall(app: &AppHandle, server_id: &str) {
    let state = app.state::<FirewallManagerState>();
    let mut guard = state.0.lock().unwrap();
    if let Some(rt) = guard.get_mut(server_id) {
        for h in rt.handles.drain(..) {
            h.abort();
        }
        rt.active_forwards.clear();
    }
}

pub async fn sync_server_firewall(app: &AppHandle, server_id: &str) -> AppResult<NetworkInfo> {
    let srv = get_server(server_id)?;
    let cfg = load_firewall_config(&srv.path, srv.port);
    stop_server_firewall(app, server_id);

    let shared_cfg = Arc::new(cfg.clone());
    let mut handles = Vec::new();
    let mut active_forwards = Vec::new();

    for rule in &cfg.ports {
        if !rule.open || rule.listen_port == 0 || rule.target_port == 0 {
            continue;
        }
        if rule.listen_port == rule.target_port {
            continue;
        }

        let proto = rule.protocol.to_ascii_uppercase();
        let listen_port = rule.listen_port;
        let target_port = rule.target_port;

        if proto.contains("TCP") {
            let bind_addr: SocketAddr = ([0, 0, 0, 0], listen_port).into();
            if let Ok(listener) = TcpListener::bind(bind_addr).await {
                active_forwards.push(listen_port);
                let app_c = app.clone();
                let sid = server_id.to_string();
                let cfg_c = Arc::clone(&shared_cfg);
                let jh = tokio::spawn(async move {
                    loop {
                        let Ok((mut inbound, peer)) = listener.accept().await else {
                            break;
                        };
                        let mgr = app_c.state::<FirewallManagerState>();
                        if !is_ip_allowed(&cfg_c, peer.ip()) {
                            push_fw_event(
                                &mgr,
                                &sid,
                                false,
                                crate::i18n::localize(&format!("TCP блок: {} -> :{}", peer.ip(), listen_port)),
                            );
                            drop(inbound);
                            continue;
                        }
                        push_fw_event(
                            &mgr,
                            &sid,
                            true,
                            crate::i18n::localize(&format!("TCP проброс: {} -> :{} => :{}", peer.ip(), listen_port, target_port)),
                        );
                        tokio::spawn(async move {
                            let target: SocketAddr = ([127, 0, 0, 1], target_port).into();
                            if let Ok(mut outbound) = TcpStream::connect(target).await {
                                let _ = copy_bidirectional(&mut inbound, &mut outbound).await;
                            }
                        });
                    }
                });
                handles.push(jh.abort_handle());
            }
        }

        if proto.contains("UDP") {
            let bind_addr: SocketAddr = ([0, 0, 0, 0], listen_port).into();
            if let Ok(sock) = TokioUdpSocket::bind(bind_addr).await {
                if !active_forwards.contains(&listen_port) {
                    active_forwards.push(listen_port);
                }
                let sock = Arc::new(sock);
                let app_c = app.clone();
                let sid = server_id.to_string();
                let cfg_c = Arc::clone(&shared_cfg);
                let jh = tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let target: SocketAddr = ([127, 0, 0, 1], target_port).into();
                    let mut clients: HashMap<SocketAddr, Arc<TokioUdpSocket>> = HashMap::new();
                    loop {
                        let Ok((len, peer)) = sock.recv_from(&mut buf).await else {
                            break;
                        };
                        let mgr = app_c.state::<FirewallManagerState>();
                        if !is_ip_allowed(&cfg_c, peer.ip()) {
                            push_fw_event(
                                &mgr,
                                &sid,
                                false,
                                crate::i18n::localize(&format!("UDP блок: {} -> :{}", peer.ip(), listen_port)),
                            );
                            continue;
                        }
                        let upstream = if let Some(u) = clients.get(&peer) {
                            Arc::clone(u)
                        } else if let Ok(u) = TokioUdpSocket::bind("127.0.0.1:0").await {
                            let u = Arc::new(u);
                            let u_recv = Arc::clone(&u);
                            let main_sock = Arc::clone(&sock);
                            tokio::spawn(async move {
                                let mut rbuf = [0u8; 4096];
                                while let Ok((n, _)) = u_recv.recv_from(&mut rbuf).await {
                                    let _ = main_sock.send_to(&rbuf[..n], peer).await;
                                }
                            });
                            clients.insert(peer, Arc::clone(&u));
                            u
                        } else {
                            continue;
                        };
                        let _ = upstream.send_to(&buf[..len], target).await;
                    }
                });
                handles.push(jh.abort_handle());
            }
        }
    }

    let state = app.state::<FirewallManagerState>();
    let mut guard = state.0.lock().unwrap();
    let rt = guard.entry(server_id.to_string()).or_default();
    rt.handles = handles;
    rt.active_forwards = active_forwards.clone();

    Ok(NetworkInfo {
        local_ip: get_local_lan_ip(),
        config: cfg,
        active_forwards,
        allowed_count: rt.allowed_count,
        blocked_count: rt.blocked_count,
        recent_events: rt.recent_events.clone(),
    })
}

pub fn get_network_info(app: &AppHandle, server_id: &str) -> AppResult<NetworkInfo> {
    let srv = get_server(server_id)?;
    let cfg = load_firewall_config(&srv.path, srv.port);
    let state = app.state::<FirewallManagerState>();
    let guard = state.0.lock().unwrap();
    let (active_forwards, allowed_count, blocked_count, recent_events) =
        if let Some(rt) = guard.get(server_id) {
            (
                rt.active_forwards.clone(),
                rt.allowed_count,
                rt.blocked_count,
                rt.recent_events.clone(),
            )
        } else {
            (Vec::new(), 0, 0, Vec::new())
        };
    Ok(NetworkInfo {
        local_ip: get_local_lan_ip(),
        config: cfg,
        active_forwards,
        allowed_count,
        blocked_count,
        recent_events,
    })
}

pub async fn update_firewall_config(
    app: &AppHandle,
    server_id: &str,
    config: FirewallConfig,
) -> AppResult<NetworkInfo> {
    let srv = get_server(server_id)?;
    save_firewall_config(&srv.path, &config)?;
    sync_server_firewall(app, server_id).await
}

pub async fn add_firewall_port_rule(
    app: &AppHandle,
    server_id: &str,
    listen_port: u16,
    target_port: u16,
    protocol: String,
    note: String,
) -> AppResult<NetworkInfo> {
    if listen_port == 0 || target_port == 0 {
        return Err(LauncherError::Message("Укажите корректный порт (1-65535)".to_string()));
    }
    let srv = get_server(server_id)?;
    let mut cfg = load_firewall_config(&srv.path, srv.port);
    cfg.ports.push(FirewallPortRule {
        id: Uuid::new_v4().to_string(),
        listen_port,
        target_port,
        protocol,
        open: true,
        note: if note.trim().is_empty() {
            "Правило порта".to_string()
        } else {
            note.trim().to_string()
        },
    });
    save_firewall_config(&srv.path, &cfg)?;
    sync_server_firewall(app, server_id).await
}

pub async fn add_firewall_ip_rule(
    app: &AppHandle,
    server_id: &str,
    ip: String,
    action: String,
    note: String,
) -> AppResult<NetworkInfo> {
    let clean = ip.trim().to_string();
    if clean.is_empty() {
        return Err(LauncherError::Message("Укажите IP-адрес или префикс".to_string()));
    }
    let srv = get_server(server_id)?;
    let mut cfg = load_firewall_config(&srv.path, srv.port);
    cfg.ip_rules.push(FirewallIpRule {
        id: Uuid::new_v4().to_string(),
        ip: clean,
        action: if action == "block" { "block" } else { "allow" }.to_string(),
        note: note.trim().to_string(),
    });
    save_firewall_config(&srv.path, &cfg)?;
    sync_server_firewall(app, server_id).await
}
