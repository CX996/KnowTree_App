import type { Entry } from '../core/types';
import type { InboxFilter } from '../core/items';
import { emptyState, escapeHtml, formatDateTime, formatPercent } from '../ui/format';
import {
  aiStatusLabel,
  excerpt,
  fetchLabel,
  sourceLabel,
  suggestionLabel,
} from '../ui/entry-text';

export interface InboxCounts {
  total: number;
  aiPending: number;
  duplicate: number;
  aiError: number;
}

export interface InboxViewInput {
  entries: Entry[];
  filter: InboxFilter;
  counts: InboxCounts;
  /** 打包后的桌面壳没有本地抓取代理时传 false，隐藏抓取按钮。 */
  canFetch?: boolean;
}

const FILTERS: Array<{ value: InboxFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待整理' },
  { value: 'duplicate', label: '疑似重复' },
  { value: 'ai-error', label: 'AI 失败' },
];

function inboxItem(entry: Entry, canFetch: boolean): string {
  const suggestion = suggestionLabel(entry.aiSuggestion);
  const aiBadge =
    suggestion && (entry.aiStatus === 'done' || entry.aiStatus === 'mock')
      ? `<span class="pill pill--ai">${suggestion}${
          entry.aiScore === null ? '' : ` · ${formatPercent(entry.aiScore)}`
        }</span>`
      : '';
  const duplicate = entry.duplicateOf
    ? '<span class="pill pill--warn">疑似重复</span>'
    : '';
  const fetch = fetchLabel(entry, canFetch);
  const fetchAction =
    canFetch
    && entry.sourceType === 'link'
    && entry.fetchStatus !== 'done'
    && entry.fetchStatus !== 'pending'
      ? `<button class="btn btn-quiet" data-action="fetch-link" data-id="${escapeHtml(entry.id)}" type="button">${
          entry.fetchStatus === 'error' ? '重试抓取' : '抓正文'
        }</button>`
      : '';
  const aiAction =
    entry.aiStatus === 'pending'
      ? '<button class="btn btn-quiet" type="button" disabled>整理中…</button>'
      : `<button class="btn btn-quiet" data-action="run-ai" data-id="${escapeHtml(entry.id)}" type="button">${
          entry.aiStatus === 'none' ? 'AI 整理' : '重新整理'
        }</button>`;
  const tags = entry.aiTags.length
    ? `<div class="tag-row">${entry.aiTags
        .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`)
        .join('')}</div>`
    : '';

  return `<article class="inbox-item" data-entry-id="${escapeHtml(entry.id)}">
    <div class="inbox-item__top">
      <span class="pill">${sourceLabel(entry)}</span>
      ${entry.sourceApp ? `<span class="pill pill--muted">${escapeHtml(entry.sourceApp)}</span>` : ''}
      ${duplicate}
      ${aiBadge}
      <span class="inbox-item__time">${formatDateTime(entry.savedAt)}</span>
    </div>
    <h2 class="inbox-item__title">${escapeHtml(entry.title)}</h2>
    <p class="inbox-item__excerpt">${escapeHtml(excerpt(entry, 150))}</p>
    ${
      entry.aiReason
        ? `<p class="inbox-item__reason">AI：${escapeHtml(entry.aiReason)}</p>`
        : ''
    }
    ${tags}
    <div class="inbox-item__meta">
      <span>${escapeHtml(aiStatusLabel(entry))}</span>
      ${fetch ? `<span>${escapeHtml(fetch)}</span>` : ''}
      ${entry.sourceType === 'file' && entry.fileName ? `<span>${escapeHtml(entry.fileName)}</span>` : ''}
      ${entry.aiModel ? `<span>${escapeHtml(entry.aiModel)}</span>` : ''}
    </div>
    <div class="inbox-item__actions">
      <button class="btn btn-ghost" data-action="open-detail" data-id="${escapeHtml(entry.id)}" type="button">查看</button>
      ${fetchAction}
      ${aiAction}
      <button class="btn btn-quiet" data-action="edit-entry" data-id="${escapeHtml(entry.id)}" type="button">编辑</button>
      <button class="btn btn-primary" data-action="archive" data-id="${escapeHtml(entry.id)}" type="button">存档</button>
      <button class="btn btn-danger" data-action="discard" data-id="${escapeHtml(entry.id)}" type="button">丢弃</button>
    </div>
  </article>`;
}

export function inboxView(input: InboxViewInput): string {
  const filters = FILTERS.map(
    (item) =>
      `<button class="filter-chip${item.value === input.filter ? ' is-active' : ''}" data-action="inbox-filter" data-filter="${item.value}" type="button" aria-pressed="${item.value === input.filter}">${item.label}</button>`,
  ).join('');
  const canFetch = input.canFetch !== false;
  const body = input.entries.length
    ? `<div class="inbox-list">${input.entries.map((entry) => inboxItem(entry, canFetch)).join('')}</div>`
    : emptyState(
        input.filter === 'all' ? '收件箱是空的' : '这个筛选下没有条目',
        input.filter === 'all'
          ? '先收一条：一段文字、一个链接，或者你刚看到的一句话。'
          : '换一个筛选，或者再收一条。',
        { label: '收一条', action: 'open-capture' },
      );

  return `<section class="view view--inbox">
    <header class="page-head inbox-head">
      <div>
        <p class="eyebrow">收件箱</p>
        <h1>先收，再决定</h1>
        <p class="sub">${input.counts.total} 条待确认 · ${input.counts.aiPending} 条 AI 未整理 · ${input.counts.duplicate} 条疑似重复 · ${input.counts.aiError} 条 AI 失败</p>
      </div>
      <button class="btn btn-primary inbox-head__capture" data-action="open-capture" type="button">＋ 收一条</button>
    </header>
    <div class="filter-row" role="group" aria-label="收件箱筛选">${filters}</div>
    ${body}
  </section>`;
}
