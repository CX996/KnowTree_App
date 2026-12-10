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
    let scheme = if trimmed.starts_with("https://") {
        "https"
    } else if trimmed.starts_with("http://") {
        "http"
    } else {
        return Err("Base URL 必须以 https:// 开头".to_string());
    };
    if trimmed.chars().any(char::is_whitespace) {
        return Err("Base URL 不能包含空格".to_string());
    }
    if trimmed.len() > 500 {
        return Err("Base URL 过长".to_string());
    }
    let rest = trimmed
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or_default();
    let authority = rest.split('/').next().unwrap_or_default();
    let host = authority
        .rsplit('@')
        .next()
        .unwrap_or(authority)
        .split(':')
        .next()
        .unwrap_or_default();
    if host.is_empty() {
        return Err("Base URL 缺少主机名".to_string());
    }
    if scheme == "http" && host != "localhost" && host != "127.0.0.1" {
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

pub fn load(app: &AppHandle) -> Result<AiConfigView, String> {
    let config = read_config(&config_path(app)?);
    let key = read_key()?;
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
    let previous = read_config(&path);

    if let Some(secret) = api_key.map(str::trim).filter(|value| !value.is_empty()) {
        write_key(secret)?;
    }

    let config = AiConfigFile {
        base_url,
        model,
        last_tested_at: previous.last_tested_at,
    };
    write_config(&path, &config)?;
    let key = read_key()?;
    Ok(view(&config, key.as_deref()))
}

pub fn clear(app: &AppHandle) -> Result<AiConfigView, String> {
    clear_key()?;
    let path = config_path(app)?;
    let mut config = read_config(&path);
    config.last_tested_at = None;
    write_config(&path, &config)?;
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
