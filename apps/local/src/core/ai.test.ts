import { describe, expect, it } from 'vitest';
import { AiError, mockEnrichment, parseAiEnrichment, sanitizeTags } from './ai';

function validRaw(overrides: Record<string, unknown> = {}) {
  return {
    summary: '摘要',
    reason: '原因',
    valueScore: 0.5,
    ...overrides,
  };
}

function aiErrorOf(run: () => unknown): AiError {
  let error: unknown = null;
  try {
    run();
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(AiError);
  return error as AiError;
}

describe('parseAiEnrichment', () => {
  it('清洗标签、分数和建议动作', () => {
    const value = parseAiEnrichment({
      summary: '  一篇讲个人知识收件箱的文章  ',
      tags: ['#产品', '产品', ' 移动端 ', '', 3, '这是一段超过二十个字符的标签内容应当被截断'],
      valueScore: 1.4,
      suggestedAction: 'archive',
      reason: '有明确的流程和步骤',
      duplicateHint: '可能和昨天的条目重复',
    });
    expect(value.summary).toBe('一篇讲个人知识收件箱的文章');
    expect(value.tags).toEqual(['产品', '移动端', '这是一段超过二十个字符的标签内容应当被截']);
    expect(value.valueScore).toBe(1);
    expect(value.suggestedAction).toBe('archive');
    expect(value.duplicateHint).toBe('可能和昨天的条目重复');
  });

  it('缺少摘要或原因时抛 AI_INVALID_RESPONSE', () => {
    expect(() => parseAiEnrichment({ tags: [] })).toThrow(AiError);
    let error: unknown = null;
    try {
      parseAiEnrichment({ summary: '摘要', reason: '' });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(AiError);
    expect((error as AiError).code).toBe('AI_INVALID_RESPONSE');
  });

  it('未知建议动作退回 unsure，而不是猜一个会删除内容的动作', () => {
    const value = parseAiEnrichment({
      summary: '摘要',
      reason: '原因',
      valueScore: 0.5,
      suggestedAction: 'delete-everything',
    });
    expect(value.suggestedAction).toBe('unsure');
  });

  it('非对象输入抛 AI_INVALID_RESPONSE', () => {
    expect(aiErrorOf(() => parseAiEnrichment(null)).code).toBe('AI_INVALID_RESPONSE');
    expect(aiErrorOf(() => parseAiEnrichment('x')).code).toBe('AI_INVALID_RESPONSE');
  });

  it('非有限分数抛错，负分夹到 0', () => {
    expect(aiErrorOf(() => parseAiEnrichment(validRaw({ valueScore: Number.NaN }))).code).toBe(
      'AI_INVALID_RESPONSE',
    );
    expect(
      aiErrorOf(() => parseAiEnrichment(validRaw({ valueScore: Number.POSITIVE_INFINITY }))).code,
    ).toBe('AI_INVALID_RESPONSE');
    expect(parseAiEnrichment(validRaw({ valueScore: -1 })).valueScore).toBe(0);
    expect(parseAiEnrichment(validRaw({ valueScore: 0 })).valueScore).toBe(0);
  });

  it('标签非数组时为空，超过五个时截断', () => {
    expect(parseAiEnrichment(validRaw({ tags: '产品' })).tags).toEqual([]);
    expect(parseAiEnrichment(validRaw({ tags: ['a', 'b', 'c', 'd', 'e', 'f'] })).tags).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('null 建议退回 unsure，非字符串重复提示归为 null', () => {
    const value = parseAiEnrichment(validRaw({ suggestedAction: null, duplicateHint: 42 }));
    expect(value.suggestedAction).toBe('unsure');
    expect(value.duplicateHint).toBeNull();
  });

  it('截断标签时不切断代理对', () => {
    const tags = sanitizeTags(['😀'.repeat(30)]);
    expect(tags).toHaveLength(1);
    expect(Array.from(tags[0]!).length).toBe(20);
    expect(tags[0]!.length).toBe(40);
  });

  it('解析节点建议；无效路径让整条响应失败', () => {
    const value = parseAiEnrichment({
      ...validRaw(),
      node: { path: ['技术', '机器人'], confidence: 0.82, reason: '同主题' },
    });
    expect(value.node).toEqual({
      path: ['技术', '机器人'],
      confidence: 0.82,
      reason: '同主题',
    });
    expect(parseAiEnrichment(validRaw()).node).toBeNull();
    expect(
      aiErrorOf(() =>
        parseAiEnrichment({ ...validRaw(), node: { path: [], confidence: 0.5 } }),
      ).code,
    ).toBe('AI_INVALID_RESPONSE');
  });
});

describe('mockEnrichment', () => {
  it('短内容建议丢弃，但理由明确是建议不是自动动作', () => {
    const value = mockEnrichment({ title: '短句', text: '好的' });
    expect(value.suggestedAction).toBe('discard');
    expect(value.valueScore).toBeLessThan(0.3);
    expect(value.reason).toContain('建议');
  });

  it('长内容默认建议存档，不返回 unsure 以外的危险动作', () => {
    const value = mockEnrichment({
      title: '个人知识收件箱',
      text: '这是一段关于如何建立个人知识收件箱的完整说明。'.repeat(20),
    });
    expect(['archive', 'review', 'unsure']).toContain(value.suggestedAction);
    expect(value.valueScore).toBeGreaterThan(0.5);
    expect(value.tags.length).toBeGreaterThan(0);
  });

  it('相同输入产生稳定结果', () => {
    const input = { title: '标题', text: '正文' };
    expect(mockEnrichment(input)).toEqual(mockEnrichment(input));
  });

  it('空输入产生非空且可解析的摘要', () => {
    const value = mockEnrichment({ title: '', text: '' });
    expect(value.summary).not.toBe('');
    expect(() => parseAiEnrichment(value)).not.toThrow();
  });

  it('按正文长度给出建议和分数', () => {
    const cases = [
      { length: 19, suggestion: 'discard', score: 0.12 },
      { length: 20, suggestion: 'review', score: 0.62 },
      { length: 399, suggestion: 'review', score: 0.62 },
      { length: 400, suggestion: 'archive', score: 0.82 },
    ] as const;
    for (const { length, suggestion, score } of cases) {
      const value = mockEnrichment({ title: '标题', text: 'a'.repeat(length) });
      expect(value.suggestedAction).toBe(suggestion);
      expect(value.valueScore).toBe(score);
    }
  });

  it('超长摘要以省略号结尾', () => {
    const value = mockEnrichment({ title: '标题', text: 'a'.repeat(120) });
    expect(value.summary.endsWith('…')).toBe(true);
    expect(Array.from(value.summary).length).toBe(111);
  });

  it('没有命中标签规则时给出待整理', () => {
    const value = mockEnrichment({ title: '片段', text: '今天下午三点开会，讨论了下周的安排。' });
    expect(value.tags).toContain('待整理');
  });

  it('英文单词内部的 ai 不会命中 AI 标签', () => {
    const value = mockEnrichment({ title: 'Note', text: 'He said the train was late today.' });
    expect(value.tags).not.toContain('AI');
  });

  it('模拟 AI 不给节点建议', () => {
    expect(mockEnrichment({ title: '标题', text: '正文' }).node).toBeNull();
  });
});
