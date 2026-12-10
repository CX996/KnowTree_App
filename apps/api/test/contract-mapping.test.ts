import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../src/lib/errors.js';
import { parseContractAiInput, toContractAiEnrichment } from '../src/contract/mapping.js';
import type { EnrichmentResult } from '../src/services/ai.js';

function enrichment(overrides: Partial<EnrichmentResult> = {}): EnrichmentResult {
  return {
    title: null,
    summary: '摘要',
    category: '机器人',
    confidence: 0.82,
    keywords: ['#焊接', ' 焊接 ', '控制'],
    mode: 'ai',
    error: null,
    ...overrides,
  };
}

test('AI 分类命中现有路径并给出归档建议', () => {
  const result = toContractAiEnrichment(
    enrichment(),
    { title: '焊接', text: '正文', sourceType: 'text', tree: ['技术 / 机器人', '阅读'] },
  );
  assert.deepEqual(result.node, {
    path: ['技术', '机器人'],
    confidence: 0.82,
    reason: '与现有节点「技术 / 机器人」同名或同主题',
  });
  assert.equal(result.suggestedAction, 'archive');
  assert.deepEqual(result.tags, ['焊接', '控制']);
  assert.equal(result.valueScore, 0.82);
  assert.ok(result.reason.includes('机器人'));
});

test('AI 给出新分类时建议新建一级节点', () => {
  const result = toContractAiEnrichment(
    enrichment({ category: '控制', confidence: 0.6 }),
    { title: '', text: '正文', sourceType: 'text', tree: ['技术'] },
  );
  assert.deepEqual(result.node, {
    path: ['控制'],
    confidence: 0.6,
    reason: '现有树中没有「控制」，建议新建',
  });
  assert.equal(result.suggestedAction, 'review');
});

test('没有分类时不给节点建议，并保留非空摘要与理由', () => {
  const result = toContractAiEnrichment(
    enrichment({ category: null, confidence: 0, summary: null, keywords: [] }),
    { title: '', text: '第一行\n第二行', sourceType: 'text', tree: [] },
  );
  assert.equal(result.node, null);
  assert.equal(result.suggestedAction, 'unsure');
  assert.equal(result.summary, '第一行 第二行');
  assert.ok(result.reason.length > 0);
});

test('请求体清洗：空正文拒绝，非法字段回退默认值', () => {
  assert.throws(
    () => parseContractAiInput({ text: '   ' }),
    (error: unknown) => error instanceof AppError && error.code === 'VALIDATION_FAILED',
  );
  assert.deepEqual(
    parseContractAiInput({
      title: '  标题  ',
      text: '  正文  ',
      sourceType: 'x',
      tree: ['技术 / 机器人', 3, ''],
    }),
    { title: '标题', text: '正文', sourceType: 'text', tree: ['技术 / 机器人'] },
  );
});
