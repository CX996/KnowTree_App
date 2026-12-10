import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createApiMiddleware, handleApiRequest } from './plugin';

describe('handleApiRequest', () => {
  it('reports AI status without exposing the key', async () => {
    const response = await handleApiRequest('GET', '/api/ai/status', null, { env: {} });
    expect(response.status).toBe(200);
    expect(response.json).toEqual({ configured: false, model: 'deepseek-flash', mode: 'mock' });
    expect(JSON.stringify(response.json)).not.toContain('DEEPSEEK');
  });

  it('keeps a configured key server-side and never exposes it', async () => {
    const response = await handleApiRequest('GET', '/api/ai/status', null, {
      env: { DEEPSEEK_API_KEY: 'super-secret' },
    });
    expect(response.status).toBe(200);
    expect(response.json).toEqual({ configured: true, model: 'deepseek-flash', mode: 'real' });
    const serialized = JSON.stringify(response.json);
    expect(serialized).not.toContain('super-secret');
    expect(serialized).not.toContain('DEEPSEEK');
  });

  it('returns AI_NOT_CONFIGURED for enrich without a key', async () => {
    const response = await handleApiRequest(
      'POST',
      '/api/ai/enrich',
      { title: '标题', text: '正文' },
      { env: {} },
    );
    expect(response.status).toBe(503);
    expect(response.json).toMatchObject({ error: { code: 'AI_NOT_CONFIGURED' } });
  });

  it('rejects private link fetch targets', async () => {
    const response = await handleApiRequest(
      'POST',
      '/api/fetch',
      { url: 'http://127.0.0.1/admin' },
      { env: {} },
    );
    expect(response.status).toBe(400);
    expect(response.json).toMatchObject({ error: { code: 'FETCH_UNSAFE_URL' } });
  });

  it('returns 405 for a known path with the wrong method', async () => {
    const response = await handleApiRequest('GET', '/api/ai/enrich', null, { env: {} });
    expect(response.status).toBe(405);
    expect(response.json).toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
  });

  it('returns 404 for unknown API paths', async () => {
    const response = await handleApiRequest('GET', '/api/nope', null, { env: {} });
    expect(response.status).toBe(404);
    expect(response.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});

class FakeResponse {
  statusCode = 0;
  headersSent = false;
  writableEnded = false;
  destroyed = false;
  body = '';
  headers: Record<string, string> = {};

  setHeader(name: string, value: string): void {
    this.headers[name.toLowerCase()] = value;
  }

  end(chunk?: string): void {
    this.body = chunk ?? '';
    this.writableEnded = true;
  }

  destroy(): void {
    this.destroyed = true;
  }
}

function fakeRequest(url: string, method = 'GET'): IncomingMessage {
  return { url, method } as unknown as IncomingMessage;
}

describe('createApiMiddleware', () => {
  it('answers malformed request targets with 400 instead of crashing', async () => {
    for (const target of ['//', 'http://[']) {
      const res = new FakeResponse();
      await createApiMiddleware({ env: {} })(
        fakeRequest(target),
        res as unknown as ServerResponse,
        () => {},
      );
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body)).toMatchObject({ error: { code: 'BAD_REQUEST' } });
      expect(res.destroyed).toBe(false);
    }
  });
});
