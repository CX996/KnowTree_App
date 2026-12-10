import { sanitizeHtmlPreview, type HtmlDocumentParser } from './sanitize';

const DEFAULT_PREVIEW_LIMIT = 1200;
const SAFE_LINK = /^(https?:\/\/|mailto:)/i;
const CJK_CHAR = /[⺀-鿿豈-﫿︰-﹏＀-￯　-〿]/;
const HEADING = /^(#{1,6})[ \t]+(.*?)[ \t]*#*$/;
const UNORDERED_ITEM = /^\s*[-*+][ \t]+(.*)$/;
const ORDERED_ITEM = /^\s*\d+[.)][ \t]+(.*)$/;
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;
const HORIZONTAL_RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s*>\s?(.*)$/;

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export interface DocumentPreviewOptions {
  /** 纯文本（TXT / PDF）按原始换行显示，不再解析 Markdown 语法。 */
  plain?: boolean;
  limit?: number;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char);
}

function isCjk(value: string | undefined): boolean {
  return value !== undefined && value !== '' && CJK_CHAR.test(value);
}

/** 中文换行直接相连，英文单词之间保留一个空格。 */
function joinSoftLines(lines: string[]): string {
  let result = '';
  for (const line of lines) {
    if (!result) {
      result = line.trim();
      continue;
    }
    const left = result.trimEnd();
    const right = line.trimStart();
    if (!right) continue;
    const boundaryHadSpace = /\s/.test(result.slice(-1)) || /^\s/.test(line);
    const leftChar = left.at(-1);
    const rightChar = right[0];
    const separator = boundaryHadSpace || (!isCjk(leftChar) && !isCjk(rightChar)) ? ' ' : '';
    result = `${left}${separator}${right}`;
  }
  return result;
}

function renderInline(text: string): string {
  let html = '';
  let index = 0;

  while (index < text.length) {
    const char = text[index] ?? '';

    if (char === '`') {
      const end = text.indexOf('`', index + 1);
      if (end > index + 1) {
        html += `<code>${escapeHtml(text.slice(index + 1, end))}</code>`;
        index = end + 1;
        continue;
      }
    }

    if (char === '*' && text[index + 1] === '*') {
      const end = text.indexOf('**', index + 2);
      if (end > index + 2) {
        html += `<strong>${renderInline(text.slice(index + 2, end))}</strong>`;
        index = end + 2;
        continue;
      }
    }

    if (char === '*') {
      const end = text.indexOf('*', index + 1);
      const content = end > index + 1 ? text.slice(index + 1, end) : '';
      if (content && !content.includes('\n') && !content.startsWith(' ')) {
        html += `<em>${renderInline(content)}</em>`;
        index = end + 1;
        continue;
      }
    }

    if (char === '[') {
      const close = text.indexOf(']', index + 1);
      if (close > index && text[close + 1] === '(') {
        const end = text.indexOf(')', close + 2);
        if (end > close + 2) {
          const label = text.slice(index + 1, close);
          const target = text.slice(close + 2, end).trim();
          if (SAFE_LINK.test(target)) {
            html += `<a href="${escapeHtml(target)}" target="_blank" rel="noreferrer noopener">${renderInline(label)}</a>`;
            index = end + 1;
            continue;
          }
        }
      }
    }

    html += escapeHtml(char);
    index += 1;
  }

  return html;
}

function startsBlock(line: string): boolean {
  return (
    HEADING.test(line) ||
    FENCE.test(line) ||
    HORIZONTAL_RULE.test(line) ||
    QUOTE.test(line) ||
    UNORDERED_ITEM.test(line) ||
    ORDERED_ITEM.test(line)
  );
}

function renderMarkdown(text: string): string {
  const lines = text.split('\n');
  const parts: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? '';

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1] ?? '```';
      const fenceChar = marker[0] ?? '`';
      const closing = new RegExp(`^\\s*\\${fenceChar}{3,}\\s*$`);
      const code: string[] = [];
      index += 1;
      while (index < lines.length) {
        const current = lines[index] ?? '';
        index += 1;
        if (closing.test(current)) break;
        code.push(current);
      }
      parts.push(
        `<pre class="document-preview__code"><code>${escapeHtml(code.join('\n'))}</code></pre>`,
      );
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(6, (heading[1]?.length ?? 1) + 2);
      parts.push(`<h${level}>${renderInline(heading[2] ?? '')}</h${level}>`);
      index += 1;
      continue;
    }

    if (HORIZONTAL_RULE.test(line)) {
      parts.push('<hr>');
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length) {
        const match = QUOTE.exec(lines[index] ?? '');
        if (!match) break;
        quoted.push(match[1] ?? '');
        index += 1;
      }
      parts.push(`<blockquote>${quoted.map(renderInline).join('<br>')}</blockquote>`);
      continue;
    }

    const unordered = UNORDERED_ITEM.exec(line);
    const ordered = ORDERED_ITEM.exec(line);
    if (unordered || ordered) {
      const items: string[] = [];
      while (index < lines.length) {
        const current = lines[index] ?? '';
        const match = ordered ? ORDERED_ITEM.exec(current) : UNORDERED_ITEM.exec(current);
        if (!match) break;
        items.push(match[1] ?? '');
        index += 1;
      }
      const tag = ordered ? 'ol' : 'ul';
      parts.push(`<${tag}>${items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</${tag}>`);
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? '';
      if (!current.trim()) break;
      if (paragraph.length > 0 && startsBlock(current)) break;
      paragraph.push(current);
      index += 1;
    }
    parts.push(`<p>${renderInline(joinSoftLines(paragraph))}</p>`);
  }

  return parts.join('');
}

function renderPlainText(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(
      (paragraph) =>
        `<p>${paragraph.split('\n').map((line) => escapeHtml(line)).join('<br>')}</p>`,
    )
    .join('');
}

/** 生成安全的预览 HTML：所有原文先转义，只输出受控的排版标签。 */
export function renderDocumentPreview(
  markdown: string,
  options: DocumentPreviewOptions = {},
): string {
  const limit = options.limit ?? DEFAULT_PREVIEW_LIMIT;
  const normalized = markdown.replace(/\r\n?/g, '\n').replace(/^﻿/, '').trim();
  if (!normalized) return '';

  const characters = Array.from(normalized);
  const clipped = characters.slice(0, limit).join('');
  const body = options.plain ? renderPlainText(clipped) : renderMarkdown(clipped);
  if (!body) return '';

  return characters.length > limit
    ? `${body}<p class="document-preview__note">解析结果较长，预览仅显示前 ${limit.toLocaleString('zh-CN')} 字。</p>`
    : body;
}

export interface HtmlPreviewFrameOptions {
  title?: string;
  note?: string;
  /** 自定义 HTML 解析器，主要用于测试环境。 */
  parse?: HtmlDocumentParser;
}

/**
 * 在沙箱 iframe 中回看原网页样式。
 * 入参可以是原始或已净化的 HTML，渲染前会再净化一次。
 */
export function renderHtmlPreviewFrame(
  source: string,
  options: HtmlPreviewFrameOptions = {},
): string {
  const html = sanitizeHtmlPreview(source, options.parse);
  if (!html) return '';

  const title = escapeHtml(options.title?.trim() || '原网页预览');
  const note = options.note?.trim()
    ? `<p class="document-preview__note">${escapeHtml(options.note.trim())}</p>`
    : '';

  return `<div class="document-preview__frame-wrap">
    <iframe class="document-preview__frame" sandbox="" referrerpolicy="no-referrer" title="${title}" srcdoc="${escapeHtml(html)}"></iframe>
    ${note}
  </div>`;
}

/** 压成一行短摘要，用于卡牌正面，避免直接把整篇内容铺开。 */
export function summarizeText(text: string, limit = 120): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  const characters = Array.from(normalized);
  return characters.length > limit
    ? `${characters.slice(0, limit).join('')}…`
    : normalized;
}

/** 把导入文档的 Markdown 还原成干净文本，用于列表和回顾卡片。 */
export function markdownToPlainText(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, '\n')
    .replace(/^﻿/, '')
    .replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, '')
    .replace(/^```.*$/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>[ \t]?/gm, '')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '')
    .replace(/^[ \t]*\d+[.)][ \t]+/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
