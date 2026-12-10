pub mod client;
pub mod config;
pub mod enrich;

use chrono::Utc;
use serde::Serialize;
use tauri::AppHandle;

#[derive(Debug, Serialize)]
pub struct AiCommandError {
    pub code: &'static str,
    pub message: String,
}

impl AiCommandError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

#[tauri::command]
pub fn ai_config_get(app: AppHandle) -> Result<config::AiConfigView, String> {
    config::load(&app)
}

#[tauri::command]
pub fn ai_config_save(
    app: AppHandle,
    base_url: String,
    model: String,
    api_key: Option<String>,
) -> Result<config::AiConfigView, String> {
    config::save(&app, &base_url, &model, api_key.as_deref())
}

#[tauri::command]
pub fn ai_config_clear(app: AppHandle) -> Result<config::AiConfigView, String> {
    config::clear(&app)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestResult {
    pub message: String,
    pub config: config::AiConfigView,
}

#[tauri::command]
pub async fn ai_test(
    app: AppHandle,
    base_url: String,
    model: String,
    api_key: Option<String>,
) -> Result<AiTestResult, String> {
    let base_url = config::validate_base_url(&base_url)?;
    let model = config::validate_model(&model)?;
    let provided_key = api_key
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let key = match provided_key.as_deref() {
        Some(value) => value.to_string(),
        None => {
            config::ensure_config_readable(&app)?;
            config::read_key()?.ok_or_else(|| "还没有保存 API Key".to_string())?
        }
    };

    client::test_connection(&base_url, &model, &key).await?;
    config::save(&app, &base_url, &model, provided_key.as_deref())?;
    let tested_at = Utc::now().to_rfc3339();
    let config = config::mark_tested(&app, &tested_at)?;

    Ok(AiTestResult {
        message: "连接成功，配置已保存".to_string(),
        config,
    })
}

#[tauri::command]
pub async fn ai_enrich(
    app: AppHandle,
    title: String,
    text: String,
    source_type: String,
    tree: Vec<String>,
) -> Result<enrich::AiEnrichResult, AiCommandError> {
    let config = config::load(&app)
        .map_err(|message| AiCommandError::new("AI_REQUEST_FAILED", message))?;
    if !config.configured {
        return Err(AiCommandError::new(
            "AI_NOT_CONFIGURED",
            "还没有配置 AI Key，使用模拟 AI",
        ));
    }
    let key = config::read_key()
        .map_err(|message| AiCommandError::new("AI_REQUEST_FAILED", message))?
        .ok_or_else(|| AiCommandError::new("AI_NOT_CONFIGURED", "还没有配置 AI Key"))?;

    enrich::enrich(
        &config.base_url,
        &config.model,
        &key,
        enrich::EnrichInput {
            title: &title,
            text: &text,
            source_type: &source_type,
            tree: &tree,
        },
    )
    .await
}
