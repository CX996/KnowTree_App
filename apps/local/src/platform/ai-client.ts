import { invoke } from '@tauri-apps/api/core';
import {
  AI_MODEL,
  AiError,
  mockEnrichment,
  parseAiEnrichment,
  type AiEnrichment,
  type AiErrorCode,
} from '../core/ai';
import type { EntrySourceType } from '../core/types';
import { isDesktopShell } from './notifications';

export interface AiStatus {
  configured: boolean;
  model: string;
  mode: 'real' | 'mock';
}

export interface AiRunResult {
  enrichment: AiEnrichment;
  model: string;
  mode: 'real' | 'mock';
  truncated: boolean;
}

export interface AiEnrichInput {
  title: string;
  text: string;
  sourceType?: EntrySourceType;
  tree?: string[];
}

export type InvokeLike = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const ERROR_CODES: readonly AiErrorCode[] = [
  'AI_NOT_CONFIGURED',
  'AI_TIMEOUT',
  'AI_INVALID_RESPONSE',
  'AI_REQUEST_FAILED',
];

function errorFromPayload(payload: unknown, fallbackStatus: number): AiError {
  const record = typeof payload === 'object' && payload !== null
    ? (payload as { error?: { code?: unknown; message?: unknown } })
    : {};
  const code = ERROR_CODES.includes(record.error?.code as AiErrorCode)
    ? (record.error?.code as AiErrorCode)
    : 'AI_REQUEST_FAILED';
  const message =
    typeof record.error?.message === 'string' ? record.error.message : 'AI 请求失败';
  return new AiError(code, message, fallbackStatus);
}

export async function fetchAiStatus(fetchImpl: FetchLike = fetch): Promise<AiStatus> {
  let response: Response;
  try {
    response = await fetchImpl('/api/ai/status', { signal: AbortSignal.timeout(5_000) });
  } catch (caught) {
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new AiError('AI_TIMEOUT', '读取 AI 状态超时', 504);
    }
    throw new AiError('AI_REQUEST_FAILED', '无法读取 AI 状态', 502);
  }
  if (!response.ok) throw new AiError('AI_REQUEST_FAILED', '无法读取 AI 状态', response.status);
  let payload: unknown;
  try {
    payload = await response.json();
  } catch (caught) {
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new AiError('AI_TIMEOUT', '读取 AI 状态超时', 504);
    }
    throw new AiError('AI_REQUEST_FAILED', '无法读取 AI 状态', response.status);
  }
  const record = payload as Partial<AiStatus>;
  return {
    configured: Boolean(record.configured),
    model: typeof record.model === 'string' ? record.model : AI_MODEL,
    mode: record.mode === 'real' ? 'real' : 'mock',
  };
}

function mockResult(input: { title: string; text: string }): AiRunResult {
  return {
    enrichment: mockEnrichment(input),
    model: 'mock-local',
    mode: 'mock',
    truncated: false,
  };
}

function nativeError(error: unknown): AiError {
  if (typeof error === 'object' && error !== null) {
    const record = error as { code?: unknown; message?: unknown };
    if (ERROR_CODES.includes(record.code as AiErrorCode)) {
      return new AiError(
        record.code as AiErrorCode,
        typeof record.message === 'string' ? record.message : 'AI 请求失败',
      );
    }
  }
  return new AiError(
    'AI_REQUEST_FAILED',
    typeof error === 'string' ? error : '无法连接本机 AI 通道',
  );
}

async function nativeEnrich(input: AiEnrichInput, invokeImpl: InvokeLike): Promise<AiRunResult> {
  let payload: unknown;
  try {
    payload = await invokeImpl('ai_enrich', {
      title: input.title,
      text: input.text,
      sourceType: input.sourceType ?? 'text',
      tree: input.tree ?? [],
    });
  } catch (error) {
    const mapped = nativeError(error);
    if (mapped.code === 'AI_NOT_CONFIGURED') return mockResult(input);
    throw mapped;
  }

  const record = payload as {
    enrichment?: unknown;
    model?: unknown;
    truncated?: unknown;
  };
  return {
    enrichment: parseAiEnrichment(record?.enrichment),
    model: typeof record?.model === 'string' ? record.model : AI_MODEL,
    mode: 'real',
    truncated: Boolean(record?.truncated),
  };
}

/**
 * 浏览器只调用同源本地代理。
 * 未配置 Key 或代理不可用（如打包后的 Tauri 没有 /api）时使用模拟 AI；
 * 任何状态读取失败（含 500/非 JSON）都会降级为模拟 AI；
 * 只有状态确认已配置后，enrich 的真实错误才会上抛，不伪装成功。
 */
export async function enrichEntry(
  input: AiEnrichInput,
  fetchImpl: FetchLike = fetch,
  invokeImpl?: InvokeLike,
): Promise<AiRunResult> {
  if (invokeImpl || isDesktopShell()) {
    return nativeEnrich(input, invokeImpl ?? invoke);
  }

  let status: AiStatus;
  try {
    status = await fetchAiStatus(fetchImpl);
  } catch {
    return mockResult(input);
  }
  if (!status.configured) return mockResult(input);

  try {
    const response = await fetchImpl('/api/ai/enrich', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: input.title,
        text: input.text,
        sourceType: input.sourceType ?? 'text',
        tree: input.tree ?? [],
      }),
      // 35s 短于服务端 30s×2 的最坏情况，v0.1 接受：宁可如实报超时也不让 UI 长期无响应。
      signal: AbortSignal.timeout(35_000),
    });

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (caught) {
      if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
        throw caught;
      }
      throw new AiError('AI_INVALID_RESPONSE', 'AI 返回格式不正确', response.status);
    }
    if (!response.ok) throw errorFromPayload(payload, response.status);

    const record = payload as {
      enrichment?: unknown;
      model?: unknown;
      truncated?: unknown;
    };
    return {
      enrichment: parseAiEnrichment(record.enrichment),
      model: typeof record.model === 'string' ? record.model : AI_MODEL,
      mode: 'real',
      truncated: Boolean(record.truncated),
    };
  } catch (caught) {
    if (caught instanceof AiError && caught.code === 'AI_NOT_CONFIGURED') {
      return mockResult(input);
    }
    if (caught instanceof AiError) throw caught;
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new AiError('AI_TIMEOUT', 'AI 请求超时', 504);
    }
    throw new AiError('AI_REQUEST_FAILED', '无法连接本地 AI 代理', 502);
  }
}
