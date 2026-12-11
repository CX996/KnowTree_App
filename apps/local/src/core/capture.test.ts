import { describe, expect, it } from 'vitest';
import { normalizeCapture } from './capture';

describe('normalizeCapture', () => {
  it('文本去掉首尾空白，空标题取第一行', async () => {
    const value = await normalizeCapture({ content: '  第一行标题\n\n正文  ' });
    expect(value.content).toBe('第一行标题\n\n正文');
    expect(value.rawContent).toBe('  第一行标题\n\n正文  ');
    expect(value.title).toBe('第一行标题');
    expect(value.sourceType).toBe('text');
    expect(value.captureType).toBe('text');
    expect(value.fetchStatus).toBe('none');
  });

  it('裸链接识别为 link，标题取域名，并排队抓取', async () => {
    const value = await normalizeCapture({ content: 'https://example.com/post' });
    expect(value.sourceType).toBe('link');
    expect(value.captureType).toBe('link');
    expect(value.sourceUrl).toBe('https://example.com/post');
    expect(value.title).toBe('example.com');
    expect(value.fetchStatus).toBe('pending');
    expect(value.canonicalUrl).toBe('https://example.com/post');
  });

  it('显式 sourceUrl 优先，非法协议被忽略', async () => {
    const value = await normalizeCapture({
      content: '一段评论',
      sourceUrl: 'https://example.com/a',
      sourceType: 'link',
    });
    expect(value.content).toBe('一段评论');
    expect(value.sourceUrl).toBe('https://example.com/a');
    expect(value.title).toBe('example.com');

    const unsafe = await normalizeCapture({ content: '看这个', sourceUrl: 'javascript:alert(1)' });
    expect(unsafe.sourceUrl).toBeNull();
    expect(unsafe.sourceType).toBe('text');
  });

  it('空白内容被拒绝', async () => {
    await expect(normalizeCapture({ content: ' \n\t ' })).rejects.toThrow('内容不能为空');
  });

  it('文件名和 MIME 决定文档捕获类型', async () => {
    const pdf = await normalizeCapture({
      content: '   ',
      sourceType: 'file',
      fileName: '报告.pdf',
      mimeType: 'application/pdf',
    });
    expect(pdf.content).toBe('报告.pdf');
    expect(pdf.captureType).toBe('pdf');
  });

  it('HTML 文件导入时保留原始页面快照', async () => {
    const value = await normalizeCapture({
      content: '# 正文',
      sourceType: 'file',
      fileName: '页面.html',
      mimeType: 'text/html',
      previewHtml: '<!doctype html><html><body><p>原始页面</p></body></html>',
    });
    expect(value.captureType).toBe('docx');
    expect(value.previewHtml).toContain('原始页面');
  });

  it('声明 link 但没有有效 URL 时降级为 text', async () => {
    const value = await normalizeCapture({ content: '一段评论', sourceType: 'link' });
    expect(value.sourceType).toBe('text');
    expect(value.captureType).toBe('text');
    expect(value.fetchStatus).toBe('none');
    expect(value.sourceUrl).toBeNull();
  });

  it('有文件名或 MIME 时自动推断为 file', async () => {
    const value = await normalizeCapture({
      content: '   ',
      fileName: '报告.pdf',
      mimeType: 'application/pdf',
    });
    expect(value.sourceType).toBe('file');
    expect(value.captureType).toBe('pdf');
  });

  it('裸链接尾部标点被剥离', async () => {
    const value = await normalizeCapture({ content: 'https://example.com/post).' });
    expect(value.sourceUrl).toBe('https://example.com/post');
    expect(value.canonicalUrl).toBe('https://example.com/post');
    expect(value.sourceType).toBe('link');
  });

  it('括号配平的裸链接原样保留', async () => {
    const value = await normalizeCapture({ content: 'https://example.com/wiki/Foo_(bar)' });
    expect(value.sourceUrl).toBe('https://example.com/wiki/Foo_(bar)');
    expect(value.canonicalUrl).toBe('https://example.com/wiki/Foo_(bar)');
  });

  it('多余的尾部闭合括号只剥掉多余部分', async () => {
    const value = await normalizeCapture({ content: 'https://example.com/wiki/Foo_(bar))' });
    expect(value.sourceUrl).toBe('https://example.com/wiki/Foo_(bar)');
  });

  it('普通文本带 text/plain MIME 不推断为 file', async () => {
    const value = await normalizeCapture({ content: 'hello world', mimeType: 'text/plain' });
    expect(value.sourceType).toBe('text');
    expect(value.captureType).toBe('text');
  });

  it('仅凭 PDF MIME 推断为 file', async () => {
    const value = await normalizeCapture({ content: '摘要', mimeType: 'application/pdf' });
    expect(value.sourceType).toBe('file');
    expect(value.captureType).toBe('pdf');
  });

  it('长尾部闭合括号剥离保持线性复杂度', async () => {
    const base = 'https://example.com/a';
    const started = performance.now();
    const value = await normalizeCapture({ content: `${base}${')'.repeat(20000)}` });
    const elapsed = performance.now() - started;
    expect(value.sourceUrl).toBe(base);
    expect(elapsed).toBeLessThan(1000);
  });

  it('空内容链接回退到规范化 URL', async () => {
    const value = await normalizeCapture({
      content: '   ',
      sourceType: 'link',
      sourceUrl: 'https://example.com/a?utm_source=x#frag',
    });
    expect(value.sourceType).toBe('link');
    expect(value.content).toBe('https://example.com/a');
    expect(value.sourceUrl).toBe('https://example.com/a');
  });
});
