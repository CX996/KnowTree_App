import { KnowTreeError, assertNodeName, assertNodePath } from '@knowtree/contract';
import type { Repository } from './repository';
import type { Entry, Node } from './types';

export const MAX_TREE_DEPTH = 3;
export const MAX_AI_PATHS = 200;

export interface TreeListing {
  nodes: Node[];
  entryCounts: Map<string, number>;
  unclassifiedCount: number;
  pendingCount: number;
}

function sameName(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase('zh-CN') === right.trim().toLocaleLowerCase('zh-CN');
}

function toMap(nodes: Node[]): Map<string, Node> {
  return new Map(nodes.map((node) => [node.id, node]));
}

function childrenOf(nodes: Node[]): Map<string, Node[]> {
  const children = new Map<string, Node[]>();
  for (const node of nodes) {
    const key = node.parentId ?? '';
    const list = children.get(key) ?? [];
    list.push(node);
    children.set(key, list);
  }
  return children;
}

/** 契约要求扁平深度优先；仓库只负责同级顺序，这里负责层级展开。 */
function flattenDepthFirst(nodes: Node[]): Node[] {
  const children = childrenOf(nodes);
  const ordered: Node[] = [];
  const seen = new Set<string>();
  const visit = (node: Node) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    ordered.push(node);
    for (const child of children.get(node.id) ?? []) visit(child);
  };
  for (const node of nodes) {
    if (node.parentId === null) visit(node);
  }
  // 数据异常（父节点缺失）时仍要返回全部节点，避免契约客户端丢数据。
  for (const node of nodes) visit(node);
  return ordered;
}

function depthOf(nodes: Map<string, Node>, id: string | null): number {
  let depth = 0;
  let cursor = id;
  const seen = new Set<string>();
  while (cursor !== null) {
    if (seen.has(cursor)) throw new KnowTreeError('CONFLICT', '节点层级出现循环');
    seen.add(cursor);
    const node = nodes.get(cursor);
    if (!node) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    depth += 1;
    cursor = node.parentId;
  }
  return depth;
}

function heightOf(children: Map<string, Node[]>, id: string): number {
  const direct = children.get(id) ?? [];
  if (direct.length === 0) return 1;
  return 1 + Math.max(...direct.map((child) => heightOf(children, child.id)));
}

function buildPath(nodes: Map<string, Node>, node: Node): string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  let cursor: Node | null = node;
  while (cursor !== null) {
    if (seen.has(cursor.id)) throw new KnowTreeError('CONFLICT', '节点层级出现循环');
    seen.add(cursor.id);
    path.unshift(cursor.name);
    const parentId: string | null = cursor.parentId;
    cursor = parentId === null ? null : nodes.get(parentId) ?? null;
    if (parentId !== null && cursor === null) {
      throw new KnowTreeError('NOT_FOUND', '节点的上级不存在');
    }
  }
  return path;
}

/**
 * 知识树服务：节点 CRUD、路径复用、条目归类和计数。
 * 所有会改变数据的操作都在写入前完成校验；建议节点不会自动写入条目。
 */
export class TreeService {
  constructor(
    private readonly repo: Repository,
    private readonly clock: () => Date = () => new Date(),
    private readonly idFactory: () => string = () => crypto.randomUUID(),
  ) {}

  async list(): Promise<TreeListing> {
    const [rawNodes, entryCounts, archived] = await Promise.all([
      this.repo.listNodes(),
      this.repo.countEntriesByNode(),
      this.repo.listEntries({ statuses: ['archived'] }),
    ]);
    const unclassified = archived.filter((entry) => entry.nodeId === null);
    return {
      nodes: flattenDepthFirst(rawNodes),
      entryCounts,
      unclassifiedCount: unclassified.length,
      pendingCount: unclassified.filter((entry) => entry.aiNodeSuggestion !== null).length,
    };
  }

  async listNodes(): Promise<Node[]> {
    return flattenDepthFirst(await this.repo.listNodes());
  }

  listEntries(nodeId: string | null): Promise<Entry[]> {
    return this.repo.listEntriesByNode(nodeId);
  }

  async create(input: { name: string; parentId: string | null }): Promise<Node> {
    const all = await this.repo.listNodes();
    return this.createWith(all, input.name, input.parentId, 'manual');
  }

  private async createWith(
    all: Node[],
    rawName: string,
    parentId: string | null,
    origin: Node['origin'],
  ): Promise<Node> {
    const name = assertNodeName(rawName);
    const byId = toMap(all);
    if (parentId !== null) {
      if (!byId.has(parentId)) throw new KnowTreeError('NOT_FOUND', '上级节点不存在');
      if (depthOf(byId, parentId) + 1 > MAX_TREE_DEPTH) {
        throw new KnowTreeError('VALIDATION_FAILED', `知识树最多 ${MAX_TREE_DEPTH} 级`);
      }
    }
    if (all.some((node) => node.parentId === parentId && sameName(node.name, name))) {
      throw new KnowTreeError('CONFLICT', `同级已有同名节点「${name}」`, {
        fields: { name: '同级已有同名节点' },
      });
    }
    const sortOrder =
      all
        .filter((node) => node.parentId === parentId)
        .reduce((max, node) => Math.max(max, node.sortOrder), -1) + 1;
    const timestamp = this.clock().toISOString();
    const node: Node = {
      id: this.idFactory(),
      parentId,
      name,
      sortOrder,
      origin,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.repo.putNode(node);
    return node;
  }

  async rename(id: string, rawName: string): Promise<Node> {
    const all = await this.repo.listNodes();
    const node = toMap(all).get(id);
    if (!node) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    const name = assertNodeName(rawName);
    if (name === node.name) return node;
    if (all.some((item) => item.id !== id && item.parentId === node.parentId && sameName(item.name, name))) {
      throw new KnowTreeError('CONFLICT', `同级已有同名节点「${name}」`, {
        fields: { name: '同级已有同名节点' },
      });
    }
    const updated: Node = { ...node, name, updatedAt: this.clock().toISOString() };
    await this.repo.putNode(updated);
    return updated;
  }

  async move(id: string, parentId: string | null): Promise<Node> {
    const all = await this.repo.listNodes();
    const byId = toMap(all);
    const node = byId.get(id);
    if (!node) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    if (node.parentId === parentId) return node;
    if (parentId === id) {
      throw new KnowTreeError('VALIDATION_FAILED', '不能把节点移到它自己下面');
    }
    if (parentId !== null) {
      if (!byId.has(parentId)) throw new KnowTreeError('NOT_FOUND', '目标上级不存在');
      let cursor: string | null = parentId;
      const seen = new Set<string>();
      while (cursor !== null) {
        if (cursor === id) {
          throw new KnowTreeError('VALIDATION_FAILED', '不能把节点移到它自己的子节点下');
        }
        if (seen.has(cursor)) throw new KnowTreeError('CONFLICT', '节点层级出现循环');
        seen.add(cursor);
        cursor = byId.get(cursor)?.parentId ?? null;
      }
      if (depthOf(byId, parentId) + heightOf(childrenOf(all), id) > MAX_TREE_DEPTH) {
        throw new KnowTreeError('VALIDATION_FAILED', `移动后超过 ${MAX_TREE_DEPTH} 级`);
      }
    }
    if (
      all.some(
        (item) =>
          item.id !== id && item.parentId === parentId && sameName(item.name, node.name),
      )
    ) {
      throw new KnowTreeError('CONFLICT', `目标层级已有同名节点「${node.name}」`);
    }
    const sortOrder =
      all
        .filter((item) => item.parentId === parentId && item.id !== id)
        .reduce((max, item) => Math.max(max, item.sortOrder), -1) + 1;
    const updated: Node = {
      ...node,
      parentId,
      sortOrder,
      updatedAt: this.clock().toISOString(),
    };
    await this.repo.putNode(updated);
    return updated;
  }

  async remove(id: string, options: { moveEntriesTo?: string | null } = {}): Promise<void> {
    const all = await this.repo.listNodes();
    const byId = toMap(all);
    if (!byId.has(id)) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    if (all.some((node) => node.parentId === id)) {
      throw new KnowTreeError('CONFLICT', '先处理子节点，再删除这个节点');
    }
    const target = options.moveEntriesTo ?? null;
    if (target === id) throw new KnowTreeError('VALIDATION_FAILED', '条目不能移到正在删除的节点');
    if (target !== null && !byId.has(target)) {
      throw new KnowTreeError('NOT_FOUND', '目标节点不存在');
    }
    const entries = (await this.repo.listEntries()).filter((entry) => entry.nodeId === id);
    if (entries.length > 0) {
      const timestamp = this.clock().toISOString();
      for (const entry of entries) {
        await this.repo.putEntry({ ...entry, nodeId: target, updatedAt: timestamp });
      }
    }
    await this.repo.deleteNode(id);
  }

  async assignEntry(id: string, nodeId: string | null): Promise<Entry> {
    const entry = await this.repo.getEntry(id);
    if (!entry) throw new KnowTreeError('NOT_FOUND', '条目不存在');
    if (entry.status === 'discarded') {
      throw new KnowTreeError('CONFLICT', '已丢弃条目不能归类');
    }
    if (entry.status !== 'archived') {
      throw new KnowTreeError('CONFLICT', '先存档，再放入知识树');
    }
    if (nodeId !== null && !(await this.repo.getNode(nodeId))) {
      throw new KnowTreeError('NOT_FOUND', '节点不存在');
    }
    if (entry.nodeId === nodeId) return entry;
    const updated: Entry = {
      ...entry,
      nodeId,
      updatedAt: this.clock().toISOString(),
    };
    await this.repo.putEntry(updated);
    return updated;
  }

  async ensurePath(path: readonly string[]): Promise<Node> {
    const names = assertNodePath(path);
    let all = await this.repo.listNodes();
    let parentId: string | null = null;
    let current: Node | null = null;
    for (const name of names) {
      let node = all.find((item) => item.parentId === parentId && sameName(item.name, name));
      if (!node) {
        node = await this.createWith(all, name, parentId, 'ai');
        all = [...all, node];
      }
      current = node;
      parentId = node.id;
    }
    if (!current) throw new KnowTreeError('VALIDATION_FAILED', '节点路径不能为空');
    return current;
  }

  async pathOf(nodeId: string): Promise<string[]> {
    const nodes = await this.repo.listNodes();
    const node = toMap(nodes).get(nodeId);
    if (!node) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    return buildPath(toMap(nodes), node);
  }

  /** 发给 AI 的现有路径；超过上限时只保留 1–2 级，避免 prompt 失控。 */
  async listPaths(): Promise<string[]> {
    const nodes = await this.repo.listNodes();
    const byId = toMap(nodes);
    const paths = nodes.map((node) => buildPath(byId, node).join(' / '));
    const limited = paths.length > MAX_AI_PATHS
      ? paths
          .filter((path) => path.split(' / ').length <= 2)
          .sort((left, right) => left.localeCompare(right, 'zh-CN'))
      : paths;
    return limited.slice(0, MAX_AI_PATHS);
  }

  /** 移动选择器可选的目标：排除自身与全部后代。 */
  async moveTargets(nodeId: string): Promise<Node[]> {
    const nodes = await this.repo.listNodes();
    const excluded = new Set<string>([nodeId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of nodes) {
        if (node.parentId !== null && excluded.has(node.parentId) && !excluded.has(node.id)) {
          excluded.add(node.id);
          changed = true;
        }
      }
    }
    return nodes.filter((node) => !excluded.has(node.id));
  }
}
