import type { CaptureInput, CaptureType, EntrySourceType } from './types';
import { canonicalizeUrl, contentHash } from './dedupe';

export interface CaptureValues {
  title: string;
  content: string;
  sourceUrl: string | null;
  sourceType: EntrySourceType;
  captureType: CaptureType;
  sourceApp: string | null;
  fileName: string | null;
  mimeType: string | null;
  previewHtml: string | null;
  rawContent: string;
  contentHash: string;
  canonicalUrl: string | null;
  fetchStatus: 'none' | 'pending';
}

const BARE_URL = /^https?:\/\/\S+$/i;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|heic|bmp)$/i;
// 与文档解析器保持同一量级，避免外部调用写入过大的快照。
const MAX_PREVIEW_HTML_CHARS = 300_000;
const SENTENCE_PUNCTUATION = new Set([
  '.', ',', ';', ':', '!', '?', '\'', '"',
  '。', '，', '；', '：', '！', '？',
]);

export function hostnameOf(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isBareUrl(value: string): boolean {
  return BARE_URL.test(value.trim());
}

function stripTrailingPunctuation(value: string): string {
  let openers = 0;
  let closers = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charAt(i);
    if (ch === '(' || ch === '[' || ch === '{') {
      openers++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      closers++;
    }
  }

  let end = value.length;
  while (end > 0) {
    const ch = value.charAt(end - 1);
    if (SENTENCE_PUNCTUATION.has(ch)) {
      end--;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      if (closers > openers) {
        closers--;
        end--;
        continue;
      }
    }
    break;
  }
  return value.slice(0, end);
}

function documentType(fileName: string | null, mimeType: string | null): CaptureType {
  if (mimeType === 'application/pdf' || fileName?.toLowerCase().endsWith('.pdf')) return 'pdf';
  if (mimeType?.startsWith('image/') || (fileName ? IMAGE_EXTENSIONS.test(fileName) : false)) {
    return 'image';
  }
  return 'docx';
}

function firstLine(value: string): string {
  const line = value.split(/\r?\n/, 1)[0]?.trim() ?? '';
  return line.slice(0, 160) || '未命名';
}

export async function normalizeCapture(input: CaptureInput): Promise<CaptureValues> {
  const rawContent = typeof input.content === 'string' ? input.content : '';
  const content = rawContent.trim();
  const fileName = input.fileName?.trim() || null;
  const mimeType = input.mimeType?.trim() || null;
  const previewHtml =
    typeof input.previewHtml === 'string' && input.previewHtml.trim()
      ? input.previewHtml.slice(0, MAX_PREVIEW_HTML_CHARS)
      : null;
  const requestedSource = input.sourceType ?? 'text';
  const explicitUrl = typeof input.sourceUrl === 'string' ? input.sourceUrl.trim() : '';
  const canonicalExplicit = explicitUrl ? canonicalizeUrl(explicitUrl) : null;
  const bareUrl = content && isBareUrl(content) ? canonicalizeUrl(stripTrailingPunctuation(content)) : null;
  const sourceUrl = canonicalExplicit ?? bareUrl;

  if (!content && !sourceUrl && !fileName) throw new Error('内容不能为空');

  let sourceType: EntrySourceType = requestedSource;
  if (sourceUrl && requestedSource !== 'file') {
    sourceType = 'link';
  } else if (!sourceUrl && requestedSource === 'link') {
    sourceType = 'text';
  } else if (
    !sourceUrl &&
    requestedSource !== 'link' &&
    (fileName || mimeType === 'application/pdf' || mimeType?.startsWith('image/'))
  ) {
    sourceType = 'file';
  }
  const captureType =
    sourceType === 'link'
      ? 'link'
      : sourceType === 'file'
        ? documentType(fileName, mimeType)
        : 'text';

  const fallbackContent = fileName ?? '';
  let finalContent = content;
  if (!finalContent) {
    finalContent = sourceType === 'link' ? (sourceUrl ?? '') : fallbackContent;
  }
  const title =
    input.title?.trim().slice(0, 160) ||
    (sourceType === 'link' ? hostnameOf(sourceUrl) : null) ||
    firstLine(finalContent) ||
    '未命名';

  return {
    title,
    content: finalContent,
    sourceUrl,
    sourceType,
    captureType,
    sourceApp: input.sourceApp?.trim() || null,
    fileName,
    mimeType,
    previewHtml,
    rawContent,
    contentHash: await contentHash(finalContent),
    canonicalUrl: sourceUrl,
    fetchStatus: sourceType === 'link' ? 'pending' : 'none',
  };
}
