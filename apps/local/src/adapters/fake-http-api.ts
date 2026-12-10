import type { AiEnrichmentDTO } from '@knowtree/contract';

interface FakeCategory {
  id: string;
  name: string;
  parent_id: string | null;
  description: string | null;
  created_at: string;
  updated_at: string;
}

interface FakeEntry {
  id: string;
  category_id: string | null;
  title: string;
  summary: string | null;
  content: string;
  source_url: string | null;
  source_name: string | null;
  source_mime: string | null;
  capture_type: 'web' | 'manual' | 'clip' | 'image' | 'file';
  status: string;
  classification_status: string;
  classification_confidence: number | null;
  suggested_category_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface FakeApi {
  fetchImpl: typeof fetch;
  seedEntry(input: {
    title: string;
    status: 'inbox' | 'archived' | 'discarded';
    nodeId?: string | null;
  }): Promise<string>;
}

export function createFakeApi(): FakeApi {
  const categories: FakeCategory[] = [];
  const entries: FakeEntry[] = [];
  let tick = 0;
  let categorySeq = 0;
  let entrySeq = 0;

  const now = () =>
    new Date(Date.parse('2026-12-10T00:00:00.000Z') + tick++ * 1_000).toISOString();

  const json = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  const failure = (status: number, code: string, message: string) =>
    json({ error: { code, message, requestId: 'fake', retryable: false } }, status);

  const byId = (id: string) => categories.find((item) => item.id === id) ?? null;

  const depthOf = (category: FakeCategory): number => {
    let depth = 1;
    let current: FakeCategory | null = category;
    let guard = 0;
    while (current?.parent_id && guard < 6) {
      current = byId(current.parent_id);
      depth += 1;
      guard += 1;
    }
    return depth;
  };

  const contains = (candidateParentId: string, movingId: string): boolean => {
    let current: FakeCategory | null = byId(candidateParentId);
    let guard = 0;
    while (current && guard < 6) {
      if (current.id === movingId) return true;
      current = current.parent_id ? byId(current.parent_id) : null;
      guard += 1;
    }
    return false;
  };

  const siblingConflict = (name: string, parentId: string | null, excludeId?: string) =>
    categories.some((item) =>
      item.id !== excludeId
      && item.parent_id === parentId
      && item.name.toLocaleLowerCase() === name.toLocaleLowerCase());

  const validateParent = (parentId: string | null, movingId?: string): Response | null => {
    if (!parentId) return null;
    const parent = byId(parentId);
    if (!parent) return failure(400, 'VALIDATION_FAILED', '父分类不存在');
    if (movingId && contains(parentId, movingId)) {
      return failure(400, 'VALIDATION_FAILED', '分类不能移动到自己的子分类下');
    }
    if (depthOf(parent) >= 3) {
      return failure(400, 'VALIDATION_FAILED', '分类最多三级');
    }
    return null;
  };

  const visibleEntries = () => entries.filter((entry) => !entry.deleted_at);

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};

    if (method === 'GET' && path === '/categories') {
      return json([...categories].sort((left, right) => left.name.localeCompare(right.name, 'zh-CN')));
    }

    if (method === 'POST' && path === '/categories') {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) return failure(400, 'VALIDATION_FAILED', '分类名称不能为空');
      const parentId = typeof body.parent_id === 'string' && body.parent_id ? body.parent_id : null;
      const invalid = validateParent(parentId);
      if (invalid) return invalid;
      if (siblingConflict(name, parentId)) return failure(409, 'CONFLICT', '同一级下已存在同名分类');
      const timestamp = now();
      const category: FakeCategory = {
        id: `cat-${++categorySeq}`,
        name,
        parent_id: parentId,
        description: null,
        created_at: timestamp,
        updated_at: timestamp,
      };
      categories.push(category);
      return json(category, 201);
    }

    const categoryMatch = path.match(/^\/categories\/([^/]+)$/);
    if (categoryMatch && method === 'PATCH') {
      const category = byId(decodeURIComponent(categoryMatch[1]!));
      if (!category) return failure(404, 'NOT_FOUND', '分类不存在');
      const nextName = typeof body.name === 'string' ? body.name.trim() : category.name;
      const nextParent = body.parent_id === undefined
        ? category.parent_id
        : (typeof body.parent_id === 'string' && body.parent_id ? body.parent_id : null);
      if (body.name !== undefined || body.parent_id !== undefined) {
        if (!nextName) return failure(400, 'VALIDATION_FAILED', '分类名称不能为空');
        const invalid = validateParent(nextParent, category.id);
        if (invalid) return invalid;
        if (siblingConflict(nextName, nextParent, category.id)) {
          return failure(409, 'CONFLICT', '同一级下已存在同名分类');
        }
      }
      if (typeof body.name === 'string') category.name = nextName;
      if (body.parent_id !== undefined) category.parent_id = nextParent;
      category.updated_at = now();
      return json(category);
    }

    if (categoryMatch && method === 'DELETE') {
      const id = decodeURIComponent(categoryMatch[1]!);
      const category = byId(id);
      if (!category) return failure(404, 'NOT_FOUND', '分类不存在');
      if (categories.some((item) => item.parent_id === id)) {
        return failure(409, 'CONFLICT', '分类下还有子分类');
      }
      if (visibleEntries().some((entry) => entry.category_id === id)) {
        return failure(409, 'CONFLICT', '分类下还有条目');
      }
      categories.splice(categories.indexOf(category), 1);
      return json({ deleted: true });
    }

    if (method === 'GET' && path === '/entries') {
      const categoryId = url.searchParams.get('category_id');
      const query = url.searchParams.get('q');
      const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
      const size = Math.max(1, Math.min(100, Number(url.searchParams.get('size') ?? 20)));
      const filtered = visibleEntries()
        .filter((entry) => !categoryId || entry.category_id === categoryId)
        .filter((entry) => !query || entry.title.includes(query) || entry.content.includes(query))
        .sort((left, right) => right.created_at.localeCompare(left.created_at));
      return json(filtered.slice((page - 1) * size, page * size));
    }

    const entryMatch = path.match(/^\/entries\/([^/]+)$/);
    if (entryMatch && method === 'GET') {
      const entry = visibleEntries().find((item) => item.id === decodeURIComponent(entryMatch[1]!));
      return entry ? json(entry) : failure(404, 'NOT_FOUND', '条目不存在');
    }

    if (entryMatch && method === 'PATCH') {
      const entry = visibleEntries().find((item) => item.id === decodeURIComponent(entryMatch[1]!));
      if (!entry) return failure(404, 'NOT_FOUND', '条目不存在');
      if (body.category_id !== undefined) {
        if (body.category_id !== null) {
          if (typeof body.category_id !== 'string' || !byId(body.category_id)) {
            return failure(400, 'VALIDATION_FAILED', '分类不存在');
          }
          entry.category_id = body.category_id;
          entry.classification_status = 'auto';
          entry.classification_confidence = 1;
        } else {
          entry.category_id = null;
          entry.classification_status = 'uncategorized';
          entry.classification_confidence = null;
        }
      }
      entry.updated_at = now();
      return json(entry);
    }

    if (method === 'GET' && path === '/ai/status') {
      return json({
        configured: false,
        mode: 'fallback',
        chatModel: 'fake-model',
        embeddingModel: null,
        embeddingDimension: 1024,
      });
    }

    if (method === 'POST' && path === '/ai/enrich') {
      const result: AiEnrichmentDTO = {
        summary: '假 API 摘要',
        tags: ['测试'],
        valueScore: 0.5,
        suggestedAction: 'review',
        reason: '假 API 理由',
        duplicateHint: null,
        node: null,
      };
      return json(result);
    }

    return failure(404, 'NOT_FOUND', `未实现: ${method} ${path}`);
  }) as typeof fetch;

  return {
    fetchImpl,
    async seedEntry(input) {
      const timestamp = now();
      const id = `entry-${++entrySeq}`;
      const status = input.status === 'archived'
        ? 'classified'
        : input.status === 'discarded' ? 'failed' : 'pending';
      entries.push({
        id,
        category_id: input.nodeId ?? null,
        title: input.title,
        summary: null,
        content: `${input.title} 的正文`,
        source_url: null,
        source_name: null,
        source_mime: null,
        capture_type: 'manual',
        status,
        classification_status: input.status === 'archived' ? 'auto' : 'uncategorized',
        classification_confidence: input.status === 'archived' ? 1 : null,
        suggested_category_id: null,
        created_at: timestamp,
        updated_at: timestamp,
        deleted_at: input.status === 'discarded' ? timestamp : null,
      });
      return id;
    },
  };
}
