import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  UnsafeUrlError,
  assertPublicUrl,
  createSafeLookup,
  isPublicAddress,
  safeFetchPage,
  type LookupAll,
  type RawResponse,
} from './safe-fetch';

const publicLookup: LookupAll = async () => [{ address: '93.184.216.34', family: 4 }];

function response(partial: Partial<RawResponse>): RawResponse {
  return { status: 200, body: Buffer.from('<html><body>ok</body></html>'), ...partial };
}

describe('assertPublicUrl', () => {
  it('rejects non-http protocols, credentials and local addresses', () => {
    for (const value of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'https://user:pass@example.com/',
      'http://localhost/',
      'http://127.0.0.1/',
      'http://10.0.0.1/',
      'http://192.168.1.1/',
      'http://[::1]/',
      'http://metadata.google.internal/',
    ]) {
      expect(() => assertPublicUrl(value)).toThrow(UnsafeUrlError);
    }
  });

  it('accepts public http(s)', () => {
    expect(assertPublicUrl('https://example.com/a').hostname).toBe('example.com');
    expect(assertPublicUrl('http://93.184.216.34/a').hostname).toBe('93.184.216.34');
  });

  it('classifies private and public IPs', () => {
    expect(isPublicAddress('93.184.216.34')).toBe(true);
    expect(isPublicAddress('127.0.0.1')).toBe(false);
    expect(isPublicAddress('::1')).toBe(false);
    expect(isPublicAddress('2606:4700:4700::1111')).toBe(true);
  });

  it('classifies IPv4-mapped and NAT64 addresses', () => {
    expect(isPublicAddress('::ffff:8.8.8.8')).toBe(true);
    expect(isPublicAddress('64:ff9b::808:808')).toBe(true);
    expect(isPublicAddress('::ffff:127.0.0.1')).toBe(false);
    expect(isPublicAddress('64:ff9b::a00:1')).toBe(false);
    expect(isPublicAddress('::ffff:169.254.169.254')).toBe(false);
  });
});

describe('safeFetchPage', () => {
  it('revalidates redirects and refuses private targets', async () => {
    await expect(
      safeFetchPage('https://example.com/start', {
        lookup: publicLookup,
        requestOnce: async () => response({ status: 302, location: 'http://127.0.0.1/admin' }),
      }),
    ).rejects.toThrow(UnsafeUrlError);
  });

  it('rejects a hostname that resolves to any private address', async () => {
    const mixedLookup: LookupAll = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ];
    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: mixedLookup,
        requestOnce: async () => response({}),
      }),
    ).rejects.toThrow(UnsafeUrlError);
  });

  it('rejects a redirect whose hostname resolves to a private address', async () => {
    const lookup: LookupAll = async (hostname) =>
      hostname === 'evil.example.org'
        ? [{ address: '10.0.0.1', family: 4 }]
        : [{ address: '93.184.216.34', family: 4 }];
    await expect(
      safeFetchPage('https://example.com/start', {
        lookup,
        requestOnce: async () => response({ status: 302, location: 'https://evil.example.org/admin' }),
      }),
    ).rejects.toThrow(UnsafeUrlError);
  });

  it('revalidates dns answers at connection time and blocks rebinding', async () => {
    let calls = 0;
    const lookup: LookupAll = async () => {
      calls += 1;
      return calls === 1
        ? [{ address: '93.184.216.34', family: 4 }]
        : [{ address: '10.0.0.1', family: 4 }];
    };
    const connectionLookup = createSafeLookup(lookup);

    const first = await new Promise<unknown>((resolve, reject) => {
      connectionLookup('rebind.example.com', { all: true }, (error, addresses) => {
        if (error) reject(error);
        else resolve(addresses);
      });
    });
    expect(first).toEqual([{ address: '93.184.216.34', family: 4 }]);

    const second = await new Promise<Error | null>((resolve) => {
      connectionLookup('rebind.example.com', { all: true }, (error) => resolve(error));
    });
    expect(second).toBeInstanceOf(UnsafeUrlError);
    expect(calls).toBe(2);
  });

  it('follows a public redirect and returns finalUrl, content type and text', async () => {
    const calls: string[] = [];
    const result = await safeFetchPage('https://example.com/start', {
      lookup: publicLookup,
      requestOnce: async (url) => {
        calls.push(url.toString());
        if (calls.length === 1) {
          return response({ status: 301, location: 'https://example.org/final' });
        }
        return {
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: Buffer.from('<html><body>final</body></html>'),
        };
      },
    });
    expect(calls).toEqual(['https://example.com/start', 'https://example.org/final']);
    expect(result.finalUrl).toBe('https://example.org/final');
    expect(result.contentType).toBe('text/html; charset=utf-8');
    expect(result.text).toContain('final');
  });

  it('decompresses gzip bodies', async () => {
    const result = await safeFetchPage('https://example.com/a', {
      lookup: publicLookup,
      requestOnce: async () =>
        response({
          contentEncoding: 'gzip',
          body: gzipSync(Buffer.from('<html><body>压缩正文</body></html>')),
        }),
    });
    expect(result.text).toContain('压缩正文');
  });

  it('rejects non-2xx, too many redirects and oversized bodies', async () => {
    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: publicLookup,
        requestOnce: async () => response({ status: 404 }),
      }),
    ).rejects.toThrow('HTTP 404');

    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: publicLookup,
        requestOnce: async () => response({ status: 302, location: '/loop' }),
      }),
    ).rejects.toThrow('重定向次数过多');

    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: publicLookup,
        requestOnce: async () => response({ body: Buffer.alloc(2 * 1024 * 1024 + 1) }),
      }),
    ).rejects.toThrow('响应内容过大');
  });

  it('rejects oversized decompressed output', async () => {
    const compressed = gzipSync(Buffer.alloc(2 * 1024 * 1024 + 1024));
    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: publicLookup,
        requestOnce: async () => response({ contentEncoding: 'gzip', body: compressed }),
      }),
    ).rejects.toThrow('响应解压失败');
  });
});
