import type { Entry, Node } from '../core/types';
import { escapeHtml, formatPercent } from '../ui/format';
import { excerpt } from '../ui/entry-text';
import { pathOf } from './tree';

export interface OrganizeCounts {
  all: number;
  recent: number;
  unclassified: number;
  pending: number;
}

export interface OrganizeIntroInput {
  counts: OrganizeCounts;
  aiReady: boolean;
}

export interface OrganizeCardInput {
  entry: Entry;
  nodes: Node[];
  paths: string[];
  position: number;
  total: number;
  accepted: number;
  skipped: number;
  failed: number;
  busy: boolean;
  error: string | null;
}

export interface OrganizeSummaryInput {
  total: number;
  accepted: number;
  skipped: number;
  failures: Array<{ title: string; message: string }>;
}

function scopeButton(
  scope: 'all' | 'recent' | 'unclassified' | 'pending',
  label: string,
  count: number,
): string {
  return `<button class="organize-scope" type="button" data-action="organize-start" data-scope="${scope}">
    <span class="organize-scope__body">
      <strong>${label}</strong>
      <small>${count} 条</small>
    </span>
    <span class="settings-row__chevron" aria-hidden="true">›</span>
  </button>`;
}

export function organizeIntroHtml(input: OrganizeIntroInput): string {
  const scopes = input.aiReady
    ? `${scopeButton('all', '全部已归档', input.counts.all)}
      ${scopeButton('recent', '最近 50 条', input.counts.recent)}
      ${scopeButton('unclassified', '仅未归类', input.counts.unclassified)}`
    : input.counts.pending
      ? scopeButton('pending', `继续确认 ${input.counts.pending} 条已有建议`, input.counts.pending)
      : '';

  return `<section class="organize">
    <p class="eyebrow">整理档案</p>
    <h2>逐条确认，不会自动归档</h2>
    <p class="sub">${
      input.counts.pending
        ? `${input.counts.pending} 条已有建议，可以直接继续确认。`
        : 'AI 会先给出建议节点，由你决定是否放入。'
    }</p>
    ${
      input.aiReady
        ? ''
        : `<p class="settings-error">AI 还没有配置或启用。已有建议不受影响；要生成新建议，请先去设置。</p>`
    }
    <div class="organize-scopes">${scopes}</div>
    <p class="settings-group__hint">批量整理不自动归档、不自动建节点、不自动丢弃。随时可以暂停，已生成的建议保存在本机。</p>
    <div class="form-actions">
      ${
        input.aiReady
          ? ''
          : '<button class="btn btn-ghost" type="button" data-action="organize-settings">去设置 AI</button>'
      }
      <button class="btn btn-ghost" type="button" data-action="close-sheet">取消</button>
    </div>
  </section>`;
}

function nodeOptions(nodes: Node[]): string {
  return [...nodes]
    .sort((left, right) =>
      pathOf(nodes, left.id).join(' / ').localeCompare(pathOf(nodes, right.id).join(' / '), 'zh-CN'),
    )
    .map((node) => {
      const label = pathOf(nodes, node.id).join(' / ');
      return `<option value="${escapeHtml(node.id)}">${escapeHtml(label)}</option>`;
    })
    .join('');
}

export function organizeCardHtml(input: OrganizeCardInput): string {
  const entry = input.entry;
  const suggestion = entry.aiNodeSuggestion;
  const suggestionPath = suggestion?.path.join(' / ') ?? '';
  const exists = Boolean(suggestion && input.paths.includes(suggestionPath));
  const acceptDisabled = input.busy || !suggestion || !exists;
  const progress = input.total
    ? Math.round(((input.position - 1) / input.total) * 100)
    : 0;

  const suggestionBlock = suggestion
    ? `<div class="organize-suggestion">
        <span class="eyebrow">AI 建议 · ${formatPercent(suggestion.confidence)} 把握</span>
        <p class="organize-suggestion__path">${escapeHtml(suggestionPath)}</p>
        ${suggestion.reason ? `<p class="organize-suggestion__why">${escapeHtml(suggestion.reason)}</p>` : ''}
        ${
          exists
            ? ''
            : '<p class="organize-suggestion__why">这个路径还不存在。批量整理不会自动建节点，请改选已有节点，或先到树里建好。</p>'
        }
      </div>`
    : input.busy
      ? '<p class="organize-busy">AI 正在整理这一条…</p>'
      : '<p class="organize-busy">AI 没有给出有把握的节点，可以改选或跳过。</p>';

  return `<section class="organize">
    <header class="organize__head">
      <div>
        <p class="eyebrow">整理档案</p>
        <h2>第 ${input.position} / ${input.total} 条</h2>
      </div>
      <span class="organize__counts">已归类 ${input.accepted} · 跳过 ${input.skipped}${
        input.failed ? ` · 失败 ${input.failed}` : ''
      }</span>
    </header>
    <div class="organize-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}">
      <i style="width: ${progress}%"></i>
    </div>
    <div class="organize-entry">
      <strong>${escapeHtml(entry.title)}</strong>
      <small>${escapeHtml(excerpt(entry, 120))}</small>
    </div>
    ${suggestionBlock}
    ${input.error ? `<p class="settings-error">${escapeHtml(input.error)}</p>` : ''}
    <div class="form-actions">
      <button class="btn btn-primary" type="button" data-action="organize-accept"${acceptDisabled ? ' disabled' : ''}>接受建议</button>
      <button class="btn btn-ghost" type="button" data-action="organize-skip"${input.busy ? ' disabled' : ''}>跳过</button>
    </div>
    <label class="field">
      <span>改选已有节点</span>
      <select name="organizeNodeId"${input.busy || input.nodes.length === 0 ? ' disabled' : ''}>
        <option value="">选择一个节点</option>
        ${nodeOptions(input.nodes)}
      </select>
    </label>
    <div class="form-actions">
      <button class="btn btn-ghost" type="button" data-action="organize-choose"${
        input.busy || input.nodes.length === 0 ? ' disabled' : ''
      }>放入所选节点</button>
      <button class="btn btn-quiet" type="button" data-action="organize-pause">暂停并保存进度</button>
    </div>
    <p class="settings-group__hint">接受建议不会修改条目标题、摘要或状态，只写入节点归属。</p>
  </section>`;
}

export function organizeSummaryHtml(input: OrganizeSummaryInput): string {
  return `<section class="organize">
    <p class="eyebrow">整理档案</p>
    <h2>${input.failures.length ? '这一轮结束了，还有几条失败' : '这一轮整理完了'}</h2>
    <p class="sub">本轮 ${input.total} 条 · 已归类 ${input.accepted} · 跳过 ${input.skipped} · 失败 ${input.failures.length}</p>
    ${
      input.failures.length
        ? `<ul class="organize-failures">${input.failures
            .map(
              (failure) =>
                `<li><strong>${escapeHtml(failure.title)}</strong><small>${escapeHtml(failure.message)}</small></li>`,
            )
            .join('')}</ul>`
        : ''
    }
    <p class="settings-group__hint">已生成的建议都保存在本机；没有确认的条目仍在未归类。</p>
    <div class="form-actions">
      ${
        input.failures.length
          ? '<button class="btn btn-primary" type="button" data-action="organize-retry">重试失败条目</button>'
          : ''
      }
      <button class="btn btn-ghost" type="button" data-action="organize-close">回到知识树</button>
    </div>
  </section>`;
}
