//! AI 配置：Key 只进 Windows 凭据管理器，其余字段进应用配置目录。

use std::fs;
use std::path::{Path, PathBuf};

use keyring::Entry;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const CONFIG_FILE: &str = "ai-config.json";
const KEYRING_SERVICE: &str = "knowtree.local";
const KEYRING_USER: &str = "ai";
pub const DEFAULT_BASE_URL: &str = "https://api.deepseek.com";
pub const DEFAULT_MODEL: &str = "deepseek-flash";

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiConfigFile {
    #[serde(default)]
    base_url: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    last_tested_at: Option<String>,
}

impl Default for AiConfigFile {
    fn default() -> Self {
        Self {
            base_url: DEFAULT_BASE_URL.to_string(),
            model: DEFAULT_MODEL.to_string(),
            last_tested_at: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfigView {
    pub configured: bool,
    pub base_url: String,
    pub model: String,
    pub masked_key: Option<String>,
    pub last_tested_at: Option<String>,
    pub mode: String,
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join(CONFIG_FILE))
        .map_err(|error| format!("无法定位 AI 配置目录：{error}"))
}

fn read_config(path: &Path) -> AiConfigFile {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str::<AiConfigFile>(&text).ok())
        .map(normalize)
        .unwrap_or_default()
}

fn write_config(path: &Path, config: &AiConfigFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("无法创建 AI 配置目录：{error}"))?;
    }
    let text =
        serde_json::to_string_pretty(config).map_err(|error| format!("无法序列化 AI 配置：{error}"))?;
    fs::write(path, text).map_err(|error| format!("无法写入 AI 配置：{error}"))
}

fn config_file_state(path: &Path) -> Result<(), String> {
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str::<AiConfigFile>(&text)
            .map(|_| ())
            .map_err(|_| "AI 配置文件损坏，请重新填写 API Key 后保存，或清除 Key".to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("无法读取 AI 配置：{error}")),
    }
}

fn has_explicit_settings(path: &Path) -> bool {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str::<AiConfigFile>(&text).ok())
        .map(|config| !config.base_url.trim().is_empty() && !config.model.trim().is_empty())
        .unwrap_or(false)
}

fn ensure_config_matches_stored_key(path: &Path) -> Result<(), String> {
    config_file_state(path)?;
    if read_key()?.is_some() && !has_explicit_settings(path) {
        return Err(
            "AI 配置丢失，已保存的 API Key 无法确定服务地址，请重新填写 Base URL 和 API Key，或清除 Key"
                .to_string(),
        );
    }
    Ok(())
}

pub fn ensure_config_readable(app: &AppHandle) -> Result<(), String> {
    ensure_config_matches_stored_key(&config_path(app)?)
}

fn normalize(mut config: AiConfigFile) -> AiConfigFile {
    let base_url = config.base_url.trim().trim_end_matches('/');
    config.base_url = if base_url.is_empty() {
        DEFAULT_BASE_URL.to_string()
    } else {
        base_url.to_string()
    };
    let model = config.model.trim();
    config.model = if model.is_empty() {
        DEFAULT_MODEL.to_string()
    } else {
        model.to_string()
    };
    config
}

pub fn validate_base_url(value: &str) -> Result<String, String> {
    let trimmed = value.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Base URL 不能为空".to_string());
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err("Base URL 不能包含空格".to_string());
    }
    if trimmed.len() > 500 {
        return Err("Base URL 过长".to_string());
    }
    let url = reqwest::Url::parse(trimmed)
        .map_err(|_| "Base URL 格式不正确，必须以 https:// 开头".to_string())?;
    let scheme = url.scheme();
    if scheme != "https" && scheme != "http" {
        return Err("Base URL 必须以 https:// 开头".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Base URL 不能包含用户名或密码".to_string());
    }
    if url.query().is_some() {
        return Err("Base URL 不能包含查询参数".to_string());
    }
    if url.fragment().is_some() {
        return Err("Base URL 不能包含片段".to_string());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "Base URL 缺少主机名".to_string())?;
    let local_host =
        host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "[::1]";
    if scheme == "http" && !local_host {
        return Err("只允许 https://，本地地址可使用 http://localhost 或 http://127.0.0.1".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn validate_model(value: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err("模型名不能为空".to_string());
    }
    if trimmed.len() > 120 {
        return Err("模型名过长".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn mask_secret(secret: &str) -> String {
    let chars: Vec<char> = secret.chars().collect();
    if chars.len() <= 8 {
        return "****".to_string();
    }
    let prefix: String = chars.iter().take(3).collect();
    let suffix: String = chars.iter().rev().take(4).rev().collect();
    format!("{prefix}****{suffix}")
}

fn keyring_entry() -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|error| format!("无法访问 Windows 凭据管理器：{error}"))
}

pub fn read_key() -> Result<Option<String>, String> {
    match keyring_entry()?.get_password() {
        Ok(secret) if !secret.trim().is_empty() => Ok(Some(secret)),
        Ok(_) => Ok(None),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!("无法读取 AI Key：{error}")),
    }
}

pub fn write_key(secret: &str) -> Result<(), String> {
    keyring_entry()?
        .set_password(secret)
        .map_err(|error| format!("无法保存 AI Key：{error}"))
}

pub fn clear_key() -> Result<(), String> {
    match keyring_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("无法清除 AI Key：{error}")),
    }
}

fn view(config: &AiConfigFile, key: Option<&str>) -> AiConfigView {
    let configured = key.is_some();
    AiConfigView {
        configured,
        base_url: config.base_url.clone(),
        model: config.model.clone(),
        masked_key: key.map(mask_secret),
        last_tested_at: config.last_tested_at.clone(),
        mode: if configured { "real" } else { "mock" }.to_string(),
    }
}

fn next_last_tested(
    previous: &AiConfigFile,
    base_url: &str,
    model: &str,
    key_changed: bool,
) -> Option<String> {
    if key_changed || previous.base_url != base_url || previous.model != model {
        None
    } else {
        previous.last_tested_at.clone()
    }
}

pub fn load(app: &AppHandle) -> Result<AiConfigView, String> {
    let path = config_path(app)?;
    if config_file_state(&path).is_err() {
        return Ok(view(&AiConfigFile::default(), None));
    }
    let config = read_config(&path);
    let key = read_key()?;
    if key.is_some() && !has_explicit_settings(&path) {
        return Ok(view(&AiConfigFile::default(), None));
    }
    Ok(view(&config, key.as_deref()))
}

pub fn save(
    app: &AppHandle,
    base_url: &str,
    model: &str,
    api_key: Option<&str>,
) -> Result<AiConfigView, String> {
    let base_url = validate_base_url(base_url)?;
    let model = validate_model(model)?;
    let path = config_path(app)?;
    let provided = api_key.map(str::trim).filter(|value| !value.is_empty());
    if provided.is_none() {
        ensure_config_matches_stored_key(&path)?;
    }
    let previous = read_config(&path);
    let previous_key = read_key()?;

    if let Some(secret) = provided {
        write_key(secret)?;
    }

    let last_tested_at = next_last_tested(&previous, &base_url, &model, provided.is_some());
    let config = AiConfigFile {
        base_url,
        model,
        last_tested_at,
    };
    if let Err(error) = write_config(&path, &config) {
        if provided.is_some() {
            let restored = match previous_key.as_deref() {
                Some(secret) => write_key(secret),
                None => clear_key(),
            };
            if restored.is_err() {
                return Err(format!("{error}；同时无法恢复原 API Key，请重新配置"));
            }
        }
        return Err(error);
    }
    let key = read_key()?;
    Ok(view(&config, key.as_deref()))
}

pub fn clear(app: &AppHandle) -> Result<AiConfigView, String> {
    let path = config_path(app)?;
    let mut config = read_config(&path);
    config.last_tested_at = None;
    write_config(&path, &config)?;
    clear_key()?;
    Ok(view(&config, None))
}

pub fn mark_tested(app: &AppHandle, tested_at: &str) -> Result<AiConfigView, String> {
    let path = config_path(app)?;
    let mut config = read_config(&path);
    config.last_tested_at = Some(tested_at.to_string());
    write_config(&path, &config)?;
    let key = read_key()?;
    Ok(view(&config, key.as_deref()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "knowtree-ai-{}-{name}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn masks_keys_without_exposing_the_middle() {
        assert_eq!(mask_secret("sk-1234567890abcd"), "sk-****abcd");
        assert_eq!(mask_secret("short"), "****");
        assert_eq!(mask_secret("12345678"), "****");
    }

    #[test]
    fn validates_and_normalizes_base_url() {
        assert_eq!(
            validate_base_url(" https://api.deepseek.com/ ").unwrap(),
            "https://api.deepseek.com"
        );
        assert!(validate_base_url("api.deepseek.com").is_err());
        assert!(validate_base_url("ftp://api.deepseek.com").is_err());
        assert!(validate_base_url("https://api deepseek.com").is_err());
        assert!(validate_base_url("http://api.deepseek.com").is_err());
        assert!(validate_base_url("http://localhost:11434").is_ok());
        assert!(validate_base_url("http://127.0.0.1:8080/v1").is_ok());
        assert!(validate_base_url("https://example.com").is_ok());
    }

    #[test]
    fn rejects_url_credentials_query_and_fragments() {
        assert!(validate_base_url("https://user:pass@example.com").is_err());
        assert!(validate_base_url("https://example.com/?a=1").is_err());
        assert!(validate_base_url("https://example.com/#section").is_err());
        assert!(validate_base_url("http://evil.example#@localhost").is_err());
        assert!(validate_base_url("HTTPS://example.com").is_ok());
        assert!(validate_base_url("http://[::1]:11434").is_ok());
    }

    #[test]
    fn resets_last_tested_when_config_changes() {
        let previous = AiConfigFile {
            base_url: "https://example.com".to_string(),
            model: "demo-model".to_string(),
            last_tested_at: Some("2026-12-10T08:00:00Z".to_string()),
        };
        assert_eq!(
            next_last_tested(&previous, "https://example.com", "demo-model", false).as_deref(),
            Some("2026-12-10T08:00:00Z")
        );
        assert_eq!(
            next_last_tested(&previous, "https://other.example", "demo-model", false),
            None
        );
        assert_eq!(
            next_last_tested(&previous, "https://example.com", "other-model", false),
            None
        );
        assert_eq!(
            next_last_tested(&previous, "https://example.com", "demo-model", true),
            None
        );
    }

    #[test]
    fn explicit_settings_require_base_url_and_model() {
        let root = temp_dir("explicit");
        let path = root.join(CONFIG_FILE);

        assert!(!has_explicit_settings(&path));

        fs::write(&path, b"{}").unwrap();
        assert!(!has_explicit_settings(&path));

        fs::write(&path, br#"{"baseUrl":"  ","model":"deepseek-flash"}"#).unwrap();
        assert!(!has_explicit_settings(&path));

        fs::write(&path, br#"{"baseUrl":"https://example.com","model":"demo"}"#).unwrap();
        assert!(has_explicit_settings(&path));

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn empty_config_falls_back_to_defaults() {
        let config = normalize(AiConfigFile {
            base_url: "  ".to_string(),
            model: "".to_string(),
            last_tested_at: None,
        });
        assert_eq!(config.base_url, DEFAULT_BASE_URL);
        assert_eq!(config.model, DEFAULT_MODEL);
    }

    #[test]
    fn round_trips_config_file() {
        let root = temp_dir("config");
        let path = root.join(CONFIG_FILE);
        let config = AiConfigFile {
            base_url: "https://example.com".to_string(),
            model: "demo-model".to_string(),
            last_tested_at: Some("2026-12-10T08:00:00Z".to_string()),
        };

        write_config(&path, &config).unwrap();
        let read = read_config(&path);

        assert_eq!(read.base_url, "https://example.com");
        assert_eq!(read.model, "demo-model");
        assert_eq!(read.last_tested_at.as_deref(), Some("2026-12-10T08:00:00Z"));

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn broken_config_falls_back_to_defaults() {
        let root = temp_dir("broken");
        let path = root.join(CONFIG_FILE);
        fs::write(&path, b"{not json").unwrap();

        let read = read_config(&path);

        assert_eq!(read.base_url, DEFAULT_BASE_URL);
        assert_eq!(read.model, DEFAULT_MODEL);

        fs::remove_dir_all(root).unwrap();
    }
}
