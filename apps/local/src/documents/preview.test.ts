import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  markdownToPlainText,
  renderDocumentPreview,
  renderHtmlPreviewFrame,
  summarizeText,
} from './preview';
import { sanitizeHtmlPreview } from './sanitize';

function parseHtml(html: string): Document {
  return new JSDOM(html).window.document as unknown as Document;
}

describe('summarizeText', () => {
  it('collapses whitespace and truncates by visible characters', () => {
    expect(summarizeText('  第一段\n\n第二段  内容 ')).toBe('第一段 第二段 内容');
    expect(summarizeText('一'.repeat(30), 10)).toBe(`${'一'.repeat(10)}…`);
    expect(summarizeText('   ')).toBe('');
  });
});

describe('renderHtmlPreviewFrame', () => {
  it('embeds sanitized html in a sandboxed iframe', () => {
    const markup = renderHtmlPreviewFrame(
      '<html><body><h1>标题</h1><script>alert(1)</script><img src="https://example.com/a.png"></body></html>',
      { title: '产品周报', parse: parseHtml },
    );

    const doc = parseHtml(markup);
    const frame = doc.querySelector('iframe');
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute('sandbox')).toBe('');
    expect(frame?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame?.getAttribute('title')).toBe('产品周报');

    const srcdoc = frame?.getAttribute('srcdoc') ?? '';
    expect(srcdoc).toContain('<h1>标题</h1>');
    expect(srcdoc).not.toContain('<script');
    expect(srcdoc).not.toContain('example.com/a.png');
  });

  it('renders an optional note and rejects empty input', () => {
    expect(renderHtmlPreviewFrame('   ')).toBe('');
    expect(
      renderHtmlPreviewFrame('<p>正文</p>', { note: '本地快照', parse: parseHtml }),
    ).toContain('本地快照');
  });
});

describe('renderDocumentPreview', () => {
  it('renders headings and joins Chinese soft-wrapped lines', () => {
    const html = renderDocumentPreview('# 标题\n\n第一段\n第二段');

    expect(html).toContain('<h3>标题</h3>');
    expect(html).toContain('<p>第一段第二段</p>');
  });

  it('renders bold, italic and inline code instead of raw markers', () => {
    const html = renderDocumentPreview('这是 **加粗**、*斜体* 和 `代码`。');

    expect(html).toContain('<strong>加粗</strong>');
    expect(html).toContain('<em>斜体</em>');
    expect(html).toContain('<code>代码</code>');
    expect(html).not.toContain('**');
    expect(html).not.toContain('`');
  });

  it('renders safe links and refuses script urls', () => {
    const html = renderDocumentPreview(
      '[官网](https://example.com/a?x=1&y=2) 和 [点我](javascript:alert(1))',
    );

    expect(html).toContain(
      '<a href="https://example.com/a?x=1&amp;y=2" target="_blank" rel="noreferrer noopener">官网</a>',
    );
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('javascript:alert(1)');
  });

  it('escapes raw html from markdown sources', () => {
    const html = renderDocumentPreview('<script>alert(1)</script>\n\n<img src=x onerror=alert(2)>');

    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(2)&gt;');
  });

  it('renders unordered and ordered lists', () => {
    const unordered = renderDocumentPreview('-   第一点\n-   第二点');
    expect(unordered).toContain('<ul><li>第一点</li><li>第二点</li></ul>');

    const ordered = renderDocumentPreview('1. 第一步\n2. 第二步');
    expect(ordered).toContain('<ol><li>第一步</li><li>第二步</li></ol>');
  });

  it('renders blockquotes and fenced code safely', () => {
    const quote = renderDocumentPreview('> 引用的内容');
    expect(quote).toContain('<blockquote>引用的内容</blockquote>');

    const code = renderDocumentPreview('```js\nconst x = "<b>";\n```');
    expect(code).toContain('<pre class="document-preview__code"><code>');
    expect(code).toContain('&lt;b&gt;');
  });

  it('keeps plain text line breaks and does not parse formatting', () => {
    const html = renderDocumentPreview('第一行\n第二行\n\n**不是加粗**', { plain: true });

    expect(html).toBe('<p>第一行<br>第二行</p><p>**不是加粗**</p>');
  });

  it('marks truncated previews', () => {
    const html = renderDocumentPreview(`# 标题\n\n${'字'.repeat(80)}`, { limit: 24 });

    expect(html).toContain('document-preview__note');
    expect(html).toContain('仅显示前');
  });

  it('returns an empty string for empty input', () => {
    expect(renderDocumentPreview('   ')).toBe('');
    expect(renderDocumentPreview('', { plain: true })).toBe('');
  });
});

describe('sanitizeHtmlPreview', () => {
  it('keeps document structure and styles inside a locked-down frame', () => {
    const html = sanitizeHtmlPreview(
      '<html><head><style>h1{color:red}</style></head><body><h1>标题</h1><p>正文</p></body></html>',
      parseHtml,
    );

    expect(html).toContain('<h1>标题</h1>');
    expect(html).toContain('<p>正文</p>');
    expect(html).toContain('h1{color:red}');
    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('pointer-events: none');
  });

  it('removes scripts, event handlers and external resources', () => {
    const html = sanitizeHtmlPreview(
      '<p onclick="alert(1)">正文</p><script>alert(2)</script>' +
        '<img src="https://evil.test/x.png" onerror="alert(3)">' +
        '<img src="data:image/png;base64,AAAA">',
      parseHtml,
    );

    expect(html).toContain('正文');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('alert');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('evil.test');
    expect(html).toContain('data:image/png;base64,AAAA');
  });

  it('drops refresh and base tags that could navigate the frame', () => {
    const html = sanitizeHtmlPreview(
      '<head><meta http-equiv="refresh" content="0;url=https://evil.test">' +
        '<base href="https://evil.test/"><meta charset="utf-8"></head><body>正文</body>',
      parseHtml,
    );

    expect(html).not.toContain('refresh');
    expect(html).not.toContain('evil.test');
    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain('<body>正文</body>');
  });

  it('keeps link text but removes external link targets', () => {
    const html = sanitizeHtmlPreview(
      '<a href="https://evil.test" target="_blank">点我</a><a href="#part">跳转</a>',
      parseHtml,
    );

    expect(html).toContain('点我');
    expect(html).not.toContain('evil.test');
    expect(html).not.toContain('target=');
    expect(html).toContain('href="#part"');
  });

  it('tolerates broken markup', () => {
    const html = sanitizeHtmlPreview('<div><p>没有闭合', parseHtml);

    expect(html).toContain('没有闭合');
  });
});

describe('markdownToPlainText', () => {
  it('strips document syntax for list previews', () => {
    const text = markdownToPlainText(
      '# 标题\n\n- **要点一**\n- 要点二\n\n> 引用\n\n[链接](https://example.com)',
    );

    expect(text).toBe('标题\n\n要点一\n要点二\n\n引用\n\n链接');
  });

  it('leaves ordinary notes untouched', () => {
    expect(markdownToPlainText('今天想到一件事，明天继续。')).toBe(
      '今天想到一件事，明天继续。',
    );
  });
});
