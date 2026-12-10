import type { Entry, Node } from '../core/types';
import type { TreeListing } from '../core/tree';
import { emptyState, escapeHtml, formatDateTime } from '../ui/format';
import { excerpt } from '../ui/entry-text';

export interface TreePageInput {
  listing: TreeListing;
  activeNodeId?: string | null;
}

export interface NodeDrawerInput {
  nodes: Node[];
  entries: Entry[];
  nodeId: string | null;
  path: string[];
}

export interface NodeFormInput {
  mode: 'create' | 'rename' | 'move';
  node: Node | null;
  nodes: Node[];
  parentId: string | null;
  moveTargets: Node[];
  entryId?: string | null;
}

export function pathOf(nodes: Node[], nodeId: string): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const path: string[] = [];
  const seen = new Set<string>();
  let cursor = byId.get(nodeId);
  while (cursor) {
    if (seen.has(cursor.id)) break;
    seen.add(cursor.id);
    path.unshift(cursor.name);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
  return path;
}

function childrenOf(nodes: Node[], parentId: string | null): Node[] {
  return nodes
    .filter((node) => node.parentId === parentId)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'zh-CN'));
}

function nodeButton(node: Node, count: number, kind: 'branch' | 'child' | 'leaf', active: boolean): string {
  return `<button class="tree-node tree-node--${kind}${active ? ' is-active' : ''}" type="button" data-action="open-node" data-id="${escapeHtml(node.id)}">
    <span class="tree-node__name">${escapeHtml(node.name)}</span>
    <span class="tree-node__count">${count}</span>
  </button>`;
}

export function treePageHtml(input: TreePageInput): string {
  const { listing } = input;
  const roots = childrenOf(listing.nodes, null);
  const total = [...listing.entryCounts.values()].reduce((sum, count) => sum + count, 0);
  const active = input.activeNodeId ?? null;

  const branches = roots
    .map((root) => {
      const children = childrenOf(listing.nodes, root.id);
      const childHtml = children
        .map((child) => {
          const grandchildren = childrenOf(listing.nodes, child.id);
          return `<div class="tree-child">
            ${nodeButton(child, listing.entryCounts.get(child.id) ?? 0, 'child', active === child.id)}
            ${grandchildren.length
              ? `<div class="tree-grandchildren">${grandchildren
                  .map((grandchild) =>
                    nodeButton(grandchild, listing.entryCounts.get(grandchild.id) ?? 0, 'leaf', active === grandchild.id),
                  )
                  .join('')}</div>`
              : ''}
          </div>`;
        })
        .join('');
      return `<div class="tree-branch">
        ${nodeButton(root, listing.entryCounts.get(root.id) ?? 0, 'branch', active === root.id)}
        ${children.length ? `<div class="tree-branch__children">${childHtml}</div>` : ''}
      </div>`;
    })
    .join('');

  const canvas = roots.length
    ? `<div class="tree-canvas">
        <button class="tree-root" type="button" data-action="tree-mode" data-mode="all">我的知识树 · ${total}</button>
        <span class="tree-trunk" aria-hidden="true"></span>
        <div class="tree-branches">${branches}</div>
      </div>`
    : emptyState('还没有枝干', '先建一个领域，再把归档内容放进去。');

  const suggestionCard = listing.pendingCount
    ? `<button class="tree-card" type="button" data-action="organize-open">
        <span><strong>AI 整理建议</strong><small>${listing.pendingCount} 条档案等待确认位置</small></span>
        <span class="tree-card__badge">开始整理</span>
      </button>`
    : '';

  return `<section class="view view--tree">
    <header class="page-head">
      <div>
        <p class="eyebrow">知识树</p>
        <h1>${roots.length ? `${total} 条已归档，${roots.length} 个领域` : '从第一条开始长成一棵树'}</h1>
        <p class="sub">点一个枝干，查看它下面的条目。</p>
      </div>
    </header>
    <div class="tree-seg" role="tablist" aria-label="知识树视图">
      <button class="tree-seg__option is-active" type="button" role="tab" aria-selected="true" data-action="tree-mode" data-mode="tree">树</button>
      <button class="tree-seg__option" type="button" role="tab" aria-selected="false" data-action="tree-mode" data-mode="all">全部</button>
    </div>
    ${canvas}
    <div class="tree-cards">
      <button class="tree-card" type="button" data-action="open-unclassified">
        <span><strong>未归类</strong><small>${listing.unclassifiedCount} 条还没找到位置</small></span>
        <span class="tree-card__badge">去看看</span>
      </button>
      ${suggestionCard}
    </div>
    ${
      roots.length
        ? ''
        : '<button class="btn btn-primary tree-new-root" type="button" data-action="organize-open">让 AI 整理档案</button>'
    }
    <button class="btn btn-ghost tree-new-root" type="button" data-action="new-root-node">新建一级节点</button>
  </section>`;
}

function entryRow(entry: Entry): string {
  const suggestion = entry.aiNodeSuggestion
    ? `<span class="node-entry__suggest">AI 建议：${escapeHtml(entry.aiNodeSuggestion.path.join(' / '))} · ${Math.round(entry.aiNodeSuggestion.confidence * 100)}%</span>`
    : '';
  return `<button class="node-entry" type="button" data-action="open-detail" data-id="${escapeHtml(entry.id)}">
    <span class="node-entry__title">${escapeHtml(entry.title)}</span>
    <span class="node-entry__meta">${formatDateTime(entry.archivedAt ?? entry.savedAt)} · ${escapeHtml(excerpt(entry, 60))}</span>
    ${suggestion}
  </button>`;
}

export function nodeDrawerHtml(input: NodeDrawerInput): string {
  const node = input.nodeId ? input.nodes.find((item) => item.id === input.nodeId) ?? null : null;
  const children = node ? childrenOf(input.nodes, node.id) : [];
  const path = input.path.length ? input.path.join(' / ') : '未归类';
  const actions = node
    ? `<button class="btn btn-primary" type="button" data-action="new-node" data-id="${escapeHtml(node.id)}">新建子节点</button>
      <button class="btn btn-ghost" type="button" data-action="edit-node" data-id="${escapeHtml(node.id)}">重命名</button>
      <button class="btn btn-ghost" type="button" data-action="move-node" data-id="${escapeHtml(node.id)}">移动</button>
      <button class="btn btn-danger" type="button" data-action="delete-node" data-id="${escapeHtml(node.id)}">删除节点</button>`
    : `<button class="btn btn-ghost" type="button" data-action="tree-mode" data-mode="all">去全部里整理</button>`;

  return `<section class="node-drawer">
    <header class="node-drawer__head">
      <div>
        <p class="eyebrow">知识树</p>
        <h2>${escapeHtml(path)}</h2>
        <p class="sub">${input.entries.length} 条 · ${children.length} 个子节点</p>
      </div>
      <button class="icon-btn" type="button" data-action="close-sheet" aria-label="关闭节点">×</button>
    </header>
    ${children.length
      ? `<p class="node-drawer__label">子节点</p>
        <div class="node-drawer__chips">${children
          .map(
            (child) =>
              `<button class="tree-node tree-node--chip" type="button" data-action="open-node" data-id="${escapeHtml(child.id)}">
                <span class="tree-node__name">${escapeHtml(child.name)}</span>
                <span class="tree-node__count">${childCount(input.nodes, child.id)}</span>
              </button>`,
          )
          .join('')}</div>`
      : ''}
    <p class="node-drawer__label">条目</p>
    <div class="node-drawer__entries">
      ${input.entries.length
        ? input.entries.map(entryRow).join('')
        : '<p class="node-drawer__empty">这个节点还没有条目。归档时把它放进来，或从“全部”里逐条归类。</p>'}
    </div>
    <div class="node-drawer__actions">${actions}</div>
  </section>`;
}

function childCount(nodes: Node[], nodeId: string): number {
  return nodes.filter((node) => node.parentId === nodeId).length;
}

export function nodeFormHtml(input: NodeFormInput): string {
  const isCreate = input.mode === 'create';
  const title = isCreate
    ? input.entryId
      ? '新建节点后归档'
      : input.parentId
        ? '新建子节点'
        : '新建一级节点'
    : input.mode === 'rename'
      ? '重命名节点'
      : '移动节点';
  const parentLabel = input.parentId ? pathOf(input.nodes, input.parentId).join(' / ') : '知识树根';

  const parentField = isCreate
    ? `<div class="settings-row">
        <span class="settings-row__label">上级</span>
        <span class="settings-row__value">${escapeHtml(parentLabel)}</span>
      </div>
      <input type="hidden" name="parentId" value="${escapeHtml(input.parentId ?? '')}">`
    : input.mode === 'move'
      ? `<label class="field">
          <span>移动到</span>
          <select name="parentId">
            <option value=""${input.parentId === null ? ' selected' : ''}>顶级</option>
            ${input.moveTargets
              .map((target) => {
                const label = pathOf(input.nodes, target.id).join(' / ');
                return `<option value="${escapeHtml(target.id)}"${input.parentId === target.id ? ' selected' : ''}>${escapeHtml(label)}</option>`;
              })
              .join('')}
          </select>
        </label>`
      : `<input type="hidden" name="parentId" value="${escapeHtml(input.node?.parentId ?? '')}">`;

  return `<form class="edit-form" data-form="node">
    <h2>${title}</h2>
    <input type="hidden" name="mode" value="${input.mode}">
    <input type="hidden" name="id" value="${escapeHtml(input.node?.id ?? '')}">
    <input type="hidden" name="entryId" value="${escapeHtml(input.entryId ?? '')}">
    ${parentField}
    <label class="field">
      <span>节点名称</span>
      <input name="name" type="text" maxlength="20" required value="${escapeHtml(input.node?.name ?? '')}" placeholder="例如：机器人">
    </label>
    <p class="settings-group__hint">最多 3 级；同一级不能重名。AI 建议节点也遵守这个规则。</p>
    <div class="form-actions">
      <button class="btn btn-ghost" type="button" data-action="close-sheet">取消</button>
      <button class="btn btn-primary" type="submit">${isCreate && input.entryId ? '新建并归档' : '保存'}</button>
    </div>
  </form>`;
}

export function deleteNodeFormHtml(input: {
  node: Node;
  nodes: Node[];
  entryCount: number;
}): string {
  const parent = input.node.parentId
    ? input.nodes.find((node) => node.id === input.node.parentId) ?? null
    : null;
  const moveChoices = input.entryCount
    ? `<p class="settings-group__hint">${input.entryCount} 条条目不会删除，选择它们的新位置：</p>
      ${
        parent
          ? `<label class="archive-choice">
              <input type="radio" name="moveEntriesTo" value="parent" checked>
              <span class="archive-choice__body">
                <strong>移到「${escapeHtml(parent.name)}」</strong>
                <small>放进上一级节点</small>
              </span>
            </label>`
          : ''
      }
      <label class="archive-choice">
        <input type="radio" name="moveEntriesTo" value="unclassified"${parent ? '' : ' checked'}>
        <span class="archive-choice__body">
          <strong>移到未归类</strong>
          <small>条目保留，之后再整理</small>
        </span>
      </label>`
    : `<p class="settings-group__hint">这个节点下没有条目，删除后不可恢复。</p>
      <input type="hidden" name="moveEntriesTo" value="unclassified">`;

  return `<form class="edit-form" data-form="delete-node">
    <h2>删除节点「${escapeHtml(input.node.name)}」</h2>
    <input type="hidden" name="id" value="${escapeHtml(input.node.id)}">
    ${moveChoices}
    <div class="form-actions">
      <button class="btn btn-ghost" type="button" data-action="close-sheet">取消</button>
      <button class="btn btn-danger" type="submit">删除节点</button>
    </div>
  </form>`;
}
