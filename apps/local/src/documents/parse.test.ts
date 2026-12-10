import { describe, expect, it } from 'vitest';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { DocumentImportError, joinPdfTextItems, parseDocument } from './parse';

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  return expect(promise).rejects.toMatchObject({ name: 'DocumentImportError', code });
}

async function makeDocx(text: string): Promise<Uint8Array> {
  const doc = new Document({
    sections: [{ children: [new Paragraph({ children: [new TextRun(text)] })] }],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}

async function makePdf(text?: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage();
  if (text) {
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText(text, { x: 40, y: 700, font, size: 12 });
  }
  return pdf.save();
}

describe('joinPdfTextItems', () => {
  it('joins latin runs with a single space', () => {
    expect(joinPdfTextItems([{ str: 'Hello' }, { str: 'world' }])).toBe('Hello world');
  });

  it('joins chinese runs without inserting spaces', () => {
    expect(joinPdfTextItems([{ str: '你' }, { str: '好' }, { str: '。' }])).toBe('你好。');
  });

  it('keeps explicit pdf line endings', () => {
    expect(
      joinPdfTextItems([
        { str: '第一行', hasEOL: true },
        { str: '第二行' },
      ]),
    ).toBe('第一行\n第二行');
  });

  it('does not duplicate existing whitespace', () => {
    expect(joinPdfTextItems([{ str: 'Hello ' }, { str: ' world' }])).toBe('Hello world');
    expect(joinPdfTextItems([{ str: '知识 ' }, { str: '树' }])).toBe('知识 树');
  });

  it('skips empty items', () => {
    expect(joinPdfTextItems([{ str: '' }, { str: '正文' }])).toBe('正文');
  });
});

describe('parseDocument', () => {
  it('parses markdown and normalizes whitespace', async () => {
    const result = await parseDocument({
      fileName: 'notes.md',
      mime: 'text/markdown',
      bytes: new TextEncoder().encode('﻿# 标题\r\n\r\n\r\n正文  \r\n'),
    });

    expect(result.markdown).toBe('# 标题\n\n正文');
    expect(result.sourceName).toBe('notes.md');
    expect(result.sourceMime).toBe('text/markdown');
    expect(result.titleFromFile).toBe('notes');
    expect(result.charCount).toBe(result.markdown.length);
    expect(result.previewHtml).toBeUndefined();
  });

  it('uses only the base filename for display and title', async () => {
    const result = await parseDocument({
      fileName: '..\\private\\我的 笔记.md',
      mime: 'text/plain',
      bytes: new TextEncoder().encode('正文'),
    });

    expect(result.sourceName).toBe('我的 笔记.md');
    expect(result.titleFromFile).toBe('我的 笔记');
  });

  it('converts html to markdown and drops scripts, styles and images', async () => {
    const result = await parseDocument({
      fileName: 'page.html',
      mime: 'text/html',
      bytes: new TextEncoder().encode(
        '<h1>标题</h1><script>alert(1)</script><style>body{color:red}</style>' +
          '<p>正文<img src="data:image/png;base64,AAAA" alt="图"></p>' +
          '<ul><li>第一点</li><li>第二点</li></ul>',
      ),
    });

    expect(result.markdown).toContain('# 标题');
    expect(result.previewHtml).toContain('<h1>标题</h1>');
    expect(result.markdown).toContain('-   第一点');
    expect(result.markdown).toContain('-   第二点');
    expect(result.markdown).not.toContain('alert');
    expect(result.markdown).not.toContain('color:red');
    expect(result.markdown).not.toContain('base64');
  });

  it('extracts text from docx', async () => {
    const result = await parseDocument({
      fileName: 'report.docx',
      mime: DOCX_MIME,
      bytes: await makeDocx('DOCX 正文'),
    });

    expect(result.markdown).toContain('DOCX 正文');
    expect(result.sourceMime).toBe(DOCX_MIME);
    expect(result.titleFromFile).toBe('report');
  });

  it('extracts text from a text-layer pdf', async () => {
    const result = await parseDocument({
      fileName: 'report.pdf',
      mime: 'application/pdf',
      bytes: await makePdf('PDF body text for KnowTree import'),
    });

    expect(result.markdown).toContain('PDF body text for KnowTree import');
    expect(result.sourceMime).toBe('application/pdf');
  }, 20_000);

  it('reports a scanned pdf without a text layer', async () => {
    await expectCode(
      parseDocument({
        fileName: 'scan.pdf',
        mime: 'application/pdf',
        bytes: await makePdf(),
      }),
      'PDF_TEXT_LAYER_MISSING',
    );
  }, 20_000);

  it('rejects a pdf with invalid magic bytes', async () => {
    await expectCode(
      parseDocument({
        fileName: 'fake.pdf',
        mime: 'application/pdf',
        bytes: new TextEncoder().encode('not a pdf'),
      }),
      'FILE_CORRUPT',
    );
  });

  it('rejects a corrupt docx', async () => {
    await expectCode(
      parseDocument({
        fileName: 'broken.docx',
        mime: DOCX_MIME,
        bytes: new TextEncoder().encode('PK not really a zip'),
      }),
      'FILE_CORRUPT',
    );
  });

  it('rejects unsupported file types and mismatched mime types', async () => {
    await expectCode(
      parseDocument({
        fileName: 'image.png',
        mime: 'image/png',
        bytes: new TextEncoder().encode('png'),
      }),
      'FILE_TYPE_UNSUPPORTED',
    );

    await expectCode(
      parseDocument({
        fileName: 'notes.md',
        mime: 'image/png',
        bytes: new TextEncoder().encode('正文'),
      }),
      'FILE_TYPE_UNSUPPORTED',
    );
  });

  it('rejects oversized files and oversized extracted content', async () => {
    await expectCode(
      parseDocument({
        fileName: 'large.txt',
        mime: 'text/plain',
        bytes: new Uint8Array(10 * 1024 * 1024 + 1),
      }),
      'FILE_TOO_LARGE',
    );

    await expectCode(
      parseDocument({
        fileName: 'long.md',
        mime: 'text/markdown',
        bytes: new TextEncoder().encode('字'.repeat(500_001)),
      }),
      'FILE_TOO_LARGE',
    );
  });

  it('rejects documents without importable text', async () => {
    await expectCode(
      parseDocument({
        fileName: 'blank.md',
        mime: 'text/markdown',
        bytes: new TextEncoder().encode(' \r\n\t\n'),
      }),
      'DOCUMENT_EMPTY',
    );
  });

  it('is exported as a typed error', () => {
    const error = new DocumentImportError('DOCUMENT_EMPTY', '空文档');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DocumentImportError');
    expect(error.code).toBe('DOCUMENT_EMPTY');
  });
});
