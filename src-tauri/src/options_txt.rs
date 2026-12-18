use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use crate::error::AppResult;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GameOptions {
    pub lang: String,
    pub render_distance: u32,
    pub simulation_distance: u32,
    pub max_fps: u32,
    pub fov: f32,
    pub gui_scale: u32,
    pub fullscreen: bool,
    pub enable_vsync: bool,
    pub graphics_mode: u32,
    pub render_clouds: String,
    pub particles: u32,
    pub entity_shadows: bool,
    pub bob_view: bool,
    pub auto_jump: bool,
    pub gamma: f32,
    pub mipmap_levels: u32,
    pub biome_blend_radius: u32,
    pub ao: bool,
    pub entity_distance_scaling: f32,
    pub mouse_sensitivity: f32,
    pub raw_mouse_input: bool,
    pub show_subtitles: bool,
    pub darkness_effect_scale: f32,
    pub sound_master: f32,
    pub sound_music: f32,
    pub sound_hostile: f32,
    pub sound_players: f32,
    pub sound_weather: f32,
    pub sound_block: f32,
    pub sound_ambient: f32,
}

impl Default for GameOptions {
    fn default() -> Self {
        Self {
            lang: "ru_ru".to_string(),
            render_distance: 12,
            simulation_distance: 10,
            max_fps: 120,
            fov: 0.0,
            gui_scale: 0,
            fullscreen: false,
            enable_vsync: true,
            graphics_mode: 1,
            render_clouds: "true".to_string(),
            particles: 0,
            entity_shadows: true,
            bob_view: true,
            auto_jump: false,
            gamma: 0.5,
            mipmap_levels: 4,
            biome_blend_radius: 2,
            ao: true,
            entity_distance_scaling: 1.0,
            mouse_sensitivity: 0.5,
            raw_mouse_input: true,
            show_subtitles: false,
            darkness_effect_scale: 1.0,
            sound_master: 1.0,
            sound_music: 0.5,
            sound_hostile: 1.0,
            sound_players: 1.0,
            sound_weather: 1.0,
            sound_block: 1.0,
            sound_ambient: 1.0,
        }
    }
}

fn parse_mc_minor(mc_version: &str) -> (u32, u32) {
    let mut parts = mc_version.split('.');
    let major = parts.next().and_then(|s| s.parse().ok()).unwrap_or(1);
    let minor = parts.next().and_then(|s| s.parse().ok()).unwrap_or(20);
    (major, minor)
}

fn format_lang_for_mc(lang: &str, major: u32, minor: u32) -> String {
    if major == 1 && minor <= 10 {
        if let Some((a, b)) = lang.split_once('_') {
            return format!("{}_{}", a.to_lowercase(), b.to_uppercase());
        }
    }
    lang.to_lowercase()
}

impl GameOptions {
    pub fn to_entries(&self) -> Vec<(&'static str, String)> {
        self.to_entries_for_version("1.21.4")
    }

    pub fn to_entries_for_version(&self, mc_version: &str) -> Vec<(&'static str, String)> {
        let (major, minor) = parse_mc_minor(mc_version);
        let lang_val = format_lang_for_mc(&self.lang, major, minor);
        let fov_val = if major == 1 && minor <= 7 {
            self.fov.clamp(0.0, 1.0)
        } else {
            self.fov
        };
        let ao_val = if major == 1 && minor <= 12 {
            if self.ao { "2".to_string() } else { "0".to_string() }
        } else {
            self.ao.to_string()
        };

        let mut list = vec![
            ("lang", lang_val),
            ("renderDistance", self.render_distance.to_string()),
            ("simulationDistance", self.simulation_distance.to_string()),
            ("maxFps", self.max_fps.to_string()),
            ("fov", format!("{:.2}", fov_val)),
            ("guiScale", self.gui_scale.to_string()),
            ("fullscreen", self.fullscreen.to_string()),
            ("enableVsync", self.enable_vsync.to_string()),
            ("graphicsMode", self.graphics_mode.to_string()),
            ("renderClouds", self.render_clouds.clone()),
            ("particles", self.particles.to_string()),
            ("entityShadows", self.entity_shadows.to_string()),
            ("bobView", self.bob_view.to_string()),
            ("autoJump", self.auto_jump.to_string()),
            ("gamma", format!("{:.2}", self.gamma)),
            ("mipmapLevels", self.mipmap_levels.to_string()),
            ("biomeBlendRadius", self.biome_blend_radius.to_string()),
            ("ao", ao_val),
            ("entityDistanceScaling", format!("{:.2}", self.entity_distance_scaling)),
            ("mouseSensitivity", format!("{:.2}", self.mouse_sensitivity)),
            ("rawMouseInput", self.raw_mouse_input.to_string()),
            ("showSubtitles", self.show_subtitles.to_string()),
            ("darknessEffectScale", format!("{:.2}", self.darkness_effect_scale)),
            ("soundCategory_master", format!("{:.2}", self.sound_master)),
            ("soundCategory_music", format!("{:.2}", self.sound_music)),
            ("soundCategory_hostile", format!("{:.2}", self.sound_hostile)),
            ("soundCategory_players", format!("{:.2}", self.sound_players)),
            ("soundCategory_weather", format!("{:.2}", self.sound_weather)),
            ("soundCategory_block", format!("{:.2}", self.sound_block)),
            ("soundCategory_ambient", format!("{:.2}", self.sound_ambient)),
        ];

        if major == 1 && minor <= 15 {
            list.push((
                "fancyGraphics",
                if self.graphics_mode >= 1 {
                    "true".to_string()
                } else {
                    "false".to_string()
                },
            ));
        }
        if major == 1 && minor <= 6 {
            list.push(("sound", format!("{:.2}", self.sound_master)));
            list.push(("music", format!("{:.2}", self.sound_music)));
        }

        list
    }

    #[allow(dead_code)]
    pub fn from_file(path: &Path) -> AppResult<Self> {
        let mut opts = Self::default();
        if !path.exists() {
            return Ok(opts);
        }

        let content = fs::read_to_string(path)?;
        for line in content.lines() {
            if let Some((k, v)) = line.split_once(':') {
                let val = v.trim();
                match k.trim() {
                    "lang" => opts.lang = val.to_string(),
                    "renderDistance" => {
                        if let Ok(n) = val.parse() {
                            opts.render_distance = n;
                        }
                    }
                    "simulationDistance" => {
                        if let Ok(n) = val.parse() {
                            opts.simulation_distance = n;
                        }
                    }
                    "maxFps" => {
                        if let Ok(n) = val.parse() {
                            opts.max_fps = n;
                        }
                    }
                    "fov" => {
                        if let Ok(n) = val.parse() {
                            opts.fov = n;
                        }
                    }
                    "guiScale" => {
                        if let Ok(n) = val.parse() {
                            opts.gui_scale = n;
                        }
                    }
                    "fullscreen" => {
                        if let Ok(b) = val.parse() {
                            opts.fullscreen = b;
                        }
                    }
                    "enableVsync" => {
                        if let Ok(b) = val.parse() {
                            opts.enable_vsync = b;
                        }
                    }
                    "graphicsMode" => {
                        if let Ok(n) = val.parse() {
                            opts.graphics_mode = n;
                        }
                    }
                    "renderClouds" => opts.render_clouds = val.to_string(),
                    "particles" => {
                        if let Ok(n) = val.parse() {
                            opts.particles = n;
                        }
                    }
                    "entityShadows" => {
                        if let Ok(b) = val.parse() {
                            opts.entity_shadows = b;
                        }
                    }
                    "bobView" => {
                        if let Ok(b) = val.parse() {
                            opts.bob_view = b;
                        }
                    }
                    "autoJump" => {
                        if let Ok(b) = val.parse() {
                            opts.auto_jump = b;
                        }
                    }
                    "gamma" => {
                        if let Ok(n) = val.parse() {
                            opts.gamma = n;
                        }
                    }
                    "mipmapLevels" => {
                        if let Ok(n) = val.parse() {
                            opts.mipmap_levels = n;
                        }
                    }
                    "biomeBlendRadius" => {
                        if let Ok(n) = val.parse() {
                            opts.biome_blend_radius = n;
                        }
                    }
                    "ao" => {
                        if let Ok(b) = val.parse() {
                            opts.ao = b;
                        }
                    }
                    "entityDistanceScaling" => {
                        if let Ok(n) = val.parse() {
                            opts.entity_distance_scaling = n;
                        }
                    }
                    "mouseSensitivity" => {
                        if let Ok(n) = val.parse() {
                            opts.mouse_sensitivity = n;
                        }
                    }
                    "rawMouseInput" => {
                        if let Ok(b) = val.parse() {
                            opts.raw_mouse_input = b;
                        }
                    }
                    "showSubtitles" => {
                        if let Ok(b) = val.parse() {
                            opts.show_subtitles = b;
                        }
                    }
                    "darknessEffectScale" => {
                        if let Ok(n) = val.parse() {
                            opts.darkness_effect_scale = n;
                        }
                    }
                    "soundCategory_master" => {
                        if let Ok(n) = val.parse() {
                            opts.sound_master = n;
                        }
                    }
                    "soundCategory_music" => {
                        if let Ok(n) = val.parse() {
                            opts.sound_music = n;
                        }
                    }
                    "soundCategory_hostile" => {
                        if let Ok(n) = val.parse() {
                            opts.sound_hostile = n;
                        }
                    }
                    "soundCategory_players" => {
                        if let Ok(n) = val.parse() {
                            opts.sound_players = n;
                        }
                    }
                    "soundCategory_weather" => {
                        if let Ok(n) = val.parse() {
                            opts.sound_weather = n;
                        }
                    }
                    "soundCategory_block" => {
                        if let Ok(n) = val.parse() {
                            opts.sound_block = n;
                        }
                    }
                    "soundCategory_ambient" => {
                        if let Ok(n) = val.parse() {
                            opts.sound_ambient = n;
                        }
                    }
                    _ => {}
                }
            }
        }

        Ok(opts)
    }

    #[allow(dead_code)]
    pub fn write_to_file(&self, path: &Path) -> AppResult<()> {
        self.write_to_file_for_version(path, "1.21.4")
    }

    pub fn write_to_file_for_version(&self, path: &Path, mc_version: &str) -> AppResult<()> {
        let mut map: BTreeMap<String, String> = BTreeMap::new();

        if path.exists() {
            let existing = fs::read_to_string(path)?;
            for line in existing.lines() {
                if let Some((k, v)) = line.split_once(':') {
                    map.insert(k.trim().to_string(), v.trim().to_string());
                }
            }
        }

        for (k, v) in self.to_entries_for_version(mc_version) {
            map.insert(k.to_string(), v);
        }

        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }

        let mut out = String::with_capacity(map.len() * 24);
        for (k, v) in map {
            out.push_str(&k);
            out.push(':');
            out.push_str(&v);
            out.push('\n');
        }

        fs::write(path, out)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    #[test]
    fn roundtrip_preserves_unknown_keys() {
        let dir = env::temp_dir().join("cubex_test_options");
        let _ = fs::create_dir_all(&dir);
        let file = dir.join("options.txt");
        fs::write(&file, "key_key.attack:key.mouse.left\nlang:en_us\n").unwrap();

        let mut opts = GameOptions::default();
        opts.lang = "ru_ru".to_string();
        opts.render_distance = 16;
        opts.write_to_file(&file).unwrap();

        let content = fs::read_to_string(&file).unwrap();
        assert!(content.contains("key_key.attack:key.mouse.left"));
        assert!(content.contains("lang:ru_ru"));
        assert!(content.contains("renderDistance:16"));

        let parsed = GameOptions::from_file(&file).unwrap();
        assert_eq!(parsed.lang, "ru_ru");
        assert_eq!(parsed.render_distance, 16);

        let _ = fs::remove_dir_all(&dir);
    }
}
