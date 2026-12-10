import { describe, expect, it } from 'vitest';
import { repositoryHarnesses } from '../test/repositories';
import type { Repository } from './repository';
import { KnowTreeService } from './service';
import type { AiEnrichment } from './ai';

function enrichment(overrides: Partial<AiEnrichment> = {}): AiEnrichment {
  return {
    summary: 'AI 摘要',
    tags: ['知识管理'],
    valueScore: 0.8,
    suggestedAction: 'archive',
    reason: '有复用价值',
    duplicateHint: null,
    node: null,
    ...overrides,
  };
}

function createService(repo: Repository): KnowTreeService {
  let now = new Date('2026-11-18T08:00:00.000Z');
  let sequence = 0;
  return new KnowTreeService(
    repo,
    () => now,
    () => 0.5,
    () => `flow-${++sequence}`,
  );
}

describe.each(repositoryHarnesses)('用户闭环：$name', ({ create }) => {
  it('捕获文本 → AI 只给建议 → 用户存档 → 回顾完成 → 档案可搜', async () => {
    const service = createService(await create());
    const captured = await service.capture({
      content: '知识管理的核心是建立可检索的第二大脑',
    });
    expect(captured.status).toBe('inbox');

    const enriched = await service.applyAiResult(
      captured.id,
      enrichment(),
      'mock-local',
      'mock',
    );
    expect(enriched.status).toBe('inbox');
    expect(enriched.aiStatus).toBe('mock');
    expect(enriched.aiSummary).toBe('AI 摘要');

    const archived = await service.archiveEntry(captured.id);
    expect(archived.status).toBe('archived');
    expect(await service.listInbox()).toEqual([]);
    expect((await service.searchArchive('知识管理')).map((entry) => entry.id)).toEqual([
      captured.id,
    ]);

    const today = await service.today();
    expect(today.total).toBe(1);
    const [view] = today.reviews;
    expect(view).toBeDefined();
    await service.markReview(view!.review.id, 'done');

    expect(await service.stats()).toMatchObject({
      total: 1,
      inbox: 0,
      archived: 1,
      discarded: 0,
      reviewedToday: 1,
      dueToday: 0,
    });
  });

  it('相同内容只标记重复，不自动合并或删除', async () => {
    const service = createService(await create());
    const first = await service.capture({ content: '重复出现的知识' });
    const second = await service.capture({ content: '重复出现的知识' });

    expect(second.duplicateOf).toBe(first.id);
    expect((await service.listInbox('duplicate')).map((entry) => entry.id)).toEqual([
      second.id,
    ]);
    expect((await service.listInbox()).map((entry) => entry.id).sort()).toEqual(
      [first.id, second.id].sort(),
    );

    await service.archiveEntry(first.id);
    expect((await service.listInbox()).map((entry) => entry.id)).toEqual([second.id]);
  });

  it('链接抓取成功保留正文和净化快照，失败仍可手动存档', async () => {
    const service = createService(await create());
    const link = await service.capture({
      content: 'https://example.com/post?utm_source=share',
    });
    expect(link.fetchStatus).toBe('pending');

    const fetched = await service.applyFetchResult(link.id, {
      title: '真正的标题',
      textContent: '抓取到的正文，包含足够多的信息。',
      snapshotHtml: '<!doctype html><html><body><p>页面快照</p></body></html>',
      canonicalUrl: 'https://example.com/post',
    });
    expect(fetched).toMatchObject({
      fetchStatus: 'done',
      title: '真正的标题',
      content: '抓取到的正文，包含足够多的信息。',
    });
    expect(fetched.previewHtml).toContain('页面快照');

    const broken = await service.capture({ content: 'https://example.com/broken' });
    const failed = await service.markFetchError(broken.id, 'HTTP 404');
    expect(failed).toMatchObject({
      fetchStatus: 'error',
      fetchError: 'HTTP 404',
      content: 'https://example.com/broken',
    });
    expect((await service.archiveEntry(broken.id)).status).toBe('archived');
  });

  it('AI 失败不清空用户文字，丢弃可撤销，导出再导入保留状态', async () => {
    const repo = await create();
    const service = createService(repo);
    const entry = await service.capture({ content: '用户自己的文字' });

    await service.markAiError(entry.id, 'AI_TIMEOUT');
    const failed = await service.getEntry(entry.id);
    expect(failed?.aiStatus).toBe('error');
    expect(failed?.content).toBe('用户自己的文字');
    expect((await createService(repo).getSettings()).aiLastError).toBe('AI_TIMEOUT');

    await service.discardEntry(entry.id);
    expect((await service.getEntry(entry.id))?.status).toBe('discarded');
    await service.restoreEntry(entry.id);
    expect(await service.getEntry(entry.id)).toMatchObject({
      status: 'inbox',
      discardedAt: null,
    });

    const json = await service.exportJson();
    const target = createService(await create());
    expect(await target.importLegacyJson(json)).toMatchObject({
      imported: 1,
      skipped: 0,
      total: 1,
    });
    expect(await target.getEntry(entry.id)).toMatchObject({
      status: 'inbox',
      aiStatus: 'error',
      content: '用户自己的文字',
      aiUpdatedAt: '2026-11-18T08:00:00.000Z',
    });
  });
});
