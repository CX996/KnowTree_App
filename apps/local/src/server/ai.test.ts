import { describe, expect, it } from 'vitest';
import { AiError, AI_MODEL } from '../core/ai';
import { enrichWithAi, normalizeAiRequest, readAiConfig } from './ai';

const config = readAiConfig({
  DEEPSEEK_API_KEY: 'test-key',
  DEEPSEEK_BASE_URL: 'https://api.deepseek.com',
} as NodeJS.ProcessEnv);

function completion(content: string, model = AI_MODEL): Response {
  return new Response(
    JSON.stringify({ model, choices: [{ message: { content } }] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function captureAiError(run: () => unknown): AiError {
  try {
    run();
  } catch (error) {
    if (error instanceof AiError) return error;
    throw error;
  }
  throw new Error('expected AiError');
}

const validEnrichment = JSON.stringify({
  summary: '摘要',
  tags: ['产品'],
  valueScore: 0.7,
  suggestedAction: 'review',
  reason: '有主题',
  duplicateHint: null,
});

describe('readAiConfig', () => {
  it('locks the model and never accepts a client-supplied model', () => {
    const value = readAiConfig({ DEEPSEEK_API_KEY: 'k' } as NodeJS.ProcessEnv);
    expect(value.model).toBe('deepseek-flash');
    expect(value.baseUrl).toBe('https://api.deepseek.com');
    expect(value.apiKey).toBe('k');
  });
});

describe('enrichWithAi', () => {
  it('refuses to run without a key', async () => {
    let calls = 0;
    const empty = readAiConfig({} as NodeJS.ProcessEnv);
    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, empty, async () => {
        calls += 1;
        return completion(validEnrichment);
      }),
    ).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED' });
    expect(calls).toBe(0);
  });

  it('sends only title/text/sourceType and forces deepseek-flash options', async () => {
    let requestBody: Record<string, unknown> | null = null;
    let requestHeaders: HeadersInit | null = null;
    const fetchImpl = async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requestHeaders = init?.headers ?? null;
      return completion(validEnrichment);
    };

    const result = await enrichWithAi(
      {
        title: '标题',
        text: '正文',
        sourceType: 'link',
        model: 'gpt-4o',
        apiKey: 'client-key',
      },
      config,
      fetchImpl,
    );

    // 类型断言不改变运行时行为：requestBody/requestHeaders 在 fake fetch 回调里赋值，TS 控制流看不到。
    const body = requestBody as Record<string, unknown> | null;
    const headers = requestHeaders as HeadersInit | null;
    expect(body?.model).toBe('deepseek-flash');
    expect(body?.temperature).toBe(0.2);
    expect(body?.thinking).toEqual({ type: 'disabled' });
    expect(body?.response_format).toEqual({ type: 'json_object' });
    expect(body?.max_tokens).toBe(800);
    expect(new Headers(headers ?? undefined).get('authorization')).toBe('Bearer test-key');
    expect(JSON.stringify(body)).not.toContain('client-key');
    const messages = (body?.messages ?? []) as Array<{ role: string; content: string }>;
    expect(JSON.parse(messages[1]?.content ?? '')).toEqual({
      title: '标题',
      text: '正文',
      sourceType: 'link',
      tree: [],
    });
    expect(result.enrichment.summary).toBe('摘要');
    expect(result.model).toBe('deepseek-flash');
  });

  it('passes sanitized tree paths and parses the node suggestion', async () => {
    let requestBody: Record<string, unknown> | null = null;
    const payload = JSON.stringify({
      ...(JSON.parse(validEnrichment) as Record<string, unknown>),
      node: { path: ['技术', '机器人'], confidence: 0.82, reason: '同主题' },
    });
    const fetchImpl = async (
      _input: string | URL | Request,
      init?: RequestInit,
    ): Promise<Response> => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return completion(payload);
    };

    const result = await enrichWithAi(
      {
        title: '标题',
        text: '正文',
        tree: ['技术 / 机器人', '   ', 42, 'x'.repeat(120)],
      },
      config,
      fetchImpl,
    );

    const body = requestBody as Record<string, unknown> | null;
    const messages = (body?.messages ?? []) as Array<{ role: string; content: string }>;
    const user = JSON.parse(messages[1]?.content ?? '') as Record<string, unknown>;
    expect(user.tree).toEqual(['技术 / 机器人', 'x'.repeat(80)]);
    expect(result.enrichment.node).toEqual({
      path: ['技术', '机器人'],
      confidence: 0.82,
      reason: '同主题',
    });
  });

  it('returns AI_INVALID_RESPONSE for non-JSON content', async () => {
    let calls = 0;
    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, async () => {
        calls += 1;
        return completion('这不是 JSON');
      }),
    ).rejects.toMatchObject({ code: 'AI_INVALID_RESPONSE' });
    expect(calls).toBe(1);
  });

  it('does not retry or switch models when the upstream rejects deepseek-flash', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      return new Response(
        JSON.stringify({ error: { message: 'Model Not Exist', code: 'invalid_request_error' } }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      );
    };

    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({
      code: 'AI_REQUEST_FAILED',
      message: expect.stringContaining('不会切换模型'),
    });
    expect(calls).toBe(1);
  });

  it('returns AI_TIMEOUT on an aborted request', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      throw new DOMException('timed out', 'TimeoutError');
    };
    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
    expect(calls).toBe(1);
  });

  it('retries once on 5xx then succeeds', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      if (calls === 1) return new Response('busy', { status: 503 });
      return completion(validEnrichment);
    };

    const result = await enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl);
    expect(calls).toBe(2);
    expect(result.enrichment.suggestedAction).toBe('review');
  });

  it('returns AI_TIMEOUT when the response body read times out', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: () => Promise.reject(new DOMException('timed out', 'TimeoutError')),
      } as unknown as Response;
    };

    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
    expect(calls).toBe(1);
  });

  it('does not retry on 401', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      return new Response(
        JSON.stringify({ error: { message: 'Unauthorized' } }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      );
    };

    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({ code: 'AI_REQUEST_FAILED' });
    expect(calls).toBe(1);
  });

  it('fails after one retry when 5xx persists', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      return new Response('busy', { status: 503 });
    };

    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({ code: 'AI_REQUEST_FAILED' });
    expect(calls).toBe(2);
  });

  it('does not retry when the upstream returns JSON null', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      return new Response('null', { status: 200 });
    };

    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({ code: 'AI_INVALID_RESPONSE', status: 502 });
    expect(calls).toBe(1);
  });

  it('maps malformed enrichment to AI_INVALID_RESPONSE 502 without retrying', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      return completion(JSON.stringify({ summary: '', reason: '', valueScore: 0 }));
    };

    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({ code: 'AI_INVALID_RESPONSE', status: 502 });
    expect(calls).toBe(1);
  });

  it('returns AI_TIMEOUT when reading the error body times out', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      return {
        ok: false,
        status: 401,
        text: () => Promise.reject(new DOMException('timed out', 'TimeoutError')),
      } as unknown as Response;
    };

    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
    expect(calls).toBe(1);
  });
});

describe('normalizeAiRequest', () => {
  it('rejects non-objects and empty text with a 400', () => {
    for (const input of [null, 'text', 42, {}, { text: '   ' }]) {
      const error = captureAiError(() => normalizeAiRequest(input));
      expect(error.code).toBe('AI_REQUEST_FAILED');
      expect(error.status).toBe(400);
    }
  });

  it('truncates text to 6000 characters and titles to 200', () => {
    const result = normalizeAiRequest({
      title: 'x'.repeat(250),
      text: 'a'.repeat(6001),
      sourceType: 'link',
    });
    expect(result.text.length).toBe(6000);
    expect(result.truncated).toBe(true);
    expect(result.title.length).toBe(200);
  });

  it('falls back to text for an invalid sourceType', () => {
    const result = normalizeAiRequest({ text: '正文', sourceType: 'video' });
    expect(result.sourceType).toBe('text');
  });
});
