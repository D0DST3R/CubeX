use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use crate::error::AppResult;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ServerProperties {
    pub motd: String,
    pub server_port: u16,
    pub server_ip: String,
    pub max_players: u32,
    pub gamemode: String,
    pub difficulty: String,
    pub hardcore: bool,
    pub force_gamemode: bool,
    pub online_mode: bool,
    pub white_list: bool,
    pub enforce_whitelist: bool,
    pub pvp: bool,
    pub allow_nether: bool,
    pub allow_flight: bool,
    pub spawn_protection: u32,
    pub spawn_monsters: bool,
    pub spawn_animals: bool,
    pub spawn_npcs: bool,
    pub view_distance: u32,
    pub simulation_distance: u32,
    pub entity_broadcast_range_percentage: u32,
    pub level_name: String,
    pub level_seed: String,
    pub level_type: String,
    pub generator_settings: String,
    pub generate_structures: bool,
    pub max_world_size: u32,
    pub enable_command_block: bool,
    pub op_permission_level: u8,
    pub function_permission_level: u8,
    pub player_idle_timeout: u32,
    pub network_compression_threshold: i32,
    pub max_tick_time: i64,
    pub rate_limit: u32,
    pub prevent_proxy_connections: bool,
    pub enforce_secure_profile: bool,
    pub hide_online_players: bool,
    pub enable_status: bool,
    pub accepts_transfers: bool,
    pub enable_rcon: bool,
    pub rcon_port: u16,
    pub rcon_password: String,
    pub enable_query: bool,
    pub query_port: u16,
    pub resource_pack: String,
    pub resource_pack_prompt: String,
    pub resource_pack_sha1: String,
    pub require_resource_pack: bool,
    pub broadcast_console_to_ops: bool,
    pub broadcast_rcon_to_ops: bool,
    pub log_ips: bool,
    pub sync_chunk_writes: bool,
}

impl Default for ServerProperties {
    fn default() -> Self {
        Self {
            motd: crate::i18n::tr("Сервер CubeX", "CubeX Server").to_string(),
            server_port: 25565,
            server_ip: String::new(),
            max_players: 20,
            gamemode: "survival".to_string(),
            difficulty: "normal".to_string(),
            hardcore: false,
            force_gamemode: false,
            online_mode: true,
            white_list: false,
            enforce_whitelist: false,
            pvp: true,
            allow_nether: true,
            allow_flight: false,
            spawn_protection: 16,
            spawn_monsters: true,
            spawn_animals: true,
            spawn_npcs: true,
            view_distance: 10,
            simulation_distance: 10,
            entity_broadcast_range_percentage: 100,
            level_name: "world".to_string(),
            level_seed: String::new(),
            level_type: "minecraft:normal".to_string(),
            generator_settings: "{}".to_string(),
            generate_structures: true,
            max_world_size: 29999984,
            enable_command_block: false,
            op_permission_level: 4,
            function_permission_level: 2,
            player_idle_timeout: 0,
            network_compression_threshold: 256,
            max_tick_time: 60000,
            rate_limit: 0,
            prevent_proxy_connections: false,
            enforce_secure_profile: true,
            hide_online_players: false,
            enable_status: true,
            accepts_transfers: false,
            enable_rcon: false,
            rcon_port: 25575,
            rcon_password: String::new(),
            enable_query: false,
            query_port: 25565,
            resource_pack: String::new(),
            resource_pack_prompt: String::new(),
            resource_pack_sha1: String::new(),
            require_resource_pack: false,
            broadcast_console_to_ops: true,
            broadcast_rcon_to_ops: true,
            log_ips: true,
            sync_chunk_writes: true,
        }
    }
}

impl ServerProperties {
    pub fn to_entries(&self) -> Vec<(&'static str, String)> {
        vec![
            ("motd", self.motd.clone()),
            ("server-port", self.server_port.to_string()),
            ("server-ip", self.server_ip.clone()),
            ("max-players", self.max_players.to_string()),
            ("gamemode", self.gamemode.clone()),
            ("difficulty", self.difficulty.clone()),
            ("hardcore", self.hardcore.to_string()),
            ("force-gamemode", self.force_gamemode.to_string()),
            ("online-mode", self.online_mode.to_string()),
            ("white-list", self.white_list.to_string()),
            ("enforce-whitelist", self.enforce_whitelist.to_string()),
            ("pvp", self.pvp.to_string()),
            ("allow-nether", self.allow_nether.to_string()),
            ("allow-flight", self.allow_flight.to_string()),
            ("spawn-protection", self.spawn_protection.to_string()),
            ("spawn-monsters", self.spawn_monsters.to_string()),
            ("spawn-animals", self.spawn_animals.to_string()),
            ("spawn-npcs", self.spawn_npcs.to_string()),
            ("view-distance", self.view_distance.to_string()),
            ("simulation-distance", self.simulation_distance.to_string()),
            (
                "entity-broadcast-range-percentage",
                self.entity_broadcast_range_percentage.to_string(),
            ),
            ("level-name", self.level_name.clone()),
            ("level-seed", self.level_seed.clone()),
            ("level-type", self.level_type.clone()),
            ("generator-settings", self.generator_settings.clone()),
            ("generate-structures", self.generate_structures.to_string()),
            ("max-world-size", self.max_world_size.to_string()),
            ("enable-command-block", self.enable_command_block.to_string()),
            ("op-permission-level", self.op_permission_level.to_string()),
            (
                "function-permission-level",
                self.function_permission_level.to_string(),
            ),
            ("player-idle-timeout", self.player_idle_timeout.to_string()),
            (
                "network-compression-threshold",
                self.network_compression_threshold.to_string(),
            ),
            ("max-tick-time", self.max_tick_time.to_string()),
            ("rate-limit", self.rate_limit.to_string()),
            (
                "prevent-proxy-connections",
                self.prevent_proxy_connections.to_string(),
            ),
            (
                "enforce-secure-profile",
                self.enforce_secure_profile.to_string(),
            ),
            ("hide-online-players", self.hide_online_players.to_string()),
            ("enable-status", self.enable_status.to_string()),
            ("accepts-transfers", self.accepts_transfers.to_string()),
            ("enable-rcon", self.enable_rcon.to_string()),
            ("rcon.port", self.rcon_port.to_string()),
            ("rcon.password", self.rcon_password.clone()),
            ("enable-query", self.enable_query.to_string()),
            ("query.port", self.query_port.to_string()),
            ("resource-pack", self.resource_pack.clone()),
            ("resource-pack-prompt", self.resource_pack_prompt.clone()),
            ("resource-pack-sha1", self.resource_pack_sha1.clone()),
            ("require-resource-pack", self.require_resource_pack.to_string()),
            (
                "broadcast-console-to-ops",
                self.broadcast_console_to_ops.to_string(),
            ),
            ("broadcast-rcon-to-ops", self.broadcast_rcon_to_ops.to_string()),
            ("log-ips", self.log_ips.to_string()),
            ("sync-chunk-writes", self.sync_chunk_writes.to_string()),
        ]
    }

    pub fn from_file(path: &Path) -> AppResult<Self> {
        let mut props = Self::default();
        if !path.exists() {
            return Ok(props);
        }
        let content = fs::read_to_string(path)?;
        for line in content.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            if let Some((k, v)) = trimmed.split_once('=') {
                let val = v.trim();
                match k.trim() {
                    "motd" => props.motd = val.to_string(),
                    "server-port" => {
                        if let Ok(n) = val.parse() {
                            props.server_port = n;
                        }
                    }
                    "server-ip" => props.server_ip = val.to_string(),
                    "max-players" => {
                        if let Ok(n) = val.parse() {
                            props.max_players = n;
                        }
                    }
                    "gamemode" => props.gamemode = val.to_string(),
                    "difficulty" => props.difficulty = val.to_string(),
                    "hardcore" => {
                        if let Ok(b) = val.parse() {
                            props.hardcore = b;
                        }
                    }
                    "force-gamemode" => {
                        if let Ok(b) = val.parse() {
                            props.force_gamemode = b;
                        }
                    }
                    "online-mode" => {
                        if let Ok(b) = val.parse() {
                            props.online_mode = b;
                        }
                    }
                    "white-list" => {
                        if let Ok(b) = val.parse() {
                            props.white_list = b;
                        }
                    }
                    "enforce-whitelist" => {
                        if let Ok(b) = val.parse() {
                            props.enforce_whitelist = b;
                        }
                    }
                    "pvp" => {
                        if let Ok(b) = val.parse() {
                            props.pvp = b;
                        }
                    }
                    "allow-nether" => {
                        if let Ok(b) = val.parse() {
                            props.allow_nether = b;
                        }
                    }
                    "allow-flight" => {
                        if let Ok(b) = val.parse() {
                            props.allow_flight = b;
                        }
                    }
                    "spawn-protection" => {
                        if let Ok(n) = val.parse() {
                            props.spawn_protection = n;
                        }
                    }
                    "spawn-monsters" => {
                        if let Ok(b) = val.parse() {
                            props.spawn_monsters = b;
                        }
                    }
                    "spawn-animals" => {
                        if let Ok(b) = val.parse() {
                            props.spawn_animals = b;
                        }
                    }
                    "spawn-npcs" => {
                        if let Ok(b) = val.parse() {
                            props.spawn_npcs = b;
                        }
                    }
                    "view-distance" => {
                        if let Ok(n) = val.parse() {
                            props.view_distance = n;
                        }
                    }
                    "simulation-distance" => {
                        if let Ok(n) = val.parse() {
                            props.simulation_distance = n;
                        }
                    }
                    "entity-broadcast-range-percentage" => {
                        if let Ok(n) = val.parse() {
                            props.entity_broadcast_range_percentage = n;
                        }
                    }
                    "level-name" => props.level_name = val.to_string(),
                    "level-seed" => props.level_seed = val.to_string(),
                    "level-type" => props.level_type = val.to_string(),
                    "generator-settings" => props.generator_settings = val.to_string(),
                    "generate-structures" => {
                        if let Ok(b) = val.parse() {
                            props.generate_structures = b;
                        }
                    }
                    "max-world-size" => {
                        if let Ok(n) = val.parse() {
                            props.max_world_size = n;
                        }
                    }
                    "enable-command-block" => {
                        if let Ok(b) = val.parse() {
                            props.enable_command_block = b;
                        }
                    }
                    "op-permission-level" => {
                        if let Ok(n) = val.parse() {
                            props.op_permission_level = n;
                        }
                    }
                    "function-permission-level" => {
                        if let Ok(n) = val.parse() {
                            props.function_permission_level = n;
                        }
                    }
                    "player-idle-timeout" => {
                        if let Ok(n) = val.parse() {
                            props.player_idle_timeout = n;
                        }
                    }
                    "network-compression-threshold" => {
                        if let Ok(n) = val.parse() {
                            props.network_compression_threshold = n;
                        }
                    }
                    "max-tick-time" => {
                        if let Ok(n) = val.parse() {
                            props.max_tick_time = n;
                        }
                    }
                    "rate-limit" => {
                        if let Ok(n) = val.parse() {
                            props.rate_limit = n;
                        }
                    }
                    "prevent-proxy-connections" => {
                        if let Ok(b) = val.parse() {
                            props.prevent_proxy_connections = b;
                        }
                    }
                    "enforce-secure-profile" => {
                        if let Ok(b) = val.parse() {
                            props.enforce_secure_profile = b;
                        }
                    }
                    "hide-online-players" => {
                        if let Ok(b) = val.parse() {
                            props.hide_online_players = b;
                        }
                    }
                    "enable-status" => {
                        if let Ok(b) = val.parse() {
                            props.enable_status = b;
                        }
                    }
                    "accepts-transfers" => {
                        if let Ok(b) = val.parse() {
                            props.accepts_transfers = b;
                        }
                    }
                    "enable-rcon" => {
                        if let Ok(b) = val.parse() {
                            props.enable_rcon = b;
                        }
                    }
                    "rcon.port" => {
                        if let Ok(n) = val.parse() {
                            props.rcon_port = n;
                        }
                    }
                    "rcon.password" => props.rcon_password = val.to_string(),
                    "enable-query" => {
                        if let Ok(b) = val.parse() {
                            props.enable_query = b;
                        }
                    }
                    "query.port" => {
                        if let Ok(n) = val.parse() {
                            props.query_port = n;
                        }
                    }
                    "resource-pack" => props.resource_pack = val.to_string(),
                    "resource-pack-prompt" => props.resource_pack_prompt = val.to_string(),
                    "resource-pack-sha1" => props.resource_pack_sha1 = val.to_string(),
                    "require-resource-pack" => {
                        if let Ok(b) = val.parse() {
                            props.require_resource_pack = b;
                        }
                    }
                    "broadcast-console-to-ops" => {
                        if let Ok(b) = val.parse() {
                            props.broadcast_console_to_ops = b;
                        }
                    }
                    "broadcast-rcon-to-ops" => {
                        if let Ok(b) = val.parse() {
                            props.broadcast_rcon_to_ops = b;
                        }
                    }
                    "log-ips" => {
                        if let Ok(b) = val.parse() {
                            props.log_ips = b;
                        }
                    }
                    "sync-chunk-writes" => {
                        if let Ok(b) = val.parse() {
                            props.sync_chunk_writes = b;
                        }
                    }
                    _ => {}
                }
            }
        }
        Ok(props)
    }

    pub fn write_to_file(&self, path: &Path) -> AppResult<()> {
        let mut map: BTreeMap<String, String> = BTreeMap::new();
        if path.exists() {
            let existing = fs::read_to_string(path)?;
            for line in existing.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') {
                    continue;
                }
                if let Some((k, v)) = trimmed.split_once('=') {
                    map.insert(k.trim().to_string(), v.trim().to_string());
                }
            }
        }
        for (k, v) in self.to_entries() {
            map.insert(k.to_string(), v);
        }
        let mut out = String::from("#Minecraft server properties\n");
        for (k, v) in map {
            out.push_str(&format!("{k}={v}\n"));
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(path, out)?;
        Ok(())
    }
}
