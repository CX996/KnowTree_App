import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../storage/memory';
import { makeEntry, makeNode } from '../test/factories';
import type { AiEnrichment } from './ai';
import { KnowTreeService, type FetchedContent } from './service';

function createService(): {
  repo: MemoryRepository;
  service: KnowTreeService;
  advance: (iso: string) => void;
} {
  const repo = new MemoryRepository();
  let now = new Date('2026-11-18T08:00:00.000Z');
  let sequence = 0;
  const service = new KnowTreeService(
    repo,
    () => now,
    () => 0.5,
    () => `id-${++sequence}`,
  );
  return {
    repo,
    service,
    advance: (iso: string) => {
      now = new Date(iso);
    },
  };
}

function enrichment(overrides: Partial<AiEnrichment> = {}): AiEnrichment {
  return {
    summary: 'AI 摘要',
    tags: ['AI'],
    valueScore: 0.8,
    suggestedAction: 'archive',
    reason: '有复用价值',
    duplicateHint: null,
    node: null,
    ...overrides,
  };
}

function fetched(overrides: Partial<FetchedContent> = {}): FetchedContent {
  return {
    title: '真标题',
    textContent: '抓取到的正文，包含足够多的信息。',
    snapshotHtml: '<!doctype html><html><body><p>快照</p></body></html>',
    canonicalUrl: 'https://example.com/post',
    ...overrides,
  };
}

describe('capture', () => {
  it('文本进入收件箱，并标记重复但绝不自动合并', async () => {
    const { service } = createService();
    const first = await service.capture({ content: '个人知识收件箱' });
    const second = await service.capture({ content: '个人知识收件箱' });

    expect(first.status).toBe('inbox');
    expect(first.captureType).toBe('text');
    expect(first.savedAt).toBe('2026-11-18T08:00:00.000Z');
    expect(first.contentHash).toHaveLength(64);
    expect(second.duplicateOf).toBe(first.id);
    expect((await service.listInbox('duplicate')).map((entry) => entry.id)).toEqual([second.id]);
    expect(await service.listInbox('all')).toHaveLength(2);
    expect((await service.getEntry(first.id))?.status).toBe('inbox');
  });

  it('HTML 文件入库后保留网页快照', async () => {
    const { service } = createService();
    const entry = await service.capture({
      content: '# 正文',
      sourceType: 'file',
      fileName: '页面.html',
      mimeType: 'text/html',
      previewHtml: '<!doctype html><html><body><p>原始页面</p></body></html>',
    });

    expect(entry.sourceType).toBe('file');
    expect(entry.previewHtml).toContain('原始页面');
  });

  it('没有抓取代理时清除 pending，避免下次启动误报中断', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: 'https://example.com/post' });
    expect(entry.fetchStatus).toBe('pending');

    const skipped = await service.markFetchSkipped(entry.id);
    expect(skipped.fetchStatus).toBe('none');
    expect(skipped.fetchError).toBeNull();
  });

  it('链接进入收件箱、标题取域名、等待抓取', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: 'https://example.com/post?utm_source=x' });

    expect(entry.status).toBe('inbox');
    expect(entry.sourceType).toBe('link');
    expect(entry.captureType).toBe('link');
    expect(entry.sourceUrl).toBe('https://example.com/post');
    expect(entry.canonicalUrl).toBe('https://example.com/post');
    expect(entry.title).toBe('example.com');
    expect(entry.fetchStatus).toBe('pending');
  });
});

describe('archive lifecycle', () => {
  it('存档后进入档案搜索，不再出现在收件箱', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: '个人知识收件箱' });
    const archived = await service.archiveEntry(entry.id);

    expect(archived.status).toBe('archived');
    expect(archived.archivedAt).not.toBeNull();
    expect(await service.listInbox()).toEqual([]);
    expect((await service.searchArchive('知识')).map((item) => item.id)).toEqual([entry.id]);
  });

  it('存档时可以指定已有节点，节点不存在则不改变条目', async () => {
    const { repo, service } = createService();
    await repo.putNode(makeNode({ id: 'tech', name: '技术' }));
    const entry = await service.capture({ content: '带节点的档案' });

    const archived = await service.archiveEntry(entry.id, 'tech');
    expect(archived.status).toBe('archived');
    expect(archived.nodeId).toBe('tech');

    const other = await service.capture({ content: '另一条档案' });
    await expect(service.archiveEntry(other.id, 'missing')).rejects.toThrow('节点不存在');
    expect((await service.getEntry(other.id))?.status).toBe('inbox');
  });

  it('listForOrganize 支持全部、最近和仅未归类', async () => {
    const { repo, service } = createService();
    await repo.putNode(makeNode({ id: 'tech', name: '技术' }));
    for (let i = 0; i < 3; i++) {
      const entry = await service.capture({ content: `档案 ${i}` });
      await service.archiveEntry(entry.id, i === 2 ? 'tech' : null);
    }

    expect(await service.listForOrganize('all')).toHaveLength(3);
    expect(await service.listForOrganize('unclassified')).toHaveLength(2);
    expect(await service.listForOrganize('recent')).toHaveLength(3);
  });

  it('searchArchive 排序后再截断，超过 200 条也不丢最新结果', async () => {
    const { repo, service } = createService();
    for (let i = 0; i < 205; i++) {
      const savedAt = new Date(Date.parse('2026-11-01T00:00:00.000Z') + i * 60_000).toISOString();
      await repo.putEntry(
        makeEntry({
          id: `a-${i}`,
          status: 'archived',
          archivedAt: savedAt,
          savedAt,
        }),
      );
    }

    const results = await service.searchArchive();
    expect(results).toHaveLength(200);
    expect(results.map((entry) => entry.id)).toContain('a-204');
    expect(results.map((entry) => entry.id)).not.toContain('a-0');
  });

  it('丢弃后可以撤销，撤销回到原来的位置', async () => {
    const { service } = createService();
    const inbox = await service.capture({ content: '收件箱条目' });
    const discarded = await service.discardEntry(inbox.id);
    expect(discarded.status).toBe('discarded');
    expect((await service.restoreEntry(inbox.id)).status).toBe('inbox');

    const archived = await service.archiveEntry(inbox.id);
    expect(archived.status).toBe('archived');
    await service.discardEntry(inbox.id);
    expect((await service.restoreEntry(inbox.id)).status).toBe('archived');
  });

  it('已存档条目可以排除回顾，取消排除后重新进入', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: '一篇值得回顾的长文内容' });
    await service.archiveEntry(entry.id);
    await service.setReviewExcluded(entry.id, true);
    expect((await service.today()).total).toBe(0);

    await service.setReviewExcluded(entry.id, false);
    const today = await service.today();
    expect(today.total).toBe(1);
    expect(today.reviews[0]?.entry.id).toBe(entry.id);
  });

  it('已有回顾被排除后，今日统计与牌阵保持一致', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: '先进入今日回顾再排除' });
    await service.archiveEntry(entry.id);
    expect((await service.today()).total).toBe(1);
    expect((await service.stats()).dueToday).toBe(1);

    await service.setReviewExcluded(entry.id, true);
    expect((await service.today()).total).toBe(0);
    expect((await service.stats()).dueToday).toBe(0);
  });
});

describe('AI and fetch results', () => {
  it('AI 只写建议字段，不改变状态；手动编辑过的摘要和标签不被覆盖', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: '一篇关于知识管理的文章' });
    await service.archiveEntry(entry.id);
    await service.updateArchiveDetails(entry.id, {
      summary: '我自己写的摘要',
      tags: ['手动标签'],
    });

    const updated = await service.applyAiResult(entry.id, enrichment(), 'deepseek-flash', 'real');
    expect(updated.status).toBe('archived');
    expect(updated.aiSummary).toBe('我自己写的摘要');
    expect(updated.aiTags).toEqual(['手动标签']);
    expect(updated.aiScore).toBe(0.8);
    expect(updated.aiSuggestion).toBe('archive');
    expect(updated.aiStatus).toBe('done');
  });

  it('没有手动编辑时写入 AI 摘要和标签；模拟模式标记为 mock', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: '一篇关于知识管理的文章' });
    const updated = await service.applyAiResult(entry.id, enrichment(), 'mock-local', 'mock');

    expect(updated.aiStatus).toBe('mock');
    expect(updated.aiSummary).toBe('AI 摘要');
    expect(updated.aiTags).toEqual(['AI']);
    expect(updated.status).toBe('inbox');
  });

  it('写入 AI 节点建议，但不自动修改 nodeId', async () => {
    const { repo, service } = createService();
    const entry = await service.capture({ title: '标题', content: '正文' });
    const updated = await service.applyAiResult(
      entry.id,
      enrichment({
        node: { path: ['技术', '机器人'], confidence: 0.8, reason: '同主题' },
      }),
      'deepseek-flash',
      'real',
    );
    expect(updated.aiNodeSuggestion).toEqual({
      path: ['技术', '机器人'],
      confidence: 0.8,
      reason: '同主题',
    });
    expect(updated.nodeId).toBeNull();
    expect((await repo.getEntry(entry.id))?.aiNodeSuggestion?.path).toEqual(['技术', '机器人']);
  });

  it('AI 错误写入条目和最近错误，不清空旧建议', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: '一篇关于知识管理的文章' });
    await service.applyAiResult(entry.id, enrichment(), 'deepseek-flash', 'real');
    await service.markAiPending(entry.id);
    await service.markAiError(entry.id, '上游超时');

    const updated = await service.getEntry(entry.id);
    expect(updated?.aiStatus).toBe('error');
    expect(updated?.aiSummary).toBe('AI 摘要');
    expect((await service.getSettings()).aiLastError).toBe('上游超时');

    await service.applyAiResult(entry.id, enrichment(), 'deepseek-flash', 'real');
    expect((await service.getSettings()).aiLastError).toBeNull();
  });

  it('抓取成功替换裸链接并保存净化快照；失败只保留错误', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: 'https://example.com/post' });
    const updated = await service.applyFetchResult(entry.id, fetched());

    expect(updated.fetchStatus).toBe('done');
    expect(updated.content).toBe('抓取到的正文，包含足够多的信息。');
    expect(updated.title).toBe('真标题');
    expect(updated.previewHtml).toContain('快照');
    expect(updated.contentHash).toHaveLength(64);

    const failed = await service.capture({ content: 'https://example.com/fail' });
    const withError = await service.markFetchError(failed.id, 'HTTP 404');
    expect(withError.fetchStatus).toBe('error');
    expect(withError.fetchError).toBe('HTTP 404');
    expect(withError.content).toBe('https://example.com/fail');

    const retried = await service.markFetchPending(failed.id);
    expect(retried.fetchError).toBeNull();
  });

  it('给抓取失败的链接补评论后，错误状态被清除', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: 'https://example.com/fail' });
    await service.markFetchError(entry.id, 'HTTP 404');

    const updated = await service.updateInboxEntry(entry.id, { content: '我的评论' });
    expect(updated.fetchStatus).toBe('done');
    expect(updated.fetchError).toBeNull();
  });

  it('抓取完成后检测内容重复并标记 duplicateOf', async () => {
    const { service } = createService();
    const textEntry = await service.capture({ content: '重复正文' });
    const linkEntry = await service.capture({ content: 'https://example.com/dup' });

    const updated = await service.applyFetchResult(
      linkEntry.id,
      fetched({ canonicalUrl: 'https://other.example/x', textContent: '重复正文' }),
    );
    expect(updated.duplicateOf).toBe(textEntry.id);
  });

  it('用户给链接补充评论后，不再让抓取覆盖用户文字', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: 'https://example.com/post' });
    const edited = await service.updateInboxEntry(entry.id, { content: '我的评论' });
    expect(edited.fetchStatus).toBe('done');

    const updated = await service.applyFetchResult(entry.id, fetched());
    expect(updated.content).toBe('我的评论');
  });

  it('启动时把中断的抓取和 AI 任务恢复为可重试错误', async () => {
    const { service } = createService();
    const aiEntry = await service.capture({ content: '一篇要整理的长文' });
    await service.markAiPending(aiEntry.id);
    const linkEntry = await service.capture({ content: 'https://example.com/interrupted' });
    await service.markFetchPending(linkEntry.id);

    expect(await service.recoverInterruptedJobs()).toBe(2);

    const recoveredAi = await service.getEntry(aiEntry.id);
    expect(recoveredAi?.aiStatus).toBe('error');
    const recoveredLink = await service.getEntry(linkEntry.id);
    expect(recoveredLink?.fetchStatus).toBe('error');
    expect(recoveredLink?.fetchError).toContain('重试');

    expect(await service.recoverInterruptedJobs()).toBe(0);
  });
});

describe('review, stats and data', () => {
  it('回顾只抽取已存档且未排除的条目', async () => {
    const { service } = createService();
    const archived = await service.capture({ content: '已存档的知识' });
    await service.archiveEntry(archived.id);
    await service.capture({ content: '还在收件箱的内容' });

    const today = await service.today();
    expect(today.total).toBe(1);
    expect(today.reviews[0]?.entry.id).toBe(archived.id);
  });

  it('统计按三态计数；导出 v3 后节点与字段都能往返', async () => {
    const { repo, service } = createService();
    await repo.putNode(makeNode({ id: 'tech', name: '技术' }));
    await repo.putNode(makeNode({ id: 'robot', name: '机器人', parentId: 'tech', sortOrder: 1 }));
    const entry = await service.capture({ content: '个人知识收件箱' });
    await service.archiveEntry(entry.id, 'robot');
    await service.applyAiResult(entry.id, enrichment({ tags: ['产品', '移动端'] }), 'deepseek-flash', 'real');
    await service.capture({ content: '收件箱草稿' });
    await service.discardEntry((await service.capture({ content: '要丢弃的' })).id);

    const stats = await service.stats();
    expect(stats.inbox).toBe(1);
    expect(stats.archived).toBe(1);
    expect(stats.discarded).toBe(1);
    expect(stats.total).toBe(3);

    const json = await service.exportJson();
    const payload = JSON.parse(json) as {
      version: number;
      nodes: Array<Record<string, unknown>>;
      entries: Array<Record<string, unknown>>;
    };
    expect(payload.version).toBe(3);
    expect(payload.nodes.map((node) => node.id)).toEqual(['tech', 'robot']);
    expect(payload.entries[0]?.status).toBeDefined();

    const archivedPayload = payload.entries.find((raw) => raw.id === entry.id);
    expect(archivedPayload?.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(archivedPayload?.canonical_url).toBeNull();
    expect(archivedPayload?.weight).toBe(1);
    expect(archivedPayload?.review_count).toBe(0);
    expect(archivedPayload?.duplicate_of).toBeNull();
    expect(archivedPayload?.fetch_status).toBe('none');
    expect(archivedPayload?.node_id).toBe('robot');

    const target = createService();
    const result = await target.service.importLegacyJson(json);
    expect(result.imported).toBe(3);
    expect(result.nodesImported).toBe(2);
    expect((await target.repo.getNode('robot'))?.parentId).toBe('tech');
    const imported = await target.service.getEntry(entry.id);
    expect(imported?.status).toBe('archived');
    expect(imported?.nodeId).toBe('robot');
    expect(imported?.aiTags).toEqual(['产品', '移动端']);
  });

  it('旧版备份的孤立 node_id 导入为未归类', async () => {
    const { service } = createService();
    const json = JSON.stringify({
      version: 2,
      entries: [
        {
          id: 'old-entry',
          title: '旧档案',
          content: '旧正文',
          status: 'archived',
          archived_at: '2026-11-01T00:00:00.000Z',
          node_id: 'missing-node',
        },
      ],
    });

    const result = await service.importLegacyJson(json);
    expect(result.imported).toBe(1);
    expect((await service.getEntry('old-entry'))?.nodeId).toBeNull();
  });

  it('markReview 标记完成并幂等，统计一致', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: '要完成回顾的条目' });
    await service.archiveEntry(entry.id);
    const today = await service.today();
    const review = today.reviews[0]!.review;

    const done = await service.markReview(review.id, 'done');
    expect(done.status).toBe('done');
    expect(done.completedAt).not.toBeNull();

    const completed = await service.getEntry(entry.id);
    expect(completed?.reviewCount).toBe(1);
    expect(completed?.lastCompletedAt).not.toBeNull();

    const again = await service.markReview(review.id, 'skipped');
    expect(again.status).toBe('done');
    expect((await service.stats()).reviewedToday).toBe(1);
  });

  it('exportMarkdown 包含标题、状态、来源、标签与节点路径', async () => {
    const { repo, service } = createService();
    await repo.putNode(makeNode({ id: 'tech', name: '技术' }));
    const entry = await service.capture({ title: '导出标题', content: 'https://example.com/md' });
    await service.archiveEntry(entry.id, 'tech');
    await service.applyAiResult(entry.id, enrichment({ tags: ['产品'] }), 'deepseek-flash', 'real');
    const unclassified = await service.capture({ title: '未归类标题', content: '未归类正文' });
    await service.archiveEntry(unclassified.id);

    const markdown = await service.exportMarkdown();
    expect(markdown).toContain('## 导出标题');
    expect(markdown).toContain('已存档');
    expect(markdown).toContain('来源：https://example.com/md');
    expect(markdown).toContain('标签：产品');
    expect(markdown).toContain('节点：技术');
    const unclassifiedSection = markdown.split('## 未归类标题')[1] ?? '';
    expect(unclassifiedSection).not.toContain('节点：');
  });

  it('彻底删除条目会删除它的回顾记录', async () => {
    const { service, repo } = createService();
    const entry = await service.capture({ content: '会被删除的条目' });
    await service.archiveEntry(entry.id);
    const today = await service.today();
    expect(today.reviews).toHaveLength(1);

    await service.deleteEntry(entry.id);
    expect(await service.getEntry(entry.id)).toBeNull();
    expect(await repo.listReviews(today.date)).toEqual([]);
  });
});
