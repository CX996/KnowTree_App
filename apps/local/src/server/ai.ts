import {
  AI_MAX_TEXT,
  AI_MODEL,
  AiError,
  parseAiEnrichment,
  type AiEnrichment,
} from '../core/ai';
import type { EntrySourceType } from '../core/types';

const DEFAULT_BASE_URL = 'https://api.deepseek.com';
const MAX_TITLE = 200;
const MAX_RESPONSE_CHARS = 2_000;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_TREE_PATHS = 200;
const MAX_TREE_PATH = 80;
const SOURCE_TYPES: readonly EntrySourceType[] = ['text', 'link', 'file'];

export interface AiConfig {
  apiKey: string | null;
  baseUrl: string;
  model: typeof AI_MODEL;
}

export interface NormalizedAiRequest {
  title: string;
  text: string;
  sourceType: EntrySourceType;
  tree: string[];
  truncated: boolean;
}

export interface AiProxyResult {
  enrichment: AiEnrichment;
  model: string;
  truncated: boolean;
}

export type AiFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const SYSTEM_PROMPT = [
  '你是个人知识收件箱的整理助手。',
  '只输出一个 JSON 对象，字段必须是：summary、tags、valueScore、suggestedAction、reason、duplicateHint。',
  'summary 用中文，不超过 90 字，只概括原文，不编造。',
  'tags 是 0 到 5 个短标签，每个不超过 20 字。',
  'valueScore 是 0 到 1 的数字，表示这条内容未来被重新使用的可能性。',
  'suggestedAction 只能是 archive、review、discard、unsure 之一。',
  'discard 只是建议，不是删除动作；不确定时用 unsure。',
  'reason 用一句中文说明建议理由。',
  'duplicateHint 没有重复就返回 null。',
  'node 是节点建议：没有合适的现有节点时返回 null；有则返回 {"path":["一级","二级"],"confidence":0到1,"reason":"一句中文"}。',
  'node.path 优先从用户提供的现有树路径中选择；没有合适的现有节点时，可以给出最多 3 段的新路径，每段不超过 20 字。',
].join('\n');

export function readAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  return {
    apiKey: env.DEEPSEEK_API_KEY?.trim() || null,
    baseUrl: (env.DEEPSEEK_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    model: AI_MODEL,
  };
}

export function aiStatus(config: AiConfig = readAiConfig()): {
  configured: boolean;
  model: string;
  mode: 'real' | 'mock';
} {
  return {
    configured: Boolean(config.apiKey),
    model: AI_MODEL,
    mode: config.apiKey ? 'real' : 'mock',
  };
}

export function normalizeAiRequest(input: unknown): NormalizedAiRequest {
  if (typeof input !== 'object' || input === null) {
    throw new AiError('AI_REQUEST_FAILED', '请求格式不正确', 400);
  }
  const record = input as Record<string, unknown>;
  const title = typeof record.title === 'string' ? record.title.trim().slice(0, MAX_TITLE) : '';
  const source = typeof record.text === 'string' ? record.text.trim() : '';
  if (!source) throw new AiError('AI_REQUEST_FAILED', '正文为空', 400);
  const sourceType = SOURCE_TYPES.includes(record.sourceType as EntrySourceType)
    ? (record.sourceType as EntrySourceType)
    : 'text';
  const tree = Array.isArray(record.tree)
    ? record.tree
        .filter((path): path is string => typeof path === 'string')
        .map((path) => path.trim())
        .filter(Boolean)
        .slice(0, MAX_TREE_PATHS)
        .map((path) => path.slice(0, MAX_TREE_PATH))
    : [];
  return {
    title,
    text: source.slice(0, AI_MAX_TEXT),
    sourceType,
    tree,
    truncated: source.length > AI_MAX_TEXT,
  };
}

function parseModelJson(content: string): unknown {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned) as unknown;
  } catch {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回的不是有效 JSON', 502);
  }
}

function parseEnrichment(content: string): AiEnrichment {
  try {
    return parseAiEnrichment(parseModelJson(content));
  } catch (error) {
    if (error instanceof AiError && error.status === 0) {
      throw new AiError(error.code, error.message, 502);
    }
    throw error;
  }
}

function isTimeout(error: unknown): boolean {
  return (
    error instanceof Error
    && (error.name === 'TimeoutError' || error.name === 'AbortError')
  );
}

async function readCompletion(response: Response, truncated: boolean): Promise<AiProxyResult> {
  if (!response.ok) {
    const errorText = await response.text().catch((error: unknown) => {
      if (isTimeout(error)) throw error;
      return '';
    });
    if (response.status === 401 || response.status === 403) {
      throw new AiError('AI_REQUEST_FAILED', 'AI Key 无效或没有权限', 502);
    }
    if (response.status === 400 && /model/i.test(errorText)) {
      throw new AiError('AI_REQUEST_FAILED', '模型 deepseek-flash 不可用，已停止，不会切换模型', 502);
    }
    throw new AiError('AI_REQUEST_FAILED', `AI 请求失败（HTTP ${response.status}）`, 502);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    if (isTimeout(error)) throw error;
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回格式不正确', 502);
  }
  if (typeof payload !== 'object' || payload === null) {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回格式不正确', 502);
  }

  const content = (payload as {
    choices?: Array<{ message?: { content?: unknown } }>;
  }).choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 没有返回内容', 502);
  }
  if (content.length > MAX_RESPONSE_CHARS) {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回内容过长', 502);
  }

  return {
    enrichment: parseEnrichment(content),
    model: AI_MODEL,
    truncated,
  };
}

/**
 * 只调用 DeepSeek 的 flash 模型。
 * 客户端传来的 model/apiKey 一律忽略；上游拒绝时返回错误，不换模型。
 */
export async function enrichWithAi(
  input: unknown,
  config: AiConfig = readAiConfig(),
  fetchImpl: AiFetch = fetch,
): Promise<AiProxyResult> {
  if (!config.apiKey) {
    throw new AiError('AI_NOT_CONFIGURED', '没有配置 DEEPSEEK_API_KEY，使用模拟 AI', 503);
  }

  const request = normalizeAiRequest(input);
  const body = JSON.stringify({
    model: AI_MODEL,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: JSON.stringify({
          title: request.title,
          text: request.text,
          sourceType: request.sourceType,
          tree: request.tree,
        }),
      },
    ],
    temperature: 0.2,
    thinking: { type: 'disabled' },
    response_format: { type: 'json_object' },
    max_tokens: 800,
  });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.status >= 500 && attempt === 0) {
        try {
          await response.body?.cancel();
        } catch {
          // 忽略取消失败，仍继续本次重试。
        }
        continue;
      }
      return await readCompletion(response, request.truncated);
    } catch (error) {
      if (isTimeout(error)) {
        throw new AiError('AI_TIMEOUT', 'AI 请求超时', 504);
      }
      // HTTP/解析层已经判定的错误不重试，尤其不能对 4xx 重试或换模型。
      if (error instanceof AiError) throw error;
      if (attempt === 1) break;
    }
  }

  throw new AiError('AI_REQUEST_FAILED', '无法连接 AI 服务', 502);
}
