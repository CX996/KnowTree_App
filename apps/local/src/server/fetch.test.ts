import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { sanitizeHtmlPreview } from '../documents/sanitize';
import { extractLink } from './fetch';
import type { LookupAll, RawResponse } from './safe-fetch';

const publicLookup: LookupAll = async () => [{ address: '93.184.216.34', family: 4 }];

function htmlResponse(html: string): RawResponse {
  return {
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: Buffer.from(html),
  };
}

const ARTICLE = `<!doctype html>
<html>
  <head>
    <title>测试文章</title>
    <link rel="canonical" href="https://example.com/canonical">
  </head>
  <body>
    <nav>导航</nav>
    <article>
      <h1>测试文章</h1>
      <p>这是第一段正文，讲的是如何把手机上的碎片阅读收进一个本地收件箱，并在之后统一整理。</p>
      <p>这是第二段正文，强调 AI 只给建议，最终存档还是由用户自己决定。</p>
      <p>这是第三段正文，补充离线保存、搜索和回顾之间的关系，让整篇文章达到可提取长度。</p>
      <p>这是第四段正文，说明链接抓取失败时仍然保留原始地址，不阻塞捕获流程。</p>
      <script>window.evil = true;</script>
    </article>
  </body>
</html>`;

describe('extractLink', () => {
  it('extracts readable text, canonical URL and a sanitized snapshot', async () => {
    const result = await extractLink('https://example.com/post', {
      lookup: publicLookup,
      requestOnce: async () => htmlResponse(ARTICLE),
    });

    expect(result.title).toBe('测试文章');
    expect(result.textContent).toContain('碎片阅读');
    expect(result.canonicalUrl).toBe('https://example.com/canonical');
    expect(result.snapshotHtml).toContain('碎片阅读');
    expect(result.snapshotHtml).not.toContain('<script');
    expect(result.snapshotHtml).not.toContain('window.evil');
  });

  it('handles plain text without parsing HTML', async () => {
    const result = await extractLink('https://example.com/plain', {
      lookup: publicLookup,
      requestOnce: async () => ({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        body: Buffer.from('纯文本正文\n第二行'),
      }),
    });
    expect(result.title).toBe('example.com');
    expect(result.textContent).toBe('纯文本正文\n第二行');
    expect(result.snapshotHtml).toContain('纯文本正文');
  });

  it('rejects non-web content types', async () => {
    await expect(
      extractLink('https://example.com/file.pdf', {
        lookup: publicLookup,
        requestOnce: async () => ({
          status: 200,
          contentType: 'application/pdf',
          body: Buffer.from('%PDF'),
        }),
      }),
    ).rejects.toThrow('不是网页内容');
  });
});

describe('sanitizeHtmlPreview', () => {
  it('strips scripts, event handlers and external resources', () => {
    const html = sanitizeHtmlPreview(
      `<!doctype html><html><body>
        <p onclick="window.evil = 2">保留的文字</p>
        <img src="https://evil.example/x.png" onerror="window.evil = 3">
        <a href="https://evil.example">外链</a>
        <script>window.evil = 1</script>
      </body></html>`,
      (source) => new JSDOM(source).window.document as unknown as Document,
    );

    expect(html).toContain('保留的文字');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain('<script');
  });
});
