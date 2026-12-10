import { describe, expect, it } from 'vitest';
import { importLegacyExport } from './import';

const NOW = new Date('2026-11-11T12:00:00.000Z');
const idFactory = () => 'generated-id';

describe('importLegacyExport', () => {
  it('maps the old KnowTree JSON export', () => {
    const text = JSON.stringify({
      app: '知树 KnowTree',
      entries: [
        {
          id: 'a',
          title: '旧标题',
          summary: '旧摘要',
          content: '',
          source_url: 'https://example.com/article',
          capture_type: 'web',
          created_at: '2026-01-02T03:04:05.000Z',
          updated_at: '2026-01-03T03:04:05.000Z',
          weight: 2,
          recall_count: 4,
          last_recalled_at: '2026-02-01T00:00:00.000Z',
          deleted_at: null,
        },
      ],
    });

    const result = importLegacyExport(text, NOW, idFactory);
    expect(result.total).toBe(1);
    expect(result.entries[0]).toMatchObject({
      id: 'a',
      title: '旧标题',
      content: '旧摘要',
      sourceUrl: 'https://example.com/article',
      sourceType: 'link',
      weight: 2,
      reviewCount: 4,
      lastServedAt: '2026-02-01T00:00:00.000Z',
      createdAt: '2026-01-02T03:04:05.000Z',
    });
  });

  it('derives a title and maps manual text', () => {
    const text = JSON.stringify({
      entries: [{ id: 'b', title: '', content: '一段正文', capture_type: 'manual' }],
    });

    const result = importLegacyExport(text, NOW, idFactory);
    expect(result.entries[0]).toMatchObject({
      title: '一段正文',
      sourceType: 'text',
      sourceUrl: null,
    });
  });

  it('skips duplicate ids inside the same file', () => {
    const text = JSON.stringify({
      entries: [
        { id: 'a', title: '一', content: 'x' },
        { id: 'a', title: '二', content: 'y' },
      ],
    });

    const result = importLegacyExport(text, NOW, idFactory);
    expect(result.entries).toHaveLength(1);
    expect(result.skipped).toBe(1);
  });

  it('skips entries without any content', () => {
    const text = JSON.stringify({
      entries: [{ id: 'empty', title: '', content: '' }],
    });

    const result = importLegacyExport(text, NOW, idFactory);
    expect(result.entries).toEqual([]);
    expect(result.skipped).toBe(1);
  });

  it('rejects invalid JSON and documents without entries', () => {
    expect(() => importLegacyExport('{', NOW, idFactory)).toThrow();
    expect(() => importLegacyExport('{}', NOW, idFactory)).toThrow();
  });

  it('imports a v2 export without losing status, AI fields or timestamps', () => {
    const text = JSON.stringify({
      version: 2,
      entries: [
        {
          id: 'v2',
          title: '收件箱条目',
          content: '正文',
          status: 'inbox',
          capture_type: 'text',
          saved_at: '2026-03-01T00:00:00.000Z',
          review_excluded: false,
          ai_status: 'done',
          ai_summary: 'AI 摘要',
          ai_tags: ['产品', '移动端'],
          ai_score: 0.77,
          ai_suggestion: 'archive',
          ai_reason: '有复用价值',
          ai_model: 'deepseek-flash',
          ai_updated_at: '2026-03-02T00:00:00.000Z',
          created_at: '2026-03-01T00:00:00.000Z',
          updated_at: '2026-03-02T00:00:00.000Z',
        },
      ],
    });

    const entry = importLegacyExport(text, NOW, idFactory).entries[0];
    expect(entry).toMatchObject({
      id: 'v2',
      status: 'inbox',
      captureType: 'text',
      savedAt: '2026-03-01T00:00:00.000Z',
      aiStatus: 'done',
      aiSummary: 'AI 摘要',
      aiTags: ['产品', '移动端'],
      aiScore: 0.77,
      aiSuggestion: 'archive',
      aiModel: 'deepseek-flash',
      aiUpdatedAt: '2026-03-02T00:00:00.000Z',
      reviewExcluded: false,
    });
  });

  it('maps old web captures to link and old deleted entries to discarded', () => {
    const text = JSON.stringify({
      entries: [
        {
          id: 'old',
          title: '旧网页',
          summary: '旧摘要',
          source_url: 'https://example.com/a',
          capture_type: 'web',
          created_at: '2026-01-02T03:04:05.000Z',
        },
        {
          id: 'deleted',
          title: '旧删除',
          content: '已删除',
          deleted_at: '2026-02-01T00:00:00.000Z',
        },
      ],
    });

    const result = importLegacyExport(text, NOW, idFactory);
    expect(result.entries[0]).toMatchObject({
      sourceType: 'link',
      captureType: 'link',
      status: 'archived',
    });
    expect(result.entries[1]).toMatchObject({
      status: 'discarded',
      discardedAt: '2026-02-01T00:00:00.000Z',
    });
  });

  it('maps v0.1 file/clip/image capture types without losing explicit types', () => {
    const text = JSON.stringify({
      entries: [
        { id: 'f1', title: '文件', content: 'a', capture_type: 'file' },
        {
          id: 'f2',
          title: 'PDF',
          content: 'b',
          capture_type: 'file',
          mime_type: 'application/pdf',
        },
        {
          id: 'c1',
          title: '剪藏',
          content: 'c',
          capture_type: 'clip',
          source_url: 'https://example.com/clip',
        },
        {
          id: 'i1',
          title: '图片',
          content: 'd',
          capture_type: 'image',
          source_url: 'https://example.com/img',
        },
      ],
    });

    const result = importLegacyExport(text, NOW, idFactory);
    expect(result.entries[0]).toMatchObject({ captureType: 'docx', sourceType: 'file' });
    expect(result.entries[1]).toMatchObject({ captureType: 'pdf', sourceType: 'file' });
    expect(result.entries[2]).toMatchObject({ captureType: 'link', sourceType: 'link' });
    expect(result.entries[3]).toMatchObject({ captureType: 'image', sourceType: 'file' });
  });

  it('keeps v0.1 entries reviewable and respects v2 review/discarded flags', () => {
    const text = JSON.stringify({
      entries: [
        { id: 'v01', title: '旧条目', content: '旧内容', created_at: '2026-01-02T03:04:05.000Z' },
        { id: 'rf', title: '明确可回顾', content: 'a', status: 'inbox', review_excluded: false },
        { id: 'rt', title: '数字排除', content: 'b', status: 'inbox', review_excluded: 1 },
        {
          id: 'disc',
          title: '丢弃',
          content: 'c',
          status: 'discarded',
          discarded_at: '2026-02-01T00:00:00.000Z',
        },
      ],
    });

    const result = importLegacyExport(text, NOW, idFactory);
    expect(result.entries[0]).toMatchObject({
      status: 'archived',
      archivedAt: null,
      reviewExcluded: false,
    });
    expect(result.entries[1]).toMatchObject({ reviewExcluded: false });
    expect(result.entries[2]).toMatchObject({ reviewExcluded: true });
    expect(result.entries[3]).toMatchObject({
      status: 'discarded',
      discardedAt: '2026-02-01T00:00:00.000Z',
    });
  });

  it('parses string ai_tags and numeric strings', () => {
    const text = JSON.stringify({
      entries: [
        {
          id: 's1',
          title: '字符串标签',
          content: '内容',
          ai_tags: '["产品","移动端"]',
          ai_score: '0.77',
          weight: '2',
          recall_count: '3',
        },
      ],
    });

    const entry = importLegacyExport(text, NOW, idFactory).entries[0];
    expect(entry).toMatchObject({
      aiTags: ['产品', '移动端'],
      aiScore: 0.77,
      weight: 2,
      reviewCount: 3,
    });
  });

  it('accepts a bare array, generates missing ids and falls back on invalid dates', () => {
    const text = JSON.stringify([
      { title: '裸数组', content: '内容', created_at: 'not-a-date' },
    ]);

    const result = importLegacyExport(text, NOW, idFactory);
    expect(result.total).toBe(1);
    expect(result.entries[0]).toMatchObject({
      id: 'generated-id',
      createdAt: '2026-11-11T12:00:00.000Z',
    });
  });

  it('rejects exports from a newer version and non-array entries', () => {
    expect(() =>
      importLegacyExport(
        JSON.stringify({ version: 3, entries: [{ title: 'x', content: 'y' }] }),
        NOW,
        idFactory,
      ),
    ).toThrow('导出文件版本过新');
    expect(() => importLegacyExport(JSON.stringify({ entries: 'x' }), NOW, idFactory)).toThrow(
      '文件里没有 entries 数组',
    );
  });

  it('falls back safely for unknown enum values', () => {
    const text = JSON.stringify({
      entries: [
        {
          id: 'u1',
          title: '未知枚举',
          content: '内容',
          status: 'nonsense',
          ai_status: 'wat',
          ai_suggestion: 'delete',
          fetch_status: 'nah',
        },
      ],
    });

    const entry = importLegacyExport(text, NOW, idFactory).entries[0];
    expect(entry).toMatchObject({
      status: 'archived',
      aiStatus: 'none',
      aiSuggestion: null,
      fetchStatus: 'none',
    });
  });
});
