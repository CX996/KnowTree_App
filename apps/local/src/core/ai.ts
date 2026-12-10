import {
  AI_MAX_TAGS,
  parseAiEnrichment as parseContractEnrichment,
  sanitizeTags,
  type AiEnrichmentDTO,
} from '@knowtree/contract';
import type { AiSuggestion } from './types';

export const AI_MODEL = 'deepseek-flash';
export { AI_MAX_TAGS, sanitizeTags };
export const AI_MAX_TEXT = 6_000;

export type AiErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_TIMEOUT'
  | 'AI_INVALID_RESPONSE'
  | 'AI_REQUEST_FAILED';

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
    readonly status = 0,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export type AiEnrichment = AiEnrichmentDTO;

/** 本地保留 AiError，让既有 UI 与代理的错误分支不需要改类型。 */
export function parseAiEnrichment(value: unknown): AiEnrichment {
  try {
    return parseContractEnrichment(value);
  } catch (error) {
    throw new AiError(
      'AI_INVALID_RESPONSE',
      error instanceof Error ? error.message : 'AI 返回格式不正确',
    );
  }
}

function clip(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('') : value;
}

const TAG_RULES: Array<[RegExp, string]> = [
  [/知识|笔记|收藏|收件箱/, '知识管理'],
  [/手机|移动|Android|iOS/i, '移动端'],
  [/模型|提示词|DeepSeek|\bAI\b/i, 'AI'],
  [/产品|用户|需求|场景/, '产品'],
  [/代码|开发|工程|架构|TypeScript|SQL/i, '开发'],
  [/阅读|文章|书|写作/, '阅读'],
  [/工作|效率|时间|流程/, '效率'],
  [/健康|运动|睡眠/, '健康'],
];

function mockTags(title: string, body: string): string[] {
  const source = `${title}\n${body}`;
  const tags = TAG_RULES.filter(([pattern]) => pattern.test(source)).map(([, tag]) => tag);
  if (!tags.length) tags.push('待整理');
  return tags.slice(0, AI_MAX_TAGS);
}

/**
 * 模拟 AI：只在没有真实 Key 时使用，结果必须由界面明确标注“模拟 AI”。
 * 它永远不改变条目状态，只给建议；也不猜测节点。
 */
export function mockEnrichment(input: { title: string; text: string }): AiEnrichment {
  const body = input.text.replace(/\s+/g, ' ').trim();
  const plain = body || input.title.trim() || '（无内容）';
  const clipped = clip(plain, 110);
  const summary = clipped === plain ? plain : `${clipped}…`;
  const isShort = body.length < 20;
  const isLong = body.length >= 400;
  const suggestion: AiSuggestion = isShort ? 'discard' : isLong ? 'archive' : 'review';
  const score = isShort ? 0.12 : isLong ? 0.82 : 0.62;
  return {
    summary,
    tags: mockTags(input.title, body),
    valueScore: score,
    suggestedAction: suggestion,
    reason: isShort
      ? '内容很短，信息量有限；这只是建议，是否丢弃由你决定。'
      : isLong
        ? '内容较长，包含可复用的信息，建议存档后进入回顾。'
        : '内容有明确主题，建议存档或稍后回顾。',
    duplicateHint: null,
    node: null,
  };
}
