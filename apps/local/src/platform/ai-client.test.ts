import { describe, expect, it } from 'vitest';
import { enrichEntry, fetchAiStatus } from './ai-client';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const realPayload = {
  enrichment: {
    summary: '真实摘要',
    tags: ['产品'],
    valueScore: 0.8,
    suggestedAction: 'archive',
    reason: '有复用价值',
    duplicateHint: null,
  },
  model: 'deepseek-flash',
  truncated: false,
};

describe('fetchAiStatus', () => {
  it('reads the proxy status without any key in the browser', async () => {
    const status = await fetchAiStatus(async () =>
      jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' }),
    );
    expect(status).toEqual({ configured: true, model: 'deepseek-flash', mode: 'real' });
  });

  it('wraps a non-JSON 200 response instead of leaking a SyntaxError', async () => {
    await expect(
      fetchAiStatus(async () => new Response('<html>', { status: 200 })),
    ).rejects.toMatchObject({ code: 'AI_REQUEST_FAILED' });
  });

  it('maps a network failure to AI_REQUEST_FAILED with 502', async () => {
    await expect(
      fetchAiStatus(async () => {
        throw new TypeError('Failed to fetch');
      }),
    ).rejects.toMatchObject({ code: 'AI_REQUEST_FAILED', status: 502 });
  });

  it('maps a thrown TimeoutError on the status fetch to AI_TIMEOUT', async () => {
    await expect(
      fetchAiStatus(async () => {
        const error = new Error('timeout');
        error.name = 'TimeoutError';
        throw error;
      }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT', status: 504 });
  });

  it('maps a timeout while reading the status body to AI_TIMEOUT', async () => {
    const timeout = new Error('timeout');
    timeout.name = 'TimeoutError';
    const broken = {
      ok: true,
      status: 200,
      json: async () => {
        throw timeout;
      },
    } as unknown as Response;
    await expect(fetchAiStatus(async () => broken)).rejects.toMatchObject({
      code: 'AI_TIMEOUT',
      status: 504,
    });
  });
});

describe('enrichEntry', () => {
  it('uses a clearly labeled mock when the proxy has no key', async () => {
    const calls: string[] = [];
    const result = await enrichEntry(
      { title: '标题', text: '一段足够长的正文，用来生成模拟整理结果。', sourceType: 'text' },
      async (input) => {
        calls.push(input);
        return jsonResponse({ configured: false, model: 'deepseek-flash', mode: 'mock' });
      },
    );

    expect(calls).toEqual(['/api/ai/status']);
    expect(result.mode).toBe('mock');
    expect(result.model).toBe('mock-local');
    expect(result.enrichment.summary).toContain('一段足够长的正文');
  });

  it('sends title/text/sourceType and the current tree to the local proxy', async () => {
    let body: Record<string, unknown> | null = null;
    const result = await enrichEntry(
      { title: '标题', text: '正文', sourceType: 'link', tree: ['技术 / 机器人'] },
      async (input, init) => {
        if (input === '/api/ai/status') {
          return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
        }
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return jsonResponse(realPayload);
      },
    );

    expect(body).toEqual({
      title: '标题',
      text: '正文',
      sourceType: 'link',
      tree: ['技术 / 机器人'],
    });
    expect(result.mode).toBe('real');
    expect(result.enrichment.summary).toBe('真实摘要');
  });

  it('uses the native AI channel on desktop and keeps the node suggestion', async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
    const result = await enrichEntry(
      { title: '标题', text: '正文', sourceType: 'link', tree: ['技术 / 机器人'] },
      undefined,
      async (command, args) => {
        calls.push({ command, args });
        return {
          enrichment: {
            ...realPayload.enrichment,
            node: { path: ['技术', '机器人'], confidence: 0.8, reason: '同主题' },
          },
          model: 'deepseek-flash',
          truncated: false,
        };
      },
    );

    expect(calls[0]?.command).toBe('ai_enrich');
    expect(calls[0]?.args).toEqual({
      title: '标题',
      text: '正文',
      sourceType: 'link',
      tree: ['技术 / 机器人'],
    });
    expect(result.mode).toBe('real');
    expect(result.enrichment.node).toEqual({
      path: ['技术', '机器人'],
      confidence: 0.8,
      reason: '同主题',
    });
  });

  it('falls back to mock when the native channel has no key', async () => {
    const result = await enrichEntry(
      { title: '标题', text: '一段足够长的正文，用来生成模拟整理结果。' },
      undefined,
      async () => {
        throw { code: 'AI_NOT_CONFIGURED', message: '还没有配置 AI Key' };
      },
    );
    expect(result.mode).toBe('mock');
    expect(result.model).toBe('mock-local');
  });

  it('maps native errors without exposing the key', async () => {
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, undefined, async () => {
        throw { code: 'AI_TIMEOUT', message: 'AI 请求超时' };
      }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT', message: 'AI 请求超时' });
  });

  it('falls back to mock if the key disappears between status and request', async () => {
    const result = await enrichEntry({ title: '标题', text: '正文' }, async (input) => {
      if (input === '/api/ai/status') {
        return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
      }
      return jsonResponse(
        { error: { code: 'AI_NOT_CONFIGURED', message: '没有 Key' } },
        503,
      );
    });
    expect(result.mode).toBe('mock');
  });

  it('falls back to mock when the local proxy is unreachable', async () => {
    const result = await enrichEntry({ title: '标题', text: '正文' }, async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(result.mode).toBe('mock');
    expect(result.model).toBe('mock-local');
  });

  it('preserves a real AI error instead of pretending it succeeded', async () => {
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, async (input) => {
        if (input === '/api/ai/status') {
          return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
        }
        return jsonResponse(
          { error: { code: 'AI_TIMEOUT', message: 'AI 请求超时' } },
          504,
        );
      }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
  });

  it('maps a thrown timeout to AI_TIMEOUT', async () => {
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, async (input) => {
        if (input === '/api/ai/status') {
          return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
        }
        const error = new Error('timeout');
        error.name = 'TimeoutError';
        throw error;
      }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT', status: 504 });
  });

  it('preserves a network failure after a real status', async () => {
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, async (input) => {
        if (input === '/api/ai/status') {
          return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
        }
        throw new TypeError('Failed to fetch');
      }),
    ).rejects.toMatchObject({ code: 'AI_REQUEST_FAILED', status: 502 });
  });

  it('maps a timeout while reading the enrich body to AI_TIMEOUT', async () => {
    const timeout = new Error('timeout');
    timeout.name = 'TimeoutError';
    const broken = {
      ok: true,
      status: 200,
      json: async () => {
        throw timeout;
      },
    } as unknown as Response;
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, async (input) =>
        input === '/api/ai/status'
          ? jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' })
          : broken,
      ),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT', status: 504 });
  });
});
