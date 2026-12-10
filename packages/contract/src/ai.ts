import { KnowTreeError } from './errors.js';
import type {
  AiEnrichmentDTO,
  AiNodeSuggestionDTO,
  AiSuggestionDTO,
} from './types.js';
import { assertNodePath } from './validate.js';

export const AI_MAX_TAGS = 5;
const SUGGESTIONS: readonly AiSuggestionDTO[] = ['archive', 'review', 'discard', 'unsure'];

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function clip(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('') : value;
}

export function sanitizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const tag = clip(item.replace(/^#+/, '').trim(), 20);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= AI_MAX_TAGS) break;
  }
  return tags;
}

export function parseNodeSuggestion(value: unknown): AiNodeSuggestionDTO | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点建议格式不正确');
  }
  const record = value as Record<string, unknown>;
  const rawPath = record.path;
  if (!Array.isArray(rawPath) || rawPath.length === 0 || rawPath.length > 3) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点路径无效');
  }
  const path = assertNodePath(
    rawPath.map((segment) => {
      if (typeof segment !== 'string') {
        throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点路径无效');
      }
      return segment;
    }),
  );
  const confidence =
    typeof record.confidence === 'number' && Number.isFinite(record.confidence)
      ? record.confidence
      : Number.NaN;
  if (!Number.isFinite(confidence)) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点把握度无效');
  }
  return {
    path,
    confidence: Math.min(1, Math.max(0, confidence)),
    reason: clip(text(record.reason), 200),
  };
}

/** 解析 AI 原始返回：无效输入抛 `AI_INVALID_RESPONSE`，未知建议动作退回 `unsure`。 */
export function parseAiEnrichment(value: unknown): AiEnrichmentDTO {
  if (typeof value !== 'object' || value === null) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回格式不正确');
  }
  const raw = value as Record<string, unknown>;
  const summary = text(raw.summary);
  const reason = text(raw.reason);
  const score = typeof raw.valueScore === 'number' ? raw.valueScore : Number.NaN;
  if (!summary || !reason || !Number.isFinite(score)) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回缺少摘要、理由或价值分');
  }
  const suggestion = SUGGESTIONS.includes(raw.suggestedAction as AiSuggestionDTO)
    ? (raw.suggestedAction as AiSuggestionDTO)
    : 'unsure';
  return {
    summary: clip(summary, 300),
    tags: sanitizeTags(raw.tags),
    valueScore: Math.min(1, Math.max(0, score)),
    suggestedAction: suggestion,
    reason: clip(reason, 300),
    duplicateHint: clip(text(raw.duplicateHint), 200) || null,
    node: parseNodeSuggestion(raw.node),
  };
}
