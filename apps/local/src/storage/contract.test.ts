import { describe, expect, it } from 'vitest';
import type { EntryFilter } from '../core/repository';
import { makeEntry, makeReview, makeSettings } from '../test/factories';
import { repositoryHarnesses } from '../test/repositories';

describe.each(repositoryHarnesses)('Repository 契约：$name', ({ create }) => {
  it('保存并读回全部收件箱、档案和 AI 字段', async () => {
    const repo = await create();
    const entry = makeEntry({
      id: 'contract-entry',
      title: '契约条目',
      content: '正文内容',
      previewHtml: '<!doctype html><html><body><p>快照</p></body></html>',
      sourceUrl: 'https://example.com/post?utm_source=x',
      sourceType: 'link',
      status: 'archived',
      captureType: 'link',
      savedAt: '2026-11-18T08:00:00.000Z',
      discardedAt: null,
      reviewExcluded: true,
      sourceApp: '微信',
      rawContent: 'https://example.com/post?utm_source=x',
      fileName: null,
      mimeType: null,
      contentHash: 'a'.repeat(64),
      canonicalUrl: 'https://example.com/post',
      duplicateOf: 'older-entry',
      fetchStatus: 'done',
      fetchError: null,
      aiStatus: 'done',
      aiSummary: 'AI 摘要',
      aiTags: ['产品', '移动端'],
      aiScore: 0.82,
      aiSuggestion: 'archive',
      aiReason: '有复用价值',
      aiModel: 'deepseek-flash',
      aiUpdatedAt: '2026-11-18T08:05:00.000Z',
      aiDuplicateHint: 'older-entry',
      manualEditedAt: '2026-11-18T08:06:00.000Z',
      archivedAt: '2026-11-18T08:10:00.000Z',
      lastServedAt: '2026-11-18T09:00:00.000Z',
      lastCompletedAt: '2026-11-18T09:01:00.000Z',
      reviewCount: 2,
      weight: 0.7,
      updatedAt: '2026-11-18T09:01:00.000Z',
    });

    await repo.putEntry(entry);

    expect(await repo.getEntry(entry.id)).toEqual(entry);
    expect(await repo.listEntries()).toEqual([entry]);
    expect(await repo.getEntry('missing')).toBeNull();
  });

  it('重复保存是覆盖而不是新增', async () => {
    const repo = await create();
    const entry = makeEntry({ id: 'contract-update', title: '旧标题' });

    await repo.putEntry(entry);
    await repo.putEntry({
      ...entry,
      title: '新标题',
      aiTags: ['新标签'],
      reviewCount: 1,
    });

    expect(await repo.listEntries()).toHaveLength(1);
    expect(await repo.getEntry(entry.id)).toEqual({
      ...entry,
      title: '新标题',
      aiTags: ['新标签'],
      reviewCount: 1,
    });
  });

  it('删除条目时只删除它自己的回顾记录', async () => {
    const repo = await create();
    await repo.putEntry(makeEntry({ id: 'keep' }));
    await repo.putEntry(makeEntry({ id: 'drop' }));
    const keepReview = makeReview({
      id: 'review-keep',
      entryId: 'keep',
      reviewDate: '2026-11-17',
    });
    const dropReview = makeReview({
      id: 'review-drop',
      entryId: 'drop',
      reviewDate: '2026-11-18',
    });
    await repo.putReview(keepReview);
    await repo.putReview(dropReview);

    await repo.deleteEntry('drop');

    expect(await repo.getEntry('drop')).toBeNull();
    expect(await repo.getReview('review-drop')).toBeNull();
    expect(await repo.getReview('review-keep')).toEqual(keepReview);
    expect(await repo.listReviews('2026-11-17')).toEqual([keepReview]);
  });

  it('按状态、正文、摘要、标签、来源和 URL 过滤', async () => {
    const repo = await create();
    await repo.putEntry(
      makeEntry({
        id: 'a',
        title: '个人知识收件箱',
        content: '解决收不过来、筛不出来、以后找不到的问题',
        status: 'archived',
        aiSummary: '手机优先的捕获流程',
        aiTags: ['移动端'],
        sourceApp: '微信',
        sourceUrl: 'https://example.com/knowledge',
      }),
    );
    await repo.putEntry(
      makeEntry({
        id: 'b',
        title: '另一条',
        content: '完全无关的内容',
        status: 'inbox',
      }),
    );
    await repo.putEntry(
      makeEntry({
        id: 'c',
        title: '已丢弃',
        content: '个人知识',
        status: 'discarded',
      }),
    );

    const ids = async (filter: EntryFilter = {}): Promise<string[]> =>
      (await repo.listEntries(filter)).map((entry) => entry.id).sort();

    expect(await ids({ statuses: ['archived'] })).toEqual(['a']);
    expect(await ids({ statuses: ['archived'], text: '个人知识' })).toEqual(['a']);
    expect(await ids({ statuses: ['discarded'], limit: 1 })).toEqual(['c']);
    expect(await ids({ text: '知识' })).toEqual(['a', 'c']);
    expect(await ids({ text: '移动端' })).toEqual(['a']);
    expect(await ids({ text: '微信' })).toEqual(['a']);
    expect(await ids({ text: 'example' })).toEqual(['a']);
    expect(await ids({ text: 'EXAMPLE' })).toEqual(['a']);
    expect((await repo.listEntries({ statuses: ['inbox', 'archived'], limit: 1 })).length).toBe(1);
    expect(await repo.listEntries({ text: '   ' })).toHaveLength(3);
  });

  it('设置项按单一当前值保存和读回', async () => {
    const repo = await create();
    expect(await repo.getSettings()).toBeNull();

    const settings = makeSettings({
      dailyCount: 5,
      notificationTime: '21:30',
      notificationsEnabled: true,
      lastGeneratedDate: '2026-11-18',
      aiEnabled: false,
      aiConsentAt: '2026-11-18T09:00:00.000Z',
      aiLastError: 'AI_TIMEOUT',
    });

    await repo.putSettings(settings);

    expect(await repo.getSettings()).toEqual(settings);
  });
});
