import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import type { FetchedContent } from '../core/service';
import { sanitizeHtmlPreview } from '../documents/sanitize';
import { safeFetchPage, type SafeFetchDeps } from './safe-fetch';

const MAX_TEXT = 500_000;
const MAX_SNAPSHOT = 300_000;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    if (char === '&') return '&amp;';
    if (char === '<') return '&lt;';
    if (char === '>') return '&gt;';
    if (char === '"') return '&quot;';
    return '&#39;';
  });
}

function safeCanonical(value: string | null, base: string): string {
  if (!value) return base;
  try {
    const url = new URL(value, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : base;
  } catch {
    return base;
  }
}

function plainSnapshot(text: string): string {
  return sanitizeHtmlPreview(
    `<!doctype html><html><body><pre>${escapeHtml(text)}</pre></body></html>`,
    (html) => new JSDOM(html).window.document as unknown as Document,
  ).slice(0, MAX_SNAPSHOT);
}

function htmlSnapshot(fragment: string): string | null {
  if (!fragment.trim()) return null;
  return sanitizeHtmlPreview(
    `<!doctype html><html><body>${fragment}</body></html>`,
    (html) => new JSDOM(html).window.document as unknown as Document,
  ).slice(0, MAX_SNAPSHOT);
}

/**
 * 只抓取公网网页；正文提取失败时回退到整页文本，快照仍然净化。
 * 任何失败都抛给上层，由上层保留 URL 并写入 fetchError。
 */
export async function extractLink(
  url: string,
  deps: SafeFetchDeps = {},
): Promise<FetchedContent> {
  const page = await safeFetchPage(url, deps);
  const contentType = (page.contentType ?? '').toLowerCase();
  const isHtml =
    !contentType
    || contentType.includes('text/html')
    || contentType.includes('application/xhtml+xml');
  const isText = contentType.includes('text/plain');

  if (!isHtml && !isText) throw new Error('不是网页内容');

  if (isText) {
    const text = page.text.trim().slice(0, MAX_TEXT);
    return {
      title: new URL(page.finalUrl).hostname,
      textContent: text,
      snapshotHtml: plainSnapshot(text),
      canonicalUrl: page.finalUrl,
    };
  }

  const dom = new JSDOM(page.text, { url: page.finalUrl });
  const document = dom.window.document;
  let article: ReturnType<Readability['parse']> = null;
  try {
    article = new Readability(document, { charThreshold: 60 }).parse();
  } catch {
    article = null;
  }

  const canonicalHref = document.querySelector('link[rel="canonical"]')?.getAttribute('href');
  const canonicalUrl = safeCanonical(canonicalHref ?? null, page.finalUrl);
  const fallbackTitle = new URL(page.finalUrl).hostname;
  const title = (article?.title || document.title || fallbackTitle).trim().slice(0, 200);
  const textContent = (article?.textContent || document.body?.textContent || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);
  const snapshotSource = article?.content || document.body?.innerHTML || '';

  return {
    title,
    textContent,
    snapshotHtml: htmlSnapshot(snapshotSource),
    canonicalUrl,
  };
}
