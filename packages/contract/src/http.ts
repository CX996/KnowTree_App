import { parseAiEnrichment } from './ai.js';
import { KnowTreeError, type KnowTreeErrorCode } from './errors.js';
import type {
  AiEnrichInputDTO,
  AiEnrichmentDTO,
  AiStatusDTO,
  AiStatusValueDTO,
  CaptureTypeDTO,
  EntryDTO,
  EntryFilterDTO,
  EntrySourceTypeDTO,
  EntryStatusDTO,
  EntrySummaryDTO,
  NodeDTO,
  NodeListDTO,
} from './types.js';
import type { KnowTreeApi } from './api.js';
import { assertNodeName } from './validate.js';

export interface HttpApiOptions {
  /** 例如 https://example.com/api/v1，末尾斜杠会被去掉。 */
  baseUrl: string;
  /** Supabase access token，按现有约定放在 x-session 头。 */
  session: string;
  fetchImpl?: typeof fetch;
}

interface ApiCategory {
  id: string;
  name: string;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
}

interface ApiEntry {
  id: string;
  category_id: string | null;
  title: string;
  summary: string | null;
  content: string;
  source_url: string | null;
  source_name: string | null;
  source_mime: string | null;
  capture_type: string;
  status: string;
  classification_status: string;
  classification_confidence: number | null;
  suggested_category_id: string | null;
  created_at: string;
  updated_at: string;
}

interface ApiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    retryable?: boolean;
    fields?: Record<string, string>;
  };
}

const ARCHIVED_STATUSES = new Set(['classified', 'linked']);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function integer(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
}

function entryStatus(entry: ApiEntry): EntryStatusDTO {
  return ARCHIVED_STATUSES.has(entry.status) ? 'archived' : 'inbox';
}

function sourceType(entry: ApiEntry): EntrySourceTypeDTO {
  if (entry.capture_type === 'image' || entry.capture_type === 'file') return 'file';
  if (entry.capture_type === 'web' || entry.capture_type === 'clip') {
    return entry.source_url ? 'link' : 'text';
  }
  return 'text';
}

function captureType(entry: ApiEntry): CaptureTypeDTO {
  if (entry.capture_type === 'image') return 'image';
  if (entry.capture_type === 'file') {
    const mime = entry.source_mime ?? '';
    const name = entry.source_name ?? '';
    if (/pdf/i.test(mime) || /\.pdf$/i.test(name)) return 'pdf';
    if (/wordprocessingml|docx/i.test(mime) || /\.docx$/i.test(name)) return 'docx';
    return 'text';
  }
  if (entry.capture_type === 'web' || entry.capture_type === 'clip') return 'link';
  return 'text';
}

function aiStatus(entry: ApiEntry): AiStatusValueDTO {
  if (entry.status === 'failed') return 'error';
  if (entry.classification_status === 'auto') return 'done';
  if (entry.classification_status === 'pending_review') return 'pending';
  return 'none';
}

function toSummary(entry: ApiEntry): EntrySummaryDTO {
  return {
    id: entry.id,
    title: entry.title,
    summary: entry.summary,
    tags: [],
    status: entryStatus(entry),
    nodeId: entry.category_id,
    sourceUrl: entry.source_url,
    sourceType: sourceType(entry),
    savedAt: entry.created_at,
    updatedAt: entry.updated_at,
  };
}

function toEntry(entry: ApiEntry): EntryDTO {
  const archived = entryStatus(entry) === 'archived';
  return {
    ...toSummary(entry),
    content: entry.content,
    previewHtml: null,
    captureType: captureType(entry),
    aiStatus: aiStatus(entry),
    aiScore: entry.classification_confidence,
    aiSuggestion: null,
    aiReason: null,
    aiNodeSuggestion: null,
    archivedAt: archived ? entry.updated_at : null,
    reviewExcluded: false,
  };
}

function toNode(category: ApiCategory, entryCount: number, sortOrder: number): NodeDTO {
  return {
    id: category.id,
    parentId: category.parent_id,
    name: category.name,
    sortOrder,
    origin: 'manual',
    entryCount,
    createdAt: category.created_at,
    updatedAt: category.updated_at,
  };
}

function buildNodeList(categories: ApiCategory[], entries: ApiEntry[]): NodeListDTO {
  const archived = entries.filter((entry) => entryStatus(entry) === 'archived');
  const counts = new Map<string, number>();
  for (const entry of archived) {
    if (entry.category_id) {
      counts.set(entry.category_id, (counts.get(entry.category_id) ?? 0) + 1);
    }
  }
  const ids = new Set(categories.map((category) => category.id));
  const groups = new Map<string, ApiCategory[]>();
  for (const category of categories) {
    const parentKey = category.parent_id && ids.has(category.parent_id) ? category.parent_id : '';
    const group = groups.get(parentKey) ?? [];
    group.push(category);
    groups.set(parentKey, group);
  }
  for (const group of groups.values()) {
    group.sort((left, right) =>
      left.created_at.localeCompare(right.created_at) || left.name.localeCompare(right.name, 'zh-CN'));
  }
  const nodes: NodeDTO[] = [];
  const visit = (parentKey: string) => {
    const children = groups.get(parentKey) ?? [];
    children.forEach((category, index) => {
      nodes.push(toNode(category, counts.get(category.id) ?? 0, index));
      visit(category.id);
    });
  };
  visit('');
  return {
    nodes,
    unclassifiedCount: archived.filter((entry) => !entry.category_id).length,
  };
}

function mapErrorCode(code: unknown): KnowTreeErrorCode {
  switch (code) {
    case 'VALIDATION_FAILED':
    case 'NOT_FOUND':
    case 'CONFLICT':
    case 'AI_TIMEOUT':
    case 'AI_INVALID_RESPONSE':
    case 'AI_REQUEST_FAILED':
    case 'NETWORK_UNAVAILABLE':
    case 'SERVER_ERROR':
      return code;
    case 'AI_UNAVAILABLE':
      return 'AI_REQUEST_FAILED';
    default:
      return 'SERVER_ERROR';
  }
}

function toHttpError(body: unknown, status: number): KnowTreeError {
  const envelope = typeof body === 'object' && body !== null
    ? body as ApiErrorEnvelope
    : {};
  const error = envelope.error;
  const message = typeof error?.message === 'string' && error.message
    ? error.message
    : `请求失败（${status}）`;
  return new KnowTreeError(mapErrorCode(error?.code), message, {
    status,
    retryable: error?.retryable,
    fields: error?.fields,
  });
}

/** 现有 /api/v1 的参考客户端：只做 HTTP + snake_case → camelCase 映射，不含业务规则。 */
export function createHttpApi(options: HttpApiOptions): KnowTreeApi {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const session = options.session.trim();
  if (!baseUrl) throw new KnowTreeError('VALIDATION_FAILED', '缺少 API 地址');
  if (!session) throw new KnowTreeError('VALIDATION_FAILED', '缺少登录会话');
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers: {
          'x-session': session,
          ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch {
      throw new KnowTreeError('NETWORK_UNAVAILABLE', '网络连接不可用，请检查网络后重试');
    }
    const raw = await response.text();
    let body: unknown = null;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        if (response.ok) {
          throw new KnowTreeError('SERVER_ERROR', '服务返回格式不正确', { retryable: true });
        }
      }
    }
    if (!response.ok) throw toHttpError(body, response.status);
    return body as T;
  }

  async function listCategories(): Promise<ApiCategory[]> {
    return request<ApiCategory[]>('/categories');
  }

  async function listAllEntries(options: { categoryId?: string; q?: string } = {}): Promise<ApiEntry[]> {
    const size = 100;
    const all: ApiEntry[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const search = new URLSearchParams({ page: String(page), size: String(size) });
      if (options.categoryId) search.set('category_id', options.categoryId);
      if (options.q) search.set('q', options.q);
      const batch = await request<ApiEntry[]>(`/entries?${search.toString()}`);
      all.push(...batch);
      if (batch.length < size) break;
    }
    return all;
  }

  async function listing(): Promise<NodeListDTO> {
    const [categories, entries] = await Promise.all([listCategories(), listAllEntries()]);
    return buildNodeList(categories, entries);
  }

  async function nodeOrThrow(id: string): Promise<ApiCategory> {
    const categories = await listCategories();
    const category = categories.find((item) => item.id === id);
    if (!category) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    return category;
  }

  return {
    nodes: {
      async list() {
        return listing();
      },
      async create(input) {
        const name = assertNodeName(input.name);
        const created = await request<ApiCategory>('/categories', {
          method: 'POST',
          body: JSON.stringify({ name, parent_id: input.parentId }),
        });
        return (await listing()).nodes.find((node) => node.id === created.id)
          ?? toNode(created, 0, 0);
      },
      async rename(id, name) {
        const nextName = assertNodeName(name);
        const updated = await request<ApiCategory>(`/categories/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: nextName }),
        });
        return (await listing()).nodes.find((node) => node.id === updated.id)
          ?? toNode(updated, 0, 0);
      },
      async move(id, parentId) {
        const updated = await request<ApiCategory>(`/categories/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ parent_id: parentId }),
        });
        return (await listing()).nodes.find((node) => node.id === updated.id)
          ?? toNode(updated, 0, 0);
      },
      async remove(id, options = {}) {
        const categories = await listCategories();
        if (!categories.some((category) => category.id === id)) {
          throw new KnowTreeError('NOT_FOUND', '节点不存在');
        }
        if (categories.some((category) => category.parent_id === id)) {
          throw new KnowTreeError('CONFLICT', '请先处理子节点');
        }
        const target = options.moveEntriesTo ?? null;
        if (target === id) {
          throw new KnowTreeError('VALIDATION_FAILED', '条目不能移动到正在删除的节点');
        }
        if (target !== null && !categories.some((category) => category.id === target)) {
          throw new KnowTreeError('NOT_FOUND', '目标节点不存在');
        }
        const entries = await listAllEntries({ categoryId: id });
        for (const entry of entries) {
          await request<ApiEntry>(`/entries/${encodeURIComponent(entry.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ category_id: target }),
          });
        }
        await request<{ deleted?: boolean }>(`/categories/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
      },
    },
    entries: {
      async list(filter: EntryFilterDTO) {
        const limit = clamp(integer(filter.limit, 200), 0, 200);
        const offset = Math.max(0, integer(filter.offset, 0));
        const entries = await listAllEntries({ q: filter.query?.trim() || undefined });
        return entries
          .filter((entry) => !filter.status || entryStatus(entry) === filter.status)
          .filter((entry) => filter.nodeId === undefined || entry.category_id === filter.nodeId)
          .sort((left, right) => right.created_at.localeCompare(left.created_at))
          .slice(offset, offset + limit)
          .map(toSummary);
      },
      async get(id) {
        return toEntry(await request<ApiEntry>(`/entries/${encodeURIComponent(id)}`));
      },
      async assignNode(id, nodeId) {
        const entry = await request<ApiEntry>(`/entries/${encodeURIComponent(id)}`);
        if (entryStatus(entry) !== 'archived') {
          throw new KnowTreeError('CONFLICT', '只有已归档的条目才能放入知识树');
        }
        if (nodeId !== null) await nodeOrThrow(nodeId);
        const updated = await request<ApiEntry>(`/entries/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ category_id: nodeId }),
        });
        return toEntry(updated);
      },
    },
    ai: {
      async status(): Promise<AiStatusDTO> {
        const body = await request<{ configured?: unknown; chatModel?: unknown }>('/ai/status');
        const configured = body.configured === true;
        return {
          configured,
          model: typeof body.chatModel === 'string' && body.chatModel.trim()
            ? body.chatModel.trim()
            : 'rules',
          baseUrl: '',
          mode: configured ? 'real' : 'mock',
        };
      },
      async enrich(input: AiEnrichInputDTO): Promise<AiEnrichmentDTO> {
        return parseAiEnrichment(await request('/ai/enrich', {
          method: 'POST',
          body: JSON.stringify(input),
        }));
      },
    },
  };
}
