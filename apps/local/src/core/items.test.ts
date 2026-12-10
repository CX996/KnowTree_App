import { describe, expect, it } from 'vitest';
import { makeEntry } from '../test/factories';
import {
  archiveEntryRecord,
  discardEntryRecord,
  filterInbox,
  isReviewEligible,
  normalizeStoredEntry,
  restoreEntryRecord,
  setReviewExcludedRecord,
} from './items';

describe('normalizeStoredEntry', () => {
  it('把旧版没有状态的数据归一成已存档，并保留旧的回顾行为', () => {
    const entry = normalizeStoredEntry({
      id: 'old-1',
      title: '旧条目',
      content: '旧正文',
      previewHtml: null,
      sourceUrl: 'https://example.com/a',
      sourceType: 'link',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      lastServedAt: null,
      lastCompletedAt: null,
      reviewCount: 0,
      weight: 1,
      archivedAt: null,
    });

    expect(entry?.status).toBe('archived');
    expect(entry?.reviewExcluded).toBe(false);
    expect(entry?.captureType).toBe('link');
    expect(entry?.savedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(entry?.rawContent).toBe('旧正文');
    expect(entry?.aiTags).toEqual([]);
  });

  it('旧版 archivedAt 非空的条目默认排除回顾', () => {
    const entry = normalizeStoredEntry({
      id: 'old-2',
      title: '旧归档',
      content: '正文',
      sourceType: 'text',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      archivedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(entry?.reviewExcluded).toBe(true);
  });

  it('拒绝没有 id 的脏数据', () => {
    expect(normalizeStoredEntry({ title: '没有 id' })).toBeNull();
  });
});

describe('entry state machine', () => {
  it('收件箱条目存档后进入回顾池', () => {
    const entry = makeEntry({ status: 'inbox', archivedAt: null, reviewExcluded: false });
    const archived = archiveEntryRecord(entry, '2026-11-18T10:00:00.000Z');
    expect(archived.status).toBe('archived');
    expect(archived.archivedAt).toBe('2026-11-18T10:00:00.000Z');
    expect(archived.savedAt).toBe(entry.savedAt);
    expect(archived.reviewExcluded).toBe(false);
    expect(isReviewEligible(archived)).toBe(true);
  });

  it('丢弃已存档条目后可以撤销回已存档', () => {
    const archived = makeEntry({ status: 'archived', archivedAt: '2026-11-01T00:00:00.000Z' });
    const discarded = discardEntryRecord(archived, '2026-11-18T10:00:00.000Z');
    expect(discarded.status).toBe('discarded');
    expect(discarded.discardedAt).toBe('2026-11-18T10:00:00.000Z');

    const restored = restoreEntryRecord(discarded, '2026-11-18T10:05:00.000Z');
    expect(restored.status).toBe('archived');
    expect(restored.discardedAt).toBeNull();
    expect(restored.archivedAt).toBe('2026-11-01T00:00:00.000Z');
    expect(restored.updatedAt).toBe('2026-11-18T10:05:00.000Z');
  });

  it('丢弃收件箱条目后撤销回收件箱', () => {
    const entry = makeEntry({ status: 'inbox', archivedAt: null });
    const discarded = discardEntryRecord(entry, '2026-11-18T10:00:00.000Z');
    expect(restoreEntryRecord(discarded, '2026-11-18T10:05:00.000Z').status).toBe('inbox');
  });

  it('已丢弃条目不能直接存档', () => {
    const discarded = makeEntry({ status: 'discarded', discardedAt: '2026-11-18T10:00:00.000Z' });
    expect(() => archiveEntryRecord(discarded, '2026-11-18T11:00:00.000Z')).toThrow(
      '先撤销丢弃，再存档',
    );
  });

  it('只有已存档条目能切换回顾排除', () => {
    const archived = makeEntry({ status: 'archived' });
    expect(setReviewExcludedRecord(archived, true, '2026-11-18T10:00:00.000Z').reviewExcluded).toBe(
      true,
    );
    expect(() =>
      setReviewExcludedRecord(makeEntry({ status: 'inbox' }), true, '2026-11-18T10:00:00.000Z'),
    ).toThrow('只有已存档条目能切换回顾');
  });
});

describe('filterInbox', () => {
  it('按待整理、重复、AI 失败筛选，且永不返回已丢弃条目', () => {
    const entries = [
      makeEntry({ id: 'a', status: 'inbox', aiStatus: 'none' }),
      makeEntry({ id: 'b', status: 'inbox', aiStatus: 'done' }),
      makeEntry({ id: 'c', status: 'inbox', aiStatus: 'error' }),
      makeEntry({ id: 'd', status: 'inbox', duplicateOf: 'a' }),
      makeEntry({ id: 'e', status: 'discarded' }),
    ];
    expect(filterInbox(entries, 'all').map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(filterInbox(entries, 'pending').map((entry) => entry.id)).toEqual(['a', 'd']);
    expect(filterInbox(entries, 'ai-error').map((entry) => entry.id)).toEqual(['c']);
    expect(filterInbox(entries, 'duplicate').map((entry) => entry.id)).toEqual(['d']);
  });
});
