import { normalizeCapture, hostnameOf, isBareUrl } from './capture';
import { sanitizeTags, type AiEnrichment } from './ai';
import { contentHash, findDuplicateId } from './dedupe';
import { localDateKey } from './date';
import { importLegacyExport } from './import';
import {
  archiveEntryRecord,
  discardEntryRecord,
  filterInbox,
  isReviewEligible,
  restoreEntryRecord,
  setReviewExcludedRecord,
  sortInbox,
  type InboxFilter,
} from './items';
import { selectDailyEntries } from './recall';
import type { Repository } from './repository';
import type {
  CaptureInput,
  Entry,
  EntryStatus,
  ImportResult,
  Node,
  Review,
  ReviewStatus,
  ReviewView,
  Settings,
  Stats,
} from './types';

export const DEFAULT_SETTINGS: Settings = {
  dailyCount: 3,
  notificationTime: '20:00',
  notificationsEnabled: false,
  lastGeneratedDate: null,
  aiEnabled: true,
  aiConsentAt: null,
  aiLastError: null,
  updateUrl: '',
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_FETCHED_TEXT = 500_000;

export interface FetchedContent {
  title: string;
  textContent: string;
  snapshotHtml: string | null;
  canonicalUrl: string | null;
}

export interface ArchiveDetailsPatch {
  title?: string;
  summary?: string | null;
  tags?: string[];
}

export interface InboxEntryPatch {
  title?: string;
  content?: string;
}

export type OrganizeScope = 'all' | 'recent' | 'unclassified';

function exportRecord(entry: Entry): Record<string, unknown> {
  return {
    id: entry.id,
    title: entry.title,
    content: entry.content,
    preview_html: entry.previewHtml,
    source_url: entry.sourceUrl,
    source_type: entry.sourceType,
    status: entry.status,
    capture_type: entry.captureType,
    saved_at: entry.savedAt,
    discarded_at: entry.discardedAt,
    review_excluded: entry.reviewExcluded,
    source_app: entry.sourceApp,
    raw_content: entry.rawContent,
    file_name: entry.fileName,
    mime_type: entry.mimeType,
    content_hash: entry.contentHash,
    canonical_url: entry.canonicalUrl,
    duplicate_of: entry.duplicateOf,
    fetch_status: entry.fetchStatus,
    fetch_error: entry.fetchError,
    ai_status: entry.aiStatus,
    ai_summary: entry.aiSummary,
    ai_tags: entry.aiTags,
    ai_score: entry.aiScore,
    ai_suggestion: entry.aiSuggestion,
    ai_reason: entry.aiReason,
    ai_model: entry.aiModel,
    ai_updated_at: entry.aiUpdatedAt,
    ai_duplicate_hint: entry.aiDuplicateHint,
    manual_edited_at: entry.manualEditedAt,
    created_at: entry.createdAt,
    updated_at: entry.updatedAt,
    last_served_at: entry.lastServedAt,
    last_completed_at: entry.lastCompletedAt,
    review_count: entry.reviewCount,
    weight: entry.weight,
    archived_at: entry.archivedAt,
    node_id: entry.nodeId,
    ai_node_json: entry.aiNodeSuggestion,
  };
}

function exportNodeRecord(node: Node): Record<string, unknown> {
  return {
    id: node.id,
    parent_id: node.parentId,
    name: node.name,
    sort_order: node.sortOrder,
    origin: node.origin,
    created_at: node.createdAt,
    updated_at: node.updatedAt,
  };
}

function nodePathOf(nodes: Node[], nodeId: string): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const path: string[] = [];
  const seen = new Set<string>();
  let cursor = byId.get(nodeId);
  while (cursor) {
    if (seen.has(cursor.id)) break;
    seen.add(cursor.id);
    path.unshift(cursor.name);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
  return path;
}

/**
 * 本地优先的知识服务。
 * 捕获先落本机；AI 和链接抓取都是可选后处理，失败不影响原始内容。
 */
export class KnowTreeService {
  private settingsCache: Settings | null = null;

  constructor(
    private readonly repo: Repository,
    private readonly clock: () => Date = () => new Date(),
    private readonly rng: () => number = Math.random,
    private readonly idFactory: () => string = () => crypto.randomUUID(),
  ) {}

  async getSettings(): Promise<Settings> {
    if (!this.settingsCache) {
      const stored = await this.repo.getSettings();
      this.settingsCache = { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
    }
    return { ...this.settingsCache };
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const current = await this.getSettings();
    const next: Settings = { ...current, ...patch };
    if (!Number.isInteger(next.dailyCount) || next.dailyCount < 1 || next.dailyCount > 3) {
      throw new Error('每日回顾数量只能是 1–3');
    }
    if (!TIME_PATTERN.test(next.notificationTime)) {
      throw new Error('提醒时间格式不正确');
    }
    await this.repo.putSettings(next);
    this.settingsCache = next;
    return { ...next };
  }

  async capture(input: CaptureInput): Promise<Entry> {
    const values = await normalizeCapture(input);
    const now = this.clock();
    const timestamp = now.toISOString();
    const existing = await this.repo.listEntries();
    const duplicateOf = findDuplicateId(existing, {
      canonicalUrl: values.canonicalUrl,
      contentHash: values.contentHash,
    });

    const entry: Entry = {
      id: this.idFactory(),
      ...values,
      previewHtml: values.previewHtml,
      fetchError: null,
      status: 'inbox',
      savedAt: timestamp,
      discardedAt: null,
      reviewExcluded: false,
      duplicateOf,
      aiStatus: 'none',
      aiSummary: null,
      aiTags: [],
      aiScore: null,
      aiSuggestion: null,
      aiReason: null,
      aiModel: null,
      aiUpdatedAt: null,
      aiDuplicateHint: null,
      nodeId: null,
      aiNodeSuggestion: null,
      manualEditedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      lastServedAt: null,
      lastCompletedAt: null,
      reviewCount: 0,
      weight: 1,
      archivedAt: null,
    };

    await this.repo.putEntry(entry);
    return entry;
  }

  async listInbox(filter: InboxFilter = 'all'): Promise<Entry[]> {
    const entries = await this.repo.listEntries({ statuses: ['inbox'] });
    return sortInbox(filterInbox(entries, filter));
  }

  async searchArchive(query = ''): Promise<Entry[]> {
    const entries = await this.repo.listEntries({
      statuses: ['archived'],
      text: query,
    });
    return [...entries]
      .sort((left, right) => right.savedAt.localeCompare(left.savedAt))
      .slice(0, 200);
  }

  async listForOrganize(scope: OrganizeScope = 'all'): Promise<Entry[]> {
    const entries = await this.repo.listEntries({ statuses: ['archived'] });
    const sorted = [...entries].sort((left, right) => right.savedAt.localeCompare(left.savedAt));
    if (scope === 'recent') return sorted.slice(0, 50);
    if (scope === 'unclassified') return sorted.filter((entry) => entry.nodeId === null);
    return sorted;
  }

  /** 契约层查询：状态、节点、关键字、分页都在这里收敛，最多返回 200 条。 */
  async queryEntries(filter: {
    status?: EntryStatus;
    nodeId?: string | null;
    query?: string;
    limit?: number;
    offset?: number;
  }): Promise<Entry[]> {
    const entries = await this.repo.listEntries({
      statuses: filter.status ? [filter.status] : undefined,
      text: filter.query,
    });
    const filtered = filter.nodeId !== undefined
      ? entries.filter((entry) => entry.nodeId === filter.nodeId)
      : entries;
    const offset = Math.max(0, Math.floor(filter.offset ?? 0));
    const limit = Math.min(200, Math.max(0, Math.floor(filter.limit ?? 200)));
    return [...filtered]
      .sort((left, right) => right.savedAt.localeCompare(left.savedAt))
      .slice(offset, offset + limit);
  }

  async getEntry(id: string): Promise<Entry | null> {
    return this.repo.getEntry(id);
  }

  private async requireEntry(id: string): Promise<Entry> {
    const entry = await this.repo.getEntry(id);
    if (!entry) throw new Error('条目不存在');
    return entry;
  }

  async archiveEntry(id: string, nodeId: string | null = null): Promise<Entry> {
    const entry = await this.requireEntry(id);
    if (entry.status === 'archived') return entry;
    if (nodeId !== null && !(await this.repo.getNode(nodeId))) {
      throw new Error('节点不存在');
    }
    const updated: Entry = {
      ...archiveEntryRecord(entry, this.clock().toISOString()),
      nodeId,
    };
    await this.repo.putEntry(updated);
    return updated;
  }

  async discardEntry(id: string): Promise<Entry> {
    const entry = await this.requireEntry(id);
    const updated = discardEntryRecord(entry, this.clock().toISOString());
    await this.repo.putEntry(updated);
    return updated;
  }

  async restoreEntry(id: string): Promise<Entry> {
    const entry = await this.requireEntry(id);
    const updated = restoreEntryRecord(entry, this.clock().toISOString());
    await this.repo.putEntry(updated);
    return updated;
  }

  async setReviewExcluded(id: string, excluded: boolean): Promise<Entry> {
    const entry = await this.requireEntry(id);
    const updated = setReviewExcludedRecord(entry, excluded, this.clock().toISOString());
    await this.repo.putEntry(updated);
    return updated;
  }

  async updateArchiveDetails(id: string, patch: ArchiveDetailsPatch): Promise<Entry> {
    const entry = await this.requireEntry(id);
    if (entry.status !== 'archived') throw new Error('只有已存档条目能编辑档案');
    const timestamp = this.clock().toISOString();
    const updated: Entry = {
      ...entry,
      title: patch.title?.trim().slice(0, 200) || entry.title,
      aiSummary: patch.summary === undefined ? entry.aiSummary : patch.summary?.trim() || null,
      aiTags: patch.tags === undefined ? entry.aiTags : sanitizeTags(patch.tags),
      manualEditedAt: timestamp,
      updatedAt: timestamp,
    };
    await this.repo.putEntry(updated);
    return updated;
  }

  async updateInboxEntry(id: string, patch: InboxEntryPatch): Promise<Entry> {
    const entry = await this.requireEntry(id);
    if (entry.status !== 'inbox') throw new Error('只有收件箱条目能这样编辑');
    const timestamp = this.clock().toISOString();
    const content = patch.content === undefined ? entry.content : patch.content.trim();
    if (!content) throw new Error('内容不能为空');
    const nextContent = content;
    const fetchDone = entry.sourceType === 'link' && !isBareUrl(nextContent);
    const updated: Entry = {
      ...entry,
      title: patch.title?.trim().slice(0, 200) || entry.title,
      content: nextContent,
      rawContent: nextContent,
      contentHash: await contentHash(nextContent),
      fetchStatus: fetchDone ? 'done' : entry.fetchStatus,
      fetchError: fetchDone ? null : entry.fetchError,
      updatedAt: timestamp,
    };
    await this.repo.putEntry(updated);
    return updated;
  }

  async markAiPending(id: string): Promise<Entry> {
    const entry = await this.requireEntry(id);
    if (entry.status === 'discarded') throw new Error('已丢弃条目不能整理');
    const updated: Entry = {
      ...entry,
      aiStatus: 'pending',
      updatedAt: this.clock().toISOString(),
    };
    await this.repo.putEntry(updated);
    return updated;
  }

  async applyAiResult(
    id: string,
    result: AiEnrichment,
    model: string,
    mode: 'real' | 'mock',
  ): Promise<Entry> {
    const entry = await this.requireEntry(id);
    if (entry.status === 'discarded') throw new Error('已丢弃条目不能整理');
    const timestamp = this.clock().toISOString();
    const keepManual = entry.manualEditedAt !== null;
    const updated: Entry = {
      ...entry,
      aiStatus: mode === 'mock' ? 'mock' : 'done',
      aiSummary: keepManual ? entry.aiSummary : result.summary,
      aiTags: keepManual ? entry.aiTags : result.tags,
      aiScore: result.valueScore,
      aiSuggestion: result.suggestedAction,
      aiReason: result.reason,
      aiModel: model,
      aiUpdatedAt: timestamp,
      aiDuplicateHint: result.duplicateHint,
      aiNodeSuggestion: result.node,
      updatedAt: timestamp,
    };
    await this.repo.putEntry(updated);
    await this.clearAiError();
    return updated;
  }

  async markAiError(id: string, message: string): Promise<Entry> {
    const entry = await this.requireEntry(id);
    const timestamp = this.clock().toISOString();
    const updated: Entry = {
      ...entry,
      aiStatus: 'error',
      aiUpdatedAt: timestamp,
      updatedAt: timestamp,
    };
    await this.repo.putEntry(updated);

    const settings = await this.getSettings();
    const next: Settings = { ...settings, aiLastError: message.slice(0, 300) };
    await this.repo.putSettings(next);
    this.settingsCache = next;
    return updated;
  }

  private async clearAiError(): Promise<void> {
    const settings = await this.getSettings();
    if (!settings.aiLastError) return;
    const next: Settings = { ...settings, aiLastError: null };
    await this.repo.putSettings(next);
    this.settingsCache = next;
  }

  async markFetchPending(id: string): Promise<Entry> {
    const entry = await this.requireEntry(id);
    const updated: Entry = {
      ...entry,
      fetchStatus: 'pending',
      fetchError: null,
      updatedAt: this.clock().toISOString(),
    };
    await this.repo.putEntry(updated);
    return updated;
  }

  /** 当前环境没有抓取代理时清掉 pending，避免下次启动被误判为中断。 */
  async markFetchSkipped(id: string): Promise<Entry> {
    const entry = await this.requireEntry(id);
    const updated: Entry = {
      ...entry,
      fetchStatus: 'none',
      fetchError: null,
      updatedAt: this.clock().toISOString(),
    };
    await this.repo.putEntry(updated);
    return updated;
  }

  async applyFetchResult(id: string, result: FetchedContent): Promise<Entry> {
    const entry = await this.requireEntry(id);
    const timestamp = this.clock().toISOString();
    const fetchedText = result.textContent.trim().slice(0, MAX_FETCHED_TEXT);
    const shouldReplace = !entry.content.trim() || isBareUrl(entry.content);
    const content = shouldReplace && fetchedText ? fetchedText : entry.content;
    const currentHostname = hostnameOf(entry.sourceUrl);
    const title =
      result.title.trim() &&
      (!entry.title.trim() || entry.title === '未命名' || entry.title === currentHostname)
        ? result.title.trim().slice(0, 200)
        : entry.title;

    const updated: Entry = {
      ...entry,
      title,
      content,
      previewHtml: result.snapshotHtml ?? entry.previewHtml,
      canonicalUrl: result.canonicalUrl ?? entry.canonicalUrl,
      contentHash: content !== entry.content ? await contentHash(content) : entry.contentHash,
      fetchStatus: 'done',
      fetchError: null,
      updatedAt: timestamp,
    };

    if (!updated.duplicateOf) {
      const all = await this.repo.listEntries();
      updated.duplicateOf = findDuplicateId(
        all,
        { canonicalUrl: updated.canonicalUrl, contentHash: updated.contentHash },
        entry.id,
      );
    }

    await this.repo.putEntry(updated);
    return updated;
  }

  async markFetchError(id: string, message: string): Promise<Entry> {
    const entry = await this.requireEntry(id);
    const updated: Entry = {
      ...entry,
      fetchStatus: 'error',
      fetchError: message.slice(0, 300),
      updatedAt: this.clock().toISOString(),
    };
    await this.repo.putEntry(updated);
    return updated;
  }

  /**
   * 应用启动时调用：上次进程中断留下的 pending 不会永远卡住，
   * 改成可重试的 error；正在做的事仍然由本次操作重新标记。
   */
  async recoverInterruptedJobs(): Promise<number> {
    const entries = await this.repo.listEntries({ statuses: ['inbox', 'archived'] });
    const timestamp = this.clock().toISOString();
    let recovered = 0;

    for (const entry of entries) {
      const fetchInterrupted = entry.fetchStatus === 'pending';
      const aiInterrupted = entry.aiStatus === 'pending';
      if (!fetchInterrupted && !aiInterrupted) continue;

      const updated: Entry = {
        ...entry,
        fetchStatus: fetchInterrupted ? 'error' : entry.fetchStatus,
        fetchError: fetchInterrupted ? '上次抓取没有完成，请重试' : entry.fetchError,
        aiStatus: aiInterrupted ? 'error' : entry.aiStatus,
        updatedAt: timestamp,
      };
      await this.repo.putEntry(updated);
      recovered += 1;
    }
    return recovered;
  }

  async today(): Promise<{ date: string; reviews: ReviewView[]; total: number; done: number }> {
    const now = this.clock();
    const date = localDateKey(now);
    const reviews = await this.repo.listReviews(date);

    if (reviews.length === 0) {
      const settings = await this.getSettings();
      const entries = await this.repo.listEntries();
      const picked = selectDailyEntries(entries, settings.dailyCount, now, this.rng);
      const timestamp = now.toISOString();

      for (const entry of picked) {
        const review: Review = {
          id: this.idFactory(),
          entryId: entry.id,
          reviewDate: date,
          status: 'pending',
          createdAt: timestamp,
          completedAt: null,
        };
        await this.repo.putReview(review);
        reviews.push(review);

        entry.lastServedAt = timestamp;
        entry.updatedAt = timestamp;
        await this.repo.putEntry(entry);
      }
    }

    const views: ReviewView[] = [];
    for (const review of reviews) {
      const entry = await this.repo.getEntry(review.entryId);
      if (entry && isReviewEligible(entry)) views.push({ review, entry });
    }

    return {
      date,
      reviews: views,
      total: views.length,
      done: views.filter((view) => view.review.status === 'done').length,
    };
  }

  async markReview(
    reviewId: string,
    status: Extract<ReviewStatus, 'done' | 'skipped'>,
  ): Promise<Review> {
    const review = await this.repo.getReview(reviewId);
    if (!review) throw new Error('回顾条目不存在');
    if (review.status !== 'pending') return { ...review };

    const now = this.clock();
    const timestamp = now.toISOString();
    const updated: Review = { ...review, status, completedAt: timestamp };
    await this.repo.putReview(updated);

    const entry = await this.repo.getEntry(review.entryId);
    if (entry) {
      entry.lastServedAt = timestamp;
      if (status === 'done') {
        entry.lastCompletedAt = timestamp;
        entry.reviewCount += 1;
      }
      entry.updatedAt = timestamp;
      await this.repo.putEntry(entry);
    }

    return updated;
  }

  async deleteEntry(id: string): Promise<void> {
    await this.repo.deleteEntry(id);
  }

  async stats(): Promise<Stats> {
    const date = localDateKey(this.clock());
    const entries = await this.repo.listEntries();
    const reviews = await this.repo.listReviews(date);
    const entryById = new Map(entries.map((entry) => [entry.id, entry]));
    const activeReviews = reviews.filter((review) => {
      const entry = entryById.get(review.entryId);
      return entry ? isReviewEligible(entry) : false;
    });
    return {
      total: entries.length,
      inbox: entries.filter((entry) => entry.status === 'inbox').length,
      archived: entries.filter((entry) => entry.status === 'archived').length,
      discarded: entries.filter((entry) => entry.status === 'discarded').length,
      reviewedToday: activeReviews.filter((review) => review.status === 'done').length,
      dueToday: activeReviews.filter((review) => review.status === 'pending').length,
    };
  }

  async importLegacyJson(text: string): Promise<ImportResult> {
    const parsed = importLegacyExport(text, this.clock(), this.idFactory);
    const existing = new Set((await this.repo.listEntries()).map((entry) => entry.id));
    const existingNodeIds = new Set((await this.repo.listNodes()).map((node) => node.id));
    let imported = 0;
    let skipped = parsed.skipped;
    let nodesImported = 0;

    for (const node of parsed.nodes) {
      if (existingNodeIds.has(node.id)) continue;
      const parentId = node.parentId && existingNodeIds.has(node.parentId) ? node.parentId : null;
      await this.repo.putNode({ ...node, parentId });
      existingNodeIds.add(node.id);
      nodesImported += 1;
    }

    for (const entry of parsed.entries) {
      if (existing.has(entry.id)) {
        skipped += 1;
        continue;
      }
      const nodeId = entry.nodeId && existingNodeIds.has(entry.nodeId) ? entry.nodeId : null;
      await this.repo.putEntry({ ...entry, nodeId });
      existing.add(entry.id);
      imported += 1;
    }

    return {
      imported,
      skipped,
      total: parsed.total,
      nodesImported,
      nodesSkipped: parsed.nodesSkipped,
    };
  }

  async exportJson(): Promise<string> {
    const entries = (await this.repo.listEntries()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    const nodes = (await this.repo.listNodes()).sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt),
    );
    return JSON.stringify(
      {
        app: '知树 KnowTree Local',
        version: 3,
        exported_at: this.clock().toISOString(),
        nodes: nodes.map(exportNodeRecord),
        entries: entries.map(exportRecord),
      },
      null,
      2,
    );
  }

  async exportMarkdown(): Promise<string> {
    const entries = (await this.repo.listEntries()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    const nodes = await this.repo.listNodes();
    const lines = ['# 知树 KnowTree 导出', '', `> 导出时间：${this.clock().toISOString()}`, ''];
    for (const entry of entries) {
      const status =
        entry.status === 'archived' ? '已存档' : entry.status === 'discarded' ? '已丢弃' : '收件箱';
      lines.push(`## ${entry.title}`, '', `- 状态：${status}`, `- 收录时间：${entry.savedAt}`);
      if (entry.nodeId) {
        const path = nodePathOf(nodes, entry.nodeId);
        if (path.length) lines.push(`- 节点：${path.join(' / ')}`);
      }
      if (entry.sourceUrl) lines.push(`- 来源：${entry.sourceUrl}`);
      if (entry.aiTags.length) lines.push(`- 标签：${entry.aiTags.join('、')}`);
      lines.push('', entry.aiSummary || entry.content, '', '---', '');
    }
    return lines.join('\n');
  }
}
