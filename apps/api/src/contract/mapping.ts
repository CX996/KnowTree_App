import type { AiEnrichmentDTO, AiNodeSuggestionDTO } from '@knowtree/contract';
import { AppError } from '../lib/errors.js';
import type { EnrichmentResult } from '../services/ai.js';

const NODE_NAME_MAX = 20;
const TAG_MAX = 5;
const TREE_MAX = 200;
const TREE_PATH_MAX = 80;

export interface ContractAiInput {
  title: string;
  text: string;
  sourceType: 'text' | 'link' | 'file';
  tree: string[];
}

function clip(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('') : value;
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function sanitizeKeywords(keywords: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const keyword of keywords) {
    const tag = clip(normalize(keyword).replace(/^#+/, ''), NODE_NAME_MAX);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= TAG_MAX) break;
  }
  return tags;
}

function pathSegments(path: string): string[] {
  return path
    .split('/')
    .map((segment) => clip(normalize(segment), NODE_NAME_MAX))
    .filter(Boolean)
    .slice(0, 3);
}

function nodeFor(
  category: string | null,
  confidence: number,
  tree: string[],
): AiNodeSuggestionDTO | null {
  if (!category) return null;
  const name = pathSegments(category).at(-1) ?? '';
  if (!name) return null;
  const match = tree
    .map(pathSegments)
    .find((segments) => segments.at(-1)?.toLocaleLowerCase() === name.toLocaleLowerCase());
  const path = match && match.length > 0 ? match : [name];
  return {
    path,
    confidence: Math.min(1, Math.max(0, confidence)),
    reason: match
      ? `与现有节点「${path.join(' / ')}」同名或同主题`
      : `现有树中没有「${path[0]}」，建议新建`,
  };
}

/** 把服务端 AI 整理结果收敛成共享契约；不写数据库，也不自动挂节点。 */
export function toContractAiEnrichment(
  result: EnrichmentResult,
  input: ContractAiInput,
): AiEnrichmentDTO {
  const category = result.category?.trim() || null;
  const confidence = Math.min(1, Math.max(0, result.confidence));
  const suggestedAction: AiEnrichmentDTO['suggestedAction'] = !category
    ? 'unsure'
    : confidence >= 0.75
      ? 'archive'
      : 'review';
  const fallback = clip(input.text.replace(/\s+/g, ' ').trim(), 120);
  return {
    summary: clip(result.summary?.trim() || fallback || '暂无摘要', 300),
    tags: sanitizeKeywords(result.keywords),
    valueScore: confidence,
    suggestedAction,
    reason: category
      ? `AI 建议归入「${clip(category, 40)}」（把握度 ${Math.round(confidence * 100)}%）`
      : 'AI 没有给出明确分类，建议人工确认',
    duplicateHint: null,
    node: nodeFor(category, confidence, input.tree),
  };
}

/** 校验并清洗 HTTP 请求体；正文为空时直接返回稳定的 VALIDATION_FAILED。 */
export function parseContractAiInput(body: unknown): ContractAiInput {
  const record = typeof body === 'object' && body !== null
    ? body as Record<string, unknown>
    : {};
  const title = typeof record.title === 'string' ? clip(normalize(record.title), 200) : '';
  const text = typeof record.text === 'string' ? record.text.trim() : '';
  if (!text) {
    throw new AppError('VALIDATION_FAILED', 400, '整理内容不能为空', {
      fields: { text: '请先提供要整理的正文' },
    });
  }
  const sourceType = record.sourceType === 'link' || record.sourceType === 'file'
    ? record.sourceType
    : 'text';
  const tree = Array.isArray(record.tree)
    ? record.tree
      .filter((item): item is string => typeof item === 'string')
      .map((item) => clip(normalize(item), TREE_PATH_MAX))
      .filter(Boolean)
      .slice(0, TREE_MAX)
    : [];
  return { title, text: clip(text, 12000), sourceType, tree };
}
