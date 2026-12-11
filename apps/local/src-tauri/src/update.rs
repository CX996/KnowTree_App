//! 内网升级：只读取清单文本和打开下载页，不下载、不安装。
//! 走 Rust 而不是 WebView fetch，避免内网静态服务器没有 CORS 头导致检查失败。

use std::time::Duration;

use reqwest::Url;

const MAX_MANIFEST_BYTES: usize = 64 * 1024;
const TIMEOUT_SECONDS: u64 = 15;

fn parse_http_url(value: &str, label: &str) -> Result<Url, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("{label}不能为空"));
    }
    let url = Url::parse(trimmed).map_err(|_| format!("{label}格式不正确"))?;
    match url.scheme() {
        "http" | "https" => {}
        _ => return Err(format!("{label}必须以 http:// 或 https:// 开头")),
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(format!("{label}不能包含用户名或密码"));
    }
    Ok(url)
}

#[tauri::command]
pub async fn update_check(manifest_url: String) -> Result<String, String> {
    let url = parse_http_url(&manifest_url, "更新清单地址")?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(TIMEOUT_SECONDS))
        .build()
        .map_err(|_| "无法创建网络客户端".to_string())?;

    let response = client.get(url).send().await.map_err(|error| {
        if error.is_timeout() {
            "检查更新超时，请检查内网地址或网络".to_string()
        } else {
            "无法连接更新服务器，请检查内网地址或网络".to_string()
        }
    })?;

    let status = response.status().as_u16();
    if !(200..=299).contains(&status) {
        return Err(format!("更新服务器返回 HTTP {status}"));
    }
    if let Some(length) = response.content_length() {
        if length > MAX_MANIFEST_BYTES as u64 {
            return Err("更新清单过大".to_string());
        }
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|_| "读取更新清单失败，请重试".to_string())?;
    if bytes.len() > MAX_MANIFEST_BYTES {
        return Err("更新清单过大".to_string());
    }
    String::from_utf8(bytes.to_vec()).map_err(|_| "更新清单不是有效的 UTF-8 文本".to_string())
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    let url = parse_http_url(&url, "下载地址")?;

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32.exe")
            .arg("url.dll,FileProtocolHandler")
            .arg(url.as_str())
            .spawn()
            .map_err(|_| "无法打开下载链接".to_string())?;
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = url;
        Err("当前系统不支持自动打开下载链接".to_string())
    }
}
