import { openDB } from 'idb';
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IndexedDbRepository } from './idb';
import { makeEntry, makeReview, makeSettings } from '../test/factories';

describe('IndexedDbRepository', () => {
  it('round-trips entries', async () => {
    const repo = new IndexedDbRepository(`test-entries-${crypto.randomUUID()}`);
    const entry = makeEntry({ title: '本地条目' });

    await repo.putEntry(entry);
    expect(await repo.getEntry(entry.id)).toEqual(entry);
    expect(await repo.listEntries()).toEqual([entry]);
    expect(await repo.getEntry('missing')).toBeNull();
  });

  it('deletes an entry and its reviews without touching other entries', async () => {
    const repo = new IndexedDbRepository(`test-delete-${crypto.randomUUID()}`);
    await repo.putEntry(makeEntry({ id: 'entry-delete' }));
    await repo.putEntry(makeEntry({ id: 'entry-keep' }));
    await repo.putReview(
      makeReview({ id: 'review-delete', entryId: 'entry-delete', reviewDate: '2026-11-11' }),
    );

    await repo.deleteEntry('entry-delete');

    expect(await repo.getEntry('entry-delete')).toBeNull();
    expect(await repo.getReview('review-delete')).toBeNull();
    expect(await repo.listReviews('2026-11-11')).toEqual([]);
    expect(await repo.getEntry('entry-keep')).not.toBeNull();
  });

  it('stores reviews and lists them by date', async () => {
    const repo = new IndexedDbRepository(`test-reviews-${crypto.randomUUID()}`);
    const today = makeReview({ id: 'r-1', reviewDate: '2026-11-11' });
    const tomorrow = makeReview({ id: 'r-2', reviewDate: '2026-11-12' });

    await repo.putReview(today);
    await repo.putReview(tomorrow);

    expect(await repo.getReview('r-1')).toEqual(today);
    expect(await repo.listReviews('2026-11-11')).toEqual([today]);
    expect(await repo.listReviews('2026-11-13')).toEqual([]);
  });

  it('round-trips settings', async () => {
    const repo = new IndexedDbRepository(`test-settings-${crypto.randomUUID()}`);
    expect(await repo.getSettings()).toBeNull();

    const settings = makeSettings({ dailyCount: 1, notificationTime: '07:30' });
    await repo.putSettings(settings);
    expect(await repo.getSettings()).toEqual(settings);
  });

  it('reads a v1 record and fills inbox/archive fields', async () => {
    const name = `test-migrate-${crypto.randomUUID()}`;
    const legacy = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('entries', { keyPath: 'id' });
        db.createObjectStore('reviews', { keyPath: 'id' }).createIndex('by-date', 'reviewDate');
        db.createObjectStore('settings');
      },
    });
    await legacy.put('entries', {
      id: 'legacy',
      title: '旧版归档',
      content: '旧正文',
      previewHtml: null,
      sourceUrl: 'https://example.com/old',
      sourceType: 'link',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      lastServedAt: null,
      lastCompletedAt: null,
      reviewCount: 0,
      weight: 1,
      archivedAt: '2026-01-02T00:00:00.000Z',
    });
    // 坏行：keyPath 'id' 为数字，可入库但无法归一化成 Entry，v2 读取时应被丢弃
    // （keyPath 完全缺失会让 put 直接抛 DataError，故用数字 id 存一条坏行）
    await legacy.put('entries', { id: 42, title: '缺字符串 id 的坏记录' });
    await legacy.close();

    const repo = new IndexedDbRepository(name);
    const entry = await repo.getEntry('legacy');
    expect(entry?.status).toBe('archived');
    expect(entry?.reviewExcluded).toBe(true);
    expect(entry?.captureType).toBe('link');
    expect(entry?.savedAt).toBe('2026-01-02T00:00:00.000Z');
    expect((await repo.listEntries()).map((row) => row.id)).toEqual(['legacy']);

    const review = makeReview({ id: 'mig-r-1', entryId: 'legacy', reviewDate: '2026-01-03' });
    await repo.putReview(review);
    expect(await repo.getReview('mig-r-1')).toEqual(review);

    const settings = makeSettings({ dailyCount: 5 });
    await repo.putSettings(settings);
    expect(await repo.getSettings()).toEqual(settings);
  });

  it('filters by status and searches normalized text', async () => {
    const repo = new IndexedDbRepository(`test-search-${crypto.randomUUID()}`);
    await repo.putEntry(
      makeEntry({ id: 'a', status: 'archived', title: '个人知识收件箱', aiTags: ['移动端'] }),
    );
    await repo.putEntry(makeEntry({ id: 'b', status: 'inbox', title: '草稿' }));

    expect((await repo.listEntries({ statuses: ['archived'] })).map((entry) => entry.id)).toEqual([
      'a',
    ]);
    expect((await repo.listEntries({ text: '移动端' })).map((entry) => entry.id)).toEqual(['a']);
    expect(await repo.listEntries({ limit: 1 })).toHaveLength(1);
  });
});
