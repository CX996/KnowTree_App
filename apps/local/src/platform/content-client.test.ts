import { describe, expect, it } from 'vitest';
import { fetchLinkContent, isLocalApiAvailableAt } from './content-client';

describe('isLocalApiAvailableAt', () => {
  it('keeps the proxy available in the browser and tauri dev', () => {
    expect(isLocalApiAvailableAt(false, { protocol: 'http:', hostname: 'localhost' })).toBe(true);
    expect(isLocalApiAvailableAt(true, { protocol: 'http:', hostname: 'localhost' })).toBe(true);
  });

  it('disables the proxy in the packaged Tauri shell', () => {
    expect(isLocalApiAvailableAt(true, { protocol: 'http:', hostname: 'tauri.localhost' })).toBe(false);
    expect(isLocalApiAvailableAt(true, { protocol: 'https:', hostname: 'tauri.localhost' })).toBe(false);
    expect(isLocalApiAvailableAt(true, { protocol: 'tauri:', hostname: 'localhost' })).toBe(false);
  });
});

describe('fetchLinkContent', () => {
  it('returns the extracted article', async () => {
    const result = await fetchLinkContent('https://example.com/post', async (input, init) => {
      expect(input).toBe('/api/fetch');
      expect(JSON.parse(String(init?.body))).toEqual({ url: 'https://example.com/post' });
      return new Response(
        JSON.stringify({
          title: '标题',
          textContent: '正文',
          snapshotHtml: '<!doctype html><html><body>快照</body></html>',
          canonicalUrl: 'https://example.com/post',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    expect(result.textContent).toBe('正文');
    expect(result.snapshotHtml).toContain('快照');
  });

  it('throws ContentFetchError with the proxy message', async () => {
    await expect(
      fetchLinkContent('https://example.com/post', async () =>
        new Response(
          JSON.stringify({ error: { code: 'FETCH_UNSAFE_URL', message: '地址指向本机或内网' } }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        ),
      ),
    ).rejects.toMatchObject({ code: 'FETCH_UNSAFE_URL', message: '地址指向本机或内网' });
  });

  it('maps a timeout while reading the fetched body to FETCH_TIMEOUT', async () => {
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
      fetchLinkContent('https://example.com/post', async () => broken),
    ).rejects.toMatchObject({ code: 'FETCH_TIMEOUT' });
  });
});
