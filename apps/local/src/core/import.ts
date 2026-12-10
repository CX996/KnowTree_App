import { parseNodeSuggestion } from '@knowtree/contract';
import type {
  AiStatus,
  AiSuggestion,
  CaptureType,
  Entry,
  EntrySourceType,
  EntryStatus,
  FetchStatus,
  Node,
} from './types';
import { parseIsoOrNull } from './date';
import { sanitizeTags } from './ai';

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function parseTagsInput(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

function deriveTitle(content: string): string {
  const firstLine = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return (firstLine ?? '').slice(0, 160);
}

const SOURCE_TYPES: readonly EntrySourceType[] = ['text', 'link', 'file'];
const STATUSES: readonly EntryStatus[] = ['inbox', 'archived', 'discarded'];
const CAPTURE_TYPES: readonly CaptureType[] = ['text', 'link', 'image', 'pdf', 'docx'];
const FETCH_STATUSES: readonly FetchStatus[] = ['none', 'pending', 'done', 'error'];
const AI_STATUSES: readonly AiStatus[] = ['none', 'pending', 'done', 'error', 'mock'];
const SUGGESTIONS: readonly AiSuggestion[] = ['archive', 'review', 'discard', 'unsure'];

function mapCaptureType(
  raw: unknown,
  sourceUrl: string | null,
  mimeType: string | null,
): CaptureType {
  const value = asString(raw);
  if (value === 'web') return 'link';
  if (value === 'clip') return sourceUrl ? 'link' : 'text';
  if (value === 'manual') return 'text';
  if (value === 'file') {
    if (mimeType === 'application/pdf') return 'pdf';
    if (mimeType?.startsWith('image/')) return 'image';
    return 'docx';
  }
  return oneOf(value, CAPTURE_TYPES) ?? (sourceUrl ? 'link' : 'text');
}

function mapSourceType(raw: unknown, captureType: CaptureType): EntrySourceType {
  const explicit = oneOf(raw, SOURCE_TYPES);
  if (explicit) return explicit;
  if (captureType === 'link') return 'link';
  if (captureType === 'image' || captureType === 'pdf' || captureType === 'docx') return 'file';
  return 'text';
}

function parseImportedNodeSuggestion(value: unknown): Entry['aiNodeSuggestion'] {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  try {
    return parseNodeSuggestion(value);
  } catch {
    return null;
  }
}

/** 把旧版 KnowTree 导出或 v2 导出的一条记录映射到本地模型。 */
export function normalizeLegacyEntry(
  raw: unknown,
  now: Date,
  idFactory: () => string,
): Entry | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  const content = asString(record.content) || asString(record.summary);
  const sourceUrl = asString(record.source_url) || null;
  const title = asString(record.title) || deriveTitle(content);
  if (!title && !content && !sourceUrl) return null;

  const createdAt = parseIsoOrNull(record.created_at) ?? now.toISOString();
  const updatedAt = parseIsoOrNull(record.updated_at) ?? createdAt;
  const explicitStatus = oneOf(record.status, STATUSES);
  const deletedAt = parseIsoOrNull(record.deleted_at);
  const discardedAt = parseIsoOrNull(record.discarded_at) ?? deletedAt;
  const status: EntryStatus = explicitStatus ?? (discardedAt ? 'discarded' : 'archived');
  // v0.1 没有 status/archived_at：导入为已存档但保持旧版回顾资格（reviewExcluded 为 false）。
  // 只有 v2 明确 status: 'archived' 且缺 archived_at 时才用创建时间兜底。
  const archivedAt =
    parseIsoOrNull(record.archived_at)
    ?? (explicitStatus === 'archived' ? (deletedAt ?? createdAt) : null);
  const mimeType = asString(record.mime_type) || null;
  const captureType = mapCaptureType(record.capture_type, sourceUrl, mimeType);
  const sourceType = mapSourceType(record.source_type, captureType);
  const rawTags = record.ai_tags ?? record.tags;

  return {
    id: asString(record.id) || idFactory(),
    title: (title || '未命名').slice(0, 200),
    content: content || sourceUrl || '',
    previewHtml: asString(record.preview_html) || null,
    sourceUrl,
    sourceType,
    status,
    captureType,
    savedAt: parseIsoOrNull(record.saved_at) ?? archivedAt ?? createdAt,
    discardedAt,
    reviewExcluded:
      asBoolean(record.review_excluded) ?? (explicitStatus === 'archived' && archivedAt !== null),
    sourceApp: asString(record.source_app) || null,
    rawContent: asString(record.raw_content) || content || null,
    fileName: asString(record.file_name) || null,
    mimeType,
    contentHash: asString(record.content_hash) || null,
    canonicalUrl: asString(record.canonical_url) || null,
    duplicateOf: asString(record.duplicate_of) || null,
    fetchStatus: oneOf(record.fetch_status, FETCH_STATUSES) ?? 'none',
    fetchError: asString(record.fetch_error) || null,
    aiStatus: oneOf(record.ai_status, AI_STATUSES) ?? 'none',
    aiSummary: asString(record.ai_summary) || null,
    aiTags: sanitizeTags(parseTagsInput(rawTags)),
    aiScore:
      record.ai_score === null || record.ai_score === undefined
        ? null
        : Number.isFinite(Number(record.ai_score))
          ? Number(record.ai_score)
          : null,
    aiSuggestion: oneOf(record.ai_suggestion, SUGGESTIONS),
    aiReason: asString(record.ai_reason) || null,
    aiModel: asString(record.ai_model) || null,
    aiUpdatedAt: parseIsoOrNull(record.ai_updated_at),
    aiDuplicateHint: asString(record.ai_duplicate_hint) || null,
    nodeId: asString(record.node_id) || asString(record.nodeId) || null,
    aiNodeSuggestion: parseImportedNodeSuggestion(
      record.ai_node ?? record.aiNodeSuggestion ?? record.ai_node_json,
    ),
    manualEditedAt: parseIsoOrNull(record.manual_edited_at),
    createdAt,
    updatedAt,
    lastServedAt: parseIsoOrNull(record.last_served_at) ?? parseIsoOrNull(record.last_recalled_at),
    lastCompletedAt: parseIsoOrNull(record.last_completed_at),
    reviewCount: Math.max(
      0,
      Math.floor(asNumber(record.review_count ?? record.recall_count, 0)),
    ),
    weight: Math.max(0.1, asNumber(record.weight, 1)),
    archivedAt,
  };
}

/** 导入节点：名称、层级和来源做最小校验，非法记录返回 null。 */
export function normalizeImportedNode(
  raw: unknown,
  now: Date,
  idFactory: () => string,
): Node | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const name = asString(record.name).slice(0, 20);
  if (!name) return null;
  const createdAt = parseIsoOrNull(record.created_at) ?? now.toISOString();
  return {
    id: asString(record.id) || idFactory(),
    parentId: asString(record.parent_id) || asString(record.parentId) || null,
    name,
    sortOrder: Math.max(0, Math.floor(asNumber(record.sort_order ?? record.sortOrder, 0))),
    origin: oneOf(record.origin, ['manual', 'ai'] as const) ?? 'manual',
    createdAt,
    updatedAt: parseIsoOrNull(record.updated_at) ?? createdAt,
  };
}

function depthWithin(node: Node, byId: Map<string, Node>): number {
  let depth = 1;
  let cursor = node;
  const seen = new Set<string>([node.id]);
  while (cursor.parentId) {
    const parent = byId.get(cursor.parentId);
    // 缺失父节点按一级处理；循环引用直接判为超深并丢弃。
    if (!parent) return depth;
    if (seen.has(parent.id)) return Number.POSITIVE_INFINITY;
    seen.add(parent.id);
    depth += 1;
    cursor = parent;
  }
  return depth;
}

export interface ImportedExport {
  entries: Entry[];
  nodes: Node[];
  total: number;
  skipped: number;
  nodesSkipped: number;
}

export function importLegacyExport(
  text: string,
  now: Date = new Date(),
  idFactory: () => string = () => crypto.randomUUID(),
): ImportedExport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('不是有效的 JSON 文件');
  }

  const version =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? Number((parsed as { version?: unknown }).version)
      : Number.NaN;
  if (Number.isFinite(version) && version > 3) {
    throw new Error('导出文件版本过新，请升级知树后再导入');
  }

  const rawEntries = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown }).entries)
      ? ((parsed as { entries: unknown[] }).entries)
      : null;

  if (!rawEntries) throw new Error('文件里没有 entries 数组');

  const rawNodes =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    && Array.isArray((parsed as { nodes?: unknown }).nodes)
      ? ((parsed as { nodes: unknown[] }).nodes)
      : [];
  const parsedNodes: Node[] = [];
  const nodeIds = new Set<string>();
  let nodesSkipped = 0;
  for (const raw of rawNodes) {
    const node = normalizeImportedNode(raw, now, idFactory);
    if (!node || nodeIds.has(node.id)) {
      nodesSkipped += 1;
      continue;
    }
    nodeIds.add(node.id);
    parsedNodes.push(node);
  }
  const nodeById = new Map(parsedNodes.map((node) => [node.id, node]));
  const nodes = parsedNodes
    .filter((node) => depthWithin(node, nodeById) <= 3)
    .map((node) =>
      node.parentId && nodeById.has(node.parentId) ? node : { ...node, parentId: null },
    )
    .sort((left, right) => depthWithin(left, nodeById) - depthWithin(right, nodeById));
  nodesSkipped += parsedNodes.length - nodes.length;

  const seen = new Set<string>();
  const entries: Entry[] = [];
  let skipped = 0;

  for (const raw of rawEntries) {
    const entry = normalizeLegacyEntry(raw, now, idFactory);
    if (!entry || seen.has(entry.id)) {
      skipped += 1;
      continue;
    }
    seen.add(entry.id);
    entries.push(entry);
  }

  return { entries, nodes, total: rawEntries.length, skipped, nodesSkipped };
}
