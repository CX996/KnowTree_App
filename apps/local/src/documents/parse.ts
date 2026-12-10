import TurndownService from 'turndown';

type MammothModule = typeof import('mammoth');

const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_DOCUMENT_FILE_BYTES = MAX_FILE_BYTES;
const MAX_CONTENT_CHARS = 500_000;
const MAX_PDF_PAGES = 200;
const PDF_TIMEOUT_MS = 20_000;
const MAX_HTML_PREVIEW_CHARS = 300_000;

export type DocumentCode =
  | 'FILE_TOO_LARGE'
  | 'FILE_TYPE_UNSUPPORTED'
  | 'FILE_CORRUPT'
  | 'DOCUMENT_EMPTY'
  | 'PDF_TEXT_LAYER_MISSING';

export interface DocumentSource {
  fileName: string;
  mime: string;
  bytes: Uint8Array;
}

export interface ParsedDocument {
  markdown: string;
  /** 原始 HTML，仅用于沙箱 iframe 的原网页预览。 */
  previewHtml?: string;
  sourceName: string;
  sourceMime: string;
  titleFromFile: string;
  charCount: number;
}

export interface PdfTextRun {
  str: string;
  hasEOL?: boolean;
}

const CJK_CHAR = /[⺀-鿿豈-﫿︰-﹏＀-￯　-〿]/;

function isCjk(value: string | undefined): boolean {
  return value !== undefined && value !== '' && CJK_CHAR.test(value);
}

/**
 * PDF 的文字片段按 PDF 自身给出的换行拼接。
 * 中文片段直接相连，英文单词之间补一个空格，避免出现「你 好 世 界」。
 */
export function joinPdfTextItems(items: readonly PdfTextRun[]): string {
  const pieces: string[] = [];
  let pendingBreak = false;

  for (const item of items) {
    if (!item.str) continue;

    if (pieces.length === 0) {
      pieces.push(item.str.trimStart());
    } else if (pendingBreak) {
      pieces[pieces.length - 1] = (pieces[pieces.length - 1] ?? '').trimEnd();
      pieces.push('\n', item.str.trimStart());
    } else {
      const previous = pieces[pieces.length - 1] ?? '';
      const left = previous.trimEnd();
      const right = item.str.trimStart();
      const explicitSpace = /\s$/.test(previous) || /^\s/.test(item.str);
      const latinBoundary = !isCjk(left.at(-1)) && !isCjk(right[0]);
      pieces[pieces.length - 1] = left;
      pieces.push(explicitSpace || latinBoundary ? ' ' : '', right);
    }

    pendingBreak = item.hasEOL === true;
  }

  return pieces.join('').trim();
}

export class DocumentImportError extends Error {
  readonly code: DocumentCode;

  constructor(code: DocumentCode, message: string) {
    super(message);
    this.name = 'DocumentImportError';
    this.code = code;
  }
}

type DocumentFormat = 'md' | 'txt' | 'html' | 'docx' | 'pdf';

const FORMAT_BY_EXTENSION: Record<string, DocumentFormat> = {
  '.md': 'md',
  '.txt': 'txt',
  '.html': 'html',
  '.htm': 'html',
  '.docx': 'docx',
  '.pdf': 'pdf',
};

const CANONICAL_MIME: Record<DocumentFormat, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  html: 'text/html',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

const ALLOWED_MIMES: Record<DocumentFormat, Set<string>> = {
  md: new Set(['text/markdown', 'text/plain', 'text/x-markdown', 'application/octet-stream']),
  txt: new Set(['text/plain', 'application/octet-stream']),
  html: new Set([
    'text/html',
    'application/xhtml+xml',
    'text/plain',
    'application/octet-stream',
  ]),
  docx: new Set([
    CANONICAL_MIME.docx,
    'application/octet-stream',
    'application/zip',
  ]),
  pdf: new Set(['application/pdf', 'application/octet-stream']),
};

function sanitizeSourceName(fileName: string): string {
  const normalized = fileName.replace(/\\/g, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1).trim();
  return base.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 200) || 'document';
}

function extensionOf(name: string): string {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '';
}

function titleFromFile(sourceName: string): string {
  return sourceName.replace(/\.[^.]+$/, '').trim().slice(0, 200) || '未命名文档';
}

/** 统一换行与空白，避免把整页空行带进回顾卡片。 */
export function normalizeDocumentMarkdown(value: string): string {
  return value
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function assertContent(markdown: string): string {
  const normalized = normalizeDocumentMarkdown(markdown);
  if (!normalized) {
    throw new DocumentImportError('DOCUMENT_EMPTY', '文档中没有可导入的文字');
  }
  if (normalized.length > MAX_CONTENT_CHARS) {
    throw new DocumentImportError('FILE_TOO_LARGE', '解析后的正文超过 500,000 字符');
  }
  return normalized;
}

function createTurndownService(): TurndownService {
  const service = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
  });
  service.remove([
    'head',
    'title',
    'script',
    'style',
    'noscript',
    'template',
    'iframe',
    'object',
    'embed',
    'canvas',
    'link',
    'meta',
    'picture',
    'video',
    'audio',
  ]);
  service.addRule('dropImages', {
    filter: 'img',
    replacement: () => '',
  });
  service.addRule('dropSvg', {
    filter: (node) => node.nodeName.toLowerCase() === 'svg',
    replacement: () => '',
  });
  return service;
}

function htmlToMarkdown(html: string): string {
  return createTurndownService().turndown(html);
}

function hasZipMagic(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function hasPdfMagic(bytes: Uint8Array): boolean {
  return new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-';
}

type MammothInput = Parameters<MammothModule['convertToHtml']>[0];

function mammothInput(bytes: Uint8Array): MammothInput {
  const NodeBuffer = (globalThis as { Buffer?: { from(data: Uint8Array): unknown } }).Buffer;
  if (NodeBuffer) {
    return { buffer: NodeBuffer.from(bytes) } as unknown as MammothInput;
  }
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return { arrayBuffer: copy } as MammothInput;
}

async function extractDocx(bytes: Uint8Array): Promise<string> {
  if (!hasZipMagic(bytes)) {
    throw new DocumentImportError('FILE_CORRUPT', 'DOCX 文件头无效');
  }
  try {
    const imported = (await import('mammoth')) as unknown as MammothModule & {
      default?: MammothModule;
    };
    const mammoth = imported.default ?? imported;
    const result = await mammoth.convertToHtml(mammothInput(bytes), {
      convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })),
    });
    return htmlToMarkdown(result.value);
  } catch (error) {
    if (error instanceof DocumentImportError) throw error;
    throw new DocumentImportError('FILE_CORRUPT', 'DOCX 无法解析，文件可能已损坏');
  }
}

type PdfjsModule = typeof import('pdfjs-dist');
type PdfLoadingTask = ReturnType<PdfjsModule['getDocument']>;

async function loadPdfjs(): Promise<PdfjsModule> {
  if (import.meta.env.MODE === 'test') {
    return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfjsModule;
  }
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

async function extractPdf(bytes: Uint8Array): Promise<string> {
  if (!hasPdfMagic(bytes)) {
    throw new DocumentImportError('FILE_CORRUPT', 'PDF 文件头无效');
  }

  const pdfjs = await loadPdfjs();
  let loadingTask: PdfLoadingTask | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    loadingTask = pdfjs.getDocument({
      data: bytes,
      useWorkerFetch: false,
      useSystemFonts: true,
      verbosity: 0,
    });

    const pdf = await Promise.race([
      loadingTask.promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('PDF_TIMEOUT')), PDF_TIMEOUT_MS);
      }),
    ]);

    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new DocumentImportError('FILE_TOO_LARGE', 'PDF 页数超过 200 页');
    }

    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = joinPdfTextItems(
        content.items.map((item) =>
          'str' in item ? { str: item.str, hasEOL: item.hasEOL } : { str: '' },
        ),
      );
      pages.push(pageText);
      page.cleanup();
    }

    const text = normalizeDocumentMarkdown(pages.join('\n\n'));
    if (text.replace(/\s+/g, '').length < 20) {
      throw new DocumentImportError(
        'PDF_TEXT_LAYER_MISSING',
        '这个 PDF 没有可提取的文字层，当前暂不支持扫描件 OCR',
      );
    }
    return text;
  } catch (error) {
    if (error instanceof DocumentImportError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (message === 'PDF_TIMEOUT') {
      throw new DocumentImportError('FILE_CORRUPT', 'PDF 解析超时，请换一个文件重试');
    }
    throw new DocumentImportError('FILE_CORRUPT', 'PDF 无法解析，文件可能已损坏');
  } finally {
    if (timer) clearTimeout(timer);
    if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch {
        // 清理失败不改变解析结果。
      }
    }
  }
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** 在浏览器或桌面 WebView 内解析文档，不经过任何服务器。 */
export async function parseDocument(input: DocumentSource): Promise<ParsedDocument> {
  if (input.bytes.byteLength > MAX_FILE_BYTES) {
    throw new DocumentImportError('FILE_TOO_LARGE', '文件超过 10 MB 限制');
  }

  const sourceName = sanitizeSourceName(input.fileName);
  const format = FORMAT_BY_EXTENSION[extensionOf(sourceName)];
  if (!format) {
    throw new DocumentImportError(
      'FILE_TYPE_UNSUPPORTED',
      '仅支持 Markdown、TXT、HTML、DOCX 和文本型 PDF',
    );
  }

  const mime = input.mime.trim().toLowerCase();
  if (mime && !ALLOWED_MIMES[format].has(mime)) {
    throw new DocumentImportError('FILE_TYPE_UNSUPPORTED', '文件类型与扩展名不匹配');
  }

  let markdown: string;
  let previewHtml: string | undefined;
  if (format === 'pdf') {
    markdown = await extractPdf(input.bytes);
  } else if (format === 'docx') {
    markdown = await extractDocx(input.bytes);
  } else {
    const text = decodeText(input.bytes);
    if (format === 'html') {
      previewHtml = text.replace(/^﻿/, '').slice(0, MAX_HTML_PREVIEW_CHARS);
      markdown = htmlToMarkdown(text);
    } else {
      markdown = text;
    }
  }

  const normalized = assertContent(markdown);
  return {
    markdown: normalized,
    previewHtml,
    sourceName,
    sourceMime: CANONICAL_MIME[format],
    titleFromFile: titleFromFile(sourceName),
    charCount: normalized.length,
  };
}
