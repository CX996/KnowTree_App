import { parseNodeSuggestion } from '@knowtree/contract';
import type {
  AiStatus,
  AiSuggestion,
  CaptureType,
  Entry,
  EntrySourceType,
  EntryStatus,
  FetchStatus,
} from './types';

type AnyRecord = Record<string, unknown>;

const CAPTURE_TYPES: readonly CaptureType[] = ['text', 'link', 'image', 'pdf', 'docx'];
const ENTRY_STATUSES: readonly EntryStatus[] = ['inbox', 'archived', 'discarded'];
const SOURCE_TYPES: readonly EntrySourceType[] = ['text', 'link', 'file'];
const FETCH_STATUSES: readonly FetchStatus[] = ['none', 'pending', 'done', 'error'];
const AI_STATUSES: readonly AiStatus[] = ['none', 'pending', 'done', 'error', 'mock'];
const AI_SUGGESTIONS: readonly AiSuggestion[] = ['archive', 'review', 'discard', 'unsure'];

function asRecord(value: unknown): AnyRecord | null {
  return typeof value === 'object' && value !== null ? (value as AnyRecord) : null;
}

function pick(record: AnyRecord, ...keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  return null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
}

function asList<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

export function captureTypeForSource(sourceType: EntrySourceType): CaptureType {
  if (sourceType === 'link') return 'link';
  if (sourceType === 'file') return 'docx';
  return 'text';
}

function parseTags(value: unknown): string[] {
  let raw: unknown = value;
  if (typeof value === 'string') {
    try {
      raw = JSON.parse(value);
    } catch {
      raw = [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 8);
}

function parseAiNodeSuggestion(value: unknown): Entry['aiNodeSuggestion'] {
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

/**
 * 把 IndexedDB 或旧导出里的记录补成当前 Entry。
 * 旧记录没有 status 时按“已存档”处理；旧 archivedAt 非空时默认排除回顾，
 * 保持升级前的行为不变。
 */
export function normalizeStoredEntry(raw: unknown): Entry | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = asText(record.id);
  if (!id) return null;

  const sourceType = asList(record.sourceType, SOURCE_TYPES) ?? 'text';
  const archivedAt = asText(record.archivedAt) ?? asText(record.archived_at);
  const createdAt = asText(record.createdAt) ?? new Date(0).toISOString();
  const content = asText(record.content) ?? '';

  return {
    id,
    title: asText(record.title) || '未命名',
    content,
    previewHtml: asText(record.previewHtml),
    sourceUrl: asText(record.sourceUrl),
    sourceType,
    status: asList(record.status, ENTRY_STATUSES) ?? 'archived',
    captureType: asList(record.captureType, CAPTURE_TYPES) ?? captureTypeForSource(sourceType),
    savedAt: asText(record.savedAt) ?? archivedAt ?? createdAt,
    discardedAt: asText(record.discardedAt),
    reviewExcluded: asBoolean(record.reviewExcluded) ?? archivedAt !== null,
    sourceApp: asText(record.sourceApp),
    rawContent: asText(record.rawContent) ?? content,
    fileName: asText(record.fileName),
    mimeType: asText(record.mimeType),
    contentHash: asText(record.contentHash),
    canonicalUrl: asText(record.canonicalUrl),
    duplicateOf: asText(record.duplicateOf),
    fetchStatus: asList(record.fetchStatus, FETCH_STATUSES) ?? 'none',
    fetchError: asText(record.fetchError),
    aiStatus: asList(record.aiStatus, AI_STATUSES) ?? 'none',
    aiSummary: asText(record.aiSummary),
    aiTags: parseTags(record.aiTags),
    aiScore: asNumber(record.aiScore),
    aiSuggestion: asList(record.aiSuggestion, AI_SUGGESTIONS),
    aiReason: asText(record.aiReason),
    aiModel: asText(record.aiModel),
    aiUpdatedAt: asText(record.aiUpdatedAt),
    aiDuplicateHint: asText(record.aiDuplicateHint),
    nodeId: asText(record.nodeId) || asText(record.node_id) || null,
    aiNodeSuggestion: parseAiNodeSuggestion(
      pick(record, 'aiNodeSuggestion', 'ai_node', 'ai_node_json'),
    ),
    manualEditedAt: asText(record.manualEditedAt),
    createdAt,
    updatedAt: asText(record.updatedAt) ?? createdAt,
    lastServedAt: asText(record.lastServedAt),
    lastCompletedAt: asText(record.lastCompletedAt),
    reviewCount: asNumber(record.reviewCount) ?? 0,
    weight: asNumber(record.weight) ?? 1,
    archivedAt,
  };
}

export function archiveEntryRecord(entry: Entry, nowIso: string): Entry {
  if (entry.status === 'discarded') throw new Error('先撤销丢弃，再存档');
  if (entry.status === 'archived') return entry;
  return {
    ...entry,
    status: 'archived',
    archivedAt: nowIso,
    discardedAt: null,
    updatedAt: nowIso,
  };
}

export function discardEntryRecord(entry: Entry, nowIso: string): Entry {
  if (entry.status === 'discarded') return entry;
  return {
    ...entry,
    status: 'discarded',
    discardedAt: nowIso,
    updatedAt: nowIso,
  };
}

export function restoreEntryRecord(entry: Entry, nowIso: string): Entry {
  if (entry.status !== 'discarded') return entry;
  return {
    ...entry,
    status: entry.archivedAt ? 'archived' : 'inbox',
    discardedAt: null,
    updatedAt: nowIso,
  };
}

export function setReviewExcludedRecord(
  entry: Entry,
  excluded: boolean,
  nowIso: string,
): Entry {
  if (entry.status !== 'archived') throw new Error('只有已存档条目能切换回顾');
  return { ...entry, reviewExcluded: excluded, updatedAt: nowIso };
}

export function isReviewEligible(entry: Entry): boolean {
  return entry.status === 'archived' && !entry.reviewExcluded;
}

export type InboxFilter = 'all' | 'pending' | 'duplicate' | 'ai-error';

export function filterInbox(entries: Entry[], filter: InboxFilter): Entry[] {
  const inbox = entries.filter((entry) => entry.status === 'inbox');
  if (filter === 'pending') return inbox.filter((entry) => entry.aiStatus === 'none');
  if (filter === 'duplicate') return inbox.filter((entry) => entry.duplicateOf !== null);
  if (filter === 'ai-error') return inbox.filter((entry) => entry.aiStatus === 'error');
  return inbox;
}

export function sortInbox(entries: Entry[]): Entry[] {
  return [...entries].sort((left, right) => {
    const leftScore = left.aiScore ?? -1;
    const rightScore = right.aiScore ?? -1;
    if (leftScore !== rightScore) return rightScore - leftScore;
    return right.createdAt.localeCompare(left.createdAt);
  });
}
