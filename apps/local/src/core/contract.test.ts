import { describe, expect, it } from 'vitest';
import {
  KnowTreeError,
  assertNodeName,
  assertNodePath,
  parseAiEnrichment,
  sanitizeTags,
} from '@knowtree/contract';

function errorOf(run: () => unknown): KnowTreeError {
  try {
    run();
  } catch (error) {
    if (error instanceof KnowTreeError) return error;
    throw error;
  }
  throw new Error('expected KnowTreeError');
}

describe('契约校验', () => {
  it('节点名去空格并限制 1–20 字符、不能含斜杠', () => {
    expect(assertNodeName('  技术  ')).toBe('技术');
    expect(assertNodeName('产品  设计')).toBe('产品 设计');
    expect(errorOf(() => assertNodeName('')).code).toBe('VALIDATION_FAILED');
    expect(errorOf(() => assertNodeName('a/b')).code).toBe('VALIDATION_FAILED');
    expect(errorOf(() => assertNodeName('字'.repeat(21))).code).toBe('VALIDATION_FAILED');
  });

  it('AI 路径只接受 1–3 段，且每段都是合法节点名', () => {
    expect(assertNodePath(['技术', '机器人'])).toEqual(['技术', '机器人']);
    expect(errorOf(() => assertNodePath([])).code).toBe('AI_INVALID_RESPONSE');
    expect(errorOf(() => assertNodePath(['a', 'b', 'c', 'd'])).code).toBe('AI_INVALID_RESPONSE');
    expect(errorOf(() => assertNodePath(['a/b'])).code).toBe('AI_INVALID_RESPONSE');
  });

  it('清洗标签：去 #、去重、最多 5 个、每个最多 20 字', () => {
    expect(sanitizeTags(['#产品', ' 产品 ', '移动端', 42])).toEqual(['产品', '移动端']);
    expect(sanitizeTags(['1', '2', '3', '4', '5', '6'])).toHaveLength(5);
    expect(sanitizeTags('产品')).toEqual([]);
    expect(sanitizeTags(['字'.repeat(30)])[0]).toHaveLength(20);
  });
});

describe('AI 返回解析', () => {
  const base = {
    summary: '摘要',
    tags: ['产品'],
    valueScore: 0.8,
    suggestedAction: 'archive',
    reason: '有复用价值',
    duplicateHint: null,
  };

  it('解析节点建议并夹紧把握度', () => {
    const value = parseAiEnrichment({
      ...base,
      node: { path: ['技术', '机器人'], confidence: 1.7, reason: '同主题' },
    });
    expect(value.node).toEqual({
      path: ['技术', '机器人'],
      confidence: 1,
      reason: '同主题',
    });
  });

  it('没有 node 字段时返回 null，而不是丢整条建议', () => {
    expect(parseAiEnrichment(base).node).toBeNull();
    expect(parseAiEnrichment({ ...base, node: null }).node).toBeNull();
  });

  it('节点路径无效时整条响应判为 AI_INVALID_RESPONSE', () => {
    expect(
      errorOf(() => parseAiEnrichment({ ...base, node: { path: [], confidence: 0.5 } })).code,
    ).toBe('AI_INVALID_RESPONSE');
    expect(
      errorOf(() => parseAiEnrichment({ ...base, node: { path: ['技术'], confidence: 'x' } })).code,
    ).toBe('AI_INVALID_RESPONSE');
  });

  it('未知建议动作退回 unsure，价值分夹紧到 0–1', () => {
    expect(parseAiEnrichment({ ...base, suggestedAction: 'remove' }).suggestedAction).toBe('unsure');
    expect(parseAiEnrichment({ ...base, valueScore: -1 }).valueScore).toBe(0);
    expect(parseAiEnrichment({ ...base, valueScore: 2 }).valueScore).toBe(1);
  });
});
