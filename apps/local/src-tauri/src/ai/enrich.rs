//! AI 整理：提示词、30 秒超时、5xx 重试一次、严格解析节点建议。

use std::collections::HashSet;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::AiCommandError;

const MAX_TITLE: usize = 200;
const MAX_TEXT: usize = 6_000;
const MAX_TREE_PATHS: usize = 200;
const MAX_TREE_PATH_CHARS: usize = 80;
const MAX_RESPONSE_CHARS: usize = 2_000;
const REQUEST_TIMEOUT_SECS: u64 = 30;

const SYSTEM_PROMPT: &str = "你是个人知识收件箱的整理助手。\n只输出一个 JSON 对象，字段必须是：summary、tags、valueScore、suggestedAction、reason、duplicateHint、node。\nsummary 用中文，不超过 90 字，只概括原文，不编造。\ntags 是 0 到 5 个短标签，每个不超过 20 字。\nvalueScore 是 0 到 1 的数字，表示这条内容未来被重新使用的可能性。\nsuggestedAction 只能是 archive、review、discard、unsure 之一。\ndiscard 只是建议，不是删除动作；不确定时用 unsure。\nreason 用一句中文说明建议理由。\nduplicateHint 没有重复就返回 null。\nnode 是节点建议：没有合适的现有节点时返回 null；有则返回 {\"path\":[\"一级\",\"二级\"],\"confidence\":0到1,\"reason\":\"一句中文\"}。\nnode.path 优先从用户提供的现有树路径中选择；没有合适的现有节点时，可以给出最多 3 段的新路径，每段不超过 20 字，不要包含“/”。";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeSuggestion {
    pub path: Vec<String>,
    pub confidence: f64,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiEnrichment {
    pub summary: String,
    pub tags: Vec<String>,
    pub value_score: f64,
    pub suggested_action: String,
    pub reason: String,
    pub duplicate_hint: Option<String>,
    pub node: Option<NodeSuggestion>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiEnrichResult {
    pub enrichment: AiEnrichment,
    pub model: String,
    pub truncated: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawEnrichment {
    summary: String,
    #[serde(default)]
    tags: Vec<Value>,
    value_score: f64,
    #[serde(default)]
    suggested_action: String,
    reason: String,
    #[serde(default)]
    duplicate_hint: Option<String>,
    #[serde(default)]
    node: Option<RawNode>,
}

#[derive(Debug, Deserialize)]
struct RawNode {
    path: Vec<Value>,
    confidence: f64,
    #[serde(default)]
    reason: String,
}

pub struct EnrichInput<'a> {
    pub title: &'a str,
    pub text: &'a str,
    pub source_type: &'a str,
    pub tree: &'a [String],
}

struct Normalized {
    title: String,
    text: String,
    source_type: String,
    tree: Vec<String>,
    truncated: bool,
}

fn clip_chars(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

fn invalid(message: impl Into<String>) -> AiCommandError {
    AiCommandError::new("AI_INVALID_RESPONSE", message)
}

fn normalize(input: EnrichInput<'_>) -> Result<Normalized, AiCommandError> {
    let source = input.text.trim();
    if source.is_empty() {
        return Err(AiCommandError::new("AI_REQUEST_FAILED", "正文为空"));
    }
    let truncated = source.chars().count() > MAX_TEXT;
    let source_type = match input.source_type {
        "link" | "file" => input.source_type,
        _ => "text",
    };
    let tree = input
        .tree
        .iter()
        .map(|path| path.trim())
        .filter(|path| !path.is_empty())
        .map(|path| clip_chars(path, MAX_TREE_PATH_CHARS))
        .take(MAX_TREE_PATHS)
        .collect();

    Ok(Normalized {
        title: clip_chars(input.title.trim(), MAX_TITLE),
        text: clip_chars(source, MAX_TEXT),
        source_type: source_type.to_string(),
        tree,
        truncated,
    })
}

fn sanitize_tags(values: &[Value]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut tags = Vec::new();
    for value in values {
        let Some(text) = value.as_str() else { continue };
        let tag = clip_chars(text.trim_start_matches('#').trim(), 20);
        if tag.is_empty() || !seen.insert(tag.clone()) {
            continue;
        }
        tags.push(tag);
        if tags.len() >= 5 {
            break;
        }
    }
    tags
}

fn parse_node(value: Option<RawNode>) -> Result<Option<NodeSuggestion>, AiCommandError> {
    let Some(raw) = value else { return Ok(None) };
    if raw.path.is_empty() || raw.path.len() > 3 || !raw.confidence.is_finite() {
        return Err(invalid("AI 返回的节点路径无效"));
    }
    let mut path = Vec::new();
    for segment in raw.path {
        let Some(segment) = segment.as_str() else {
            return Err(invalid("AI 返回的节点路径无效"));
        };
        let segment = segment.trim();
        let length = segment.chars().count();
        if length == 0 || length > 20 || segment.contains('/') {
            return Err(invalid("AI 返回的节点路径无效"));
        }
        path.push(segment.to_string());
    }
    Ok(Some(NodeSuggestion {
        path,
        confidence: raw.confidence.clamp(0.0, 1.0),
        reason: clip_chars(raw.reason.trim(), 200),
    }))
}

fn parse_enrichment(content: &str) -> Result<AiEnrichment, AiCommandError> {
    if content.chars().count() > MAX_RESPONSE_CHARS {
        return Err(invalid("AI 返回内容过长"));
    }
    let trimmed = content.trim();
    let without_start = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```"))
        .unwrap_or(trimmed);
    let cleaned = without_start
        .strip_suffix("```")
        .unwrap_or(without_start)
        .trim();

    let raw: RawEnrichment =
        serde_json::from_str(cleaned).map_err(|_| invalid("AI 返回的不是有效 JSON"))?;
    let summary = raw.summary.trim();
    let reason = raw.reason.trim();
    if summary.is_empty() || reason.is_empty() || !raw.value_score.is_finite() {
        return Err(invalid("AI 返回缺少摘要、理由或价值分"));
    }
    let suggested_action = match raw.suggested_action.as_str() {
        "archive" | "review" | "discard" | "unsure" => raw.suggested_action.clone(),
        _ => "unsure".to_string(),
    };
    let duplicate_hint = raw
        .duplicate_hint
        .map(|hint| clip_chars(hint.trim(), 200))
        .filter(|hint| !hint.is_empty());

    Ok(AiEnrichment {
        summary: clip_chars(summary, 300),
        tags: sanitize_tags(&raw.tags),
        value_score: raw.value_score.clamp(0.0, 1.0),
        suggested_action,
        reason: clip_chars(reason, 300),
        duplicate_hint,
        node: parse_node(raw.node)?,
    })
}

fn completion_content(payload: &Value) -> Option<&str> {
    payload
        .get("choices")
        .and_then(|choices| choices.get(0))
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"))
        .and_then(Value::as_str)
}

pub async fn enrich(
    base_url: &str,
    model: &str,
    api_key: &str,
    input: EnrichInput<'_>,
) -> Result<AiEnrichResult, AiCommandError> {
    let request = normalize(input)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .build()
        .map_err(|error| {
            AiCommandError::new("AI_REQUEST_FAILED", format!("无法创建网络客户端：{error}"))
        })?;
    let body = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": SYSTEM_PROMPT },
            {
                "role": "user",
                "content": json!({
                    "title": request.title,
                    "text": request.text,
                    "sourceType": request.source_type,
                    "tree": request.tree
                })
                .to_string()
            }
        ],
        "temperature": 0.2,
        "thinking": { "type": "disabled" },
        "response_format": { "type": "json_object" },
        "max_tokens": 800
    });

    for attempt in 0..2 {
        let response = client
            .post(format!("{base_url}/chat/completions"))
            .bearer_auth(api_key)
            .json(&body)
            .send()
            .await;

        match response {
            Ok(response) => {
                let status = response.status().as_u16();
                if status >= 500 && attempt == 0 {
                    continue;
                }
                if status == 401 || status == 403 {
                    return Err(AiCommandError::new(
                        "AI_REQUEST_FAILED",
                        "API Key 无效或没有权限",
                    ));
                }
                if status == 400 {
                    return Err(AiCommandError::new(
                        "AI_REQUEST_FAILED",
                        "模型不可用或请求参数被拒绝，已停止，不会切换模型",
                    ));
                }
                if !(200..=299).contains(&status) {
                    return Err(AiCommandError::new(
                        "AI_REQUEST_FAILED",
                        format!("AI 请求失败（HTTP {status}）"),
                    ));
                }

                let payload: Value = response.json().await.map_err(|error| {
                    if error.is_timeout() {
                        AiCommandError::new("AI_TIMEOUT", "AI 请求超时")
                    } else {
                        invalid("AI 返回格式不正确")
                    }
                })?;
                let content = completion_content(&payload)
                    .filter(|content| !content.trim().is_empty())
                    .ok_or_else(|| invalid("AI 没有返回内容"))?;

                return Ok(AiEnrichResult {
                    enrichment: parse_enrichment(content)?,
                    model: model.to_string(),
                    truncated: request.truncated,
                });
            }
            Err(error) => {
                if error.is_timeout() {
                    return Err(AiCommandError::new("AI_TIMEOUT", "AI 请求超时"));
                }
                if attempt == 1 {
                    return Err(AiCommandError::new("AI_REQUEST_FAILED", "无法连接 AI 服务"));
                }
            }
        }
    }

    Err(AiCommandError::new("AI_REQUEST_FAILED", "无法连接 AI 服务"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw_with_node() -> &'static str {
        r##"{
            "summary": "摘要",
            "tags": ["#技术", "技术", 42, "机器人"],
            "valueScore": 1.7,
            "suggestedAction": "archive",
            "reason": "有复用价值",
            "duplicateHint": "  ",
            "node": { "path": ["技术", "机器人"], "confidence": 0.82, "reason": "同主题" }
        }"##
    }

    #[test]
    fn parses_node_and_clamps_values() {
        let value = parse_enrichment(raw_with_node()).unwrap();

        assert_eq!(value.summary, "摘要");
        assert_eq!(value.tags, vec!["技术", "机器人"]);
        assert_eq!(value.value_score, 1.0);
        assert_eq!(value.duplicate_hint, None);
        assert_eq!(
            value.node,
            Some(NodeSuggestion {
                path: vec!["技术".to_string(), "机器人".to_string()],
                confidence: 0.82,
                reason: "同主题".to_string(),
            })
        );
    }

    #[test]
    fn missing_node_is_allowed_but_invalid_path_fails() {
        let without_node = parse_enrichment(
            r#"{"summary":"摘要","tags":[],"valueScore":0.4,"suggestedAction":"review","reason":"有主题"}"#,
        )
        .unwrap();
        assert_eq!(without_node.node, None);
        assert_eq!(without_node.suggested_action, "review");

        let error = parse_enrichment(
            r#"{"summary":"摘要","tags":[],"valueScore":0.4,"suggestedAction":"review","reason":"有主题","node":{"path":[],"confidence":0.5,"reason":"x"}}"#,
        )
        .unwrap_err();
        assert_eq!(error.code, "AI_INVALID_RESPONSE");
    }

    #[test]
    fn unknown_action_falls_back_to_unsure() {
        let value = parse_enrichment(
            r#"{"summary":"摘要","tags":[],"valueScore":0.4,"suggestedAction":"remove","reason":"有主题"}"#,
        )
        .unwrap();
        assert_eq!(value.suggested_action, "unsure");
    }

    #[test]
    fn strips_code_fences_and_rejects_non_json() {
        let fenced = format!("```json\n{}\n```", raw_with_node());
        assert_eq!(parse_enrichment(&fenced).unwrap().summary, "摘要");
        assert_eq!(
            parse_enrichment("不是 JSON").unwrap_err().code,
            "AI_INVALID_RESPONSE"
        );
    }

    #[test]
    fn normalizes_input_and_limits_tree() {
        let text = "a".repeat(MAX_TEXT + 10);
        let tree: Vec<String> = (0..MAX_TREE_PATHS + 5)
            .map(|index| format!("路径{index}"))
            .collect();
        let value = normalize(EnrichInput {
            title: "标题",
            text: &text,
            source_type: "video",
            tree: &tree,
        })
        .unwrap();

        assert_eq!(value.text.chars().count(), MAX_TEXT);
        assert!(value.truncated);
        assert_eq!(value.source_type, "text");
        assert_eq!(value.tree.len(), MAX_TREE_PATHS);
    }
}
