import { describe, expect, it } from 'vitest';
import { makeEntry } from '../test/factories';
import { canonicalizeUrl, contentHash, findDuplicateId } from './dedupe';

describe('canonicalizeUrl', () => {
  it('去掉锚点、跟踪参数并排序剩余参数', () => {
    expect(
      canonicalizeUrl('https://Example.com/a?utm_source=x&b=2&a=1#top'),
    ).toBe('https://example.com/a?a=1&b=2');
  });

  it('把同一篇文章的分享链接归一到同一个地址', () => {
    const left = canonicalizeUrl('https://example.com/post?fbclid=abc&id=7');
    const right = canonicalizeUrl('https://EXAMPLE.com/post?id=7');
    expect(left).toBe(right);
  });

  it('拒绝非 http/https 地址', () => {
    expect(canonicalizeUrl('javascript:alert(1)')).toBeNull();
    expect(canonicalizeUrl('not a url')).toBeNull();
  });

  it('剥掉 URL 中的用户名和密码', () => {
    expect(canonicalizeUrl('https://user:pass@example.com/a')).toBe(
      'https://example.com/a',
    );
  });

  it('保留 source/ref 等有内容语义的参数并排序', () => {
    expect(canonicalizeUrl('https://example.com/a?source=android&ref=home')).toBe(
      'https://example.com/a?ref=home&source=android',
    );
  });
});

describe('contentHash', () => {
  it('对相同正文给相同 SHA-256，不同正文给不同值', async () => {
    const first = await contentHash('第一行\r\n第二行');
    const second = await contentHash('第一行\n第二行');
    const other = await contentHash('另一篇');
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
    expect(first).not.toBe(other);
  });
});

describe('findDuplicateId', () => {
  it('优先按规范化 URL 找最早的非丢弃条目', () => {
    const older = makeEntry({
      id: 'older',
      status: 'archived',
      canonicalUrl: 'https://example.com/post?id=7',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const newer = makeEntry({
      id: 'newer',
      canonicalUrl: 'https://example.com/post?id=7',
      createdAt: '2026-02-01T00:00:00.000Z',
    });
    expect(
      findDuplicateId([newer, older], {
        canonicalUrl: 'https://example.com/post?id=7',
        contentHash: null,
      }),
    ).toBe('older');
  });

  it('没有 URL 时按正文哈希找重复', () => {
    const existing = makeEntry({ id: 'text-1', contentHash: 'hash-a' });
    expect(
      findDuplicateId([existing], { canonicalUrl: null, contentHash: 'hash-a' }),
    ).toBe('text-1');
  });

  it('URL 未匹配时回退到正文哈希', () => {
    const existing = makeEntry({
      id: 'hash-only',
      canonicalUrl: 'https://example.com/other',
      contentHash: 'hash-a',
    });
    expect(
      findDuplicateId([existing], {
        canonicalUrl: 'https://example.com/a',
        contentHash: 'hash-a',
      }),
    ).toBe('hash-only');
  });

  it('忽略已丢弃条目，且不把条目判成自己的重复', () => {
    const discarded = makeEntry({ id: 'gone', status: 'discarded', contentHash: 'hash-a' });
    expect(
      findDuplicateId([discarded], { canonicalUrl: null, contentHash: 'hash-a' }),
    ).toBeNull();
    expect(
      findDuplicateId([discarded], { canonicalUrl: null, contentHash: 'hash-a' }, 'gone'),
    ).toBeNull();
  });
});
