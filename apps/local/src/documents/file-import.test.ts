import { describe, expect, it } from 'vitest';
import { readDocumentFile } from './file-import';

function documentFile(name: string, content: string, type = ''): File {
  return new File([content], name, { type });
}

describe('readDocumentFile', () => {
  it('parses a Markdown file locally', async () => {
    const parsed = await readDocumentFile(
      documentFile('我的 笔记.md', '# 标题\n\n正文', 'text/markdown'),
    );

    expect(parsed.titleFromFile).toBe('我的 笔记');
    expect(parsed.markdown).toContain('# 标题');
    expect(parsed.sourceMime).toBe('text/markdown');
  });

  it('parses a plain text file when the browser reports no MIME type', async () => {
    const parsed = await readDocumentFile(documentFile('记录.txt', '第一行\n第二行'));

    expect(parsed.titleFromFile).toBe('记录');
    expect(parsed.markdown).toBe('第一行\n第二行');
    expect(parsed.sourceMime).toBe('text/plain');
  });

  it('keeps the original HTML snapshot while converting the body', async () => {
    const parsed = await readDocumentFile(
      documentFile('页面.html', '<html><body><h1>标题</h1><p>正文</p></body></html>', 'text/html'),
    );

    expect(parsed.markdown).toContain('# 标题');
    expect(parsed.previewHtml).toContain('<h1>标题</h1>');
    expect(parsed.sourceMime).toBe('text/html');
  });

  it('rejects unsupported formats with a friendly code', async () => {
    await expect(
      readDocumentFile(documentFile('截图.png', 'x', 'image/png')),
    ).rejects.toMatchObject({ code: 'FILE_TYPE_UNSUPPORTED' });
  });

  it('rejects files larger than 10 MB before reading them', async () => {
    const file = documentFile('大文件.txt', 'x', 'text/plain');
    Object.defineProperty(file, 'size', { value: 10 * 1024 * 1024 + 1 });

    await expect(readDocumentFile(file)).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
  });
});
