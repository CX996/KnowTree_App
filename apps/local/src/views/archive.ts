import type { Entry, Node } from '../core/types';
import { escapeHtml, emptyState, formatDateTime, formatPercent } from '../ui/format';
import {
  aiStatusLabel,
  excerpt,
  fetchLabel,
  sourceLabel,
  suggestionLabel,
} from '../ui/entry-text';
import { entryPreviewFrame } from '../ui/entry-preview';
import { renderDocumentPreview } from '../documents/preview';
import { pathOf } from './tree';

export interface ArchiveViewInput {
  query: string;
  entries: Entry[];
  mode?: 'archive' | 'all';
}

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function tagsHtml(tags: string[]): string {
  if (tags.length === 0) return '';
  return `<div class="tag-row">${tags
    .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`)
    .join('')}</div>`;
}

/** PDF 和 TXT 导入的是纯文本，不能按 Markdown 语法解析。 */
function isPlainTextEntry(entry: Entry): boolean {
  return entry.captureType === 'pdf' || /\.txt$/i.test(entry.fileName ?? '');
}

function archiveItem(entry: Entry): string {
  return `<article class="archive-item" data-entry-id="${escapeHtml(entry.id)}">
    <div class="archive-item__head">
      <button class="archive-item__title" data-action="open-detail" data-id="${escapeHtml(entry.id)}" type="button">${escapeHtml(entry.title)}</button>
      <span class="archive-item__time">${formatDateTime(entry.archivedAt ?? entry.savedAt)} 存档</span>
    </div>
    <p class="archive-item__excerpt">${escapeHtml(excerpt(entry, 150))}</p>
    <div class="archive-item__meta">
      <span class="pill">${sourceLabel(entry)}</span>
      ${entry.aiStatus === 'done' || entry.aiStatus === 'mock' ? `<span class="pill pill--ai">${escapeHtml(aiStatusLabel(entry))}</span>` : ''}
      ${entry.reviewExcluded ? '<span class="pill pill--muted">不进回顾</span>' : ''}
    </div>
    ${tagsHtml(entry.aiTags)}
  </article>`;
}

export function archiveListHtml(query: string, entries: Entry[]): string {
  return entries.length
    ? `<div class="archive-list">${entries.map(archiveItem).join('')}</div>`
    : emptyState(
        query ? '没有找到' : '档案还是空的',
        query
          ? '试试更短的关键词，或者只搜标题里的一个词。'
          : '把收件箱里值得留下的内容存档，就会出现在这里。',
        { label: '去收件箱', action: 'go-inbox' },
      );
}

export function archiveView(input: ArchiveViewInput): string {
  const heading = input.query
    ? `找到 ${input.entries.length} 条`
    : `共 ${input.entries.length} 条已存档`;
  const eyebrow = input.mode === 'all' ? '全部' : '档案';

  return `<section class="view view--archive">
    <header class="page-head archive-head">
      <div>
        <p class="eyebrow">${eyebrow}</p>
        <h1>找得到，才算记住</h1>
        <p class="sub" id="archiveCount">${heading}</p>
      </div>
    </header>
    <form class="archive-search" data-form="archive-search" role="search">
      <input class="archive-search__input" type="search" name="query" value="${escapeHtml(input.query)}" placeholder="搜标题、正文、摘要、标签、来源" autocomplete="off" aria-label="搜索档案">
      <button class="btn btn-ghost" type="submit">搜索</button>
    </form>
    <div id="archiveResults">${archiveListHtml(input.query, input.entries)}</div>
  </section>`;
}

function detailAction(entry: Entry, canFetch: boolean): string {
  const reviewToggle =
    entry.status === 'archived'
      ? `<button class="btn btn-quiet" data-action="toggle-review" data-id="${escapeHtml(entry.id)}" data-excluded="${entry.reviewExcluded ? 'false' : 'true'}" type="button">${entry.reviewExcluded ? '加入回顾' : '排除回顾'}</button>`
      : '';
  const statusAction =
    entry.status === 'inbox'
      ? `<button class="btn btn-primary" data-action="archive" data-id="${escapeHtml(entry.id)}" type="button">存档并放入知识树</button>`
      : entry.status === 'discarded'
        ? `<button class="btn btn-ghost" data-action="restore" data-id="${escapeHtml(entry.id)}" type="button">撤销丢弃</button>`
        : '';
  const removeAction =
    entry.status === 'discarded'
      ? ''
      : `<button class="btn btn-danger" data-action="discard" data-id="${escapeHtml(entry.id)}" type="button">${entry.status === 'archived' ? '移出档案' : '丢弃'}</button>`;

  const editAction =
    entry.status === 'discarded'
      ? ''
      : `<button class="btn btn-ghost" data-action="edit-entry" data-id="${escapeHtml(entry.id)}" type="button">编辑</button>`;
  const aiAction =
    entry.status === 'discarded'
      ? ''
      : `<button class="btn btn-quiet" data-action="run-ai" data-id="${escapeHtml(entry.id)}" type="button">${
          entry.aiStatus === 'none' ? 'AI 整理' : '重新整理'
        }</button>`;
  const fetchAction =
    canFetch
    && entry.status !== 'discarded'
    && entry.sourceType === 'link'
    && entry.fetchStatus !== 'done'
    && entry.fetchStatus !== 'pending'
      ? `<button class="btn btn-quiet" data-action="fetch-link" data-id="${escapeHtml(entry.id)}" type="button">${
          entry.fetchStatus === 'error' ? '重试抓取' : '抓正文'
        }</button>`
      : '';

  return `<div class="detail__actions">
    ${statusAction}
    ${fetchAction}
    ${aiAction}
    ${editAction}
    ${reviewToggle}
    ${removeAction}
    <button class="btn btn-danger" data-action="delete-entry" data-id="${escapeHtml(entry.id)}" type="button">永久删除</button>
  </div>`;
}

export interface ArchiveDetailOptions {
  /** 打包后的桌面壳没有本地抓取代理时传 false，隐藏抓取按钮。 */
  canFetch?: boolean;
}

export function archiveDetailHtml(entry: Entry, options: ArchiveDetailOptions = {}): string {
  const canFetch = options.canFetch !== false;
  const url = safeHttpUrl(entry.sourceUrl);
  const summary = entry.aiSummary
    ? `<section class="detail__ai">
        <h3>AI 整理</h3>
        <p class="detail__summary">${escapeHtml(entry.aiSummary)}</p>
        ${tagsHtml(entry.aiTags)}
        <p class="detail__ai-meta">${
          suggestionLabel(entry.aiSuggestion) || 'AI 建议'
        }${entry.aiScore === null ? '' : ` · ${formatPercent(entry.aiScore)}`}${
          entry.aiModel ? ` · ${escapeHtml(entry.aiModel)}` : ''
        }</p>
        ${entry.aiReason ? `<p class="detail__reason">${escapeHtml(entry.aiReason)}</p>` : ''}
        ${
          entry.aiDuplicateHint
            ? `<p class="detail__reason">可能重复：${escapeHtml(entry.aiDuplicateHint)}</p>`
            : ''
        }
      </section>`
    : '';
  const nodeSuggestion = entry.aiNodeSuggestion
    ? `<section class="detail__ai">
        <h3>建议节点</h3>
        <p class="detail__summary">${escapeHtml(entry.aiNodeSuggestion.path.join(' / '))} · ${formatPercent(entry.aiNodeSuggestion.confidence)}</p>
        ${entry.aiNodeSuggestion.reason ? `<p class="detail__reason">${escapeHtml(entry.aiNodeSuggestion.reason)}</p>` : ''}
        <p class="detail__ai-meta">只是建议，归档确认或手动归类后才会落树。</p>
      </section>`
    : '';
  const snapshot = entry.previewHtml
    ? `<section class="detail__snapshot">
        <h3>网页快照</h3>
        ${entryPreviewFrame(entry)}
      </section>`
    : '';

  const fetchError = entry.fetchStatus === 'error' && entry.fetchError
    ? `<p class="detail__reason">抓取失败原因：${escapeHtml(entry.fetchError)}</p>`
    : '';
  const fetchHint = !canFetch && entry.sourceType === 'link' && entry.fetchStatus !== 'done'
    ? '<p class="detail__reason">当前桌面版暂不支持抓取正文；链接已保留，可以手动编辑补充内容。</p>'
    : '';

  const content = renderDocumentPreview(entry.content, {
    limit: Number.POSITIVE_INFINITY,
    plain: isPlainTextEntry(entry),
  });

  return `<article class="detail" data-entry-id="${escapeHtml(entry.id)}">
    <header class="detail__head">
      <div>
        <p class="eyebrow">${entry.status === 'archived' ? '档案详情' : '收件箱详情'}</p>
        <h2>${escapeHtml(entry.title)}</h2>
      </div>
      <button class="icon-btn" data-action="close-detail" type="button" aria-label="关闭详情">×</button>
    </header>
    <div class="detail__meta">
      <span class="pill">${sourceLabel(entry)}</span>
      ${entry.sourceType === 'file' && entry.fileName ? `<span>${escapeHtml(entry.fileName)}</span>` : ''}
      <span>${formatDateTime(entry.savedAt)} 收录</span>
      ${entry.archivedAt ? `<span>${formatDateTime(entry.archivedAt)} 存档</span>` : ''}
      ${entry.aiStatus === 'done' || entry.aiStatus === 'mock' ? `<span>${escapeHtml(aiStatusLabel(entry))}</span>` : ''}
      ${entry.fetchStatus === 'done' ? '<span>正文已离线</span>' : ''}
      ${
        entry.fetchStatus === 'error'
        || (!canFetch && entry.sourceType === 'link' && entry.fetchStatus !== 'done')
          ? `<span>${escapeHtml(fetchLabel(entry, canFetch))}</span>`
          : ''
      }
      ${entry.reviewExcluded ? '<span>不进回顾</span>' : ''}
    </div>
    ${url ? `<a class="detail__link" href="${escapeHtml(url)}" target="_blank" rel="noreferrer noopener">${escapeHtml(url)}</a>` : ''}
    ${fetchError}
    ${fetchHint}
    ${summary}
    ${nodeSuggestion}
    ${snapshot}
    <section class="detail__content">${content}</section>
    ${detailAction(entry, canFetch)}
  </article>`;
}

export function archiveDecisionHtml(entry: Entry, nodes: Node[]): string {
  const suggestion = entry.aiNodeSuggestion;
  const suggestionPath = suggestion?.path.join(' / ') ?? '';
  const suggestionExists = suggestion
    ? nodes.some((node) => pathOf(nodes, node.id).join(' / ') === suggestionPath)
    : false;
  const suggestionOption = suggestion
    ? `<option value="suggest" selected>AI 建议：${escapeHtml(suggestionPath)}（${formatPercent(suggestion.confidence)} 把握${
        suggestionExists ? '' : ' · 将新建节点'
      }${suggestion.reason ? ` · ${escapeHtml(suggestion.reason)}` : ''}）</option>`
    : '';
  const nodeOptions = [...nodes]
    .sort((left, right) =>
      pathOf(nodes, left.id).join(' / ').localeCompare(pathOf(nodes, right.id).join(' / '), 'zh-CN'),
    )
    .map((node) => {
      const label = pathOf(nodes, node.id).join(' / ');
      return `<option value="${escapeHtml(node.id)}">${escapeHtml(label)}</option>`;
    })
    .join('');

  return `<form class="edit-form archive-decision" data-form="archive">
    <h2>存档并放入知识树</h2>
    <input type="hidden" name="id" value="${escapeHtml(entry.id)}">
    ${suggestion
      ? `<p class="settings-group__hint">AI 建议「${escapeHtml(suggestionPath)}」，默认选中；也可以改选其他节点或暂不归类。</p>`
      : '<p class="settings-group__hint">还没有 AI 建议；可以手动选择一个节点，或先放入未归类。</p>'}
    <label class="field">
      <span>归档去向</span>
      <select name="nodeChoice">
        ${suggestionOption}
        ${nodeOptions}
        <option value="unclassified"${suggestion ? '' : ' selected'}>暂不归类（之后还能整理）</option>
      </select>
    </label>
    <p class="settings-group__hint">AI 建议不会自动落树；点“存档”后才会写入。</p>
    <div class="form-actions">
      <button class="btn btn-ghost" type="button" data-action="close-sheet">取消</button>
      <button class="btn btn-primary" type="submit">存档</button>
    </div>
    <button class="btn btn-quiet" type="button" data-action="new-node-for-entry" data-id="${escapeHtml(entry.id)}">新建节点后归档</button>
  </form>`;
}

export function editEntryFormHtml(entry: Entry): string {
  const mode = entry.status === 'archived' ? 'archive' : 'inbox';
  const fields =
    mode === 'archive'
      ? `<label class="field">
          <span>摘要（会占用 AI 摘要位，搜索可见）</span>
          <textarea name="summary" rows="4">${escapeHtml(entry.aiSummary ?? '')}</textarea>
        </label>
        <label class="field">
          <span>标签（用逗号分隔）</span>
          <input name="tags" type="text" value="${escapeHtml(entry.aiTags.join(', '))}" placeholder="产品, 阅读, 以后用">
        </label>`
      : `<label class="field">
          <span>正文</span>
          <textarea name="content" rows="8" required>${escapeHtml(entry.content)}</textarea>
        </label>`;

  return `<form class="edit-form" data-form="edit-entry">
    <input type="hidden" name="id" value="${escapeHtml(entry.id)}">
    <input type="hidden" name="mode" value="${mode}">
    <label class="field">
      <span>标题</span>
      <input name="title" type="text" value="${escapeHtml(entry.title)}" maxlength="200" required>
    </label>
    ${fields}
    <div class="form-actions">
      <button class="btn btn-ghost" data-action="close-edit" type="button">取消</button>
      <button class="btn btn-primary" type="submit">保存</button>
    </div>
  </form>`;
}
