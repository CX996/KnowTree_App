//! 只负责连通性测试；真正的整理请求在 Task 7 的 enrich 模块里。

use std::time::Duration;

use serde_json::json;

pub async fn test_connection(base_url: &str, model: &str, api_key: &str) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|error| format!("无法创建网络客户端：{error}"))?;

    let response = client
        .post(format!("{base_url}/chat/completions"))
        .bearer_auth(api_key)
        .json(&json!({
            "model": model,
            "messages": [{ "role": "user", "content": "ping" }],
            "max_tokens": 1,
            "stream": false
        }))
        .send()
        .await
        .map_err(|error| {
            let timeout = error.is_timeout();
            let error = error.without_url();
            if timeout {
                "连接超时，请检查 Base URL 与网络".to_string()
            } else {
                format!("无法连接 AI 接口：{error}")
            }
        })?;

    match response.status().as_u16() {
        200..=299 => Ok(()),
        401 | 403 => Err("API Key 无效或没有该模型的权限".to_string()),
        404 => Err("接口地址或模型不存在，请检查 Base URL 与模型名".to_string()),
        429 => Err("请求过于频繁或额度不足，请稍后再试".to_string()),
        status => Err(format!("AI 接口返回 HTTP {status}")),
    }
}
