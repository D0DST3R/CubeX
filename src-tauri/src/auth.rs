use reqwest::multipart;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use uuid::Uuid;

use crate::config::{accounts_path, load_config};
use crate::error::{AppResult, LauncherError};
use crate::mojang::http_client;

const BUILTIN_MS_CLIENT_ID: &str = "00000000402b5328";
pub const LIVE_REDIRECT_URI: &str = "https://login.live.com/oauth20_desktop.srf";
pub const LIVE_SCOPE: &str = "service::user.auth.xboxlive.com::MBI_SSL";

pub fn microsoft_live_auth_url() -> String {
    format!(
        "https://login.live.com/oauth20_authorize.srf?client_id={BUILTIN_MS_CLIENT_ID}&response_type=code&redirect_uri=https%3A%2F%2Flogin.live.com%2Foauth20_desktop.srf&scope=service%3A%3Auser.auth.xboxlive.com%3A%3AMBI_SSL"
    )
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AccountType {
    Offline,
    Microsoft,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub username: String,
    pub uuid: String,
    pub account_type: AccountType,
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub xuid: Option<String>,
    pub skin_url: Option<String>,
    pub skin_variant: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicAccount {
    pub id: String,
    pub username: String,
    pub uuid: String,
    pub account_type: AccountType,
    pub skin_url: Option<String>,
    pub skin_variant: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PublicAccountStore {
    pub active_id: Option<String>,
    pub accounts: Vec<PublicAccount>,
}

impl From<AccountStore> for PublicAccountStore {
    fn from(s: AccountStore) -> Self {
        Self {
            active_id: s.active_id,
            accounts: s
                .accounts
                .into_iter()
                .map(|a| PublicAccount {
                    id: a.id,
                    username: a.username,
                    uuid: a.uuid,
                    account_type: a.account_type,
                    skin_url: a.skin_url,
                    skin_variant: a.skin_variant,
                })
                .collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountStore {
    pub active_id: Option<String>,
    pub accounts: Vec<Account>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCodeInfo {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Deserialize)]
struct MsDeviceCodeResp {
    device_code: String,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    interval: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct MsTokenResp {
    access_token: Option<String>,
    refresh_token: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct XboxAuthResp {
    #[serde(rename = "Token")]
    token: String,
    #[serde(rename = "DisplayClaims")]
    display_claims: XboxDisplayClaims,
}

#[derive(Debug, Deserialize)]
struct XboxDisplayClaims {
    xui: Vec<XboxXui>,
}

#[derive(Debug, Deserialize)]
struct XboxXui {
    uhs: String,
}

#[derive(Debug, Deserialize)]
struct McLoginResp {
    access_token: String,
}

#[derive(Debug, Deserialize)]
struct McProfileResp {
    id: String,
    name: String,
    skins: Option<Vec<McSkinEntry>>,
}

#[derive(Debug, Deserialize)]
struct McSkinEntry {
    state: String,
    url: String,
    variant: Option<String>,
}

pub fn load_accounts() -> AppResult<AccountStore> {
    let path = accounts_path();
    if !path.exists() {
        return Ok(AccountStore::default());
    }
    let raw = fs::read_to_string(path)?;
    let store: AccountStore = serde_json::from_str(&raw)?;
    Ok(store)
}

pub fn save_accounts(store: &AccountStore) -> AppResult<()> {
    let path = accounts_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_string_pretty(store)?)?;
    Ok(())
}

pub fn add_offline_account(username: &str) -> AppResult<AccountStore> {
    let clean = username.trim();
    if clean.len() < 3 || clean.len() > 16 {
        return Err(LauncherError::Message(
            "Никнейм должен содержать от 3 до 16 символов".to_string(),
        ));
    }
    if !clean.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(LauncherError::Message(
            "Никнейм может содержать только латинские буквы, цифры и _".to_string(),
        ));
    }

    let uuid = Uuid::new_v3(
        &Uuid::NAMESPACE_OID,
        format!("OfflinePlayer:{clean}").as_bytes(),
    )
    .to_string();

    let mut store = load_accounts()?;
    if let Some(existing) = store
        .accounts
        .iter()
        .find(|a| a.account_type == AccountType::Offline && a.username.eq_ignore_ascii_case(clean))
    {
        store.active_id = Some(existing.id.clone());
        save_accounts(&store)?;
        return Ok(store);
    }

    let acc = Account {
        id: Uuid::new_v4().to_string(),
        username: clean.to_string(),
        uuid,
        account_type: AccountType::Offline,
        access_token: None,
        refresh_token: None,
        xuid: None,
        skin_url: None,
        skin_variant: None,
    };

    store.active_id = Some(acc.id.clone());
    store.accounts.push(acc);
    save_accounts(&store)?;
    Ok(store)
}

pub fn set_active_account(id: &str) -> AppResult<AccountStore> {
    let mut store = load_accounts()?;
    if !store.accounts.iter().any(|a| a.id == id) {
        return Err(LauncherError::Message("Аккаунт не найден".to_string()));
    }
    store.active_id = Some(id.to_string());
    save_accounts(&store)?;
    Ok(store)
}

pub fn remove_account(id: &str) -> AppResult<AccountStore> {
    let mut store = load_accounts()?;
    store.accounts.retain(|a| a.id != id);
    if store.active_id.as_deref() == Some(id) {
        store.active_id = store.accounts.first().map(|a| a.id.clone());
    }
    save_accounts(&store)?;
    Ok(store)
}

pub fn get_active_account() -> AppResult<Account> {
    let store = load_accounts()?;
    let active_id = store
        .active_id
        .ok_or_else(|| LauncherError::Message("Сначала выберите или добавьте аккаунт".to_string()))?;
    store
        .accounts
        .into_iter()
        .find(|a| a.id == active_id)
        .ok_or_else(|| LauncherError::Message("Активный аккаунт не найден".to_string()))
}

fn resolve_client_id() -> String {
    if let Ok(cfg) = load_config() {
        let cid = cfg.ms_client_id.trim().to_string();
        if !cid.is_empty() {
            return cid;
        }
    }
    BUILTIN_MS_CLIENT_ID.to_string()
}

pub async fn start_microsoft_device_auth() -> AppResult<DeviceCodeInfo> {
    let client_id = resolve_client_id();
    let client = http_client();

    let resp = client
        .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode")
        .form(&[
            ("client_id", client_id.as_str()),
            ("scope", "XboxLive.signin offline_access"),
        ])
        .send()
        .await?;

    if !resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(LauncherError::Message(format!(
            "Ошибка Microsoft OAuth: {text}"
        )));
    }

    let parsed: MsDeviceCodeResp = resp.json().await?;
    Ok(DeviceCodeInfo {
        device_code: parsed.device_code,
        user_code: parsed.user_code,
        verification_uri: parsed.verification_uri,
        expires_in: parsed.expires_in,
        interval: parsed.interval.unwrap_or(5),
    })
}

async fn exchange_ms_token_to_mc(
    ms_access_token: &str,
    ms_refresh_token: Option<String>,
    use_d_prefix: bool,
) -> AppResult<Account> {
    let client = http_client();

    let rps_ticket = if use_d_prefix {
        format!("d={ms_access_token}")
    } else {
        ms_access_token.to_string()
    };

    let xbl_body = serde_json::json!({
        "Properties": {
            "AuthMethod": "RPS",
            "SiteName": "user.auth.xboxlive.com",
            "RpsTicket": rps_ticket
        },
        "RelyingParty": "http://auth.xboxlive.com",
        "TokenType": "JWT"
    });

    let xbl: XboxAuthResp = client
        .post("https://user.auth.xboxlive.com/user/authenticate")
        .json(&xbl_body)
        .send()
        .await?
        .json()
        .await?;

    let uhs = xbl
        .display_claims
        .xui
        .first()
        .map(|x| x.uhs.clone())
        .ok_or_else(|| LauncherError::Message("Не получен UHS от Xbox Live".to_string()))?;

    let xsts_body = serde_json::json!({
        "Properties": {
            "SandboxId": "RETAIL",
            "UserTokens": [xbl.token]
        },
        "RelyingParty": "rp://api.minecraftservices.com/",
        "TokenType": "JWT"
    });

    let xsts_resp = client
        .post("https://xsts.auth.xboxlive.com/xsts/authorize")
        .json(&xsts_body)
        .send()
        .await?;

    if !xsts_resp.status().is_success() {
        let err_txt = xsts_resp.text().await.unwrap_or_default();
        return Err(LauncherError::Message(format!(
            "Ошибка XSTS авторизации: {err_txt}"
        )));
    }
    let xsts: XboxAuthResp = xsts_resp.json().await?;

    let mc_login_body = serde_json::json!({
        "identityToken": format!("XBL3.0 x={uhs};{}", xsts.token)
    });

    let mc_login: McLoginResp = client
        .post("https://api.minecraftservices.com/authentication/login_with_xbox")
        .json(&mc_login_body)
        .send()
        .await?
        .json()
        .await?;

    let profile_resp = client
        .get("https://api.minecraftservices.com/minecraft/profile")
        .bearer_auth(&mc_login.access_token)
        .send()
        .await?;

    if !profile_resp.status().is_success() {
        return Err(LauncherError::Message(
            "На этом аккаунте Microsoft не куплена лицензия Minecraft Java Edition".to_string(),
        ));
    }

    let profile: McProfileResp = profile_resp.json().await?;
    let active_skin = profile
        .skins
        .unwrap_or_default()
        .into_iter()
        .find(|s| s.state.eq_ignore_ascii_case("ACTIVE"));

    Ok(Account {
        id: Uuid::new_v4().to_string(),
        username: profile.name,
        uuid: profile.id,
        account_type: AccountType::Microsoft,
        access_token: Some(mc_login.access_token),
        refresh_token: ms_refresh_token,
        xuid: Some(uhs),
        skin_url: active_skin.as_ref().map(|s| s.url.clone()),
        skin_variant: active_skin.and_then(|s| s.variant),
    })
}

pub async fn poll_microsoft_device_auth(device_code: &str) -> AppResult<Option<AccountStore>> {
    let client_id = resolve_client_id();
    let client = http_client();

    let resp: MsTokenResp = client
        .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
        .form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("client_id", client_id.as_str()),
            ("device_code", device_code),
        ])
        .send()
        .await?
        .json()
        .await?;

    if let Some(err) = resp.error {
        if err == "authorization_pending" || err == "slow_down" {
            return Ok(None);
        }
        let desc = resp.error_description.unwrap_or(err);
        return Err(LauncherError::Message(desc));
    }

    let ms_access = resp
        .access_token
        .ok_or_else(|| LauncherError::Message("Пустой токен Microsoft".to_string()))?;

    let account = exchange_ms_token_to_mc(&ms_access, resp.refresh_token, true).await?;

    Ok(Some(save_ms_account(account)?))
}

fn save_ms_account(account: Account) -> AppResult<AccountStore> {
    let mut store = load_accounts()?;
    if let Some(pos) = store
        .accounts
        .iter()
        .position(|a| a.account_type == AccountType::Microsoft && a.uuid == account.uuid)
    {
        let existing_id = store.accounts[pos].id.clone();
        let mut updated = account;
        updated.id = existing_id.clone();
        store.accounts[pos] = updated;
        store.active_id = Some(existing_id);
    } else {
        store.active_id = Some(account.id.clone());
        store.accounts.push(account);
    }

    save_accounts(&store)?;
    Ok(store)
}

pub async fn complete_microsoft_live_auth(code: &str) -> AppResult<AccountStore> {
    let client = http_client();

    let resp: MsTokenResp = client
        .post("https://login.live.com/oauth20_token.srf")
        .form(&[
            ("client_id", BUILTIN_MS_CLIENT_ID),
            ("code", code),
            ("grant_type", "authorization_code"),
            ("redirect_uri", LIVE_REDIRECT_URI),
            ("scope", LIVE_SCOPE),
        ])
        .send()
        .await?
        .json()
        .await?;

    if let Some(err) = resp.error {
        let desc = resp.error_description.unwrap_or(err);
        return Err(LauncherError::Message(desc));
    }

    let ms_access = resp
        .access_token
        .ok_or_else(|| LauncherError::Message("Не удалось получить токен Microsoft".to_string()))?;

    let account = exchange_ms_token_to_mc(&ms_access, resp.refresh_token, false).await?;
    let store = save_ms_account(account)?;
    Ok(store)
}

pub async fn ensure_valid_mc_account(account: Account) -> AppResult<Account> {
    if account.account_type != AccountType::Microsoft {
        return Ok(account);
    }

    let client = http_client();
    let has_token = account
        .access_token
        .as_deref()
        .map(|t| !t.is_empty())
        .unwrap_or(false);

    if let Some(ref token) = account.access_token {
        if !token.is_empty() {
            let check = client
                .get("https://api.minecraftservices.com/minecraft/profile")
                .bearer_auth(token)
                .timeout(std::time::Duration::from_secs(6))
                .send()
                .await;
            match check {
                Ok(resp) if resp.status().is_success() => return Ok(account),
                Ok(resp) if resp.status().as_u16() == 401 => {
                    // Token genuinely expired; proceed to refresh below.
                }
                _ => {
                    // Network error / timeout / temporary 5xx: do not block launch.
                    return Ok(account);
                }
            }
        }
    }

    let Some(refresh_tok) = account.refresh_token.clone() else {
        if has_token {
            return Ok(account);
        }
        return Err(LauncherError::Message(
            "Сессия Microsoft истекла. Перезайдите в аккаунт Microsoft.".to_string(),
        ));
    };

    let ms_send = client
        .post("https://login.live.com/oauth20_token.srf")
        .form(&[
            ("client_id", BUILTIN_MS_CLIENT_ID),
            ("refresh_token", refresh_tok.as_str()),
            ("grant_type", "refresh_token"),
            ("redirect_uri", LIVE_REDIRECT_URI),
            ("scope", LIVE_SCOPE),
        ])
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await;

    let ms_resp: MsTokenResp = match ms_send {
        Ok(r) => match r.json().await {
            Ok(parsed) => parsed,
            Err(_) if has_token => return Ok(account),
            Err(e) => return Err(e.into()),
        },
        Err(_) if has_token => return Ok(account),
        Err(e) => return Err(e.into()),
    };

    if ms_resp.error.is_some() {
        return Err(LauncherError::Message(
            "Сессия Microsoft истекла. Перезайдите в аккаунт Microsoft.".to_string(),
        ));
    }

    let ms_access = ms_resp.access_token.ok_or_else(|| {
        LauncherError::Message(
            "Сессия Microsoft истекла. Перезайдите в аккаунт Microsoft.".to_string(),
        )
    })?;

    let new_refresh = ms_resp.refresh_token.or(Some(refresh_tok));
    match exchange_ms_token_to_mc(&ms_access, new_refresh, false).await {
        Ok(mut refreshed) => {
            refreshed.id = account.id.clone();
            let _ = save_ms_account(refreshed.clone());
            Ok(refreshed)
        }
        Err(_) if has_token => Ok(account),
        Err(e) => Err(e),
    }
}

pub async fn upload_minecraft_skin(
    account_id: &str,
    file_path: &str,
    variant: &str,
) -> AppResult<AccountStore> {
    let mut store = load_accounts()?;
    let idx = store
        .accounts
        .iter()
        .position(|a| a.id == account_id)
        .ok_or_else(|| LauncherError::Message("Аккаунт не найден".to_string()))?;

    if store.accounts[idx].account_type != AccountType::Microsoft {
        return Err(LauncherError::Message(
            "Смена скина доступна только для лицензионных аккаунтов Microsoft".to_string(),
        ));
    }

    let token = store.accounts[idx]
        .access_token
        .clone()
        .ok_or_else(|| LauncherError::Message("Требуется повторный вход в аккаунт Microsoft".to_string()))?;

    let bytes = fs::read(Path::new(file_path))?;
    if bytes.len() > 256 * 1024 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(LauncherError::Message(
            "Файл скина должен быть PNG-изображением размером до 256 КБ".to_string(),
        ));
    }
    let model = if variant == "slim" { "slim" } else { "classic" };

    let part = multipart::Part::bytes(bytes)
        .file_name("skin.png")
        .mime_str("image/png")
        .map_err(|e| LauncherError::Message(e.to_string()))?;

    let form = multipart::Form::new()
        .text("variant", model.to_string())
        .part("file", part);

    let client = http_client();
    let resp = client
        .post("https://api.minecraftservices.com/minecraft/profile/skins")
        .bearer_auth(&token)
        .multipart(form)
        .send()
        .await?;

    if !resp.status().is_success() {
        let err = resp.text().await.unwrap_or_default();
        return Err(LauncherError::Message(format!(
            "Не удалось загрузить скин: {err}"
        )));
    }

    let profile: McProfileResp = resp.json().await?;
    let active_skin = profile
        .skins
        .unwrap_or_default()
        .into_iter()
        .find(|s| s.state.eq_ignore_ascii_case("ACTIVE"));

    store.accounts[idx].skin_url = active_skin.as_ref().map(|s| s.url.clone());
    store.accounts[idx].skin_variant = active_skin.and_then(|s| s.variant);
    save_accounts(&store)?;
    Ok(store)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftCape {
    pub id: String,
    pub state: String,
    pub url: String,
    pub alias: String,
}

#[derive(Debug, Deserialize)]
struct McCapesProfileResp {
    #[serde(default)]
    capes: Vec<MinecraftCape>,
}

pub async fn get_minecraft_capes(account_id: &str) -> AppResult<Vec<MinecraftCape>> {
    let store = load_accounts()?;
    let acc = store
        .accounts
        .iter()
        .find(|a| a.id == account_id)
        .ok_or_else(|| LauncherError::Message("Аккаунт не найден".to_string()))?;
    if acc.account_type != AccountType::Microsoft {
        return Ok(Vec::new());
    }
    let token = acc
        .access_token
        .as_deref()
        .ok_or_else(|| LauncherError::Message("Требуется повторный вход в аккаунт Microsoft".to_string()))?;
    let resp = http_client()
        .get("https://api.minecraftservices.com/minecraft/profile")
        .bearer_auth(token)
        .send()
        .await?;
    if !resp.status().is_success() {
        return Err(LauncherError::Message("Не удалось получить список плащей".to_string()));
    }
    let parsed: McCapesProfileResp = resp.json().await?;
    Ok(parsed.capes)
}

pub async fn set_minecraft_cape(
    account_id: &str,
    cape_id: Option<&str>,
) -> AppResult<Vec<MinecraftCape>> {
    let store = load_accounts()?;
    let acc = store
        .accounts
        .iter()
        .find(|a| a.id == account_id)
        .ok_or_else(|| LauncherError::Message("Аккаунт не найден".to_string()))?;
    if acc.account_type != AccountType::Microsoft {
        return Err(LauncherError::Message(
            "Плащи доступны только для лицензионных аккаунтов Microsoft".to_string(),
        ));
    }
    let token = acc
        .access_token
        .as_deref()
        .ok_or_else(|| LauncherError::Message("Требуется повторный вход в аккаунт Microsoft".to_string()))?;

    let client = http_client();
    let url = "https://api.minecraftservices.com/minecraft/profile/capes/active";
    let resp = if let Some(cid) = cape_id.filter(|s| !s.trim().is_empty()) {
        client
            .put(url)
            .bearer_auth(token)
            .json(&serde_json::json!({ "capeId": cid }))
            .send()
            .await?
    } else {
        client.delete(url).bearer_auth(token).send().await?
    };

    if !resp.status().is_success() {
        return Err(LauncherError::Message("Не удалось изменить плащ".to_string()));
    }
    let parsed: McCapesProfileResp = resp.json().await?;
    Ok(parsed.capes)
}
