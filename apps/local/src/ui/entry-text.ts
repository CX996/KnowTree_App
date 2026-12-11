import type { AiSuggestion, Entry } from '../core/types';
import { summarizeText } from '../documents/preview';

export function displayBody(entry: Entry): string {
  return entry.aiSummary?.trim() || entry.content;
}

export function excerpt(entry: Entry, limit = 120): string {
  return summarizeText(displayBody(entry), limit) || '这条记录没有正文。';
}

function fileFormatLabel(entry: Entry): string {
  const name = (entry.fileName ?? '').toLowerCase();
  if (entry.captureType === 'pdf' || name.endsWith('.pdf')) return 'PDF';
  if (name.endsWith('.docx') || entry.mimeType?.includes('wordprocessingml')) return 'DOCX';
  if (name.endsWith('.md') || name.endsWith('.markdown') || entry.mimeType === 'text/markdown') {
    return 'Markdown';
  }
  if (name.endsWith('.html') || name.endsWith('.htm') || entry.mimeType === 'text/html') return 'HTML';
  if (name.endsWith('.txt') || entry.mimeType === 'text/plain') return 'TXT';
  if (entry.captureType === 'image' || entry.mimeType?.startsWith('image/')) return '图片';
  return '文档';
}

export function sourceLabel(entry: Entry): string {
  if (entry.sourceType === 'link') return '链接';
  if (entry.sourceType === 'file') return fileFormatLabel(entry);
  return '笔记';
}

export function sourceSigil(entry: Entry): string {
  if (entry.sourceType === 'link') return '鏈';
  if (entry.sourceType === 'file') return '卷';
  return '語';
}

export function statusLabel(entry: Entry): string {
  if (entry.status === 'archived') return '已存档';
  if (entry.status === 'discarded') return '已丢弃';
  return '收件箱';
}

export function aiStatusLabel(entry: Entry): string {
  if (entry.aiStatus === 'pending') return '整理中';
  if (entry.aiStatus === 'done') return 'AI 已整理';
  if (entry.aiStatus === 'mock') return '模拟 AI';
  if (entry.aiStatus === 'error') return 'AI 失败';
  return '未整理';
}

export function suggestionLabel(value: AiSuggestion | null): string {
  if (value === 'archive') return '建议存档';
  if (value === 'review') return '建议回顾';
  if (value === 'discard') return '建议丢弃';
  if (value === 'unsure') return '拿不准';
  return '';
}

export function fetchLabel(entry: Entry, canFetch = true): string {
  if (entry.sourceType !== 'link') return '';
  if (entry.fetchStatus === 'done') return '正文已离线';
  if (entry.fetchStatus === 'error') return '抓取失败，链接已保留';
  if (!canFetch) return '桌面版暂不支持抓取正文';
  if (entry.fetchStatus === 'pending') return '抓取中…';
  return '还没抓取正文';
}
