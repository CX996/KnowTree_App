# 知树 v0.1 本地收件箱闭环实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把知树从“手动收录 + 每日回顾”改造成“手机优先的个人知识收件箱”：收进来、AI 可选整理、人来决定存档或丢弃、离线保存、以后搜得到、存档后进入回顾。

**Architecture:** 保留现有 `core/`、`storage/`、Tauri 桌面壳和灵狐同伴，新增 `inbox/archived/discarded` 三态、可搜索的离线档案、本地 AI 代理和链接抓取代理。网页版继续用 IndexedDB，桌面版继续用 SQLite；SQLite 用 FTS5 trigram 做中文子串搜索，短查询回退 LIKE。AI Key 只存在于本地代理进程，永不进入浏览器包、APK、日志或 Git。

**Tech Stack:** TypeScript strict、Vite 8、Vitest 5、IndexedDB（`idb`）、SQLite（`tauri-plugin-sql` / Node `node:sqlite`）、`jsdom`、`@mozilla/readability`、Tauri 2、DeepSeek `deepseek-flash`。

---

## 执行约束（必须遵守）

- **不要提交 Git。** 本计划用“检查点”代替提交；只有用户明确要求时才执行 `git add` / `git commit`。
- **不要读取或打印** `.vercel/.env.preview.local`、`.env.local` 或 `apps/web/public-config.json` 的值。需要检查时只输出变量名。
- **模型锁定 `deepseek-flash`。** 代理收到任何客户端模型字段都忽略；如果上游拒绝该模型，返回错误并停止，不允许换模型、换供应商或静默降级。
- **Key 只在 Node 进程。** 变量名 `DEEPSEEK_API_KEY`，不得加 `VITE_` 前缀，不得写进任何客户端模块、HTML、日志或导出。
- **AI 永远不改变条目状态。** AI 只写建议字段；`status` 只能由用户动作改变。
- 本机工具链不能安装到 C 盘；桌面构建继续使用 `E:\DevTools` 下的 GNU 工具链。

## v0.1 范围

**做：**
- 文本、链接两种捕获。
- `inbox → archived / discarded`、`discarded → 恢复`、彻底删除。
- 收件箱筛选：全部、待整理、疑似重复、AI 失败。
- 本地 AI 代理：未配置 Key 时使用明确标注的“模拟 AI”；配置后只调用 `deepseek-flash`。
- 链接离线抓取：SSRF 防护、15 秒超时、2 MB HTML、Readability、净化快照。
- 档案搜索、详情、编辑标题/摘要/标签、排除/恢复回顾。
- 回顾池只包含 `archived` 且 `reviewExcluded=false` 的条目。
- 手机单卡回顾、桌面 3D 牌阵；四标签页：收件箱 / 档案 / 回顾 / 设置。
- IndexedDB / SQLite 双端一致，SQLite FTS5 中文搜索。
- 自动化测试和 390×844、桌面宽度的手工验收。

**不做（后续版本）：**
- 图片、PDF、DOCX、OCR、附件表、后台任务表；也包含依赖附件的“本地占用 / 附件数量”和“原文件包导出”（4.6 / 4.4，随 v0.2 一起做）。
- 批量多选存档/丢弃、疑似重复的逐条对比界面（4.2 的进阶交互；v0.1 只显示“疑似重复”标记和数量）。
- 档案按类型/来源/标签/时间筛选（7.3 的进阶筛选；v0.1 只做全文搜索，匹配标题、正文、摘要、标签、来源 App 和 URL）。
- 自动存档、自动丢弃、自动后台扫描其他 App。
- Android Capacitor 壳、系统分享入口、账号、云同步、端到端加密。
- 链接内图片下载、嵌入向量、语义搜索、自动更新。

## 文件地图

**新建：**
- `apps/local/src/core/items.ts` — 状态机、旧数据归一化、收件箱筛选。
- `apps/local/src/core/dedupe.ts` — URL 规范化、内容哈希、重复检测。
- `apps/local/src/core/capture.ts` — 捕获输入归一化。
- `apps/local/src/core/search.ts` — 跨存储的过滤与搜索规则。
- `apps/local/src/core/ai.ts` — AI 类型、解析、模拟结果。
- `apps/local/src/server/safe-fetch.ts` — 本地 SSRF 安全抓取。
- `apps/local/src/server/fetch.ts` — Readability 正文提取与净化快照。
- `apps/local/src/server/ai.ts` — `deepseek-flash` 专用 AI 代理。
- `apps/local/src/server/plugin.ts` — Vite 本地 API 中间件。
- `apps/local/src/server/*.test.ts` — 代理、抓取、插件测试。
- `apps/local/src/platform/ai-client.ts` — 前端 AI 客户端与模拟降级。
- `apps/local/src/platform/content-client.ts` — 前端链接抓取客户端。
- `apps/local/src/documents/sanitize.ts` — 共享 HTML 净化器。
- `apps/local/src/ui/format.ts` — 转义、日期、Toast、空状态。
- `apps/local/src/ui/entry-text.ts` — 正文、摘要、来源标签。
- `apps/local/src/ui/entry-preview.ts` — 净化快照 iframe。
- `apps/local/src/views/inbox.ts` — 收件箱。
- `apps/local/src/views/capture.ts` — 收一条表单。
- `apps/local/src/views/archive.ts` — 档案列表、详情、编辑表单。
- `apps/local/src/views/review.ts` — 回顾牌阵与单卡。
- `apps/local/src/views/settings.ts` — 设置页。
- `apps/local/src/views/views.test.ts` — 视图转义与关键文案测试。
- `apps/local/src/test/repositories.ts` — Memory / IDB / SQLite 测试夹具。
- `apps/local/src/storage/contract.test.ts` — Memory / IDB / SQLite 契约测试。
- `apps/local/src/core/workflow.test.ts` — 三套存储上的完整用户闭环测试。

**修改：**
- `apps/local/src/core/types.ts`
- `apps/local/src/core/repository.ts`
- `apps/local/src/core/service.ts`
- `apps/local/src/core/recall.ts`
- `apps/local/src/core/import.ts`
- `apps/local/src/storage/memory.ts`
- `apps/local/src/storage/idb.ts`
- `apps/local/src/storage/sqlite.ts`
- `apps/local/src/storage/desktop.ts`（只改类型/迁移调用）
- `apps/local/src/main.ts`（重写壳层和路由）
- `apps/local/src/companion/pet.ts`（菜单改为“收一条 / 去看回顾”）
- `apps/local/src/style.css`（追加收件箱、表单、详情、手机单卡样式）
- `apps/local/src/documents/preview.ts`（改为从 `sanitize.ts` 导入）
- `apps/local/vite.config.ts`（挂载本地 API 插件）
- `apps/local/package.json` / `pnpm-lock.yaml`（`@mozilla/readability`、`@types/node`）
- `apps/local/tsconfig.json`（加入 `node` 类型）
- `apps/local/.env.example`（加入 `DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`；不要改根目录的 `.env.example`）
- `apps/local/README.md`（改成收件箱产品说明）

**测试与检查命令（每一步都用这一组）：**

```bash
corepack pnpm --dir apps/local exec vitest run src/core/items.test.ts
corepack pnpm --dir apps/local test
corepack pnpm --dir apps/local build
```

`build` 会先跑 `tsc --noEmit` 再跑 Vite 构建；任何类型错误都必须在这里归零。

---

### Task 1: 扩展数据模型、旧数据归一化与状态机

**Files:**
- Modify: `apps/local/src/core/types.ts`
- Create: `apps/local/src/core/items.ts`
- Test: `apps/local/src/core/items.test.ts`
- Modify: `apps/local/src/test/factories.ts`

- [ ] **Step 1: 写失败的测试**

创建 `apps/local/src/core/items.test.ts`：

```ts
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
```

注意：`makeEntry` 只接受 `Entry` 的合法字段，`duplicateOf` 是真实字段。

- [ ] **Step 2: 运行测试确认失败**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/core/items.test.ts
```

Expected: FAIL，`Failed to resolve import "./items"`。

- [ ] **Step 3: 扩展 `types.ts`**

把 `apps/local/src/core/types.ts` 替换为：

```ts
export type EntrySourceType = 'text' | 'link' | 'file';
export type EntryStatus = 'inbox' | 'archived' | 'discarded';
export type CaptureType = 'text' | 'link' | 'image' | 'pdf' | 'docx';
export type FetchStatus = 'none' | 'pending' | 'done' | 'error';
export type AiStatus = 'none' | 'pending' | 'done' | 'error' | 'mock';
export type AiSuggestion = 'archive' | 'review' | 'discard' | 'unsure';
export type ReviewStatus = 'pending' | 'done' | 'skipped';

export interface Entry {
  id: string;
  title: string;
  content: string;
  previewHtml: string | null;
  sourceUrl: string | null;
  sourceType: EntrySourceType;
  status: EntryStatus;
  captureType: CaptureType;
  savedAt: string;
  discardedAt: string | null;
  reviewExcluded: boolean;
  sourceApp: string | null;
  rawContent: string | null;
  fileName: string | null;
  mimeType: string | null;
  contentHash: string | null;
  canonicalUrl: string | null;
  duplicateOf: string | null;
  fetchStatus: FetchStatus;
  fetchError: string | null;
  aiStatus: AiStatus;
  aiSummary: string | null;
  aiTags: string[];
  aiScore: number | null;
  aiSuggestion: AiSuggestion | null;
  aiReason: string | null;
  aiModel: string | null;
  aiUpdatedAt: string | null;
  aiDuplicateHint: string | null;
  manualEditedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastServedAt: string | null;
  lastCompletedAt: string | null;
  reviewCount: number;
  weight: number;
  archivedAt: string | null;
}

export interface Review {
  id: string;
  entryId: string;
  reviewDate: string;
  status: ReviewStatus;
  createdAt: string;
  completedAt: string | null;
}

export interface Settings {
  dailyCount: number;
  notificationTime: string;
  notificationsEnabled: boolean;
  lastGeneratedDate: string | null;
  aiEnabled: boolean;
  aiConsentAt: string | null;
  aiLastError: string | null;
}

export interface CaptureInput {
  title?: string;
  content: string;
  sourceUrl?: string | null;
  sourceType?: EntrySourceType;
  sourceApp?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
}

export interface ReviewView {
  review: Review;
  entry: Entry;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  total: number;
}

export interface Stats {
  total: number;
  inbox: number;
  archived: number;
  discarded: number;
  reviewedToday: number;
  dueToday: number;
}
```

- [ ] **Step 4: 创建 `items.ts`**

```ts
import type {
  AiStatus,
  AiSuggestion,
  CaptureType,
  Entry,
  EntrySourceType,
  EntryStatus,
  FetchStatus,
} from './types';

type AnyRecord = Record<string, unknown>;

const CAPTURE_TYPES: readonly CaptureType[] = ['text', 'link', 'image', 'pdf', 'docx'];
const ENTRY_STATUSES: readonly EntryStatus[] = ['inbox', 'archived', 'discarded'];
const SOURCE_TYPES: readonly EntrySourceType[] = ['text', 'link', 'file'];
const FETCH_STATUSES: readonly FetchStatus[] = ['none', 'pending', 'done', 'error'];
const AI_STATUSES: readonly AiStatus[] = ['none', 'pending', 'done', 'error', 'mock'];
const AI_SUGGESTIONS: readonly AiSuggestion[] = ['archive', 'review', 'discard', 'unsure'];

function asRecord(value: unknown): AnyRecord | null {
  return typeof value === 'object' && value !== null ? (value as AnyRecord) : null;
}

function pick(record: AnyRecord, ...keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  return null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
}

function asList<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

export function captureTypeForSource(sourceType: EntrySourceType): CaptureType {
  if (sourceType === 'link') return 'link';
  if (sourceType === 'file') return 'docx';
  return 'text';
}

function parseTags(value: unknown): string[] {
  let raw: unknown = value;
  if (typeof value === 'string') {
    try {
      raw = JSON.parse(value);
    } catch {
      raw = [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 8);
}

/**
 * 把 IndexedDB 或旧导出里的记录补成当前 Entry。
 * 旧记录没有 status 时按“已存档”处理；旧 archivedAt 非空时默认排除回顾，
 * 保持升级前的行为不变。
 */
export function normalizeStoredEntry(raw: unknown): Entry | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = asText(record.id);
  if (!id) return null;

  const sourceType = asList(record.sourceType, SOURCE_TYPES) ?? 'text';
  const archivedAt = asText(record.archivedAt) ?? asText(record.archived_at);
  const createdAt = asText(record.createdAt) ?? new Date(0).toISOString();
  const content = asText(record.content) ?? '';

  return {
    id,
    title: asText(record.title) || '未命名',
    content,
    previewHtml: asText(record.previewHtml),
    sourceUrl: asText(record.sourceUrl),
    sourceType,
    status: asList(record.status, ENTRY_STATUSES) ?? 'archived',
    captureType: asList(record.captureType, CAPTURE_TYPES) ?? captureTypeForSource(sourceType),
    savedAt: asText(record.savedAt) ?? archivedAt ?? createdAt,
    discardedAt: asText(record.discardedAt),
    reviewExcluded: asBoolean(record.reviewExcluded) ?? archivedAt !== null,
    sourceApp: asText(record.sourceApp),
    rawContent: asText(record.rawContent) ?? content,
    fileName: asText(record.fileName),
    mimeType: asText(record.mimeType),
    contentHash: asText(record.contentHash),
    canonicalUrl: asText(record.canonicalUrl),
    duplicateOf: asText(record.duplicateOf),
    fetchStatus: asList(record.fetchStatus, FETCH_STATUSES) ?? 'none',
    fetchError: asText(record.fetchError),
    aiStatus: asList(record.aiStatus, AI_STATUSES) ?? 'none',
    aiSummary: asText(record.aiSummary),
    aiTags: parseTags(record.aiTags),
    aiScore: asNumber(record.aiScore),
    aiSuggestion: asList(record.aiSuggestion, AI_SUGGESTIONS),
    aiReason: asText(record.aiReason),
    aiModel: asText(record.aiModel),
    aiUpdatedAt: asText(record.aiUpdatedAt),
    aiDuplicateHint: asText(record.aiDuplicateHint),
    manualEditedAt: asText(record.manualEditedAt),
    createdAt,
    updatedAt: asText(record.updatedAt) ?? createdAt,
    lastServedAt: asText(record.lastServedAt),
    lastCompletedAt: asText(record.lastCompletedAt),
    reviewCount: asNumber(record.reviewCount) ?? 0,
    weight: asNumber(record.weight) ?? 1,
    archivedAt,
  };
}

export function archiveEntryRecord(entry: Entry, nowIso: string): Entry {
  if (entry.status === 'discarded') throw new Error('先撤销丢弃，再存档');
  if (entry.status === 'archived') return entry;
  return {
    ...entry,
    status: 'archived',
    archivedAt: nowIso,
    discardedAt: null,
    updatedAt: nowIso,
  };
}

export function discardEntryRecord(entry: Entry, nowIso: string): Entry {
  if (entry.status === 'discarded') return entry;
  return {
    ...entry,
    status: 'discarded',
    discardedAt: nowIso,
    updatedAt: nowIso,
  };
}

export function restoreEntryRecord(entry: Entry, nowIso: string): Entry {
  if (entry.status !== 'discarded') return entry;
  return {
    ...entry,
    status: entry.archivedAt ? 'archived' : 'inbox',
    discardedAt: null,
    updatedAt: nowIso,
  };
}

export function setReviewExcludedRecord(
  entry: Entry,
  excluded: boolean,
  nowIso: string,
): Entry {
  if (entry.status !== 'archived') throw new Error('只有已存档条目能切换回顾');
  return { ...entry, reviewExcluded: excluded, updatedAt: nowIso };
}

export function isReviewEligible(entry: Entry): boolean {
  return entry.status === 'archived' && !entry.reviewExcluded;
}

export type InboxFilter = 'all' | 'pending' | 'duplicate' | 'ai-error';

export function filterInbox(entries: Entry[], filter: InboxFilter): Entry[] {
  const inbox = entries.filter((entry) => entry.status === 'inbox');
  if (filter === 'pending') return inbox.filter((entry) => entry.aiStatus === 'none');
  if (filter === 'duplicate') return inbox.filter((entry) => entry.duplicateOf !== null);
  if (filter === 'ai-error') return inbox.filter((entry) => entry.aiStatus === 'error');
  return inbox;
}

export function sortInbox(entries: Entry[]): Entry[] {
  return [...entries].sort((left, right) => {
    const leftScore = left.aiScore ?? -1;
    const rightScore = right.aiScore ?? -1;
    if (leftScore !== rightScore) return rightScore - leftScore;
    return right.createdAt.localeCompare(left.createdAt);
  });
}
```

- [ ] **Step 5: 更新测试工厂**

把 `apps/local/src/test/factories.ts` 替换为：

```ts
import type { Entry, Review, ReviewStatus, Settings } from '../core/types';

export function makeEntry(overrides: Partial<Entry> = {}): Entry {
  const createdAt = overrides.createdAt ?? '2026-11-18T08:00:00.000Z';
  return {
    id: 'entry-1',
    title: '测试条目',
    content: '测试正文',
    previewHtml: null,
    sourceUrl: null,
    sourceType: 'text',
    status: 'inbox',
    captureType: 'text',
    savedAt: createdAt,
    discardedAt: null,
    reviewExcluded: false,
    sourceApp: null,
    rawContent: '测试正文',
    fileName: null,
    mimeType: null,
    contentHash: null,
    canonicalUrl: null,
    duplicateOf: null,
    fetchStatus: 'none',
    fetchError: null,
    aiStatus: 'none',
    aiSummary: null,
    aiTags: [],
    aiScore: null,
    aiSuggestion: null,
    aiReason: null,
    aiModel: null,
    aiUpdatedAt: null,
    aiDuplicateHint: null,
    manualEditedAt: null,
    createdAt,
    updatedAt: createdAt,
    lastServedAt: null,
    lastCompletedAt: null,
    reviewCount: 0,
    weight: 1,
    archivedAt: null,
    ...overrides,
  };
}

export function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    id: 'review-1',
    entryId: 'entry-1',
    reviewDate: '2026-11-18',
    status: 'pending' as ReviewStatus,
    createdAt: '2026-11-18T08:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

export function makeSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    dailyCount: 3,
    notificationTime: '20:00',
    notificationsEnabled: false,
    lastGeneratedDate: null,
    aiEnabled: true,
    aiConsentAt: null,
    aiLastError: null,
    ...overrides,
  };
}
```

- [ ] **Step 6: 运行测试确认通过**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/core/items.test.ts
```

Expected: `Test Files  1 passed`，`Tests  9 passed`。

- [ ] **Step 7: 检查点**

Run:

```bash
git status --short
```

Expected: 只出现本任务修改的文件；不要执行 `git add` 或 `git commit`。

---

### Task 2: URL 规范化、内容哈希与重复检测

**Files:**
- Create: `apps/local/src/core/dedupe.ts`
- Test: `apps/local/src/core/dedupe.test.ts`

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, expect, it } from 'vitest';
import { makeEntry } from '../test/factories';
import { canonicalizeUrl, contentHash, findDuplicateId } from './dedupe';

describe('canonicalizeUrl', () => {
  it('去掉锚点、跟踪参数并排序剩余参数', () => {
    expect(
      canonicalizeUrl('https://Example.com/a?utm_source=x&b=2&a=1#top'),
    ).toBe('https://example.com/a?a=1&b=2');
  });

  it('把同一篇文章的分享链接归一到同一个地址', () => {
    const left = canonicalizeUrl('https://example.com/post?fbclid=abc&id=7');
    const right = canonicalizeUrl('https://EXAMPLE.com/post?id=7');
    expect(left).toBe(right);
  });

  it('拒绝非 http/https 地址', () => {
    expect(canonicalizeUrl('javascript:alert(1)')).toBeNull();
    expect(canonicalizeUrl('not a url')).toBeNull();
  });

  it('剥掉 URL 中的用户名和密码', () => {
    expect(canonicalizeUrl('https://user:pass@example.com/a')).toBe(
      'https://example.com/a',
    );
  });

  it('保留 source/ref 等有内容语义的参数并排序', () => {
    expect(canonicalizeUrl('https://example.com/a?source=android&ref=home')).toBe(
      'https://example.com/a?ref=home&source=android',
    );
  });
});

describe('contentHash', () => {
  it('对相同正文给相同 SHA-256，不同正文给不同值', async () => {
    const first = await contentHash('第一行\r\n第二行');
    const second = await contentHash('第一行\n第二行');
    const other = await contentHash('另一篇');
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
    expect(first).not.toBe(other);
  });
});

describe('findDuplicateId', () => {
  it('优先按规范化 URL 找最早的非丢弃条目', () => {
    const older = makeEntry({
      id: 'older',
      status: 'archived',
      canonicalUrl: 'https://example.com/post?id=7',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const newer = makeEntry({
      id: 'newer',
      canonicalUrl: 'https://example.com/post?id=7',
      createdAt: '2026-02-01T00:00:00.000Z',
    });
    expect(
      findDuplicateId([newer, older], {
        canonicalUrl: 'https://example.com/post?id=7',
        contentHash: null,
      }),
    ).toBe('older');
  });

  it('没有 URL 时按正文哈希找重复', () => {
    const existing = makeEntry({ id: 'text-1', contentHash: 'hash-a' });
    expect(
      findDuplicateId([existing], { canonicalUrl: null, contentHash: 'hash-a' }),
    ).toBe('text-1');
  });

  it('URL 未匹配时回退到正文哈希', () => {
    const existing = makeEntry({
      id: 'hash-only',
      canonicalUrl: 'https://example.com/other',
      contentHash: 'hash-a',
    });
    expect(
      findDuplicateId([existing], {
        canonicalUrl: 'https://example.com/a',
        contentHash: 'hash-a',
      }),
    ).toBe('hash-only');
  });

  it('忽略已丢弃条目，且不把条目判成自己的重复', () => {
    const discarded = makeEntry({ id: 'gone', status: 'discarded', contentHash: 'hash-a' });
    expect(
      findDuplicateId([discarded], { canonicalUrl: null, contentHash: 'hash-a' }),
    ).toBeNull();
    expect(
      findDuplicateId([discarded], { canonicalUrl: null, contentHash: 'hash-a' }, 'gone'),
    ).toBeNull();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/dedupe.test.ts`

Expected: FAIL，`Failed to resolve import "./dedupe"`。

- [ ] **Step 3: 实现 `dedupe.ts`**

```ts
import type { Entry } from './types';

const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'spm',
  'share_token',
]);

export function canonicalizeUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  url.hash = '';
  url.username = '';
  url.password = '';
  url.hostname = url.hostname.toLowerCase();
  if (url.protocol === 'https:' && url.port === '443') url.port = '';
  if (url.protocol === 'http:' && url.port === '80') url.port = '';

  const params = [...url.searchParams.entries()]
    .filter(([key]) => {
      const name = key.toLowerCase();
      return !name.startsWith('utm_') && !TRACKING_PARAMS.has(name);
    })
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));

  url.search = '';
  for (const [key, value] of params) url.searchParams.append(key, value);
  return url.toString();
}

export async function contentHash(text: string): Promise<string> {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export interface DuplicateSignature {
  canonicalUrl: string | null;
  contentHash: string | null;
}

export function findDuplicateId(
  entries: Entry[],
  signature: DuplicateSignature,
  excludeId?: string,
): string | null {
  const eligible = entries.filter(
    (entry) => entry.status !== 'discarded' && entry.id !== excludeId,
  );

  let candidates: Entry[] = [];
  if (signature.canonicalUrl) {
    candidates = eligible.filter((entry) => entry.canonicalUrl === signature.canonicalUrl);
  }
  if (candidates.length === 0 && signature.contentHash) {
    candidates = eligible.filter((entry) => entry.contentHash === signature.contentHash);
  }

  const sorted = [...candidates].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  );
  return sorted[0]?.id ?? null;
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/dedupe.test.ts`

Expected: `Tests  10 passed`。

- [ ] **Step 5: 检查点**

Run: `git status --short`

Expected: 只新增 `core/dedupe.ts` 和 `core/dedupe.test.ts`。

---

### Task 3: 捕获输入归一化

**Files:**
- Create: `apps/local/src/core/capture.ts`
- Test: `apps/local/src/core/capture.test.ts`

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, expect, it } from 'vitest';
import { normalizeCapture } from './capture';

describe('normalizeCapture', () => {
  it('文本去掉首尾空白，空标题取第一行', async () => {
    const value = await normalizeCapture({ content: '  第一行标题\n\n正文  ' });
    expect(value.content).toBe('第一行标题\n\n正文');
    expect(value.rawContent).toBe('  第一行标题\n\n正文  ');
    expect(value.title).toBe('第一行标题');
    expect(value.sourceType).toBe('text');
    expect(value.captureType).toBe('text');
    expect(value.fetchStatus).toBe('none');
  });

  it('裸链接识别为 link，标题取域名，并排队抓取', async () => {
    const value = await normalizeCapture({ content: 'https://example.com/post' });
    expect(value.sourceType).toBe('link');
    expect(value.captureType).toBe('link');
    expect(value.sourceUrl).toBe('https://example.com/post');
    expect(value.title).toBe('example.com');
    expect(value.fetchStatus).toBe('pending');
    expect(value.canonicalUrl).toBe('https://example.com/post');
  });

  it('显式 sourceUrl 优先，非法协议被忽略', async () => {
    const value = await normalizeCapture({
      content: '一段评论',
      sourceUrl: 'https://example.com/a',
      sourceType: 'link',
    });
    expect(value.content).toBe('一段评论');
    expect(value.sourceUrl).toBe('https://example.com/a');
    expect(value.title).toBe('example.com');

    const unsafe = await normalizeCapture({ content: '看这个', sourceUrl: 'javascript:alert(1)' });
    expect(unsafe.sourceUrl).toBeNull();
    expect(unsafe.sourceType).toBe('text');
  });

  it('空白内容被拒绝', async () => {
    await expect(normalizeCapture({ content: ' \n\t ' })).rejects.toThrow('内容不能为空');
  });

  it('文件名和 MIME 决定文档捕获类型', async () => {
    const pdf = await normalizeCapture({
      content: '   ',
      sourceType: 'file',
      fileName: '报告.pdf',
      mimeType: 'application/pdf',
    });
    expect(pdf.content).toBe('报告.pdf');
    expect(pdf.captureType).toBe('pdf');
  });

  it('声明 link 但没有有效 URL 时降级为 text', async () => {
    const value = await normalizeCapture({ content: '一段评论', sourceType: 'link' });
    expect(value.sourceType).toBe('text');
    expect(value.captureType).toBe('text');
    expect(value.fetchStatus).toBe('none');
    expect(value.sourceUrl).toBeNull();
  });

  it('有文件名或 MIME 时自动推断为 file', async () => {
    const value = await normalizeCapture({
      content: '   ',
      fileName: '报告.pdf',
      mimeType: 'application/pdf',
    });
    expect(value.sourceType).toBe('file');
    expect(value.captureType).toBe('pdf');
  });

  it('裸链接尾部标点被剥离', async () => {
    const value = await normalizeCapture({ content: 'https://example.com/post).' });
    expect(value.sourceUrl).toBe('https://example.com/post');
    expect(value.canonicalUrl).toBe('https://example.com/post');
    expect(value.sourceType).toBe('link');
  });

  it('括号配平的裸链接原样保留', async () => {
    const value = await normalizeCapture({ content: 'https://example.com/wiki/Foo_(bar)' });
    expect(value.sourceUrl).toBe('https://example.com/wiki/Foo_(bar)');
    expect(value.canonicalUrl).toBe('https://example.com/wiki/Foo_(bar)');
  });

  it('多余的尾部闭合括号只剥掉多余部分', async () => {
    const value = await normalizeCapture({ content: 'https://example.com/wiki/Foo_(bar))' });
    expect(value.sourceUrl).toBe('https://example.com/wiki/Foo_(bar)');
  });

  it('普通文本带 text/plain MIME 不推断为 file', async () => {
    const value = await normalizeCapture({ content: 'hello world', mimeType: 'text/plain' });
    expect(value.sourceType).toBe('text');
    expect(value.captureType).toBe('text');
  });

  it('仅凭 PDF MIME 推断为 file', async () => {
    const value = await normalizeCapture({ content: '摘要', mimeType: 'application/pdf' });
    expect(value.sourceType).toBe('file');
    expect(value.captureType).toBe('pdf');
  });

  it('长尾部闭合括号剥离保持线性复杂度', async () => {
    const base = 'https://example.com/a';
    const started = performance.now();
    const value = await normalizeCapture({ content: `${base}${')'.repeat(20000)}` });
    const elapsed = performance.now() - started;
    expect(value.sourceUrl).toBe(base);
    expect(elapsed).toBeLessThan(1000);
  });

  it('空内容链接回退到规范化 URL', async () => {
    const value = await normalizeCapture({
      content: '   ',
      sourceType: 'link',
      sourceUrl: 'https://example.com/a?utm_source=x#frag',
    });
    expect(value.sourceType).toBe('link');
    expect(value.content).toBe('https://example.com/a');
    expect(value.sourceUrl).toBe('https://example.com/a');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/capture.test.ts`

Expected: FAIL，`Failed to resolve import "./capture"`。

- [ ] **Step 3: 实现 `capture.ts`**

```ts
import type { CaptureInput, CaptureType, EntrySourceType } from './types';
import { canonicalizeUrl, contentHash } from './dedupe';

export interface CaptureValues {
  title: string;
  content: string;
  sourceUrl: string | null;
  sourceType: EntrySourceType;
  captureType: CaptureType;
  sourceApp: string | null;
  fileName: string | null;
  mimeType: string | null;
  rawContent: string;
  contentHash: string;
  canonicalUrl: string | null;
  fetchStatus: 'none' | 'pending';
}

const BARE_URL = /^https?:\/\/\S+$/i;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|heic|bmp)$/i;
const SENTENCE_PUNCTUATION = new Set([
  '.', ',', ';', ':', '!', '?', '\'', '"',
  '。', '，', '；', '：', '！', '？',
]);

export function hostnameOf(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isBareUrl(value: string): boolean {
  return BARE_URL.test(value.trim());
}

function stripTrailingPunctuation(value: string): string {
  let openers = 0;
  let closers = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charAt(i);
    if (ch === '(' || ch === '[' || ch === '{') {
      openers++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      closers++;
    }
  }

  let end = value.length;
  while (end > 0) {
    const ch = value.charAt(end - 1);
    if (SENTENCE_PUNCTUATION.has(ch)) {
      end--;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      if (closers > openers) {
        closers--;
        end--;
        continue;
      }
    }
    break;
  }
  return value.slice(0, end);
}

function documentType(fileName: string | null, mimeType: string | null): CaptureType {
  if (mimeType === 'application/pdf' || fileName?.toLowerCase().endsWith('.pdf')) return 'pdf';
  if (mimeType?.startsWith('image/') || (fileName ? IMAGE_EXTENSIONS.test(fileName) : false)) {
    return 'image';
  }
  return 'docx';
}

function firstLine(value: string): string {
  const line = value.split(/\r?\n/, 1)[0]?.trim() ?? '';
  return line.slice(0, 160) || '未命名';
}

export async function normalizeCapture(input: CaptureInput): Promise<CaptureValues> {
  const rawContent = typeof input.content === 'string' ? input.content : '';
  const content = rawContent.trim();
  const fileName = input.fileName?.trim() || null;
  const mimeType = input.mimeType?.trim() || null;
  const requestedSource = input.sourceType ?? 'text';
  const explicitUrl = typeof input.sourceUrl === 'string' ? input.sourceUrl.trim() : '';
  const canonicalExplicit = explicitUrl ? canonicalizeUrl(explicitUrl) : null;
  const bareUrl = content && isBareUrl(content) ? canonicalizeUrl(stripTrailingPunctuation(content)) : null;
  const sourceUrl = canonicalExplicit ?? bareUrl;

  if (!content && !sourceUrl && !fileName) throw new Error('内容不能为空');

  let sourceType: EntrySourceType = requestedSource;
  if (sourceUrl && requestedSource !== 'file') {
    sourceType = 'link';
  } else if (!sourceUrl && requestedSource === 'link') {
    sourceType = 'text';
  } else if (
    !sourceUrl &&
    requestedSource !== 'link' &&
    (fileName || mimeType === 'application/pdf' || mimeType?.startsWith('image/'))
  ) {
    sourceType = 'file';
  }
  const captureType =
    sourceType === 'link'
      ? 'link'
      : sourceType === 'file'
        ? documentType(fileName, mimeType)
        : 'text';

  const fallbackContent = fileName ?? '';
  let finalContent = content;
  if (!finalContent) {
    finalContent = sourceType === 'link' ? (sourceUrl ?? '') : fallbackContent;
  }
  const title =
    input.title?.trim().slice(0, 160) ||
    (sourceType === 'link' ? hostnameOf(sourceUrl) : null) ||
    firstLine(finalContent) ||
    '未命名';

  return {
    title,
    content: finalContent,
    sourceUrl,
    sourceType,
    captureType,
    sourceApp: input.sourceApp?.trim() || null,
    fileName,
    mimeType,
    rawContent,
    contentHash: await contentHash(finalContent),
    canonicalUrl: sourceUrl,
    fetchStatus: sourceType === 'link' ? 'pending' : 'none',
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/capture.test.ts`

Expected: `Tests  14 passed`。

- [ ] **Step 5: 检查点**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/items.test.ts src/core/dedupe.test.ts src/core/capture.test.ts`

Expected: 全部通过。

---

### Task 4: 统一过滤规则、Repository 接口与内存仓库

**Files:**
- Modify: `apps/local/src/core/repository.ts`
- Create: `apps/local/src/core/search.ts`
- Modify: `apps/local/src/storage/memory.ts`
- Test: `apps/local/src/core/search.test.ts`

- [ ] **Step 1: 写失败的测试**

创建 `apps/local/src/core/search.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { makeEntry } from '../test/factories';
import { filterEntries, ftsEligible, likePattern, toFtsQuery } from './search';

const entries = [
  makeEntry({
    id: 'a',
    title: '个人知识收件箱',
    content: '解决收不过来、筛不出来、以后找不到的问题',
    status: 'archived',
    aiSummary: '手机优先的捕获流程',
    aiTags: ['产品', '移动端'],
    sourceApp: '微信',
    sourceUrl: 'https://example.com/knowledge',
  }),
  makeEntry({
    id: 'b',
    title: '另一条',
    content: '完全无关的内容',
    status: 'inbox',
  }),
  makeEntry({
    id: 'c',
    title: '已丢弃',
    content: '个人知识',
    status: 'discarded',
  }),
];

describe('filterEntries', () => {
  it('按状态过滤', () => {
    expect(filterEntries(entries, { statuses: ['archived'] }).map((entry) => entry.id)).toEqual([
      'a',
    ]);
  });

  it('搜索标题、正文、AI 摘要、标签、来源 App 和 URL', () => {
    expect(filterEntries(entries, { text: '知识' }).map((entry) => entry.id)).toEqual(['a', 'c']);
    expect(filterEntries(entries, { text: '筛不出来' }).map((entry) => entry.id)).toEqual(['a']);
    expect(filterEntries(entries, { text: '移动端' }).map((entry) => entry.id)).toEqual(['a']);
    expect(filterEntries(entries, { text: '微信' }).map((entry) => entry.id)).toEqual(['a']);
    expect(filterEntries(entries, { text: 'example.com' }).map((entry) => entry.id)).toEqual(['a']);
  });

  it('搜索不区分大小写，空查询返回全部', () => {
    expect(filterEntries(entries, { text: 'EXAMPLE.COM' }).map((entry) => entry.id)).toEqual(['a']);
    expect(filterEntries(entries, { text: '   ' })).toHaveLength(3);
  });

  it('同时应用状态和 limit', () => {
    expect(filterEntries(entries, { statuses: ['inbox', 'archived'], limit: 1 })).toHaveLength(1);
  });
});

describe('搜索辅助函数', () => {
  it('likePattern 转义通配符和转义符', () => {
    expect(likePattern(' 100%_done! ')).toBe('%100!%!_done!!%');
  });

  it('toFtsQuery 生成带引号的 AND 短语，空输入返回 null', () => {
    expect(toFtsQuery('知识  收件箱')).toBe('"知识" AND "收件箱"');
    expect(toFtsQuery('a"b')).toBe('"a""b"');
    expect(toFtsQuery('   ')).toBeNull();
  });

  it('ftsEligible 要求每个 token 至少 3 个 Unicode 码点', () => {
    expect(ftsEligible('知识')).toBe(false);
    expect(ftsEligible('知识库')).toBe(true);
    expect(ftsEligible('😀😀')).toBe(false);
    expect(ftsEligible('😀😀😀')).toBe(true);
    expect(ftsEligible('知识 工具')).toBe(false);
    expect(ftsEligible('知识库 工具库')).toBe(true);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/search.test.ts`

Expected: FAIL，`Failed to resolve import "./search"`。

- [ ] **Step 3: 更新 `repository.ts`**

```ts
import type { Entry, EntryStatus, Review, Settings } from './types';

export interface EntryFilter {
  /** 空数组等同于不按状态过滤。 */
  statuses?: EntryStatus[];
  /** 标题、正文、AI 摘要、标签、来源 App、URL 的模糊匹配。 */
  text?: string;
  /** 过滤完成后按存储顺序截断。 */
  limit?: number;
}

export interface Repository {
  listEntries(filter?: EntryFilter): Promise<Entry[]>;
  getEntry(id: string): Promise<Entry | null>;
  putEntry(entry: Entry): Promise<void>;
  deleteEntry(id: string): Promise<void>;
  listReviews(date: string): Promise<Review[]>;
  getReview(id: string): Promise<Review | null>;
  putReview(review: Review): Promise<void>;
  getSettings(): Promise<Settings | null>;
  putSettings(settings: Settings): Promise<void>;
}
```

- [ ] **Step 4: 实现 `search.ts`**

```ts
import type { EntryFilter } from './repository';
import type { Entry } from './types';

export function entrySearchText(entry: Entry): string {
  return [
    entry.title,
    entry.content,
    entry.aiSummary ?? '',
    entry.aiTags.join(' '),
    entry.sourceApp ?? '',
    entry.sourceUrl ?? '',
    entry.canonicalUrl ?? '',
  ]
    .join('\n')
    .toLowerCase();
}

export function filterEntries(entries: Entry[], filter: EntryFilter = {}): Entry[] {
  let result = entries;
  if (filter.statuses?.length) {
    const allowed = new Set(filter.statuses);
    result = result.filter((entry) => allowed.has(entry.status));
  }
  const query = filter.text?.trim().toLowerCase();
  if (query) result = result.filter((entry) => entrySearchText(entry).includes(query));
  if (filter.limit && filter.limit > 0) result = result.slice(0, filter.limit);
  return result;
}

/** 调用方必须搭配 `LIKE ? ESCAPE '!'` 使用。 */
export function likePattern(text: string): string {
  return `%${text.trim().replace(/[!%_]/g, '!$&')}%`;
}

/**
 * 生成 FTS5 短语查询，用 AND 连接。
 * 必须配合 `tokenize='trigram'`（见 sqlite.ts），否则连续中文不会被切分命中。
 */
export function toFtsQuery(text: string): string | null {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  return tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(' AND ');
}

export function ftsEligible(text: string): boolean {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => Array.from(token).length >= 3);
}
```

- [ ] **Step 5: 更新 `memory.ts`**

```ts
import type { Repository, EntryFilter } from '../core/repository';
import { filterEntries } from '../core/search';
import type { Entry, Review, Settings } from '../core/types';

export class MemoryRepository implements Repository {
  private readonly entries = new Map<string, Entry>();
  private readonly reviews = new Map<string, Review>();
  private settings: Settings | null = null;

  async listEntries(filter: EntryFilter = {}): Promise<Entry[]> {
    const entries = [...this.entries.values()].map((entry) => ({ ...entry }));
    return filterEntries(entries, filter);
  }

  async getEntry(id: string): Promise<Entry | null> {
    const entry = this.entries.get(id);
    return entry ? { ...entry } : null;
  }

  async putEntry(entry: Entry): Promise<void> {
    this.entries.set(entry.id, { ...entry });
  }

  async deleteEntry(id: string): Promise<void> {
    this.entries.delete(id);
    for (const [reviewId, review] of this.reviews) {
      if (review.entryId === id) this.reviews.delete(reviewId);
    }
  }

  async listReviews(date: string): Promise<Review[]> {
    return [...this.reviews.values()]
      .filter((review) => review.reviewDate === date)
      .map((review) => ({ ...review }));
  }

  async getReview(id: string): Promise<Review | null> {
    const review = this.reviews.get(id);
    return review ? { ...review } : null;
  }

  async putReview(review: Review): Promise<void> {
    this.reviews.set(review.id, { ...review });
  }

  async getSettings(): Promise<Settings | null> {
    return this.settings ? { ...this.settings } : null;
  }

  async putSettings(settings: Settings): Promise<void> {
    this.settings = { ...settings };
  }
}
```

- [ ] **Step 6: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/search.test.ts`

Expected: `Tests  7 passed`。

- [ ] **Step 7: 检查点**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/search.test.ts`

Expected: 通过。`MemoryRepository` 的行为在 Task 7 的 service 测试中继续覆盖。

---

### Task 5: IndexedDB v2、旧记录归一化与筛选

**Files:**
- Modify: `apps/local/src/storage/idb.ts`
- Modify: `apps/local/src/storage/idb.test.ts`

- [ ] **Step 1: 增加失败的测试**

在 `apps/local/src/storage/idb.test.ts` 顶部加入：

```ts
import { openDB } from 'idb';
```

在 `describe` 内追加：

```ts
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
```

另外，原有的删除级联用例需要给被删 review 显式传 `reviewDate: '2026-11-11'`，并追加 `expect(await repo.getReview('review-delete')).toBeNull()`；否则工厂默认日期是 `2026-11-18`，`listReviews('2026-11-11')` 的断言即使不级联删除也会通过。

同时删掉本文件顶部的 `makeReview` / `makeSettings` 本地定义，改从工厂导入（Task 1 已经提供了带 AI 字段的版本，避免重复维护）：

```ts
import { makeEntry, makeReview, makeSettings } from '../test/factories';
```

顶部的 `import type { Review, Settings } from '../core/types';` 也一并删除——本文件不再直接使用这两个类型。

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/storage/idb.test.ts`

Expected: FAIL，新增用例中 `status` 为 `undefined`，或 TypeScript 报 `listEntries` 不接受参数。

- [ ] **Step 3: 替换 `idb.ts`**

```ts
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { EntryFilter, Repository } from '../core/repository';
import { filterEntries } from '../core/search';
import { normalizeStoredEntry } from '../core/items';
import type { Entry, EntryStatus, Review, Settings } from '../core/types';

interface KnowTreeDB extends DBSchema {
  entries: {
    key: string;
    value: Entry;
    indexes: { 'by-status': EntryStatus; 'by-created': string };
  };
  reviews: {
    key: string;
    value: Review;
    indexes: { 'by-date': string };
  };
  settings: { key: string; value: Settings };
}

const DB_NAME = 'knowtree-local';
const DB_VERSION = 2;
const SETTINGS_KEY = 'current';

function normalizeRows(rows: Entry[]): Entry[] {
  return rows
    .map((row) => normalizeStoredEntry(row))
    .filter((entry): entry is Entry => entry !== null);
}

/**
 * 浏览器端的本地存储。
 * 数据只写进 IndexedDB，不发任何网络请求；v2 只加索引并在读取时补全新字段。
 */
export class IndexedDbRepository implements Repository {
  private readonly dbPromise: Promise<IDBPDatabase<KnowTreeDB>>;

  constructor(dbName: string = DB_NAME) {
    this.dbPromise = openDB<KnowTreeDB>(dbName, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, tx) {
        if (!db.objectStoreNames.contains('entries')) {
          const entries = db.createObjectStore('entries', { keyPath: 'id' });
          entries.createIndex('by-status', 'status');
          entries.createIndex('by-created', 'createdAt');
        } else if (oldVersion < 2) {
          const entries = tx.objectStore('entries');
          if (!entries.indexNames.contains('by-status')) entries.createIndex('by-status', 'status');
          if (!entries.indexNames.contains('by-created')) {
            entries.createIndex('by-created', 'createdAt');
          }
        }
        if (!db.objectStoreNames.contains('reviews')) {
          const reviews = db.createObjectStore('reviews', { keyPath: 'id' });
          reviews.createIndex('by-date', 'reviewDate');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
      },
    });
  }

  async listEntries(filter: EntryFilter = {}): Promise<Entry[]> {
    const db = await this.dbPromise;
    return filterEntries(normalizeRows(await db.getAll('entries')), filter);
  }

  async getEntry(id: string): Promise<Entry | null> {
    const db = await this.dbPromise;
    const row = await db.get('entries', id);
    return row ? normalizeStoredEntry(row) : null;
  }

  async putEntry(entry: Entry): Promise<void> {
    const db = await this.dbPromise;
    await db.put('entries', entry);
  }

  async deleteEntry(id: string): Promise<void> {
    const db = await this.dbPromise;
    const tx = db.transaction(['entries', 'reviews'], 'readwrite');
    await tx.objectStore('entries').delete(id);
    const reviews = await tx.objectStore('reviews').getAll();
    for (const review of reviews) {
      if (review.entryId === id) await tx.objectStore('reviews').delete(review.id);
    }
    await tx.done;
  }

  async listReviews(date: string): Promise<Review[]> {
    const db = await this.dbPromise;
    return db.getAllFromIndex('reviews', 'by-date', date);
  }

  async getReview(id: string): Promise<Review | null> {
    const db = await this.dbPromise;
    return (await db.get('reviews', id)) ?? null;
  }

  async putReview(review: Review): Promise<void> {
    const db = await this.dbPromise;
    await db.put('reviews', review);
  }

  async getSettings(): Promise<Settings | null> {
    const db = await this.dbPromise;
    return (await db.get('settings', SETTINGS_KEY)) ?? null;
  }

  async putSettings(settings: Settings): Promise<void> {
    const db = await this.dbPromise;
    await db.put('settings', settings, SETTINGS_KEY);
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/storage/idb.test.ts`

Expected: `Tests  6 passed`。

- [ ] **Step 5: 检查点**

Run: `corepack pnpm --dir apps/local exec tsc --noEmit`

Expected: 仅剩尚未改造的 `service.ts`、`main.ts`、`recall.ts` 等旧代码报错；本任务新增的 IDB 文件本身无类型错误。

---

### Task 6: SQLite 新字段、旧库迁移与 FTS5 trigram 搜索

**Files:**
- Modify: `apps/local/src/storage/sqlite.ts`
- Modify: `apps/local/src/storage/sqlite.test.ts`
- Modify: `apps/local/src/core/search.ts`（把 `ftsEligible` 收紧为逐 token 判定）
- Modify: `apps/local/src/core/search.test.ts`（补多 token 短词用例）

- [ ] **Step 1: 增加失败的测试**

先把 `apps/local/src/core/search.ts` 的 `ftsEligible` 改为逐 token 判定（计划 Task 4 代码块已同步）：

```ts
export function ftsEligible(text: string): boolean {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => Array.from(token).length >= 3);
}
```

并在 `apps/local/src/core/search.test.ts` 的 `ftsEligible` 用例中追加：

```ts
    expect(ftsEligible('知识 工具')).toBe(false);
    expect(ftsEligible('知识库 工具库')).toBe(true);
```

在 `apps/local/src/storage/sqlite.test.ts` 中删掉本地的 `makeReview` / `makeSettings`，改从工厂导入：

```ts
import { makeEntry, makeReview, makeSettings } from '../test/factories';
```

顶部的 `import type { Review, Settings } from '../core/types';` 一并删除。

在 `describe('SqliteRepository')` 内追加：

```ts
  it('migrates a v1 table and preserves old archive semantics', async () => {
    const db = new NodeSqlDatabase();
    await db.execute(`CREATE TABLE entries (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL, preview_html TEXT,
      source_url TEXT, source_type TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      last_served_at TEXT, last_completed_at TEXT, review_count INTEGER NOT NULL DEFAULT 0,
      weight REAL NOT NULL DEFAULT 1, archived_at TEXT
    )`);
    await db.execute(
      `INSERT INTO entries (id, title, content, preview_html, source_url, source_type, created_at, updated_at, review_count, weight, archived_at)
       VALUES (?, ?, ?, NULL, ?, 'link', ?, ?, 0, 1, ?)`,
      [
        'legacy',
        '旧版归档',
        '旧正文',
        'https://example.com/old',
        '2026-01-01T00:00:00.000Z',
        '2026-01-01T00:00:00.000Z',
        '2026-01-02T00:00:00.000Z',
      ],
    );

    const repo = new SqliteRepository(db);
    const entry = await repo.getEntry('legacy');

    expect(entry?.status).toBe('archived');
    expect(entry?.reviewExcluded).toBe(true);
    expect(entry?.captureType).toBe('link');
    expect(entry?.savedAt).toBe('2026-01-02T00:00:00.000Z');
    expect(entry?.aiTags).toEqual([]);
  });

  it('filters by status and searches Chinese substrings with FTS5 trigram', async () => {
    const repo = await createRepository();
    await repo.putEntry(
      makeEntry({
        id: 'a',
        status: 'archived',
        title: '个人知识收件箱',
        content: '解决收不过来、筛不出来、以后找不到的问题',
        aiTags: ['移动端'],
      }),
    );
    await repo.putEntry(makeEntry({ id: 'b', status: 'inbox', title: '草稿', content: '无关' }));
    await repo.putEntry(
      makeEntry({ id: 'c', status: 'archived', title: '工具', content: 'AI 工具实测' }),
    );

    expect(
      (await repo.listEntries({ statuses: ['archived'], text: '知识' })).map((entry) => entry.id),
    ).toEqual(['a']);
    expect((await repo.listEntries({ text: '移动端' })).map((entry) => entry.id)).toEqual(['a']);
    expect((await repo.listEntries({ text: '知识' })).map((entry) => entry.id)).toEqual(['a']);
    // 每个 token 都短于 3 个码点时必须回退 LIKE；若误走 trigram FTS 会得到空结果
    expect((await repo.listEntries({ text: 'AI 工具' })).map((entry) => entry.id)).toEqual(['c']);
  });

  it('keeps the FTS index in sync when an entry changes or is deleted', async () => {
    const repo = await createRepository();
    await repo.putEntry(
      makeEntry({ id: 'a', status: 'archived', title: '旧标题', content: '旧内容' }),
    );
    await repo.putEntry({
      ...makeEntry({ id: 'a', status: 'archived' }),
      title: '新标题',
      content: '新内容',
    });

    expect((await repo.listEntries({ text: '旧内容' })).map((entry) => entry.id)).toEqual([]);
    expect((await repo.listEntries({ text: '新内容' })).map((entry) => entry.id)).toEqual(['a']);

    await repo.deleteEntry('a');
    expect(await repo.listEntries({ text: '新内容' })).toEqual([]);
  });
```

测试还须覆盖以下质量复审补充用例（最终 `sqlite.test.ts` 为 17 个用例）：

- 半迁移崩溃库（已加 `status` 列但回填未执行）仍能补齐 `captureType`/`reviewExcluded`/`rawContent`/`savedAt`。
- FTS 丢行后重新初始化会按行数差异重建索引并恢复搜索。
- 已有 FTS 表缺少 `canonical_url` 列时 DROP 重建。
- `canonicalUrl` 经 FTS 与 LIKE 两条路径均能命中（LIKE 第 7 个参数用短 token 覆盖）。
- 多 token FTS AND 正例（`'工具库 实测器'` 命中；LIKE 整串匹配会落空），并覆盖 FTS + `statuses` + `limit` 组合。
- FTS5 不可用环境（`execute` 遇 `fts5` 抛错）自动回退 LIKE。
- 损坏的 settings JSON 返回 `null`。
- 现有 v1 迁移用例追加 `rawContent === '旧正文'` 断言。

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/storage/sqlite.test.ts`

Expected: FAIL，`entry.status` 为 `undefined`，或 SQL 报 `no such column: status`。

- [ ] **Step 3: 替换 `sqlite.ts`**

```ts
import type { EntryFilter, Repository } from '../core/repository';
import { ftsEligible, likePattern, toFtsQuery } from '../core/search';
import type {
  AiStatus,
  AiSuggestion,
  CaptureType,
  Entry,
  FetchStatus,
  Review,
  ReviewStatus,
  Settings,
} from '../core/types';

export interface SqlDatabase {
  execute(sql: string, params?: unknown[]): Promise<void>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

interface EntryRow {
  id: string;
  title: string;
  content: string;
  preview_html: string | null;
  source_url: string | null;
  source_type: string;
  created_at: string;
  updated_at: string;
  last_served_at: string | null;
  last_completed_at: string | null;
  review_count: number;
  weight: number;
  archived_at: string | null;
  status: string;
  capture_type: string;
  saved_at: string | null;
  discarded_at: string | null;
  review_excluded: number;
  source_app: string | null;
  raw_content: string | null;
  file_name: string | null;
  mime_type: string | null;
  content_hash: string | null;
  canonical_url: string | null;
  duplicate_of: string | null;
  fetch_status: string;
  fetch_error: string | null;
  ai_status: string;
  ai_summary: string | null;
  ai_tags: string;
  ai_score: number | null;
  ai_suggestion: string | null;
  ai_reason: string | null;
  ai_model: string | null;
  ai_updated_at: string | null;
  ai_duplicate_hint: string | null;
  manual_edited_at: string | null;
}

interface ReviewRow {
  id: string;
  entry_id: string;
  review_date: string;
  status: string;
  created_at: string;
  completed_at: string | null;
}

interface SettingsRow {
  value: string;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    preview_html TEXT,
    source_url TEXT,
    source_type TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_served_at TEXT,
    last_completed_at TEXT,
    review_count INTEGER NOT NULL DEFAULT 0,
    weight REAL NOT NULL DEFAULT 1,
    archived_at TEXT,
    status TEXT NOT NULL DEFAULT 'archived',
    capture_type TEXT NOT NULL DEFAULT 'text',
    saved_at TEXT,
    discarded_at TEXT,
    review_excluded INTEGER NOT NULL DEFAULT 0,
    source_app TEXT,
    raw_content TEXT,
    file_name TEXT,
    mime_type TEXT,
    content_hash TEXT,
    canonical_url TEXT,
    duplicate_of TEXT,
    fetch_status TEXT NOT NULL DEFAULT 'none',
    fetch_error TEXT,
    ai_status TEXT NOT NULL DEFAULT 'none',
    ai_summary TEXT,
    ai_tags TEXT NOT NULL DEFAULT '[]',
    ai_score REAL,
    ai_suggestion TEXT,
    ai_reason TEXT,
    ai_model TEXT,
    ai_updated_at TEXT,
    ai_duplicate_hint TEXT,
    manual_edited_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL,
    review_date TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    completed_at TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS reviews_by_date ON reviews (review_date)',
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
];

const ENTRY_MIGRATIONS: Array<[string, string]> = [
  ['preview_html', 'TEXT'],
  ['status', "TEXT NOT NULL DEFAULT 'archived'"],
  ['capture_type', "TEXT NOT NULL DEFAULT 'text'"],
  ['saved_at', 'TEXT'],
  ['discarded_at', 'TEXT'],
  ['review_excluded', 'INTEGER NOT NULL DEFAULT 0'],
  ['source_app', 'TEXT'],
  ['raw_content', 'TEXT'],
  ['file_name', 'TEXT'],
  ['mime_type', 'TEXT'],
  ['content_hash', 'TEXT'],
  ['canonical_url', 'TEXT'],
  ['duplicate_of', 'TEXT'],
  ['fetch_status', "TEXT NOT NULL DEFAULT 'none'"],
  ['fetch_error', 'TEXT'],
  ['ai_status', "TEXT NOT NULL DEFAULT 'none'"],
  ['ai_summary', 'TEXT'],
  ['ai_tags', "TEXT NOT NULL DEFAULT '[]'"],
  ['ai_score', 'REAL'],
  ['ai_suggestion', 'TEXT'],
  ['ai_reason', 'TEXT'],
  ['ai_model', 'TEXT'],
  ['ai_updated_at', 'TEXT'],
  ['ai_duplicate_hint', 'TEXT'],
  ['manual_edited_at', 'TEXT'],
];

const INDEXES = [
  'CREATE INDEX IF NOT EXISTS entries_by_status ON entries (status)',
  'CREATE INDEX IF NOT EXISTS entries_by_saved ON entries (saved_at)',
  'CREATE INDEX IF NOT EXISTS entries_by_canonical ON entries (canonical_url)',
  'CREATE INDEX IF NOT EXISTS entries_by_hash ON entries (content_hash)',
];

const ENTRY_COLUMNS = [
  'id',
  'title',
  'content',
  'preview_html',
  'source_url',
  'source_type',
  'created_at',
  'updated_at',
  'last_served_at',
  'last_completed_at',
  'review_count',
  'weight',
  'archived_at',
  'status',
  'capture_type',
  'saved_at',
  'discarded_at',
  'review_excluded',
  'source_app',
  'raw_content',
  'file_name',
  'mime_type',
  'content_hash',
  'canonical_url',
  'duplicate_of',
  'fetch_status',
  'fetch_error',
  'ai_status',
  'ai_summary',
  'ai_tags',
  'ai_score',
  'ai_suggestion',
  'ai_reason',
  'ai_model',
  'ai_updated_at',
  'ai_duplicate_hint',
  'manual_edited_at',
] as const;

const SETTINGS_KEY = 'current';
// 桌面端 SQLite 搜索默认按 created_at 倒序最多返回 200 条；Web/IDB 无此上限。
// 这是 Tauri SQL 单次传输的既定差异，翻页能力留待后续版本。
const DEFAULT_SEARCH_LIMIT = 200;

function parseTags(value: unknown): string[] {
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed
          .filter((tag): tag is string => typeof tag === 'string')
          .map((tag) => tag.trim())
          .filter(Boolean)
          .slice(0, 8)
      : [];
  } catch {
    return [];
  }
}

function rowToEntry(row: EntryRow): Entry {
  return {
    id: String(row.id),
    title: String(row.title),
    content: String(row.content),
    previewHtml: row.preview_html === null ? null : String(row.preview_html),
    sourceUrl: row.source_url === null ? null : String(row.source_url),
    sourceType: row.source_type as Entry['sourceType'],
    status: row.status as Entry['status'],
    captureType: row.capture_type as CaptureType,
    savedAt: row.saved_at === null ? String(row.created_at) : String(row.saved_at),
    discardedAt: row.discarded_at === null ? null : String(row.discarded_at),
    reviewExcluded: Number(row.review_excluded) === 1,
    sourceApp: row.source_app === null ? null : String(row.source_app),
    rawContent: row.raw_content === null ? null : String(row.raw_content),
    fileName: row.file_name === null ? null : String(row.file_name),
    mimeType: row.mime_type === null ? null : String(row.mime_type),
    contentHash: row.content_hash === null ? null : String(row.content_hash),
    canonicalUrl: row.canonical_url === null ? null : String(row.canonical_url),
    duplicateOf: row.duplicate_of === null ? null : String(row.duplicate_of),
    fetchStatus: row.fetch_status as FetchStatus,
    fetchError: row.fetch_error === null ? null : String(row.fetch_error),
    aiStatus: row.ai_status as AiStatus,
    aiSummary: row.ai_summary === null ? null : String(row.ai_summary),
    aiTags: parseTags(row.ai_tags),
    aiScore: row.ai_score === null ? null : Number(row.ai_score),
    aiSuggestion: row.ai_suggestion as AiSuggestion | null,
    aiReason: row.ai_reason === null ? null : String(row.ai_reason),
    aiModel: row.ai_model === null ? null : String(row.ai_model),
    aiUpdatedAt: row.ai_updated_at === null ? null : String(row.ai_updated_at),
    aiDuplicateHint: row.ai_duplicate_hint === null ? null : String(row.ai_duplicate_hint),
    manualEditedAt: row.manual_edited_at === null ? null : String(row.manual_edited_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    lastServedAt: row.last_served_at === null ? null : String(row.last_served_at),
    lastCompletedAt: row.last_completed_at === null ? null : String(row.last_completed_at),
    reviewCount: Number(row.review_count),
    weight: Number(row.weight),
    archivedAt: row.archived_at === null ? null : String(row.archived_at),
  };
}

function rowToReview(row: ReviewRow): Review {
  return {
    id: String(row.id),
    entryId: String(row.entry_id),
    reviewDate: String(row.review_date),
    status: row.status as ReviewStatus,
    createdAt: String(row.created_at),
    completedAt: row.completed_at === null ? null : String(row.completed_at),
  };
}

function entryValues(entry: Entry): unknown[] {
  return [
    entry.id,
    entry.title,
    entry.content,
    entry.previewHtml,
    entry.sourceUrl,
    entry.sourceType,
    entry.createdAt,
    entry.updatedAt,
    entry.lastServedAt,
    entry.lastCompletedAt,
    entry.reviewCount,
    entry.weight,
    entry.archivedAt,
    entry.status,
    entry.captureType,
    entry.savedAt,
    entry.discardedAt,
    entry.reviewExcluded ? 1 : 0,
    entry.sourceApp,
    entry.rawContent,
    entry.fileName,
    entry.mimeType,
    entry.contentHash,
    entry.canonicalUrl,
    entry.duplicateOf,
    entry.fetchStatus,
    entry.fetchError,
    entry.aiStatus,
    entry.aiSummary,
    JSON.stringify(entry.aiTags),
    entry.aiScore,
    entry.aiSuggestion,
    entry.aiReason,
    entry.aiModel,
    entry.aiUpdatedAt,
    entry.aiDuplicateHint,
    entry.manualEditedAt,
  ];
}

/**
 * SQLite 版的 Repository。
 * 桌面端由 Tauri SQL 提供连接，测试由 Node 自带 SQLite 提供连接。
 * FTS5 只做索引，不挂触发器；写入和删除时手动同步，缺 FTS5 时自动回退 LIKE。
 */
export class SqliteRepository implements Repository {
  private ready: Promise<void> | null = null;
  private ftsAvailable = false;

  constructor(private readonly db: SqlDatabase) {}

  initialize(): Promise<void> {
    if (!this.ready) {
      this.ready = this.createSchema().catch((error: unknown) => {
        this.ready = null;
        throw error;
      });
    }
    return this.ready;
  }

  private async createSchema(): Promise<void> {
    for (const statement of SCHEMA) await this.db.execute(statement);

    const columns = await this.db.select<{ name: string }>('PRAGMA table_info(entries)');
    const names = new Set(columns.map((column) => column.name));
    for (const [name, definition] of ENTRY_MIGRATIONS) {
      if (!names.has(name)) {
        await this.db.execute(`ALTER TABLE entries ADD COLUMN ${name} ${definition}`);
        names.add(name);
      }
    }

    // 回填按行幂等，每次初始化都执行：即使上次迁移在加列后、回填前崩溃，
    // 重启后仍能补齐，而不是被一次性开关永久跳过。
    await this.db.execute(
      "UPDATE entries SET capture_type = CASE source_type WHEN 'link' THEN 'link' WHEN 'file' THEN 'docx' ELSE 'text' END WHERE capture_type = 'text' AND source_type IN ('link', 'file')",
    );
    await this.db.execute(
      'UPDATE entries SET saved_at = COALESCE(saved_at, archived_at, created_at)',
    );
    // raw_content 为 NULL 是“尚未回填”的可靠标记；先据此恢复旧归档条目的回顾排除，
    // 再填 raw_content，保证后续初始化不会重复覆盖用户手动切换的 review_excluded。
    await this.db.execute(
      'UPDATE entries SET review_excluded = 1 WHERE raw_content IS NULL AND archived_at IS NOT NULL',
    );
    await this.db.execute('UPDATE entries SET raw_content = content WHERE raw_content IS NULL');

    for (const statement of INDEXES) await this.db.execute(statement);
    await this.setupFts();
  }

  private async setupFts(): Promise<void> {
    try {
      const existing = await this.db.select<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'entries_fts'",
      );
      let exists = existing.length > 0;
      if (exists) {
        const columns = await this.db.select<{ name: string }>(
          'PRAGMA table_info(entries_fts)',
        );
        if (!columns.some((column) => column.name === 'canonical_url')) {
          await this.db.execute('DROP TABLE entries_fts');
          exists = false;
        }
      }
      if (!exists) {
        await this.db.execute(
          `CREATE VIRTUAL TABLE entries_fts USING fts5(
            title, content, ai_summary, ai_tags, source_app, source_url, canonical_url,
            tokenize='trigram'
          )`,
        );
      }
      const counts = await this.db.select<{ entry_count: number; fts_count: number }>(
        'SELECT (SELECT COUNT(*) FROM entries) AS entry_count, (SELECT COUNT(*) FROM entries_fts) AS fts_count',
      );
      if (Number(counts[0]?.entry_count ?? 0) !== Number(counts[0]?.fts_count ?? 0)) {
        await this.rebuildFts();
      }
      this.ftsAvailable = true;
    } catch {
      this.ftsAvailable = false;
    }
  }

  private async rebuildFts(): Promise<void> {
    await this.db.execute('DELETE FROM entries_fts');
    await this.db.execute(
      `INSERT INTO entries_fts (rowid, title, content, ai_summary, ai_tags, source_app, source_url, canonical_url)
       SELECT rowid, title, content, COALESCE(ai_summary, ''), COALESCE(ai_tags, '[]'),
         COALESCE(source_app, ''), COALESCE(source_url, ''), COALESCE(canonical_url, '')
       FROM entries`,
    );
  }

  private async syncFts(entry: Entry): Promise<void> {
    if (!this.ftsAvailable) return;
    try {
      const rows = await this.db.select<{ rowid: number }>(
        'SELECT rowid FROM entries WHERE id = ? LIMIT 1',
        [entry.id],
      );
      const rowid = rows[0]?.rowid;
      if (rowid === undefined) return;
      await this.db.execute('DELETE FROM entries_fts WHERE rowid = ?', [rowid]);
      await this.db.execute(
        `INSERT INTO entries_fts (rowid, title, content, ai_summary, ai_tags, source_app, source_url, canonical_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rowid,
          entry.title,
          entry.content,
          entry.aiSummary ?? '',
          JSON.stringify(entry.aiTags),
          entry.sourceApp ?? '',
          entry.sourceUrl ?? '',
          entry.canonicalUrl ?? '',
        ],
      );
    } catch {
      // 单次索引失败不阻塞主写入；本次会话回退 LIKE，下次初始化按行数差异自愈。
      this.ftsAvailable = false;
    }
  }

  async listEntries(filter: EntryFilter = {}): Promise<Entry[]> {
    await this.initialize();
    if (filter.text?.trim()) return this.searchEntries(filter);
    return (await this.selectRows(filter)).map(rowToEntry);
  }

  private async selectRows(filter: EntryFilter): Promise<EntryRow[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.statuses?.length) {
      where.push(`status IN (${filter.statuses.map(() => '?').join(', ')})`);
      params.push(...filter.statuses);
    }
    const limit = filter.limit && filter.limit > 0 ? filter.limit : null;
    const sql = `SELECT * FROM entries${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
      ORDER BY created_at DESC, id DESC${limit ? ' LIMIT ?' : ''}`;
    return this.db.select<EntryRow>(sql, limit ? [...params, limit] : params);
  }

  private async searchEntries(filter: EntryFilter): Promise<Entry[]> {
    const text = filter.text?.trim() ?? '';
    const limit = filter.limit && filter.limit > 0 ? filter.limit : DEFAULT_SEARCH_LIMIT;
    if (this.ftsAvailable && ftsEligible(text)) {
      const query = toFtsQuery(text);
      if (query) {
        try {
          const where = ['entries_fts MATCH ?'];
          const params: unknown[] = [query];
          if (filter.statuses?.length) {
            where.push(`e.status IN (${filter.statuses.map(() => '?').join(', ')})`);
            params.push(...filter.statuses);
          }
          params.push(limit);
          const rows = await this.db.select<EntryRow>(
            `SELECT e.* FROM entries e
             JOIN entries_fts ON entries_fts.rowid = e.rowid
             WHERE ${where.join(' AND ')}
             ORDER BY e.created_at DESC, e.id DESC LIMIT ?`,
            params,
          );
          return rows.map(rowToEntry);
        } catch {
          // FTS5 查询语法或分词失败时回退到 LIKE，不把搜索变成不可用。
        }
      }
    }

    const pattern = likePattern(text);
    const where = [
      `(title LIKE ? ESCAPE '!' OR content LIKE ? ESCAPE '!' OR COALESCE(ai_summary, '') LIKE ? ESCAPE '!'
        OR ai_tags LIKE ? ESCAPE '!' OR COALESCE(source_app, '') LIKE ? ESCAPE '!'
        OR COALESCE(source_url, '') LIKE ? ESCAPE '!' OR COALESCE(canonical_url, '') LIKE ? ESCAPE '!')`,
    ];
    const params: unknown[] = [pattern, pattern, pattern, pattern, pattern, pattern, pattern];
    if (filter.statuses?.length) {
      where.push(`status IN (${filter.statuses.map(() => '?').join(', ')})`);
      params.push(...filter.statuses);
    }
    params.push(limit);
    const rows = await this.db.select<EntryRow>(
      `SELECT * FROM entries WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`,
      params,
    );
    return rows.map(rowToEntry);
  }

  async getEntry(id: string): Promise<Entry | null> {
    await this.initialize();
    const rows = await this.db.select<EntryRow>('SELECT * FROM entries WHERE id = ? LIMIT 1', [id]);
    return rows.length ? rowToEntry(rows[0]!) : null;
  }

  async putEntry(entry: Entry): Promise<void> {
    await this.initialize();
    const updates = ENTRY_COLUMNS.filter((column) => column !== 'id')
      .map((column) => `${column} = excluded.${column}`)
      .join(', ');
    await this.db.execute(
      `INSERT INTO entries (${ENTRY_COLUMNS.join(', ')})
       VALUES (${ENTRY_COLUMNS.map(() => '?').join(', ')})
       ON CONFLICT(id) DO UPDATE SET ${updates}`,
      entryValues(entry),
    );
    await this.syncFts(entry);
  }

  async deleteEntry(id: string): Promise<void> {
    await this.initialize();
    if (this.ftsAvailable) {
      try {
        await this.db.execute(
          'DELETE FROM entries_fts WHERE rowid IN (SELECT rowid FROM entries WHERE id = ?)',
          [id],
        );
      } catch {
        // 索引清理失败不阻塞删除；本次会话回退 LIKE，下次初始化按行数差异自愈。
        this.ftsAvailable = false;
      }
    }
    await this.db.execute('DELETE FROM reviews WHERE entry_id = ?', [id]);
    await this.db.execute('DELETE FROM entries WHERE id = ?', [id]);
  }

  async listReviews(date: string): Promise<Review[]> {
    await this.initialize();
    const rows = await this.db.select<ReviewRow>('SELECT * FROM reviews WHERE review_date = ?', [
      date,
    ]);
    return rows.map(rowToReview);
  }

  async getReview(id: string): Promise<Review | null> {
    await this.initialize();
    const rows = await this.db.select<ReviewRow>('SELECT * FROM reviews WHERE id = ? LIMIT 1', [
      id,
    ]);
    return rows.length ? rowToReview(rows[0]!) : null;
  }

  async putReview(review: Review): Promise<void> {
    await this.initialize();
    await this.db.execute(
      `INSERT INTO reviews (id, entry_id, review_date, status, created_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         entry_id = excluded.entry_id,
         review_date = excluded.review_date,
         status = excluded.status,
         created_at = excluded.created_at,
         completed_at = excluded.completed_at`,
      [
        review.id,
        review.entryId,
        review.reviewDate,
        review.status,
        review.createdAt,
        review.completedAt,
      ],
    );
  }

  async getSettings(): Promise<Settings | null> {
    await this.initialize();
    const rows = await this.db.select<SettingsRow>(
      'SELECT value FROM settings WHERE key = ? LIMIT 1',
      [SETTINGS_KEY],
    );
    if (!rows.length) return null;
    try {
      return JSON.parse(String(rows[0]!.value)) as Settings;
    } catch {
      return null;
    }
  }

  async putSettings(settings: Settings): Promise<void> {
    await this.initialize();
    await this.db.execute(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [SETTINGS_KEY, JSON.stringify(settings)],
    );
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/storage/sqlite.test.ts`

Expected: 所有 SQLite 用例通过；新增用例覆盖旧库迁移、FTS5 长查询、短查询 LIKE 回退和索引同步。

- [ ] **Step 5: 检查点**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/core src/storage
```

Expected: core 与 storage 下已改造的测试通过。仍会有旧 `service.test.ts` 因 Entry 新字段失败，留给 Task 7。

---

### Task 7: AI 结果契约与模拟整理

**Files:**
- Create: `apps/local/src/core/ai.ts`
- Test: `apps/local/src/core/ai.test.ts`

- [ ] **Step 1: 写失败的测试**

创建 `apps/local/src/core/ai.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { AiError, mockEnrichment, parseAiEnrichment } from './ai';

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
    try {
      parseAiEnrichment({ summary: '摘要', reason: '' });
    } catch (error) {
      expect((error as AiError).code).toBe('AI_INVALID_RESPONSE');
    }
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
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/ai.test.ts`

Expected: FAIL，`Failed to resolve import "./ai"`。

- [ ] **Step 3: 实现 `ai.ts`**

```ts
import type { AiSuggestion } from './types';

export const AI_MODEL = 'deepseek-flash';
export const AI_MAX_TAGS = 5;
export const AI_MAX_TEXT = 6_000;

export type AiErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_TIMEOUT'
  | 'AI_INVALID_RESPONSE'
  | 'AI_REQUEST_FAILED';

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
    readonly status = 0,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export interface AiEnrichment {
  summary: string;
  tags: string[];
  valueScore: number;
  suggestedAction: AiSuggestion;
  reason: string;
  duplicateHint: string | null;
}

export interface RawAiResponse {
  summary?: unknown;
  tags?: unknown;
  valueScore?: unknown;
  suggestedAction?: unknown;
  reason?: unknown;
  duplicateHint?: unknown;
}

const SUGGESTIONS: readonly AiSuggestion[] = ['archive', 'review', 'discard', 'unsure'];

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 按 Unicode 码点截断，避免把 emoji 的代理对切成孤立字符。 */
function clip(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('') : value;
}

export function sanitizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const tag = clip(item.replace(/^#+/, '').trim(), 20);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= AI_MAX_TAGS) break;
  }
  return tags;
}

/**
 * 解析 AI 返回的 JSON。无效输入抛 `AI_INVALID_RESPONSE`；
 * 未知建议动作退回 `unsure`，绝不猜一个会删除内容的动作。
 */
export function parseAiEnrichment(value: unknown): AiEnrichment {
  if (typeof value !== 'object' || value === null) {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回格式不正确');
  }
  const raw = value as RawAiResponse;
  const summary = text(raw.summary);
  const reason = text(raw.reason);
  const score = typeof raw.valueScore === 'number' ? raw.valueScore : Number.NaN;
  if (!summary || !reason || !Number.isFinite(score)) {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回缺少摘要、理由或价值分');
  }
  const suggestion = SUGGESTIONS.includes(raw.suggestedAction as AiSuggestion)
    ? (raw.suggestedAction as AiSuggestion)
    : 'unsure';
  return {
    summary: clip(summary, 300),
    tags: sanitizeTags(raw.tags),
    valueScore: Math.min(1, Math.max(0, score)),
    suggestedAction: suggestion,
    reason: clip(reason, 300),
    duplicateHint: clip(text(raw.duplicateHint), 200) || null,
  };
}

const TAG_RULES: Array<[RegExp, string]> = [
  [/知识|笔记|收藏|收件箱/, '知识管理'],
  [/手机|移动|Android|iOS/i, '移动端'],
  [/模型|提示词|DeepSeek|\bAI\b/i, 'AI'],
  [/产品|用户|需求|场景/, '产品'],
  [/代码|开发|工程|架构|TypeScript|SQL/i, '开发'],
  [/阅读|文章|书|写作/, '阅读'],
  [/工作|效率|时间|流程/, '效率'],
  [/健康|运动|睡眠/, '健康'],
];

function mockTags(title: string, body: string): string[] {
  const source = `${title}\n${body}`;
  const tags = TAG_RULES.filter(([pattern]) => pattern.test(source)).map(([, tag]) => tag);
  if (!tags.length) tags.push('待整理');
  return tags.slice(0, AI_MAX_TAGS);
}

/**
 * 模拟 AI：只在没有真实 Key 时使用，结果必须由界面明确标注“模拟 AI”。
 * 它永远不改变条目状态，只给建议。
 */
export function mockEnrichment(input: { title: string; text: string }): AiEnrichment {
  const body = input.text.replace(/\s+/g, ' ').trim();
  const fallback = body || input.title.trim() || '（无内容）';
  const clipped = clip(fallback, 110);
  const summary = clipped === fallback ? fallback : `${clipped}…`;
  const isShort = body.length < 20;
  const isLong = body.length >= 400;
  const suggestion: AiSuggestion = isShort ? 'discard' : isLong ? 'archive' : 'review';
  const score = isShort ? 0.12 : isLong ? 0.82 : 0.62;
  return {
    summary,
    tags: mockTags(input.title, body),
    valueScore: score,
    suggestedAction: suggestion,
    reason: isShort
      ? '内容很短，信息量有限；这只是建议，是否丢弃由你决定。'
      : isLong
        ? '内容较长，包含可复用的信息，建议存档后进入回顾。'
        : '内容有明确主题，建议存档或稍后回顾。',
    duplicateHint: null,
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/ai.test.ts`

Expected: `Tests  16 passed`（质量复审补充了非对象输入、NaN/Infinity、夹取边界、tags 非数组/超 5 截断、动作/提示兜底、emoji 截断、mock 空输入、长度边界 19/20/399/400、摘要省略号、待整理标签、英文单词不误标 AI 等用例）。

- [ ] **Step 5: 检查点**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/ai.test.ts src/core/items.test.ts src/core/dedupe.test.ts src/core/capture.test.ts src/core/search.test.ts`

Expected: 全部通过。

---

### Task 8: Service 生命周期、AI/抓取结果写入与导出

**Files:**
- Modify: `apps/local/src/core/service.ts`
- Modify: `apps/local/src/core/service.test.ts`
- Modify: `apps/local/src/core/recall.ts`
- Test: `apps/local/src/core/recall.test.ts`

- [ ] **Step 1: 写失败的 Service 测试**

把 `apps/local/src/core/service.test.ts` 替换为：

```ts
import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../storage/memory';
import { makeEntry } from '../test/factories';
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

  it('统计按三态计数；导出 v2 后再导入不丢字段', async () => {
    const { service } = createService();
    const entry = await service.capture({ content: '个人知识收件箱' });
    await service.archiveEntry(entry.id);
    await service.applyAiResult(entry.id, enrichment({ tags: ['产品', '移动端'] }), 'deepseek-flash', 'real');
    await service.capture({ content: '收件箱草稿' });
    await service.discardEntry((await service.capture({ content: '要丢弃的' })).id);

    const stats = await service.stats();
    expect(stats.inbox).toBe(1);
    expect(stats.archived).toBe(1);
    expect(stats.discarded).toBe(1);
    expect(stats.total).toBe(3);

    const json = await service.exportJson();
    const payload = JSON.parse(json) as { version: number; entries: Array<Record<string, unknown>> };
    expect(payload.version).toBe(2);
    expect(payload.entries[0]?.status).toBeDefined();

    const archivedPayload = payload.entries.find((raw) => raw.id === entry.id);
    expect(archivedPayload?.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(archivedPayload?.canonical_url).toBeNull();
    expect(archivedPayload?.weight).toBe(1);
    expect(archivedPayload?.review_count).toBe(0);
    expect(archivedPayload?.duplicate_of).toBeNull();
    expect(archivedPayload?.fetch_status).toBe('none');

    const target = createService();
    const result = await target.service.importLegacyJson(json);
    expect(result.imported).toBe(3);
    const imported = await target.service.getEntry(entry.id);
    expect(imported?.status).toBe('archived');
    expect(imported?.aiTags).toEqual(['产品', '移动端']);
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

  it('exportMarkdown 包含标题、状态、来源与标签', async () => {
    const { service } = createService();
    const entry = await service.capture({ title: '导出标题', content: 'https://example.com/md' });
    await service.archiveEntry(entry.id);
    await service.applyAiResult(entry.id, enrichment({ tags: ['产品'] }), 'deepseek-flash', 'real');

    const markdown = await service.exportMarkdown();
    expect(markdown).toContain('## 导出标题');
    expect(markdown).toContain('已存档');
    expect(markdown).toContain('来源：https://example.com/md');
    expect(markdown).toContain('标签：产品');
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/service.test.ts`

Expected: FAIL，`service.listInbox is not a function`，或 `service.applyAiResult is not a function`。

- [ ] **Step 3: 替换 `service.ts`**

```ts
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
  ImportResult,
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
  };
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
      previewHtml: null,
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

  async getEntry(id: string): Promise<Entry | null> {
    return this.repo.getEntry(id);
  }

  private async requireEntry(id: string): Promise<Entry> {
    const entry = await this.repo.getEntry(id);
    if (!entry) throw new Error('条目不存在');
    return entry;
  }

  async archiveEntry(id: string): Promise<Entry> {
    const entry = await this.requireEntry(id);
    const updated = archiveEntryRecord(entry, this.clock().toISOString());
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
    let imported = 0;
    let skipped = parsed.skipped;

    for (const entry of parsed.entries) {
      if (existing.has(entry.id)) {
        skipped += 1;
        continue;
      }
      await this.repo.putEntry(entry);
      existing.add(entry.id);
      imported += 1;
    }

    return { imported, skipped, total: parsed.total };
  }

  async exportJson(): Promise<string> {
    const entries = (await this.repo.listEntries()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    return JSON.stringify(
      {
        app: '知树 KnowTree Local',
        version: 2,
        exported_at: this.clock().toISOString(),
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
    const lines = ['# 知树 KnowTree 导出', '', `> 导出时间：${this.clock().toISOString()}`, ''];
    for (const entry of entries) {
      const status =
        entry.status === 'archived' ? '已存档' : entry.status === 'discarded' ? '已丢弃' : '收件箱';
      lines.push(`## ${entry.title}`, '', `- 状态：${status}`, `- 收录时间：${entry.savedAt}`);
      if (entry.sourceUrl) lines.push(`- 来源：${entry.sourceUrl}`);
      if (entry.aiTags.length) lines.push(`- 标签：${entry.aiTags.join('、')}`);
      lines.push('', entry.aiSummary || entry.content, '', '---', '');
    }
    return lines.join('\n');
  }
}
```

- [ ] **Step 4: 更新 `recall.ts`**

只改候选筛选，保留现有的 `scoreEntry` 和加权随机抽取逻辑（规格要求沿用原回顾算法）：

在文件顶部加入：

```ts
import { isReviewEligible } from './items';
```

把 `selectDailyEntries` 里的这一行：

```ts
  const active = entries.filter((entry) => !entry.archivedAt);
```

替换为：

```ts
  const active = entries.filter(isReviewEligible);
```

文件其余部分（`scoreEntry`、不放回加权抽取、`rng` 参数）保持原样，不要重写。同时把 `selectDailyEntries` 上方的注释改为“按权重随机抽取，不放回；只抽取已存档且未排除回顾的条目。”

- [ ] **Step 5: 更新 `recall.test.ts`**

把 `apps/local/src/core/recall.test.ts` 整体替换为：

```ts
import { describe, expect, it } from 'vitest';
import { scoreEntry, selectDailyEntries } from './recall';
import { makeEntry } from '../test/factories';

const NOW = new Date('2026-11-11T12:00:00.000Z');
const ARCHIVED_AT = '2026-11-01T00:00:00.000Z';

describe('scoreEntry', () => {
  it('gives a brand-new entry the minimum recency score', () => {
    const entry = makeEntry({ createdAt: NOW.toISOString(), weight: 1 });
    expect(scoreEntry(entry, NOW)).toBeCloseTo(0.3, 5);
  });

  it('ramps to full weight after thirty days without a review', () => {
    const entry = makeEntry({
      lastServedAt: '2026-10-12T12:00:00.000Z',
      weight: 2,
    });
    expect(scoreEntry(entry, NOW)).toBeCloseTo(2, 5);
  });

  it('uses weight as a multiplier', () => {
    const base = makeEntry({ lastServedAt: '2026-11-01T12:00:00.000Z' });
    const heavy = { ...base, weight: 3 };
    expect(scoreEntry(heavy, NOW)).toBeCloseTo(scoreEntry(base, NOW) * 3, 5);
  });
});

describe('selectDailyEntries', () => {
  it('returns the requested number of unique entries', () => {
    const entries = [
      makeEntry({ id: 'a', status: 'archived', archivedAt: ARCHIVED_AT }),
      makeEntry({ id: 'b', status: 'archived', archivedAt: ARCHIVED_AT }),
      makeEntry({ id: 'c', status: 'archived', archivedAt: ARCHIVED_AT }),
    ];
    const picked = selectDailyEntries(entries, 2, NOW, () => 0.5);
    expect(picked).toHaveLength(2);
    expect(new Set(picked.map((entry) => entry.id)).size).toBe(2);
  });

  it('只抽取已存档且未排除回顾的条目', () => {
    const entries = [
      makeEntry({ id: 'inbox', status: 'inbox' }),
      makeEntry({ id: 'archived', status: 'archived', archivedAt: ARCHIVED_AT }),
      makeEntry({
        id: 'excluded',
        status: 'archived',
        archivedAt: ARCHIVED_AT,
        reviewExcluded: true,
      }),
      makeEntry({ id: 'discarded', status: 'discarded' }),
    ];
    const picked = selectDailyEntries(entries, 3, NOW, () => 0.5);
    expect(picked.map((entry) => entry.id)).toEqual(['archived']);
  });

  it('returns everything when there are fewer entries than requested', () => {
    const entries = [makeEntry({ id: 'a', status: 'archived', archivedAt: ARCHIVED_AT })];
    expect(selectDailyEntries(entries, 3, NOW, () => 0.5)).toHaveLength(1);
  });

  it('returns nothing for a zero count', () => {
    const entries = [makeEntry({ id: 'a', status: 'archived', archivedAt: ARCHIVED_AT })];
    expect(selectDailyEntries(entries, 0, NOW, () => 0.5)).toEqual([]);
  });
});
```

- [ ] **Step 6: 运行测试确认通过**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/core/service.test.ts src/core/recall.test.ts
```

Expected: service 20 个、recall 7 个，共 27 个用例全部通过。

- [ ] **Step 7: 检查点**

Run: `corepack pnpm --dir apps/local exec vitest run src/core src/storage`

Expected: 全部通过（含 Task 9 已完成的 `import.test.ts` 13 个用例）。`tsc --noEmit` 此时仍有 `src/main.ts` 的旧 API 错误（`list`/`archive`/`Stats.active`/`CaptureInput.previewHtml`），由后续 UI 任务重写 `main.ts` 时消除；`service.ts` 与 `recall.ts` 必须零错误。

---

### Task 9: 导入兼容 v0.1 与 v2 导出

**Files:**
- Modify: `apps/local/src/core/import.ts`
- Modify: `apps/local/src/core/import.test.ts`

- [ ] **Step 1: 增加失败的测试**

在 `apps/local/src/core/import.test.ts` 追加：

```ts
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/import.test.ts`

Expected: FAIL，新增用例中 4 个失败（类型映射、回顾资格、字符串字段、版本闸门），共 13 个用例 9 过 4 败；`status` / `aiTags` 等字段为 `undefined` 或映射错误。

- [ ] **Step 3: 替换 `import.ts`**

```ts
import type {
  AiStatus,
  AiSuggestion,
  CaptureType,
  Entry,
  EntrySourceType,
  EntryStatus,
  FetchStatus,
} from './types';
import { parseIsoOrNull } from './date';
import { sanitizeTags } from './ai';

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function parseTagsInput(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

function deriveTitle(content: string): string {
  const firstLine = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return (firstLine ?? '').slice(0, 160);
}

const SOURCE_TYPES: readonly EntrySourceType[] = ['text', 'link', 'file'];
const STATUSES: readonly EntryStatus[] = ['inbox', 'archived', 'discarded'];
const CAPTURE_TYPES: readonly CaptureType[] = ['text', 'link', 'image', 'pdf', 'docx'];
const FETCH_STATUSES: readonly FetchStatus[] = ['none', 'pending', 'done', 'error'];
const AI_STATUSES: readonly AiStatus[] = ['none', 'pending', 'done', 'error', 'mock'];
const SUGGESTIONS: readonly AiSuggestion[] = ['archive', 'review', 'discard', 'unsure'];

function mapCaptureType(
  raw: unknown,
  sourceUrl: string | null,
  mimeType: string | null,
): CaptureType {
  const value = asString(raw);
  if (value === 'web') return 'link';
  if (value === 'clip') return sourceUrl ? 'link' : 'text';
  if (value === 'manual') return 'text';
  if (value === 'file') {
    if (mimeType === 'application/pdf') return 'pdf';
    if (mimeType?.startsWith('image/')) return 'image';
    return 'docx';
  }
  return oneOf(value, CAPTURE_TYPES) ?? (sourceUrl ? 'link' : 'text');
}

function mapSourceType(raw: unknown, captureType: CaptureType): EntrySourceType {
  const explicit = oneOf(raw, SOURCE_TYPES);
  if (explicit) return explicit;
  if (captureType === 'link') return 'link';
  if (captureType === 'image' || captureType === 'pdf' || captureType === 'docx') return 'file';
  return 'text';
}

/** 把旧版 KnowTree 导出或 v2 导出的一条记录映射到本地模型。 */
export function normalizeLegacyEntry(
  raw: unknown,
  now: Date,
  idFactory: () => string,
): Entry | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  const content = asString(record.content) || asString(record.summary);
  const sourceUrl = asString(record.source_url) || null;
  const title = asString(record.title) || deriveTitle(content);
  if (!title && !content && !sourceUrl) return null;

  const createdAt = parseIsoOrNull(record.created_at) ?? now.toISOString();
  const updatedAt = parseIsoOrNull(record.updated_at) ?? createdAt;
  const explicitStatus = oneOf(record.status, STATUSES);
  const deletedAt = parseIsoOrNull(record.deleted_at);
  const discardedAt = parseIsoOrNull(record.discarded_at) ?? deletedAt;
  const status: EntryStatus = explicitStatus ?? (discardedAt ? 'discarded' : 'archived');
  // v0.1 没有 status/archived_at：导入为已存档但保持旧版回顾资格（reviewExcluded 为 false）。
  // 只有 v2 明确 status: 'archived' 且缺 archived_at 时才用创建时间兜底。
  const archivedAt =
    parseIsoOrNull(record.archived_at)
    ?? (explicitStatus === 'archived' ? (deletedAt ?? createdAt) : null);
  const mimeType = asString(record.mime_type) || null;
  const captureType = mapCaptureType(record.capture_type, sourceUrl, mimeType);
  const sourceType = mapSourceType(record.source_type, captureType);
  const rawTags = record.ai_tags ?? record.tags;

  return {
    id: asString(record.id) || idFactory(),
    title: (title || '未命名').slice(0, 200),
    content: content || sourceUrl || '',
    previewHtml: asString(record.preview_html) || null,
    sourceUrl,
    sourceType,
    status,
    captureType,
    savedAt: parseIsoOrNull(record.saved_at) ?? archivedAt ?? createdAt,
    discardedAt,
    reviewExcluded:
      asBoolean(record.review_excluded) ?? (explicitStatus === 'archived' && archivedAt !== null),
    sourceApp: asString(record.source_app) || null,
    rawContent: asString(record.raw_content) || content || null,
    fileName: asString(record.file_name) || null,
    mimeType,
    contentHash: asString(record.content_hash) || null,
    canonicalUrl: asString(record.canonical_url) || null,
    duplicateOf: asString(record.duplicate_of) || null,
    fetchStatus: oneOf(record.fetch_status, FETCH_STATUSES) ?? 'none',
    fetchError: asString(record.fetch_error) || null,
    aiStatus: oneOf(record.ai_status, AI_STATUSES) ?? 'none',
    aiSummary: asString(record.ai_summary) || null,
    aiTags: sanitizeTags(parseTagsInput(rawTags)),
    aiScore:
      record.ai_score === null || record.ai_score === undefined
        ? null
        : Number.isFinite(Number(record.ai_score))
          ? Number(record.ai_score)
          : null,
    aiSuggestion: oneOf(record.ai_suggestion, SUGGESTIONS),
    aiReason: asString(record.ai_reason) || null,
    aiModel: asString(record.ai_model) || null,
    aiUpdatedAt: parseIsoOrNull(record.ai_updated_at),
    aiDuplicateHint: asString(record.ai_duplicate_hint) || null,
    manualEditedAt: parseIsoOrNull(record.manual_edited_at),
    createdAt,
    updatedAt,
    lastServedAt: parseIsoOrNull(record.last_served_at) ?? parseIsoOrNull(record.last_recalled_at),
    lastCompletedAt: parseIsoOrNull(record.last_completed_at),
    reviewCount: Math.max(
      0,
      Math.floor(asNumber(record.review_count ?? record.recall_count, 0)),
    ),
    weight: Math.max(0.1, asNumber(record.weight, 1)),
    archivedAt,
  };
}

export function importLegacyExport(
  text: string,
  now: Date = new Date(),
  idFactory: () => string = () => crypto.randomUUID(),
): { entries: Entry[]; total: number; skipped: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('不是有效的 JSON 文件');
  }

  const version =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? Number((parsed as { version?: unknown }).version)
      : Number.NaN;
  if (Number.isFinite(version) && version > 2) {
    throw new Error('导出文件版本过新，请升级知树后再导入');
  }

  const rawEntries = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown }).entries)
      ? ((parsed as { entries: unknown[] }).entries)
      : null;

  if (!rawEntries) throw new Error('文件里没有 entries 数组');

  const seen = new Set<string>();
  const entries: Entry[] = [];
  let skipped = 0;

  for (const raw of rawEntries) {
    const entry = normalizeLegacyEntry(raw, now, idFactory);
    if (!entry || seen.has(entry.id)) {
      skipped += 1;
      continue;
    }
    seen.add(entry.id);
    entries.push(entry);
  }

  return { entries, total: rawEntries.length, skipped };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/core/import.test.ts`

Expected: 13 个用例全部通过（旧导出、v2、v0.1 边界值与版本闸门）。

- [ ] **Step 5: 检查点**

Run: `corepack pnpm --dir apps/local exec vitest run src/core src/storage`

Expected: core 与 storage 全部通过。

---

### Task 10: 本地安全抓取（SSRF 防护、2 MB、15 秒）

**Files:**
- Create: `apps/local/src/server/safe-fetch.ts`（从 `apps/api/src/lib/safe-fetch.ts` 复制后修改）
- Test: `apps/local/src/server/safe-fetch.test.ts`

- [ ] **Step 1: 先复制现有实现**

Run:

```bash
cp apps/api/src/lib/safe-fetch.ts apps/local/src/server/safe-fetch.ts
```

Windows PowerShell 等价命令：

```powershell
Copy-Item apps/api/src/lib/safe-fetch.ts apps/local/src/server/safe-fetch.ts
```

- [ ] **Step 2: 写失败的测试**

创建 `apps/local/src/server/safe-fetch.test.ts`：

```ts
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  UnsafeUrlError,
  assertPublicUrl,
  createSafeLookup,
  isPublicAddress,
  safeFetchPage,
  type LookupAll,
  type RawResponse,
} from './safe-fetch';

const publicLookup: LookupAll = async () => [{ address: '93.184.216.34', family: 4 }];

function response(partial: Partial<RawResponse>): RawResponse {
  return { status: 200, body: Buffer.from('<html><body>ok</body></html>'), ...partial };
}

describe('assertPublicUrl', () => {
  it('rejects non-http protocols, credentials and local addresses', () => {
    for (const value of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'https://user:pass@example.com/',
      'http://localhost/',
      'http://127.0.0.1/',
      'http://10.0.0.1/',
      'http://192.168.1.1/',
      'http://[::1]/',
      'http://metadata.google.internal/',
    ]) {
      expect(() => assertPublicUrl(value)).toThrow(UnsafeUrlError);
    }
  });

  it('accepts public http(s)', () => {
    expect(assertPublicUrl('https://example.com/a').hostname).toBe('example.com');
    expect(assertPublicUrl('http://93.184.216.34/a').hostname).toBe('93.184.216.34');
  });

  it('classifies private and public IPs', () => {
    expect(isPublicAddress('93.184.216.34')).toBe(true);
    expect(isPublicAddress('127.0.0.1')).toBe(false);
    expect(isPublicAddress('::1')).toBe(false);
    expect(isPublicAddress('2606:4700:4700::1111')).toBe(true);
  });

  it('classifies IPv4-mapped and NAT64 addresses', () => {
    expect(isPublicAddress('::ffff:8.8.8.8')).toBe(true);
    expect(isPublicAddress('64:ff9b::808:808')).toBe(true);
    expect(isPublicAddress('::ffff:127.0.0.1')).toBe(false);
    expect(isPublicAddress('64:ff9b::a00:1')).toBe(false);
    expect(isPublicAddress('::ffff:169.254.169.254')).toBe(false);
  });
});

describe('safeFetchPage', () => {
  it('revalidates redirects and refuses private targets', async () => {
    await expect(
      safeFetchPage('https://example.com/start', {
        lookup: publicLookup,
        requestOnce: async () => response({ status: 302, location: 'http://127.0.0.1/admin' }),
      }),
    ).rejects.toThrow(UnsafeUrlError);
  });

  it('rejects a hostname that resolves to any private address', async () => {
    const mixedLookup: LookupAll = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ];
    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: mixedLookup,
        requestOnce: async () => response({}),
      }),
    ).rejects.toThrow(UnsafeUrlError);
  });

  it('rejects a redirect whose hostname resolves to a private address', async () => {
    const lookup: LookupAll = async (hostname) =>
      hostname === 'evil.example.org'
        ? [{ address: '10.0.0.1', family: 4 }]
        : [{ address: '93.184.216.34', family: 4 }];
    await expect(
      safeFetchPage('https://example.com/start', {
        lookup,
        requestOnce: async () => response({ status: 302, location: 'https://evil.example.org/admin' }),
      }),
    ).rejects.toThrow(UnsafeUrlError);
  });

  it('revalidates dns answers at connection time and blocks rebinding', async () => {
    let calls = 0;
    const lookup: LookupAll = async () => {
      calls += 1;
      return calls === 1
        ? [{ address: '93.184.216.34', family: 4 }]
        : [{ address: '10.0.0.1', family: 4 }];
    };
    const connectionLookup = createSafeLookup(lookup);

    const first = await new Promise<unknown>((resolve, reject) => {
      connectionLookup('rebind.example.com', { all: true }, (error, addresses) => {
        if (error) reject(error);
        else resolve(addresses);
      });
    });
    expect(first).toEqual([{ address: '93.184.216.34', family: 4 }]);

    const second = await new Promise<Error | null>((resolve) => {
      connectionLookup('rebind.example.com', { all: true }, (error) => resolve(error));
    });
    expect(second).toBeInstanceOf(UnsafeUrlError);
    expect(calls).toBe(2);
  });

  it('follows a public redirect and returns finalUrl, content type and text', async () => {
    const calls: string[] = [];
    const result = await safeFetchPage('https://example.com/start', {
      lookup: publicLookup,
      requestOnce: async (url) => {
        calls.push(url.toString());
        if (calls.length === 1) {
          return response({ status: 301, location: 'https://example.org/final' });
        }
        return {
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: Buffer.from('<html><body>final</body></html>'),
        };
      },
    });
    expect(calls).toEqual(['https://example.com/start', 'https://example.org/final']);
    expect(result.finalUrl).toBe('https://example.org/final');
    expect(result.contentType).toBe('text/html; charset=utf-8');
    expect(result.text).toContain('final');
  });

  it('decompresses gzip bodies', async () => {
    const result = await safeFetchPage('https://example.com/a', {
      lookup: publicLookup,
      requestOnce: async () =>
        response({
          contentEncoding: 'gzip',
          body: gzipSync(Buffer.from('<html><body>压缩正文</body></html>')),
        }),
    });
    expect(result.text).toContain('压缩正文');
  });

  it('rejects non-2xx, too many redirects and oversized bodies', async () => {
    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: publicLookup,
        requestOnce: async () => response({ status: 404 }),
      }),
    ).rejects.toThrow('HTTP 404');

    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: publicLookup,
        requestOnce: async () => response({ status: 302, location: '/loop' }),
      }),
    ).rejects.toThrow('重定向次数过多');

    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: publicLookup,
        requestOnce: async () => response({ body: Buffer.alloc(2 * 1024 * 1024 + 1) }),
      }),
    ).rejects.toThrow('响应内容过大');
  });

  it('rejects oversized decompressed output', async () => {
    const compressed = gzipSync(Buffer.alloc(2 * 1024 * 1024 + 1024));
    await expect(
      safeFetchPage('https://example.com/a', {
        lookup: publicLookup,
        requestOnce: async () => response({ contentEncoding: 'gzip', body: compressed }),
      }),
    ).rejects.toThrow('响应解压失败');
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/server/safe-fetch.test.ts`

Expected: FAIL，`safeFetchPage` 不存在，或 `LookupAll` 未导出。

- [ ] **Step 4: 修改 `safe-fetch.ts`**

把这些常量和类型改成：

```ts
const MAX_REDIRECTS = 5;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) KnowTree/0.1 Safari/537.36';
```

把 `RawResponse` 替换为：

```ts
export interface RawResponse {
  status: number;
  location?: string;
  contentEncoding?: string;
  contentType?: string;
  body?: Buffer;
}

export interface SafeFetchResult {
  text: string;
  contentType: string | null;
  finalUrl: string;
}
```

把 `safeFetchText` 整个函数替换为：

```ts
export async function safeFetchPage(
  rawUrl: string,
  deps: SafeFetchDeps = {},
): Promise<SafeFetchResult> {
  const lookup = deps.lookup ?? defaultLookup;
  const request = deps.requestOnce ?? ((url: URL) => requestOnce(url, lookup));
  let current = assertPublicUrl(rawUrl);

  for (let redirects = 0; ; redirects += 1) {
    await resolvePublicHost(current.hostname, lookup);
    const response = await request(current);

    if (response.status >= 300 && response.status < 400) {
      if (redirects >= MAX_REDIRECTS) throw new Error('重定向次数过多');
      if (!response.location) throw new Error('重定向缺少目标地址');
      current = assertPublicUrl(new URL(response.location, current).toString());
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}`);
    }

    const body = response.body ?? Buffer.alloc(0);
    if (body.length > MAX_RESPONSE_BYTES) throw new Error('响应内容过大');
    return {
      text: decodeBody(body, response.contentEncoding),
      contentType: response.contentType ?? null,
      finalUrl: current.toString(),
    };
  }
}
```

在 `requestOnce` 的非重定向 `resolve` 中补上：

```ts
        resolve({
          status,
          contentEncoding: headerValue(response.headers['content-encoding']),
          contentType: headerValue(response.headers['content-type']),
          body: Buffer.concat(chunks),
        });
```

并把请求头里的 `Accept` 保留，`User-Agent` 使用上面的浏览器 UA，`Accept-Encoding` 保持 `identity`。

本地 `tsconfig` 开启了 `noUncheckedIndexedAccess`，而 API 包没有。复制后需对这些位置做仅类型收窄的适配：`split('%')[0] ?? ''`；`isPublicIPv4`/`parseIPv6` 的数组解构默认值；`createSafeLookup` 中 `addresses[0]` 的空值保护。`isPublicIPv6` 必须使用**显式下标**而不是连续解构（连续解构会按位置绑定，导致 `g5/g6/g7` 错位，把 IPv4 映射和 NAT64 公网地址误判为私网）：
```ts
  const g0 = groups[0] ?? 0;
  const g1 = groups[1] ?? 0;
  const g2 = groups[2] ?? 0;
  const g5 = groups[5] ?? 0;
  const g6 = groups[6] ?? 0;
  const g7 = groups[7] ?? 0;
```
这些分支在前置长度/逐元素校验之后不可达，**不得改变任何 SSRF/IP 判定条件**。其余 SSRF 校验、`createSafeLookup`、`decodeBody`、IP 分类逻辑保持原样，不要重写。唯一允许的结构性改动：把 `createSafeLookup` 改为导出（`export function createSafeLookup(...)`），让连接期 DNS 重绑定测试可以直接调用；函数体不变。

- [ ] **Step 5: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/server/safe-fetch.test.ts`

Expected: 12 个安全抓取用例全部通过（含 IPv4 映射/NAT64 分类、混合 DNS 地址拒绝、重定向域名重解析拒绝、连接期 DNS 重绑定拒绝）。

- [ ] **Step 6: 检查点**

Run: `corepack pnpm --dir apps/local exec vitest run src/server/safe-fetch.test.ts`

Expected: 通过，且测试输出里没有真实网络请求。

---

### Task 11: 共享 HTML 净化器与 Readability 正文提取

**Files:**
- Create: `apps/local/src/documents/sanitize.ts`
- Modify: `apps/local/src/documents/preview.ts`
- Modify: `apps/local/src/documents/preview.test.ts`
- Create: `apps/local/src/server/fetch.ts`
- Test: `apps/local/src/server/fetch.test.ts`
- Modify: `apps/local/package.json`（新增 `@mozilla/readability`）

- [ ] **Step 1: 写失败的测试**

先安装依赖：

```bash
corepack pnpm --dir apps/local add @mozilla/readability
```

创建 `apps/local/src/server/fetch.test.ts`：

```ts
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { sanitizeHtmlPreview } from '../documents/sanitize';
import { extractLink } from './fetch';
import type { LookupAll, RawResponse } from './safe-fetch';

const publicLookup: LookupAll = async () => [{ address: '93.184.216.34', family: 4 }];

function htmlResponse(html: string): RawResponse {
  return {
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: Buffer.from(html),
  };
}

const ARTICLE = `<!doctype html>
<html>
  <head>
    <title>测试文章</title>
    <link rel="canonical" href="https://example.com/canonical">
  </head>
  <body>
    <nav>导航</nav>
    <article>
      <h1>测试文章</h1>
      <p>这是第一段正文，讲的是如何把手机上的碎片阅读收进一个本地收件箱，并在之后统一整理。</p>
      <p>这是第二段正文，强调 AI 只给建议，最终存档还是由用户自己决定。</p>
      <p>这是第三段正文，补充离线保存、搜索和回顾之间的关系，让整篇文章达到可提取长度。</p>
      <p>这是第四段正文，说明链接抓取失败时仍然保留原始地址，不阻塞捕获流程。</p>
      <script>window.evil = true;</script>
    </article>
  </body>
</html>`;

describe('extractLink', () => {
  it('extracts readable text, canonical URL and a sanitized snapshot', async () => {
    const result = await extractLink('https://example.com/post', {
      lookup: publicLookup,
      requestOnce: async () => htmlResponse(ARTICLE),
    });

    expect(result.title).toBe('测试文章');
    expect(result.textContent).toContain('碎片阅读');
    expect(result.canonicalUrl).toBe('https://example.com/canonical');
    expect(result.snapshotHtml).toContain('碎片阅读');
    expect(result.snapshotHtml).not.toContain('<script');
    expect(result.snapshotHtml).not.toContain('window.evil');
  });

  it('handles plain text without parsing HTML', async () => {
    const result = await extractLink('https://example.com/plain', {
      lookup: publicLookup,
      requestOnce: async () => ({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        body: Buffer.from('纯文本正文\n第二行'),
      }),
    });
    expect(result.title).toBe('example.com');
    expect(result.textContent).toBe('纯文本正文\n第二行');
    expect(result.snapshotHtml).toContain('纯文本正文');
  });

  it('rejects non-web content types', async () => {
    await expect(
      extractLink('https://example.com/file.pdf', {
        lookup: publicLookup,
        requestOnce: async () => ({
          status: 200,
          contentType: 'application/pdf',
          body: Buffer.from('%PDF'),
        }),
      }),
    ).rejects.toThrow('不是网页内容');
  });
});

describe('sanitizeHtmlPreview', () => {
  it('strips scripts, event handlers and external resources', () => {
    const html = sanitizeHtmlPreview(
      `<!doctype html><html><body>
        <p onclick="window.evil = 2">保留的文字</p>
        <img src="https://evil.example/x.png" onerror="window.evil = 3">
        <a href="https://evil.example">外链</a>
        <script>window.evil = 1</script>
      </body></html>`,
      (source) => new JSDOM(source).window.document as unknown as Document,
    );

    expect(html).toContain('保留的文字');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain('<script');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/server/fetch.test.ts`

Expected: FAIL，`Failed to resolve import "./fetch"`。

- [ ] **Step 3: 创建 `documents/sanitize.ts`**

```ts
export const HTML_PREVIEW_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:";
export const HTML_PREVIEW_STYLE =
  'a { pointer-events: none; cursor: default; } img { max-width: 100%; height: auto; }';

export const HTML_REMOVED_TAGS = new Set([
  'script',
  'noscript',
  'template',
  'iframe',
  'object',
  'embed',
  'applet',
  'frame',
  'frameset',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'option',
  'svg',
  'math',
  'video',
  'audio',
  'canvas',
  'source',
  'track',
]);

export type HtmlDocumentParser = (html: string) => Document;

export function defaultHtmlParser(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

/**
 * 保留原网页结构供沙箱 iframe 预览：
 * 脚本、事件、表单、外链资源全部去掉，并用 CSP 禁止任何网络请求。
 */
export function sanitizeHtmlPreview(
  source: string,
  parse: HtmlDocumentParser = defaultHtmlParser,
): string {
  if (!source.trim()) return '';

  let parsed: Document;
  try {
    parsed = parse(source);
  } catch {
    return '';
  }
  if (!parsed.documentElement) return '';

  for (const element of Array.from(parsed.querySelectorAll('*'))) {
    const tag = element.tagName.toLowerCase();
    if (HTML_REMOVED_TAGS.has(tag)) {
      element.remove();
      continue;
    }

    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();

      if (name.startsWith('on') || name === 'srcdoc' || name === 'srcset') {
        element.removeAttribute(attribute.name);
        continue;
      }

      if (name === 'href' || name === 'xlink:href') {
        if (tag === 'a' && name === 'href' && value.startsWith('#')) continue;
        element.removeAttribute(attribute.name);
        continue;
      }

      if (name === 'src' || name === 'poster' || name === 'background') {
        if (!value.toLowerCase().startsWith('data:')) {
          element.removeAttribute(attribute.name);
        }
        continue;
      }

      if (name === 'target' || name === 'action' || name === 'formaction') {
        element.removeAttribute(attribute.name);
      }
    }

    if (tag === 'img' && !element.hasAttribute('src')) element.remove();
  }

  const head = parsed.head ?? parsed.documentElement.insertBefore(
    parsed.createElement('head'),
    parsed.documentElement.firstChild,
  );

  const charset = parsed.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const csp = parsed.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', HTML_PREVIEW_CSP);
  const style = parsed.createElement('style');
  style.textContent = HTML_PREVIEW_STYLE;

  head.prepend(style);
  head.prepend(csp);
  head.prepend(charset);

  return `<!doctype html>\n${parsed.documentElement.outerHTML}`;
}
```

- [ ] **Step 4: 改 `preview.ts` 只保留排版，复用净化器**

在文件顶部加入：

```ts
import { sanitizeHtmlPreview, type HtmlDocumentParser } from './sanitize';
```

删除这三段旧代码：

```ts
const HTML_PREVIEW_CSP = ...
const HTML_PREVIEW_STYLE = ...
const HTML_REMOVED_TAGS = new Set([...]);
```

```ts
export type HtmlDocumentParser = (html: string) => Document;

function defaultHtmlParser(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}
```

```ts
export function sanitizeHtmlPreview(...): string {
  // 从 if (!source.trim()) 到 return `<!doctype html>...`
}
```

保留 `renderHtmlPreviewFrame`、`summarizeText` 和所有 Markdown/纯文本排版函数。`renderHtmlPreviewFrame` 内部的 `sanitizeHtmlPreview(source, options.parse)` 调用保持不变。

同时把 `apps/local/src/documents/preview.test.ts` 顶部的导入拆开，`sanitizeHtmlPreview` 改从 `./sanitize` 拿：

```ts
import {
  markdownToPlainText,
  renderDocumentPreview,
  renderHtmlPreviewFrame,
  summarizeText,
} from './preview';
import { sanitizeHtmlPreview } from './sanitize';
```

这一步是必须的：`preview.ts` 不再导出 `sanitizeHtmlPreview`，旧导入会让 `preview.test.ts` 编译失败。

- [ ] **Step 5: 创建 `server/fetch.ts`**

```ts
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import type { FetchedContent } from '../core/service';
import { sanitizeHtmlPreview } from '../documents/sanitize';
import { safeFetchPage, type SafeFetchDeps } from './safe-fetch';

const MAX_TEXT = 500_000;
const MAX_SNAPSHOT = 300_000;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    if (char === '&') return '&amp;';
    if (char === '<') return '&lt;';
    if (char === '>') return '&gt;';
    if (char === '"') return '&quot;';
    return '&#39;';
  });
}

function safeCanonical(value: string | null, base: string): string {
  if (!value) return base;
  try {
    const url = new URL(value, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : base;
  } catch {
    return base;
  }
}

function plainSnapshot(text: string): string {
  return sanitizeHtmlPreview(
    `<!doctype html><html><body><pre>${escapeHtml(text)}</pre></body></html>`,
    (html) => new JSDOM(html).window.document as unknown as Document,
  ).slice(0, MAX_SNAPSHOT);
}

function htmlSnapshot(fragment: string): string | null {
  if (!fragment.trim()) return null;
  return sanitizeHtmlPreview(
    `<!doctype html><html><body>${fragment}</body></html>`,
    (html) => new JSDOM(html).window.document as unknown as Document,
  ).slice(0, MAX_SNAPSHOT);
}

/**
 * 只抓取公网网页；正文提取失败时回退到整页文本，快照仍然净化。
 * 任何失败都抛给上层，由上层保留 URL 并写入 fetchError。
 */
export async function extractLink(
  url: string,
  deps: SafeFetchDeps = {},
): Promise<FetchedContent> {
  const page = await safeFetchPage(url, deps);
  const contentType = (page.contentType ?? '').toLowerCase();
  const isHtml =
    !contentType
    || contentType.includes('text/html')
    || contentType.includes('application/xhtml+xml');
  const isText = contentType.includes('text/plain');

  if (!isHtml && !isText) throw new Error('不是网页内容');

  if (isText) {
    const text = page.text.trim().slice(0, MAX_TEXT);
    return {
      title: new URL(page.finalUrl).hostname,
      textContent: text,
      snapshotHtml: plainSnapshot(text),
      canonicalUrl: page.finalUrl,
    };
  }

  const dom = new JSDOM(page.text, { url: page.finalUrl });
  const document = dom.window.document;
  let article: ReturnType<Readability['parse']> = null;
  try {
    article = new Readability(document, { charThreshold: 60 }).parse();
  } catch {
    article = null;
  }

  const canonicalHref = document.querySelector('link[rel="canonical"]')?.getAttribute('href');
  const canonicalUrl = safeCanonical(canonicalHref ?? null, page.finalUrl);
  const fallbackTitle = new URL(page.finalUrl).hostname;
  const title = (article?.title || document.title || fallbackTitle).trim().slice(0, 200);
  const textContent = (article?.textContent || document.body?.textContent || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);
  const snapshotSource = article?.content || document.body?.innerHTML || '';

  return {
    title,
    textContent,
    snapshotHtml: htmlSnapshot(snapshotSource),
    canonicalUrl,
  };
}
```

- [ ] **Step 6: 运行测试确认通过**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/server/fetch.test.ts src/documents/preview.test.ts
```

Expected: 新抓取用例与原有预览净化用例全部通过；快照里没有 `<script>`。

- [ ] **Step 7: 检查点**

Run: `corepack pnpm --dir apps/local exec tsc --noEmit`

Expected: 与 `preview.ts` / `sanitize.ts` / `fetch.ts` 相关的类型错误为零；旧 `main.ts` 此时有 7 个已知错误：6 个既有 UI 接口错误，加上本任务删除 `preview.ts` 的 `sanitizeHtmlPreview` 导出后仍从 `./documents/preview` 导入导致的 TS2459。`main.ts` 由后续 UI 任务整体重写时消除。

---

### Task 12: DeepSeek flash 专用本地 AI 代理

**Files:**
- Create: `apps/local/src/server/ai.ts`
- Test: `apps/local/src/server/ai.test.ts`

- [ ] **Step 1: 写失败的测试**

创建 `apps/local/src/server/ai.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { AiError, AI_MODEL } from '../core/ai';
import { enrichWithAi, readAiConfig } from './ai';

const config = readAiConfig({
  DEEPSEEK_API_KEY: 'test-key',
  DEEPSEEK_BASE_URL: 'https://api.deepseek.com',
} as NodeJS.ProcessEnv);

function completion(content: string, model = AI_MODEL): Response {
  return new Response(
    JSON.stringify({ model, choices: [{ message: { content } }] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

const validEnrichment = JSON.stringify({
  summary: '摘要',
  tags: ['产品'],
  valueScore: 0.7,
  suggestedAction: 'review',
  reason: '有主题',
  duplicateHint: null,
});

describe('readAiConfig', () => {
  it('locks the model and never accepts a client-supplied model', () => {
    const value = readAiConfig({ DEEPSEEK_API_KEY: 'k' } as NodeJS.ProcessEnv);
    expect(value.model).toBe('deepseek-flash');
    expect(value.baseUrl).toBe('https://api.deepseek.com');
    expect(value.apiKey).toBe('k');
  });
});

describe('enrichWithAi', () => {
  it('refuses to run without a key', async () => {
    const empty = readAiConfig({} as NodeJS.ProcessEnv);
    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, empty, async () => completion(validEnrichment)),
    ).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED' });
  });

  it('sends only title/text/sourceType and forces deepseek-flash options', async () => {
    let requestBody: Record<string, unknown> | null = null;
    const fetchImpl = async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return completion(validEnrichment);
    };

    const result = await enrichWithAi(
      {
        title: '标题',
        text: '正文',
        sourceType: 'link',
        model: 'gpt-4o',
        apiKey: 'client-key',
      },
      config,
      fetchImpl,
    );

    expect(requestBody?.model).toBe('deepseek-flash');
    expect(requestBody?.temperature).toBe(0.2);
    expect(requestBody?.thinking).toEqual({ type: 'disabled' });
    expect(requestBody?.response_format).toEqual({ type: 'json_object' });
    expect(JSON.stringify(requestBody)).not.toContain('client-key');
    expect(result.enrichment.summary).toBe('摘要');
    expect(result.model).toBe('deepseek-flash');
  });

  it('returns AI_INVALID_RESPONSE for non-JSON content', async () => {
    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, async () =>
        completion('这不是 JSON'),
      ),
    ).rejects.toMatchObject({ code: 'AI_INVALID_RESPONSE' });
  });

  it('does not retry or switch models when the upstream rejects deepseek-flash', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      return new Response(
        JSON.stringify({ error: { message: 'Model Not Exist', code: 'invalid_request_error' } }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      );
    };

    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({ code: 'AI_REQUEST_FAILED' });
    expect(calls).toBe(1);
  });

  it('returns AI_TIMEOUT on an aborted request', async () => {
    const fetchImpl = async (): Promise<Response> => {
      const error = new Error('timed out');
      error.name = 'TimeoutError';
      throw error;
    };
    await expect(
      enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
  });

  it('retries once on 5xx then succeeds', async () => {
    let calls = 0;
    const fetchImpl = async (): Promise<Response> => {
      calls += 1;
      if (calls === 1) return new Response('busy', { status: 503 });
      return completion(validEnrichment);
    };

    const result = await enrichWithAi({ title: '标题', text: '正文' }, config, fetchImpl);
    expect(calls).toBe(2);
    expect(result.enrichment.suggestedAction).toBe('review');
  });
});
```

实现补充（复审后已验收，最终共 16 个用例）：

- 新增 `does not retry when the upstream returns JSON null`：`new Response('null', { status: 200 })` → `AI_INVALID_RESPONSE`、status 502、calls=1。
- 新增 `maps malformed enrichment to AI_INVALID_RESPONSE 502 without retrying`：JSON 缺少摘要/理由/价值分 → status 502、calls=1。
- 新增 `returns AI_TIMEOUT when reading the error body times out`：401 且 `response.text()` 拒绝 `DOMException('TimeoutError')` → `AI_TIMEOUT`、calls=1。
- 新增 `describe('normalizeAiRequest')` 三个用例：非对象/空正文抛 `AI_REQUEST_FAILED` 400；6001 字符截断为 6000 且 `truncated` 为 true、标题截断 200；非法 `sourceType` 回退 `text`。
- 非 JSON 用例补 `calls === 1`。
- 超时模拟统一用 `new DOMException('timed out', 'TimeoutError')`。
- “does not retry or switch models” 补断言错误消息包含“不会切换模型”。
- “forces deepseek-flash options” 补 `max_tokens === 800`、`Authorization: Bearer test-key`、user message 仅含 title/text/sourceType。
- 无 Key 用例补 fetch calls=0；timeout 用例补 calls=1。

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/server/ai.test.ts`

Expected: FAIL，`Failed to resolve import "./ai"`。

- [ ] **Step 3: 实现 `server/ai.ts`**

```ts
import {
  AI_MAX_TEXT,
  AI_MODEL,
  AiError,
  parseAiEnrichment,
  type AiEnrichment,
} from '../core/ai';
import type { EntrySourceType } from '../core/types';

const DEFAULT_BASE_URL = 'https://api.deepseek.com';
const MAX_TITLE = 200;
const MAX_RESPONSE_CHARS = 2_000;
const REQUEST_TIMEOUT_MS = 30_000;
const SOURCE_TYPES: readonly EntrySourceType[] = ['text', 'link', 'file'];

export interface AiConfig {
  apiKey: string | null;
  baseUrl: string;
  model: typeof AI_MODEL;
}

export interface NormalizedAiRequest {
  title: string;
  text: string;
  sourceType: EntrySourceType;
  truncated: boolean;
}

export interface AiProxyResult {
  enrichment: AiEnrichment;
  model: string;
  truncated: boolean;
}

export type AiFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const SYSTEM_PROMPT = [
  '你是个人知识收件箱的整理助手。',
  '只输出一个 JSON 对象，字段必须是：summary、tags、valueScore、suggestedAction、reason、duplicateHint。',
  'summary 用中文，不超过 90 字，只概括原文，不编造。',
  'tags 是 0 到 5 个短标签，每个不超过 20 字。',
  'valueScore 是 0 到 1 的数字，表示这条内容未来被重新使用的可能性。',
  'suggestedAction 只能是 archive、review、discard、unsure 之一。',
  'discard 只是建议，不是删除动作；不确定时用 unsure。',
  'reason 用一句中文说明建议理由。',
  'duplicateHint 没有重复就返回 null。',
].join('\n');

export function readAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  return {
    apiKey: env.DEEPSEEK_API_KEY?.trim() || null,
    baseUrl: (env.DEEPSEEK_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    model: AI_MODEL,
  };
}

export function aiStatus(config: AiConfig = readAiConfig()): {
  configured: boolean;
  model: string;
  mode: 'real' | 'mock';
} {
  return {
    configured: Boolean(config.apiKey),
    model: AI_MODEL,
    mode: config.apiKey ? 'real' : 'mock',
  };
}

export function normalizeAiRequest(input: unknown): NormalizedAiRequest {
  if (typeof input !== 'object' || input === null) {
    throw new AiError('AI_REQUEST_FAILED', '请求格式不正确', 400);
  }
  const record = input as Record<string, unknown>;
  const title = typeof record.title === 'string' ? record.title.trim().slice(0, MAX_TITLE) : '';
  const source = typeof record.text === 'string' ? record.text.trim() : '';
  if (!source) throw new AiError('AI_REQUEST_FAILED', '正文为空', 400);
  const sourceType = SOURCE_TYPES.includes(record.sourceType as EntrySourceType)
    ? (record.sourceType as EntrySourceType)
    : 'text';
  return {
    title,
    text: source.slice(0, AI_MAX_TEXT),
    sourceType,
    truncated: source.length > AI_MAX_TEXT,
  };
}

function parseModelJson(content: string): unknown {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned) as unknown;
  } catch {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回的不是有效 JSON', 502);
  }
}

function parseEnrichment(content: string): AiEnrichment {
  try {
    return parseAiEnrichment(parseModelJson(content));
  } catch (error) {
    if (error instanceof AiError && error.status === 0) {
      throw new AiError(error.code, error.message, 502);
    }
    throw error;
  }
}

function isTimeout(error: unknown): boolean {
  return (
    error instanceof Error
    && (error.name === 'TimeoutError' || error.name === 'AbortError')
  );
}

async function readCompletion(response: Response, truncated: boolean): Promise<AiProxyResult> {
  if (!response.ok) {
    const errorText = await response.text().catch((error: unknown) => {
      if (isTimeout(error)) throw error;
      return '';
    });
    if (response.status === 401 || response.status === 403) {
      throw new AiError('AI_REQUEST_FAILED', 'AI Key 无效或没有权限', 502);
    }
    if (response.status === 400 && /model/i.test(errorText)) {
      throw new AiError('AI_REQUEST_FAILED', '模型 deepseek-flash 不可用，已停止，不会切换模型', 502);
    }
    throw new AiError('AI_REQUEST_FAILED', `AI 请求失败（HTTP ${response.status}）`, 502);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    if (isTimeout(error)) throw error;
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回格式不正确', 502);
  }
  if (typeof payload !== 'object' || payload === null) {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回格式不正确', 502);
  }

  const content = (payload as {
    choices?: Array<{ message?: { content?: unknown } }>;
  }).choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 没有返回内容', 502);
  }
  if (content.length > MAX_RESPONSE_CHARS) {
    throw new AiError('AI_INVALID_RESPONSE', 'AI 返回内容过长', 502);
  }

  return {
    enrichment: parseEnrichment(content),
    model: AI_MODEL,
    truncated,
  };
}

/**
 * 只调用 DeepSeek 的 flash 模型。
 * 客户端传来的 model/apiKey 一律忽略；上游拒绝时返回错误，不换模型。
 */
export async function enrichWithAi(
  input: unknown,
  config: AiConfig = readAiConfig(),
  fetchImpl: AiFetch = fetch,
): Promise<AiProxyResult> {
  if (!config.apiKey) {
    throw new AiError('AI_NOT_CONFIGURED', '没有配置 DEEPSEEK_API_KEY，使用模拟 AI', 503);
  }

  const request = normalizeAiRequest(input);
  const body = JSON.stringify({
    model: AI_MODEL,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: JSON.stringify({
          title: request.title,
          text: request.text,
          sourceType: request.sourceType,
        }),
      },
    ],
    temperature: 0.2,
    thinking: { type: 'disabled' },
    response_format: { type: 'json_object' },
    max_tokens: 800,
  });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.status >= 500 && attempt === 0) {
        try {
          await response.body?.cancel();
        } catch {
          // 忽略取消失败，仍继续本次重试。
        }
        continue;
      }
      return await readCompletion(response, request.truncated);
    } catch (error) {
      if (isTimeout(error)) {
        throw new AiError('AI_TIMEOUT', 'AI 请求超时', 504);
      }
      // HTTP/解析层已经判定的错误不重试，尤其不能对 4xx 重试或换模型。
      if (error instanceof AiError) throw error;
      if (attempt === 1) break;
    }
  }

  throw new AiError('AI_REQUEST_FAILED', '无法连接 AI 服务', 502);
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/server/ai.test.ts`

Expected: `Tests  16 passed`。

- [ ] **Step 5: 检查点**

Run: `corepack pnpm --dir apps/local exec vitest run src/server/ai.test.ts`

Expected: 通过；测试中没有任何真实 API Key，也没有网络请求。

---

### Task 13: Vite 本地 API 中间件、环境变量与类型配置

**Files:**
- Create: `apps/local/src/server/plugin.ts`
- Test: `apps/local/src/server/plugin.test.ts`
- Modify: `apps/local/vite.config.ts`
- Modify: `apps/local/tsconfig.json`
- Modify: `apps/local/package.json`（新增 `@types/node`）
- Create: `apps/local/.env.example`

- [ ] **Step 1: 写失败的测试**

创建 `apps/local/src/server/plugin.test.ts`：

```ts
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createApiMiddleware, handleApiRequest } from './plugin';

describe('handleApiRequest', () => {
  it('reports AI status without exposing the key', async () => {
    const response = await handleApiRequest('GET', '/api/ai/status', null, { env: {} });
    expect(response.status).toBe(200);
    expect(response.json).toEqual({ configured: false, model: 'deepseek-flash', mode: 'mock' });
    expect(JSON.stringify(response.json)).not.toContain('DEEPSEEK');
  });

  it('keeps a configured key server-side and never exposes it', async () => {
    const response = await handleApiRequest('GET', '/api/ai/status', null, {
      env: { DEEPSEEK_API_KEY: 'super-secret' },
    });
    expect(response.status).toBe(200);
    expect(response.json).toEqual({ configured: true, model: 'deepseek-flash', mode: 'real' });
    const serialized = JSON.stringify(response.json);
    expect(serialized).not.toContain('super-secret');
    expect(serialized).not.toContain('DEEPSEEK');
  });

  it('returns AI_NOT_CONFIGURED for enrich without a key', async () => {
    const response = await handleApiRequest(
      'POST',
      '/api/ai/enrich',
      { title: '标题', text: '正文' },
      { env: {} },
    );
    expect(response.status).toBe(503);
    expect(response.json).toMatchObject({ error: { code: 'AI_NOT_CONFIGURED' } });
  });

  it('rejects private link fetch targets', async () => {
    const response = await handleApiRequest(
      'POST',
      '/api/fetch',
      { url: 'http://127.0.0.1/admin' },
      { env: {} },
    );
    expect(response.status).toBe(400);
    expect(response.json).toMatchObject({ error: { code: 'FETCH_UNSAFE_URL' } });
  });

  it('returns 405 for a known path with the wrong method', async () => {
    const response = await handleApiRequest('GET', '/api/ai/enrich', null, { env: {} });
    expect(response.status).toBe(405);
    expect(response.json).toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
  });

  it('returns 404 for unknown API paths', async () => {
    const response = await handleApiRequest('GET', '/api/nope', null, { env: {} });
    expect(response.status).toBe(404);
    expect(response.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});

class FakeResponse {
  statusCode = 0;
  headersSent = false;
  writableEnded = false;
  destroyed = false;
  body = '';
  headers: Record<string, string> = {};

  setHeader(name: string, value: string): void {
    this.headers[name.toLowerCase()] = value;
  }

  end(chunk?: string): void {
    this.body = chunk ?? '';
    this.writableEnded = true;
  }

  destroy(): void {
    this.destroyed = true;
  }
}

function fakeRequest(url: string, method = 'GET'): IncomingMessage {
  return { url, method } as unknown as IncomingMessage;
}

describe('createApiMiddleware', () => {
  it('answers malformed request targets with 400 instead of crashing', async () => {
    for (const target of ['//', 'http://[']) {
      const res = new FakeResponse();
      await createApiMiddleware({ env: {} })(
        fakeRequest(target),
        res as unknown as ServerResponse,
        () => {},
      );
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body)).toMatchObject({ error: { code: 'BAD_REQUEST' } });
      expect(res.destroyed).toBe(false);
    }
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/server/plugin.test.ts`

Expected: FAIL，`Failed to resolve import "./plugin"`。

- [ ] **Step 3: 实现 `server/plugin.ts`**

```ts
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { AiError } from '../core/ai';
import { aiStatus, enrichWithAi, readAiConfig, type AiFetch } from './ai';
import { extractLink } from './fetch';
import { UnsafeUrlError } from './safe-fetch';

const MAX_BODY_BYTES = 256 * 1024;

export interface ApiEnv {
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  [key: string]: string | undefined;
}

export interface ApiDeps {
  env: ApiEnv;
  fetchImpl?: AiFetch;
}

export interface ApiResponse {
  status: number;
  json: unknown;
}

function error(status: number, code: string, message: string): ApiResponse {
  return { status, json: { error: { code, message } } };
}

export async function handleApiRequest(
  method: string,
  pathname: string,
  body: unknown,
  deps: ApiDeps,
): Promise<ApiResponse> {
  if (pathname === '/api/ai/status') {
    if (method !== 'GET') return error(405, 'METHOD_NOT_ALLOWED', '只支持 GET');
    return { status: 200, json: aiStatus(readAiConfig(deps.env as NodeJS.ProcessEnv)) };
  }

  if (pathname === '/api/ai/enrich') {
    if (method !== 'POST') return error(405, 'METHOD_NOT_ALLOWED', '只支持 POST');
    try {
      const result = await enrichWithAi(
        body,
        readAiConfig(deps.env as NodeJS.ProcessEnv),
        deps.fetchImpl,
      );
      return { status: 200, json: result };
    } catch (caught) {
      if (caught instanceof AiError) {
        return error(caught.status || 502, caught.code, caught.message);
      }
      return error(502, 'AI_REQUEST_FAILED', 'AI 请求失败');
    }
  }

  if (pathname === '/api/fetch') {
    if (method !== 'POST') return error(405, 'METHOD_NOT_ALLOWED', '只支持 POST');
    const url = typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>).url
      : null;
    if (typeof url !== 'string' || !url.trim() || url.length > 2048) {
      return error(400, 'FETCH_INVALID_URL', '地址格式不正确');
    }
    try {
      const result = await extractLink(url.trim());
      return { status: 200, json: result };
    } catch (caught) {
      if (caught instanceof UnsafeUrlError) {
        return error(400, 'FETCH_UNSAFE_URL', caught.message);
      }
      return error(502, 'FETCH_FAILED', caught instanceof Error ? caught.message : '抓取失败');
    }
  }

  return error(404, 'NOT_FOUND', '接口不存在');
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error('请求体过大');
    chunks.push(buffer);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new Error('请求体不是 JSON');
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function handleMiddlewareFailure(res: ServerResponse, caught: unknown): void {
  if (res.headersSent || res.writableEnded) {
    res.destroy();
    return;
  }
  try {
    sendJson(res, 400, {
      error: {
        code: 'BAD_REQUEST',
        message: caught instanceof Error ? caught.message : '请求无效',
      },
    });
  } catch {
    res.destroy();
  }
}

// 必须导出，才能用假 req/res 直接测试格式非法的请求目标。
export function createApiMiddleware(deps: ApiDeps) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    try {
      // new URL 必须放在 try 内：`GET //`、`GET http://[` 这类请求目标会直接抛异常。
      // 放在 try 外会产生未处理的 Promise 拒绝，导致 Vite 进程退出。
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (!url.pathname.startsWith('/api/')) {
        next();
        return;
      }

      const body = req.method === 'POST' ? await readJson(req) : null;
      const result = await handleApiRequest(req.method ?? 'GET', url.pathname, body, deps);
      sendJson(res, result.status, result.json);
    } catch (caught) {
      handleMiddlewareFailure(res, caught);
    }
  };
}

export function localApiPlugin(env: ApiEnv, fetchImpl?: AiFetch): Plugin {
  const deps: ApiDeps = { env, fetchImpl };
  const handler = createApiMiddleware(deps);
  return {
    name: 'knowtree-local-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void handler(req, res, next).catch((error: unknown) => {
          handleMiddlewareFailure(res, error);
        });
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        void handler(req, res, next).catch((error: unknown) => {
          handleMiddlewareFailure(res, error);
        });
      });
    },
  };
}
```

- [ ] **Step 4: 替换 `vite.config.ts`**

```ts
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { localApiPlugin } from './src/server/plugin';

export default defineConfig(({ mode }) => {
  const appRoot = fileURLToPath(new URL('.', import.meta.url));
  const env = loadEnv(mode, appRoot, '');
  return {
    plugins: [localApiPlugin(env)],
    server: {
      port: 5173,
      strictPort: true,
      watch: { ignored: ['**/src-tauri/**'] },
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
    },
  };
});
```

- [ ] **Step 5: 更新 `tsconfig.json` 与依赖**

把 `apps/local/tsconfig.json` 的 `types` 改为：

```json
"types": ["vite/client", "vitest/globals", "node"]
```

安装 Node 类型：

```bash
corepack pnpm --dir apps/local add -D @types/node@^24.19.0
```

- [ ] **Step 6: 创建 `apps/local/.env.example`**

```bash
# 只给本地 AI 代理读取，不要加 VITE_ 前缀。
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
```

- [ ] **Step 7: 运行测试确认通过**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/server/plugin.test.ts
```

Expected: `Tests  7 passed`（5 条接口测试 + 真实 Key 不泄漏测试 + 非法请求目标不崩溃测试）。

- [ ] **Step 8: 启动本地代理做一次状态检查**

在一个终端运行：

```bash
corepack pnpm --dir apps/local dev
```

在另一个终端运行：

```bash
curl -s http://localhost:5173/api/ai/status
```

Expected（没有配置 Key 时）：

```json
{"configured":false,"model":"deepseek-flash","mode":"mock"}
```

如果 `configured` 为 `true`，不要打印 Key，只记录“已配置”。

- [ ] **Step 9: 检查点**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/server
```

Expected: 4 个测试文件、38 个测试通过（safe-fetch 11 + fetch 4 + ai 16 + plugin 7）。不要提交。

已知残留（无法在本文件修复）：Vite 8.3.7 自身在 `GET http://[` 这类非法请求目标上会在中间件运行前崩溃，用无插件的最小 Vite 服务也能复现；我们的中间件只能保证 `GET //` 不会导致进程退出。这只影响本地开发服务器，不影响打包产物。

---

### Task 14: 前端 AI/抓取客户端与模拟降级

**Files:**
- Create: `apps/local/src/platform/ai-client.ts`
- Test: `apps/local/src/platform/ai-client.test.ts`
- Create: `apps/local/src/platform/content-client.ts`
- Test: `apps/local/src/platform/content-client.test.ts`

- [ ] **Step 1: 写失败的测试**

创建 `apps/local/src/platform/ai-client.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { enrichEntry, fetchAiStatus } from './ai-client';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const realPayload = {
  enrichment: {
    summary: '真实摘要',
    tags: ['产品'],
    valueScore: 0.8,
    suggestedAction: 'archive',
    reason: '有复用价值',
    duplicateHint: null,
  },
  model: 'deepseek-flash',
  truncated: false,
};

describe('fetchAiStatus', () => {
  it('reads the proxy status without any key in the browser', async () => {
    const status = await fetchAiStatus(async () =>
      jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' }),
    );
    expect(status).toEqual({ configured: true, model: 'deepseek-flash', mode: 'real' });
  });

  it('wraps a non-JSON 200 response instead of leaking a SyntaxError', async () => {
    await expect(
      fetchAiStatus(async () => new Response('<html>', { status: 200 })),
    ).rejects.toMatchObject({ code: 'AI_REQUEST_FAILED' });
  });

  it('maps a network failure to AI_REQUEST_FAILED with 502', async () => {
    await expect(
      fetchAiStatus(async () => {
        throw new TypeError('Failed to fetch');
      }),
    ).rejects.toMatchObject({ code: 'AI_REQUEST_FAILED', status: 502 });
  });

  it('maps a thrown TimeoutError on the status fetch to AI_TIMEOUT', async () => {
    await expect(
      fetchAiStatus(async () => {
        const error = new Error('timeout');
        error.name = 'TimeoutError';
        throw error;
      }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT', status: 504 });
  });

  it('maps a timeout while reading the status body to AI_TIMEOUT', async () => {
    const timeout = new Error('timeout');
    timeout.name = 'TimeoutError';
    const broken = {
      ok: true,
      status: 200,
      json: async () => {
        throw timeout;
      },
    } as unknown as Response;
    await expect(fetchAiStatus(async () => broken)).rejects.toMatchObject({
      code: 'AI_TIMEOUT',
      status: 504,
    });
  });
});

describe('enrichEntry', () => {
  it('uses a clearly labeled mock when the proxy has no key', async () => {
    const calls: string[] = [];
    const result = await enrichEntry(
      { title: '标题', text: '一段足够长的正文，用来生成模拟整理结果。', sourceType: 'text' },
      async (input) => {
        calls.push(input);
        return jsonResponse({ configured: false, model: 'deepseek-flash', mode: 'mock' });
      },
    );

    expect(calls).toEqual(['/api/ai/status']);
    expect(result.mode).toBe('mock');
    expect(result.model).toBe('mock-local');
    expect(result.enrichment.summary).toContain('一段足够长的正文');
  });

  it('sends only title/text/sourceType to the local proxy', async () => {
    let body: Record<string, unknown> | null = null;
    const result = await enrichEntry(
      { title: '标题', text: '正文', sourceType: 'link' },
      async (input, init) => {
        if (input === '/api/ai/status') {
          return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
        }
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return jsonResponse(realPayload);
      },
    );

    expect(body).toEqual({ title: '标题', text: '正文', sourceType: 'link' });
    expect(result.mode).toBe('real');
    expect(result.enrichment.summary).toBe('真实摘要');
  });

  it('falls back to mock if the key disappears between status and request', async () => {
    const result = await enrichEntry({ title: '标题', text: '正文' }, async (input) => {
      if (input === '/api/ai/status') {
        return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
      }
      return jsonResponse(
        { error: { code: 'AI_NOT_CONFIGURED', message: '没有 Key' } },
        503,
      );
    });
    expect(result.mode).toBe('mock');
  });

  it('preserves a real AI error instead of pretending it succeeded', async () => {
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, async (input) => {
        if (input === '/api/ai/status') {
          return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
        }
        return jsonResponse(
          { error: { code: 'AI_TIMEOUT', message: 'AI 请求超时' } },
          504,
        );
      }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
  });

  it('maps a thrown timeout to AI_TIMEOUT', async () => {
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, async (input) => {
        if (input === '/api/ai/status') {
          return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
        }
        const error = new Error('timeout');
        error.name = 'TimeoutError';
        throw error;
      }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT', status: 504 });
  });

  it('preserves a network failure after a real status', async () => {
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, async (input) => {
        if (input === '/api/ai/status') {
          return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
        }
        throw new TypeError('Failed to fetch');
      }),
    ).rejects.toMatchObject({ code: 'AI_REQUEST_FAILED', status: 502 });
  });

  it('maps a timeout while reading the enrich body to AI_TIMEOUT', async () => {
    const timeout = new Error('timeout');
    timeout.name = 'TimeoutError';
    const broken = {
      ok: true,
      status: 200,
      json: async () => {
        throw timeout;
      },
    } as unknown as Response;
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, async (input) =>
        input === '/api/ai/status'
          ? jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' })
          : broken,
      ),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT', status: 504 });
  });
});
```

创建 `apps/local/src/platform/content-client.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { fetchLinkContent } from './content-client';

describe('fetchLinkContent', () => {
  it('returns the extracted article', async () => {
    const result = await fetchLinkContent('https://example.com/post', async (input, init) => {
      expect(input).toBe('/api/fetch');
      expect(JSON.parse(String(init?.body))).toEqual({ url: 'https://example.com/post' });
      return new Response(
        JSON.stringify({
          title: '标题',
          textContent: '正文',
          snapshotHtml: '<!doctype html><html><body>快照</body></html>',
          canonicalUrl: 'https://example.com/post',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    expect(result.textContent).toBe('正文');
    expect(result.snapshotHtml).toContain('快照');
  });

  it('throws ContentFetchError with the proxy message', async () => {
    await expect(
      fetchLinkContent('https://example.com/post', async () =>
        new Response(
          JSON.stringify({ error: { code: 'FETCH_UNSAFE_URL', message: '地址指向本机或内网' } }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        ),
      ),
    ).rejects.toMatchObject({ code: 'FETCH_UNSAFE_URL', message: '地址指向本机或内网' });
  });

  it('maps a timeout while reading the fetched body to FETCH_TIMEOUT', async () => {
    const timeout = new Error('timeout');
    timeout.name = 'TimeoutError';
    const broken = {
      ok: true,
      status: 200,
      json: async () => {
        throw timeout;
      },
    } as unknown as Response;
    await expect(
      fetchLinkContent('https://example.com/post', async () => broken),
    ).rejects.toMatchObject({ code: 'FETCH_TIMEOUT' });
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/platform/ai-client.test.ts src/platform/content-client.test.ts
```

Expected: FAIL，`Failed to resolve import "./ai-client"` / `"./content-client"`。

- [ ] **Step 3: 实现 `platform/ai-client.ts`**

```ts
import {
  AI_MODEL,
  AiError,
  mockEnrichment,
  parseAiEnrichment,
  type AiEnrichment,
  type AiErrorCode,
} from '../core/ai';
import type { EntrySourceType } from '../core/types';

export interface AiStatus {
  configured: boolean;
  model: string;
  mode: 'real' | 'mock';
}

export interface AiRunResult {
  enrichment: AiEnrichment;
  model: string;
  mode: 'real' | 'mock';
  truncated: boolean;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const ERROR_CODES: readonly AiErrorCode[] = [
  'AI_NOT_CONFIGURED',
  'AI_TIMEOUT',
  'AI_INVALID_RESPONSE',
  'AI_REQUEST_FAILED',
];

function errorFromPayload(payload: unknown, fallbackStatus: number): AiError {
  const record = typeof payload === 'object' && payload !== null
    ? (payload as { error?: { code?: unknown; message?: unknown } })
    : {};
  const code = ERROR_CODES.includes(record.error?.code as AiErrorCode)
    ? (record.error?.code as AiErrorCode)
    : 'AI_REQUEST_FAILED';
  const message =
    typeof record.error?.message === 'string' ? record.error.message : 'AI 请求失败';
  return new AiError(code, message, fallbackStatus);
}

export async function fetchAiStatus(fetchImpl: FetchLike = fetch): Promise<AiStatus> {
  let response: Response;
  try {
    response = await fetchImpl('/api/ai/status', { signal: AbortSignal.timeout(5_000) });
  } catch (caught) {
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new AiError('AI_TIMEOUT', '读取 AI 状态超时', 504);
    }
    throw new AiError('AI_REQUEST_FAILED', '无法读取 AI 状态', 502);
  }
  if (!response.ok) throw new AiError('AI_REQUEST_FAILED', '无法读取 AI 状态', response.status);
  let payload: unknown;
  try {
    payload = await response.json();
  } catch (caught) {
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new AiError('AI_TIMEOUT', '读取 AI 状态超时', 504);
    }
    throw new AiError('AI_REQUEST_FAILED', '无法读取 AI 状态', response.status);
  }
  const record = payload as Partial<AiStatus>;
  return {
    configured: Boolean(record.configured),
    model: typeof record.model === 'string' ? record.model : AI_MODEL,
    mode: record.mode === 'real' ? 'real' : 'mock',
  };
}

function mockResult(input: { title: string; text: string }): AiRunResult {
  return {
    enrichment: mockEnrichment(input),
    model: 'mock-local',
    mode: 'mock',
    truncated: false,
  };
}

/**
 * 浏览器只调用同源本地代理。
 * 未配置 Key 或代理不可用（如打包后的 Tauri 没有 /api）时使用模拟 AI；
 * 任何状态读取失败（含 500/非 JSON）都会降级为模拟 AI；
 * 只有状态确认已配置后，enrich 的真实错误才会上抛，不伪装成功。
 */
export async function enrichEntry(
  input: { title: string; text: string; sourceType?: EntrySourceType },
  fetchImpl: FetchLike = fetch,
): Promise<AiRunResult> {
  let status: AiStatus;
  try {
    status = await fetchAiStatus(fetchImpl);
  } catch {
    return mockResult(input);
  }
  if (!status.configured) return mockResult(input);

  try {
    const response = await fetchImpl('/api/ai/enrich', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: input.title,
        text: input.text,
        sourceType: input.sourceType ?? 'text',
      }),
      // 35s 短于服务端 30s×2 的最坏情况，v0.1 接受：宁可如实报超时也不让 UI 长期无响应。
      signal: AbortSignal.timeout(35_000),
    });

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (caught) {
      if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
        throw caught;
      }
      throw new AiError('AI_INVALID_RESPONSE', 'AI 返回格式不正确', response.status);
    }
    if (!response.ok) throw errorFromPayload(payload, response.status);

    const record = payload as {
      enrichment?: unknown;
      model?: unknown;
      truncated?: unknown;
    };
    return {
      enrichment: parseAiEnrichment(record.enrichment),
      model: typeof record.model === 'string' ? record.model : AI_MODEL,
      mode: 'real',
      truncated: Boolean(record.truncated),
    };
  } catch (caught) {
    if (caught instanceof AiError && caught.code === 'AI_NOT_CONFIGURED') {
      return mockResult(input);
    }
    if (caught instanceof AiError) throw caught;
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new AiError('AI_TIMEOUT', 'AI 请求超时', 504);
    }
    throw new AiError('AI_REQUEST_FAILED', '无法连接本地 AI 代理', 502);
  }
}
```

- [ ] **Step 4: 实现 `platform/content-client.ts`**

```ts
import type { FetchedContent } from '../core/service';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class ContentFetchError extends Error {
  constructor(
    message: string,
    readonly code = 'FETCH_FAILED',
  ) {
    super(message);
    this.name = 'ContentFetchError';
  }
}

export async function fetchLinkContent(
  url: string,
  fetchImpl: FetchLike = fetch,
): Promise<FetchedContent> {
  let response: Response;
  try {
    response = await fetchImpl('/api/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      // 服务端单跳 15s 超时、最多 5 次重定向，再加 JSDOM 提取；25s 是客户端总上限，
      // v0.1 接受：宁可如实报超时也不让 UI 长期无响应。
      signal: AbortSignal.timeout(25_000),
    });
  } catch (caught) {
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new ContentFetchError('抓取超时，已保留链接', 'FETCH_TIMEOUT');
    }
    throw new ContentFetchError('抓取失败，已保留链接');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (caught) {
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new ContentFetchError('抓取超时，已保留链接', 'FETCH_TIMEOUT');
    }
    throw new ContentFetchError('抓取返回格式不正确');
  }
  if (!response.ok) {
    const record = payload as { error?: { code?: unknown; message?: unknown } };
    throw new ContentFetchError(
      typeof record.error?.message === 'string' ? record.error.message : '抓取失败',
      typeof record.error?.code === 'string' ? record.error.code : 'FETCH_FAILED',
    );
  }

  const record = payload as Partial<FetchedContent>;
  if (typeof record.textContent !== 'string') {
    throw new ContentFetchError('抓取返回缺少正文');
  }
  return {
    title: typeof record.title === 'string' ? record.title : '',
    textContent: record.textContent,
    snapshotHtml: typeof record.snapshotHtml === 'string' ? record.snapshotHtml : null,
    canonicalUrl: typeof record.canonicalUrl === 'string' ? record.canonicalUrl : null,
  };
}
```

- [ ] **Step 5: 运行测试确认通过**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/platform
```

Expected: 4 个测试文件、23 个测试全部通过（ai-client 13 + content-client 3 + 原有 notifications 5 + sqlite-path 2）。

- [ ] **Step 6: 检查点**

Run: `corepack pnpm --dir apps/local exec tsc --noEmit`

Expected: 仍然只有 `src/main.ts` 的 7 个已知错误（旧文件尚未重写）；`platform/` 新增文件零类型错误。

补充说明（已在实现中落实）：
- 本地代理不可达（打包后的 Tauri 没有 `/api`）时，`enrichEntry` 降级为模拟 AI；状态确认已配置后的真实错误必须上抛，不得伪装成功。
- `fetchAiStatus` 自带 5s 超时；非 JSON/超时/网络失败都映射为 `AiError`，不泄漏裸 `SyntaxError`。
- 客户端超时（AI 35s、抓取 25s）短于服务端最坏情况，v0.1 接受：宁可如实报超时，也不让 UI 长期无响应。

---

### Task 15: 共享 UI 工具、收件箱、捕获表单与回顾视图

**Files:**
- Create: `apps/local/src/ui/format.ts`
- Create: `apps/local/src/ui/entry-text.ts`
- Create: `apps/local/src/ui/entry-preview.ts`
- Create: `apps/local/src/views/inbox.ts`
- Create: `apps/local/src/views/capture.ts`
- Create: `apps/local/src/views/review.ts`
- Test: `apps/local/src/views/views.test.ts`
- Test: `apps/local/src/ui/format.test.ts`（安全与边界补测）

- [ ] **Step 1: 写失败的视图测试**

创建 `apps/local/src/views/views.test.ts`：

```ts
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeEntry, makeReview } from '../test/factories';
import { toast } from '../ui/format';
import { inboxView } from './inbox';
import { captureFormHtml } from './capture';
import { reviewView } from './review';

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('inboxView', () => {
  it('escapes titles and shows triage actions', () => {
    const html = inboxView({
      filter: 'all',
      counts: { total: 1, aiPending: 0, duplicate: 1, aiError: 0 },
      entries: [
        makeEntry({
          id: 'a',
          title: '<img src=x onerror=alert(1)>',
          content: '正文',
          sourceType: 'link',
          captureType: 'link',
          fetchStatus: 'error',
          duplicateOf: 'other',
          aiStatus: 'done',
          aiSuggestion: 'archive',
          aiTags: ['产品'],
          aiScore: 0.82,
        }),
      ],
    });

    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
    expect(html).toContain('data-action="archive"');
    expect(html).toContain('data-action="discard"');
    expect(html).toContain('data-action="edit-entry"');
    expect(html).toContain('data-action="fetch-link"');
    expect(html).toContain('疑似重复');
    expect(html).toContain('建议存档');
    expect(html).toContain('产品');
    expect(html).toContain('1 条待确认');
    expect(html).toContain('1 条疑似重复');
  });

  it('shows a capture entry point when empty', () => {
    const html = inboxView({
      entries: [],
      filter: 'all',
      counts: { total: 0, aiPending: 0, duplicate: 0, aiError: 0 },
    });
    expect(html).toContain('收件箱是空的');
    expect(html).toContain('data-action="open-capture"');
  });

  it('escapes entry ids used in action attributes', () => {
    const html = inboxView({
      entries: [makeEntry({ id: '"><img src=x onerror=alert(1)>' })],
      filter: 'all',
      counts: { total: 1, aiPending: 1, duplicate: 0, aiError: 0 },
    });
    expect(html).not.toContain('data-id=""><img');
    expect(html).toContain('data-id="&quot;&gt;&lt;img');
  });
});

describe('captureFormHtml', () => {
  it('contains content, optional title and optional source URL', () => {
    const html = captureFormHtml();
    expect(html).toContain('name="content"');
    expect(html).toContain('name="title"');
    expect(html).toContain('name="sourceUrl"');
    expect(html).toContain('data-form="capture"');
  });

  it('does not block source-url-only capture with native validation', () => {
    const doc = new DOMParser().parseFromString(captureFormHtml(), 'text/html');
    const content = doc.querySelector<HTMLTextAreaElement>('textarea[name="content"]');
    expect(content?.required).toBe(false);
  });
});

describe('toast', () => {
  it('renders an undo action and clears it after five seconds', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="toast" class="toast"></div>';

    toast('已丢弃', {
      label: '撤销',
      action: 'undo-discard',
      id: 'entry-1',
      duration: 5000,
    });

    const element = document.querySelector<HTMLElement>('#toast');
    const button = element?.querySelector<HTMLButtonElement>('[data-action="undo-discard"]');
    expect(element?.classList.contains('has-action')).toBe(true);
    expect(button?.textContent).toBe('撤销');
    expect(button?.dataset.id).toBe('entry-1');

    vi.advanceTimersByTime(4999);
    expect(element?.classList.contains('show')).toBe(true);
    vi.advanceTimersByTime(2);
    expect(element?.classList.contains('show')).toBe(false);
    expect(element?.classList.contains('has-action')).toBe(false);
  });
});

describe('reviewView', () => {
  it('renders one active card with review actions', () => {
    const view = {
      review: makeReview({ id: 'r1', entryId: 'a' }),
      entry: makeEntry({ id: 'a', status: 'archived', title: '知识收件箱' }),
    };
    const html = reviewView({
      date: '2026-11-18',
      reviews: [view],
      total: 1,
      done: 0,
      activeCard: 0,
      archivedCount: 1,
    });
    expect(html).toContain('知识收件箱');
    expect(html).toContain('data-action="done"');
    expect(html).toContain('data-action="skip"');
    expect(html).toContain('data-action="open-detail"');
  });

  it('does not render a 3D deck when there is nothing to review', () => {
    const html = reviewView({
      date: '2026-11-18',
      reviews: [],
      total: 0,
      done: 0,
      activeCard: 0,
      archivedCount: 0,
    });
    expect(html).toContain('今天没有回顾');
    expect(html).not.toContain('orbit-deck');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/views/views.test.ts`

Expected: FAIL，`Failed to resolve import "./inbox"`。

- [ ] **Step 3: 创建 `ui/format.ts`**

```ts
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatLongDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return '—';
  return `${Number(match[2] ?? 1)} 月 ${Number(match[3] ?? 1)} 日`;
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export interface EmptyAction {
  label: string;
  action: string;
}

export function emptyState(title: string, text: string, action?: EmptyAction): string {
  const button = action
    ? `<button class="btn btn-primary" data-action="${escapeHtml(action.action)}" type="button">${escapeHtml(action.label)}</button>`
    : '';
  return `<div class="empty-state">
    <span class="empty-state__sigil" aria-hidden="true">✦</span>
    <h2>${escapeHtml(title)}</h2>
    <p>${escapeHtml(text)}</p>
    ${button}
  </div>`;
}

export interface ToastAction {
  label: string;
  action: string;
  id?: string;
  duration?: number;
}

let toastTimer: number | undefined;

export function toast(message: string, action?: ToastAction): void {
  const element = document.querySelector<HTMLElement>('#toast');
  if (!element) return;
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);

  element.textContent = '';
  const text = document.createElement('span');
  text.textContent = message;
  element.append(text);

  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast__action';
    button.dataset.action = action.action;
    if (action.id) button.dataset.id = action.id;
    button.textContent = action.label;
    element.append(button);
  }

  element.classList.toggle('has-action', Boolean(action));
  element.classList.add('show');
  // duration 为 0（或负数）时立即消失，表示「不常驻」，而不是「永不消失」。
  toastTimer = window.setTimeout(() => {
    toastTimer = undefined;
    element.classList.remove('show');
    element.classList.remove('has-action');
  }, action?.duration ?? (action ? 5200 : 2400));
}
```

- [ ] **Step 4: 创建 `ui/entry-text.ts`**

```ts
import type { AiSuggestion, Entry } from '../core/types';
import { summarizeText } from '../documents/preview';

export function displayBody(entry: Entry): string {
  return entry.aiSummary?.trim() || entry.content;
}

export function excerpt(entry: Entry, limit = 120): string {
  return summarizeText(displayBody(entry), limit) || '这条记录没有正文。';
}

export function sourceLabel(entry: Entry): string {
  if (entry.sourceType === 'link') return '链接';
  if (entry.sourceType === 'file') return '文档';
  return '笔记';
}

export function sourceSigil(entry: Entry): string {
  if (entry.sourceType === 'link') return '鏈';
  if (entry.sourceType === 'file') return '卷';
  return '語';
}

export function statusLabel(entry: Entry): string {
  if (entry.status === 'archived') return '已存档';
  if (entry.status === 'discarded') return '已丢弃';
  return '收件箱';
}

export function aiStatusLabel(entry: Entry): string {
  if (entry.aiStatus === 'pending') return '整理中';
  if (entry.aiStatus === 'done') return 'AI 已整理';
  if (entry.aiStatus === 'mock') return '模拟 AI';
  if (entry.aiStatus === 'error') return 'AI 失败';
  return '未整理';
}

export function suggestionLabel(value: AiSuggestion | null): string {
  if (value === 'archive') return '建议存档';
  if (value === 'review') return '建议回顾';
  if (value === 'discard') return '建议丢弃';
  if (value === 'unsure') return '拿不准';
  return '';
}

export function fetchLabel(entry: Entry): string {
  if (entry.sourceType !== 'link') return '';
  if (entry.fetchStatus === 'pending') return '抓取中…';
  if (entry.fetchStatus === 'done') return '正文已离线';
  if (entry.fetchStatus === 'error') return '抓取失败，链接已保留';
  return '还没抓取正文';
}
```

- [ ] **Step 5: 创建 `ui/entry-preview.ts`**

```ts
import type { Entry } from '../core/types';
import { renderHtmlPreviewFrame } from '../documents/preview';

export function entryPreviewFrame(entry: Entry): string {
  if (!entry.previewHtml) return '';
  return renderHtmlPreviewFrame(entry.previewHtml, {
    title: `${entry.title} · 离线快照`,
    note: '离线净化快照：脚本、表单和外链资源已移除。',
  });
}
```

- [ ] **Step 6: 创建 `views/inbox.ts`**

```ts
import type { Entry } from '../core/types';
import type { InboxFilter } from '../core/items';
import { emptyState, escapeHtml, formatDateTime, formatPercent } from '../ui/format';
import {
  aiStatusLabel,
  excerpt,
  fetchLabel,
  sourceLabel,
  suggestionLabel,
} from '../ui/entry-text';

export interface InboxCounts {
  total: number;
  aiPending: number;
  duplicate: number;
  aiError: number;
}

export interface InboxViewInput {
  entries: Entry[];
  filter: InboxFilter;
  counts: InboxCounts;
}

const FILTERS: Array<{ value: InboxFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待整理' },
  { value: 'duplicate', label: '疑似重复' },
  { value: 'ai-error', label: 'AI 失败' },
];

function inboxItem(entry: Entry): string {
  const suggestion = suggestionLabel(entry.aiSuggestion);
  const aiBadge =
    suggestion && (entry.aiStatus === 'done' || entry.aiStatus === 'mock')
      ? `<span class="pill pill--ai">${suggestion}${
          entry.aiScore === null ? '' : ` · ${formatPercent(entry.aiScore)}`
        }</span>`
      : '';
  const duplicate = entry.duplicateOf
    ? '<span class="pill pill--warn">疑似重复</span>'
    : '';
  const fetch = fetchLabel(entry);
  const fetchAction =
    entry.sourceType === 'link' && entry.fetchStatus !== 'done' && entry.fetchStatus !== 'pending'
      ? `<button class="btn btn-quiet" data-action="fetch-link" data-id="${escapeHtml(entry.id)}" type="button">${
          entry.fetchStatus === 'error' ? '重试抓取' : '抓正文'
        }</button>`
      : '';
  const aiAction =
    entry.aiStatus === 'pending'
      ? '<button class="btn btn-quiet" type="button" disabled>整理中…</button>'
      : `<button class="btn btn-quiet" data-action="run-ai" data-id="${escapeHtml(entry.id)}" type="button">${
          entry.aiStatus === 'none' ? 'AI 整理' : '重新整理'
        }</button>`;
  const tags = entry.aiTags.length
    ? `<div class="tag-row">${entry.aiTags
        .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`)
        .join('')}</div>`
    : '';

  return `<article class="inbox-item" data-entry-id="${escapeHtml(entry.id)}">
    <div class="inbox-item__top">
      <span class="pill">${sourceLabel(entry)}</span>
      ${entry.sourceApp ? `<span class="pill pill--muted">${escapeHtml(entry.sourceApp)}</span>` : ''}
      ${duplicate}
      ${aiBadge}
      <span class="inbox-item__time">${formatDateTime(entry.savedAt)}</span>
    </div>
    <h2 class="inbox-item__title">${escapeHtml(entry.title)}</h2>
    <p class="inbox-item__excerpt">${escapeHtml(excerpt(entry, 150))}</p>
    ${
      entry.aiReason
        ? `<p class="inbox-item__reason">AI：${escapeHtml(entry.aiReason)}</p>`
        : ''
    }
    ${tags}
    <div class="inbox-item__meta">
      <span>${escapeHtml(aiStatusLabel(entry))}</span>
      ${fetch ? `<span>${escapeHtml(fetch)}</span>` : ''}
      ${entry.aiModel ? `<span>${escapeHtml(entry.aiModel)}</span>` : ''}
    </div>
    <div class="inbox-item__actions">
      <button class="btn btn-ghost" data-action="open-detail" data-id="${escapeHtml(entry.id)}" type="button">查看</button>
      ${fetchAction}
      ${aiAction}
      <button class="btn btn-quiet" data-action="edit-entry" data-id="${escapeHtml(entry.id)}" type="button">编辑</button>
      <button class="btn btn-primary" data-action="archive" data-id="${escapeHtml(entry.id)}" type="button">存档</button>
      <button class="btn btn-danger" data-action="discard" data-id="${escapeHtml(entry.id)}" type="button">丢弃</button>
    </div>
  </article>`;
}

export function inboxView(input: InboxViewInput): string {
  const filters = FILTERS.map(
    (item) =>
      `<button class="filter-chip${item.value === input.filter ? ' is-active' : ''}" data-action="inbox-filter" data-filter="${item.value}" type="button" aria-pressed="${item.value === input.filter}">${item.label}</button>`,
  ).join('');
  const body = input.entries.length
    ? `<div class="inbox-list">${input.entries.map(inboxItem).join('')}</div>`
    : emptyState(
        input.filter === 'all' ? '收件箱是空的' : '这个筛选下没有条目',
        input.filter === 'all'
          ? '先收一条：一段文字、一个链接，或者你刚看到的一句话。'
          : '换一个筛选，或者再收一条。',
        { label: '收一条', action: 'open-capture' },
      );

  return `<section class="view view--inbox">
    <header class="page-head inbox-head">
      <div>
        <p class="eyebrow">收件箱</p>
        <h1>先收，再决定</h1>
        <p class="sub">${input.counts.total} 条待确认 · ${input.counts.aiPending} 条 AI 未整理 · ${input.counts.duplicate} 条疑似重复 · ${input.counts.aiError} 条 AI 失败</p>
      </div>
      <button class="btn btn-primary inbox-head__capture" data-action="open-capture" type="button">＋ 收一条</button>
    </header>
    <div class="filter-row" role="group" aria-label="收件箱筛选">${filters}</div>
    ${body}
  </section>`;
}
```

- [ ] **Step 7: 创建 `views/capture.ts`**

```ts
export function captureFormHtml(): string {
  return `<form class="capture-form" data-form="capture">
    <label class="field">
      <span>内容</span>
      <textarea name="content" rows="6" autofocus placeholder="粘贴一段文字或链接…"></textarea>
    </label>
    <label class="field">
      <span>标题（可选）</span>
      <input name="title" type="text" maxlength="200" placeholder="留空就取第一行或域名">
    </label>
    <label class="field">
      <span>来源链接（可选）</span>
      <input name="sourceUrl" type="url" inputmode="url" placeholder="https://…">
    </label>
    <p class="form-hint">链接会自动尝试抓取正文；抓不到也会保留地址。AI 整理只在你点击时发生。</p>
    <div class="form-actions">
      <button class="btn btn-ghost" data-action="close-capture" type="button">取消</button>
      <button class="btn btn-primary" type="submit">收进收件箱</button>
    </div>
  </form>`;
}
```

- [ ] **Step 8: 创建 `views/review.ts`**

```ts
import type { ReviewView } from '../core/types';
import { emptyState, escapeHtml, formatDateTime, formatLongDate } from '../ui/format';
import { excerpt, sourceLabel, sourceSigil } from '../ui/entry-text';

export interface ReviewViewInput {
  date: string;
  reviews: ReviewView[];
  total: number;
  done: number;
  activeCard: number;
  archivedCount: number;
}

export function cardSlot(index: number, active: number, total: number): string {
  let delta = index - active;
  if (total > 1) {
    if (delta > total / 2) delta -= total;
    if (delta < -total / 2) delta += total;
  }
  if (delta === 0) return 'slot-0';
  if (delta === -1) return 'slot--1';
  if (delta === 1) return 'slot-1';
  return 'slot-far';
}

function oracleCard(view: ReviewView, index: number, total: number, activeCard: number): string {
  const { review, entry } = view;
  const active = index === activeCard;
  const status = review.status;
  const actions =
    status === 'pending'
      ? `<div class="oracle-actions" ${active ? '' : 'hidden'}>
           <button class="oracle-read" data-action="open-detail" data-id="${escapeHtml(entry.id)}" type="button">翻开细读</button>
           <div class="oracle-decisions">
             <button class="oracle-done" data-action="done" data-id="${escapeHtml(review.id)}" type="button">记住了</button>
             <button class="oracle-skip" data-action="skip" data-id="${escapeHtml(review.id)}" type="button">跳过</button>
           </div>
         </div>`
      : `<p class="oracle-result ${status === 'done' ? 'is-done' : 'is-skip'}">${
          status === 'done' ? '✦ 已记住' : '已跳过，改日再会'
        }</p>`;
  const stamp =
    status === 'done'
      ? '<span class="oracle-stamp is-done" aria-hidden="true">已记住</span>'
      : status === 'skipped'
        ? '<span class="oracle-stamp is-skip" aria-hidden="true">已跳过</span>'
        : '';

  return `<article class="oracle-card ${cardSlot(index, activeCard, total)} ${status}${active ? ' is-active' : ''}" data-card-index="${index}" data-entry-id="${escapeHtml(entry.id)}" role="listitem">
    <div class="oracle-card__frame">
      <span class="oracle-corner tl" aria-hidden="true"></span>
      <span class="oracle-corner tr" aria-hidden="true"></span>
      <span class="oracle-corner bl" aria-hidden="true"></span>
      <span class="oracle-corner br" aria-hidden="true"></span>
      <div class="oracle-card__aurora" aria-hidden="true"></div>
      <header class="oracle-card__top">
        <span class="oracle-rank">✦ ${String(index + 1).padStart(2, '0')}</span>
        <span class="oracle-type">${sourceLabel(entry)}</span>
      </header>
      <button class="oracle-card__cover" data-action="select-card" data-index="${index}" type="button" aria-label="查看卡牌：${escapeHtml(entry.title)}">
        <span class="oracle-sigil" aria-hidden="true"><span>${sourceSigil(entry)}</span></span>
        <span class="oracle-kicker">${formatLongDate(review.reviewDate)} · 今日回顾</span>
        <span class="oracle-title">${escapeHtml(entry.title)}</span>
        <span class="oracle-excerpt">${escapeHtml(excerpt(entry, 96))}</span>
        <span class="oracle-stars" aria-hidden="true">✦ ✦ ✦</span>
      </button>
      <footer class="oracle-card__meta">
        <span>${formatDateTime(entry.savedAt)} 收录</span>
        <span>${status === 'done' ? '已回顾' : status === 'skipped' ? '已跳过' : '待翻开'}</span>
      </footer>
      ${stamp}
      ${actions}
    </div>
  </article>`;
}

export function reviewView(input: ReviewViewInput): string {
  // 防御性夹取：外部状态可能落后或脏，避免出现「4 / 3」、负进度等坏文案。
  const total = Math.max(input.total, 0);
  const done = Math.min(Math.max(input.done, 0), total);
  const activeCard = total === 0 ? 0 : Math.min(Math.max(input.activeCard, 0), total - 1);
  const progress = total === 0 ? 0 : Math.round((done / total) * 100);
  const header = `<header class="page-head today-head">
    <div class="today-head__copy">
      <p class="eyebrow">今日回顾 · 灵狐牌阵</p>
      <h1>${formatLongDate(input.date)}</h1>
      <p class="sub">${
        total === 0
          ? '今天没有安排'
          : done === total
            ? '今天的牌阵已经全部翻开'
            : `${done} / ${total} 已完成 · ${total - done} 张牌仍扣在桌上`
      }</p>
    </div>
    <div class="today-head__marks" aria-hidden="true">
      <span class="today-mark">${String(done).padStart(2, '0')}</span>
      <span class="today-mark__line"></span>
      <span class="today-mark">${String(total).padStart(2, '0')}</span>
    </div>
    ${total > 0 ? `<div class="progress" aria-hidden="true"><span style="width:${progress}%"></span></div>` : ''}
  </header>`;

  if (total === 0) {
    return `<section class="view view--review">${header}${emptyState(
      '今天没有回顾',
      input.archivedCount > 0
        ? '去收件箱把几条内容存档，它们就会进入回顾池。'
        : '先收几条内容，存档后才会进入回顾。',
      { label: '去收件箱', action: 'go-inbox' },
    )}</section>`;
  }

  const cards = input.reviews.map((view, index) =>
    oracleCard(view, index, total, activeCard),
  );
  const dots = input.reviews
    .map(
      (_, index) =>
        `<button class="orbit-dot${index === activeCard ? ' is-active' : ''}" data-action="orbit-dot" data-index="${index}" type="button" aria-label="第 ${index + 1} 张" aria-pressed="${index === activeCard}"></button>`,
    )
    .join('');

  return `<section class="view view--review">
    ${header}
    <div class="orbit-stage">
      <div class="orbit-deck" id="orbitDeck" role="list">${cards.join('')}</div>
    </div>
    <div class="orbit-controls">
      <button class="orbit-arrow" data-action="orbit-prev" type="button" aria-label="上一张">‹</button>
      <div class="orbit-dots">${dots}</div>
      <span class="orbit-counter" id="orbitCounter">${activeCard + 1} / ${total}</span>
      <button class="orbit-arrow" data-action="orbit-next" type="button" aria-label="下一张">›</button>
    </div>
    <p class="review-hint">用 ← → 翻牌 · 点卡面翻开细读 · 决定权在你</p>
  </section>`;
}
```

- [ ] **Step 9: 运行测试确认通过**

Run:
```bash
corepack pnpm --dir apps/local exec vitest run src/views src/ui
```

Expected: 2 个测试文件、24 个测试全部通过（views 12 + format 12）；全量 24 文件/255 测试。

- [ ] **Step 10: 检查点**

Run: `corepack pnpm --dir apps/local exec tsc --noEmit`

Expected: 新增 `ui/` 和 `views/inbox|capture|review` 无类型错误；`main.ts` 仍有 7 个旧路由类型错误。

- [ ] **Step 11: 实现后同步的安全加固（已落实）**

- `emptyState` 删除未转义的 `attrs` 字段，`data-action` 经 `escapeHtml`，防止属性逃逸。
- `formatLongDate` 只接受 `YYYY-MM-DD`，脏输入返回 `—`，不再出现 `NaN 月 NaN 日`。
- `reviewView` 入口夹取 `total/done/activeCard`，杜绝 `4 / 3`、`width:250%` 和负数文案。
- toast 回调复位 `toastTimer`，并明确 `duration: 0` 表示立即消失。
- 新增 `ui/format.test.ts` 12 个测试：五个转义字符、不二次转义、日期脏输入、`emptyState` 属性逃逸、toast 默认 2400/5200ms、toast 文本渲染防 XSS、连续 toast 清理旧定时器、`entryPreviewFrame` 沙箱与标题转义。
- `views.test.ts` 增至 12 个测试：额外覆盖 aiTags/aiReason/aiModel/sourceApp 转义、aria-label 转义、`cardSlot` 环绕、activeCard/done 越界夹取。

---

### Task 16: 档案列表、详情、编辑表单与设置页

**Files:**
- Create: `apps/local/src/views/archive.ts`
- Create: `apps/local/src/views/settings.ts`
- Modify: `apps/local/src/views/views.test.ts`

- [ ] **Step 1: 追加失败的视图测试**

在 `apps/local/src/views/views.test.ts` 顶部补充导入：

```ts
import { makeSettings } from '../test/factories';
import { archiveDetailHtml, archiveView, editEntryFormHtml } from './archive';
import { settingsView } from './settings';
```

在文件末尾追加：

```ts
describe('archiveView', () => {
  it('escapes the query and archived titles', () => {
    const html = archiveView({
      query: '<script>alert(1)</script>',
      entries: [
        makeEntry({
          id: 'a',
          title: '<b>档案标题</b>',
          status: 'archived',
          archivedAt: '2026-11-18T09:00:00.000Z',
          aiTags: ['标签 & 更多'],
        }),
      ],
    });

    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<b>档案标题</b>');
    expect(html).toContain('&lt;b&gt;档案标题&lt;/b&gt;');
    expect(html).toContain('标签 &amp; 更多');
  });

  it('offers the inbox when there is nothing archived', () => {
    const html = archiveView({ query: '', entries: [] });
    expect(html).toContain('档案还是空的');
    expect(html).toContain('data-action="go-inbox"');
  });
});

describe('archiveDetailHtml', () => {
  it('renders AI metadata and a sanitized snapshot', () => {
    const html = archiveDetailHtml(
      makeEntry({
        id: 'a',
        title: '档案 <x>',
        status: 'archived',
        archivedAt: '2026-11-18T09:00:00.000Z',
        aiSummary: '摘要 <b>',
        aiTags: ['标签 & 更多'],
        aiScore: 0.66,
        aiSuggestion: 'review',
        aiReason: '值得再看',
        previewHtml:
          '<!doctype html><html><body><script>alert(1)</script><p>快照</p></body></html>',
      }),
    );

    expect(html).toContain('档案 &lt;x&gt;');
    expect(html).toContain('摘要 &lt;b&gt;');
    expect(html).toContain('标签 &amp; 更多');
    expect(html).toContain('建议回顾');
    expect(html).toContain('离线快照');
    expect(html).not.toContain('<script>alert');
  });

  it('keeps inbox actions available from the detail sheet', () => {
    const html = archiveDetailHtml(makeEntry({ id: 'a', status: 'inbox' }));
    expect(html).toContain('data-action="archive"');
    expect(html).toContain('data-action="discard"');
    expect(html).toContain('data-action="edit-entry"');
  });

  it('builds an inbox edit form with content but no archive summary', () => {
    const html = editEntryFormHtml(makeEntry({ id: 'a', status: 'inbox', content: '正文' }));
    expect(html).toContain('name="content"');
    expect(html).toContain('name="title"');
    expect(html).not.toContain('name="summary"');
  });

  it('builds an archive edit form with summary and tags', () => {
    const html = editEntryFormHtml(
      makeEntry({
        id: 'a',
        status: 'archived',
        archivedAt: '2026-11-18T09:00:00.000Z',
        aiSummary: '旧摘要',
        aiTags: ['旧标签'],
      }),
    );
    expect(html).toContain('name="summary"');
    expect(html).toContain('name="tags"');
    expect(html).not.toContain('name="content"');
    expect(html).toContain('旧摘要');
  });
});

describe('settingsView', () => {
  it('shows the AI mode and data controls', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: { total: 2, inbox: 1, archived: 1, discarded: 0, reviewedToday: 0, dueToday: 1 },
      aiStatus: { configured: false, model: 'deepseek-flash', mode: 'mock' },
      aiError: null,
      petEnabled: true,
      isDesktop: false,
      storageLocation: null,
    });

    expect(html).toContain('模拟 AI');
    expect(html).toContain('deepseek-flash');
    expect(html).toContain('data-action="check-ai"');
    expect(html).toContain('data-action="export-json"');
    expect(html).toContain('data-action="export-markdown"');
    expect(html).toContain('data-import');
    expect(html).toContain('data-pet-enabled');
  });

  it('shows the desktop data directory only on desktop', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: { total: 0, inbox: 0, archived: 0, discarded: 0, reviewedToday: 0, dueToday: 0 },
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: false,
      isDesktop: true,
      storageLocation: 'E:\\知树\\knowtree.sqlite3',
    });
    expect(html).toContain('E:\\知树\\knowtree.sqlite3');
    expect(html).toContain('data-action="choose-directory"');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `corepack pnpm --dir apps/local exec vitest run src/views/views.test.ts`

Expected: FAIL，`Failed to resolve import "./archive"`。

- [ ] **Step 3: 创建 `views/archive.ts`**

```ts
import type { Entry } from '../core/types';
import { escapeHtml, emptyState, formatDateTime, formatPercent } from '../ui/format';
import {
  aiStatusLabel,
  excerpt,
  fetchLabel,
  sourceLabel,
  suggestionLabel,
} from '../ui/entry-text';
import { entryPreviewFrame } from '../ui/entry-preview';

export interface ArchiveViewInput {
  query: string;
  entries: Entry[];
}

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function tagsHtml(tags: string[]): string {
  if (tags.length === 0) return '';
  return `<div class="tag-row">${tags
    .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`)
    .join('')}</div>`;
}

function archiveItem(entry: Entry): string {
  return `<article class="archive-item" data-entry-id="${escapeHtml(entry.id)}">
    <div class="archive-item__head">
      <button class="archive-item__title" data-action="open-detail" data-id="${escapeHtml(entry.id)}" type="button">${escapeHtml(entry.title)}</button>
      <span class="archive-item__time">${formatDateTime(entry.archivedAt ?? entry.savedAt)} 存档</span>
    </div>
    <p class="archive-item__excerpt">${escapeHtml(excerpt(entry, 150))}</p>
    <div class="archive-item__meta">
      <span class="pill">${sourceLabel(entry)}</span>
      ${entry.aiStatus === 'done' || entry.aiStatus === 'mock' ? `<span class="pill pill--ai">${escapeHtml(aiStatusLabel(entry))}</span>` : ''}
      ${entry.reviewExcluded ? '<span class="pill pill--muted">不进回顾</span>' : ''}
    </div>
    ${tagsHtml(entry.aiTags)}
  </article>`;
}

export function archiveListHtml(query: string, entries: Entry[]): string {
  return entries.length
    ? `<div class="archive-list">${entries.map(archiveItem).join('')}</div>`
    : emptyState(
        query ? '没有找到' : '档案还是空的',
        query
          ? '试试更短的关键词，或者只搜标题里的一个词。'
          : '把收件箱里值得留下的内容存档，就会出现在这里。',
        { label: '去收件箱', action: 'go-inbox' },
      );
}

export function archiveView(input: ArchiveViewInput): string {
  const heading = input.query
    ? `找到 ${input.entries.length} 条`
    : `共 ${input.entries.length} 条已存档`;

  return `<section class="view view--archive">
    <header class="page-head archive-head">
      <div>
        <p class="eyebrow">档案</p>
        <h1>找得到，才算记住</h1>
        <p class="sub" id="archiveCount">${heading}</p>
      </div>
    </header>
    <form class="archive-search" data-form="archive-search" role="search">
      <input class="archive-search__input" type="search" name="query" value="${escapeHtml(input.query)}" placeholder="搜标题、正文、摘要、标签、来源" autocomplete="off" aria-label="搜索档案">
      <button class="btn btn-ghost" type="submit">搜索</button>
    </form>
    <div id="archiveResults">${archiveListHtml(input.query, input.entries)}</div>
  </section>`;
}

function detailAction(entry: Entry): string {
  const reviewToggle =
    entry.status === 'archived'
      ? `<button class="btn btn-quiet" data-action="toggle-review" data-id="${escapeHtml(entry.id)}" data-excluded="${entry.reviewExcluded ? 'false' : 'true'}" type="button">${entry.reviewExcluded ? '加入回顾' : '排除回顾'}</button>`
      : '';
  const statusAction =
    entry.status === 'inbox'
      ? `<button class="btn btn-primary" data-action="archive" data-id="${escapeHtml(entry.id)}" type="button">存档</button>`
      : entry.status === 'discarded'
        ? `<button class="btn btn-ghost" data-action="restore" data-id="${escapeHtml(entry.id)}" type="button">撤销丢弃</button>`
        : '';
  const removeAction =
    entry.status === 'discarded'
      ? ''
      : `<button class="btn btn-danger" data-action="discard" data-id="${escapeHtml(entry.id)}" type="button">${entry.status === 'archived' ? '移出档案' : '丢弃'}</button>`;

  const editAction =
    entry.status === 'discarded'
      ? ''
      : `<button class="btn btn-ghost" data-action="edit-entry" data-id="${escapeHtml(entry.id)}" type="button">编辑</button>`;
  const aiAction =
    entry.status === 'discarded'
      ? ''
      : `<button class="btn btn-quiet" data-action="run-ai" data-id="${escapeHtml(entry.id)}" type="button">${
          entry.aiStatus === 'none' ? 'AI 整理' : '重新整理'
        }</button>`;
  const fetchAction =
    entry.status !== 'discarded'
    && entry.sourceType === 'link'
    && entry.fetchStatus !== 'done'
    && entry.fetchStatus !== 'pending'
      ? `<button class="btn btn-quiet" data-action="fetch-link" data-id="${escapeHtml(entry.id)}" type="button">${
          entry.fetchStatus === 'error' ? '重试抓取' : '抓正文'
        }</button>`
      : '';

  return `<div class="detail__actions">
    ${statusAction}
    ${fetchAction}
    ${aiAction}
    ${editAction}
    ${reviewToggle}
    ${removeAction}
    <button class="btn btn-danger" data-action="delete-entry" data-id="${escapeHtml(entry.id)}" type="button">永久删除</button>
  </div>`;
}

export function archiveDetailHtml(entry: Entry): string {
  const url = safeHttpUrl(entry.sourceUrl);
  const summary = entry.aiSummary
    ? `<section class="detail__ai">
        <h3>AI 整理</h3>
        <p class="detail__summary">${escapeHtml(entry.aiSummary)}</p>
        ${tagsHtml(entry.aiTags)}
        <p class="detail__ai-meta">${
          suggestionLabel(entry.aiSuggestion) || 'AI 建议'
        }${entry.aiScore === null ? '' : ` · ${formatPercent(entry.aiScore)}`}${
          entry.aiModel ? ` · ${escapeHtml(entry.aiModel)}` : ''
        }</p>
        ${entry.aiReason ? `<p class="detail__reason">${escapeHtml(entry.aiReason)}</p>` : ''}
        ${
          entry.aiDuplicateHint
            ? `<p class="detail__reason">可能重复：${escapeHtml(entry.aiDuplicateHint)}</p>`
            : ''
        }
      </section>`
    : '';
  const snapshot = entry.previewHtml
    ? `<details class="detail__snapshot">
        <summary>离线快照</summary>
        ${entryPreviewFrame(entry)}
      </details>`
    : '';

  return `<article class="detail" data-entry-id="${escapeHtml(entry.id)}">
    <header class="detail__head">
      <div>
        <p class="eyebrow">${entry.status === 'archived' ? '档案详情' : '收件箱详情'}</p>
        <h2>${escapeHtml(entry.title)}</h2>
      </div>
      <button class="icon-btn" data-action="close-detail" type="button" aria-label="关闭详情">×</button>
    </header>
    <div class="detail__meta">
      <span class="pill">${sourceLabel(entry)}</span>
      <span>${formatDateTime(entry.savedAt)} 收录</span>
      ${entry.archivedAt ? `<span>${formatDateTime(entry.archivedAt)} 存档</span>` : ''}
      ${entry.aiStatus === 'done' || entry.aiStatus === 'mock' ? `<span>${escapeHtml(aiStatusLabel(entry))}</span>` : ''}
      ${entry.fetchStatus === 'done' ? '<span>正文已离线</span>' : ''}
      ${entry.fetchStatus === 'error' ? `<span>${escapeHtml(fetchLabel(entry))}</span>` : ''}
      ${entry.reviewExcluded ? '<span>不进回顾</span>' : ''}
    </div>
    ${url ? `<a class="detail__link" href="${escapeHtml(url)}" target="_blank" rel="noreferrer noopener">${escapeHtml(url)}</a>` : ''}
    ${summary}
    ${snapshot}
    <section class="detail__content">${escapeHtml(entry.content).replace(/\r?\n/g, '<br>')}</section>
    ${detailAction(entry)}
  </article>`;
}

export function editEntryFormHtml(entry: Entry): string {
  const mode = entry.status === 'archived' ? 'archive' : 'inbox';
  const fields =
    mode === 'archive'
      ? `<label class="field">
          <span>摘要（会占用 AI 摘要位，搜索可见）</span>
          <textarea name="summary" rows="4">${escapeHtml(entry.aiSummary ?? '')}</textarea>
        </label>
        <label class="field">
          <span>标签（用逗号分隔）</span>
          <input name="tags" type="text" value="${escapeHtml(entry.aiTags.join(', '))}" placeholder="产品, 阅读, 以后用">
        </label>`
      : `<label class="field">
          <span>正文</span>
          <textarea name="content" rows="8" required>${escapeHtml(entry.content)}</textarea>
        </label>`;

  return `<form class="edit-form" data-form="edit-entry">
    <input type="hidden" name="id" value="${escapeHtml(entry.id)}">
    <input type="hidden" name="mode" value="${mode}">
    <label class="field">
      <span>标题</span>
      <input name="title" type="text" value="${escapeHtml(entry.title)}" maxlength="200" required>
    </label>
    ${fields}
    <div class="form-actions">
      <button class="btn btn-ghost" data-action="close-edit" type="button">取消</button>
      <button class="btn btn-primary" type="submit">保存</button>
    </div>
  </form>`;
}
```

- [ ] **Step 4: 创建 `views/settings.ts`**

```ts
import type { Settings, Stats } from '../core/types';
import type { AiStatus } from '../platform/ai-client';
import { escapeHtml, formatDateTime } from '../ui/format';

export interface SettingsViewInput {
  settings: Settings;
  stats: Stats;
  aiStatus: AiStatus | null;
  aiError: string | null;
  petEnabled: boolean;
  isDesktop: boolean;
  storageLocation: string | null;
}

function aiStatusText(status: AiStatus | null): string {
  if (!status) return '正在检查本地 AI 配置…';
  return status.configured
    ? `真实 AI · ${status.model} · 只发送当前条目的标题、正文和类型`
    : `模拟 AI · ${status.model} · 未配置真实 AI 密钥，结果只在本机生成`;
}

function aiStatusClass(status: AiStatus | null): string {
  if (!status) return 'is-checking';
  return status.configured ? 'is-real' : 'is-mock';
}

export function settingsView(input: SettingsViewInput): string {
  const { settings, stats } = input;
  const aiError = input.aiError ?? settings.aiLastError;
  const storage = input.isDesktop
    ? `<div class="storage-row">
        <span>数据目录</span>
        <code>${escapeHtml(input.storageLocation ?? '默认目录')}</code>
        <button class="btn btn-quiet" data-action="choose-directory" type="button">更改</button>
      </div>`
    : '';

  return `<section class="view view--settings">
    <header class="page-head">
      <div>
        <p class="eyebrow">设置</p>
        <h1>把知树调成你的样子</h1>
        <p class="sub">数据默认只留在这台设备；AI 只在你点击时出手。</p>
      </div>
    </header>
    <form class="settings-grid" data-form="settings" id="settings-form">
      <section class="settings-card">
        <h2>回顾</h2>
        <label class="field field--inline">
          <span>每日回顾数量</span>
          <select name="dailyCount">
            ${[1, 2, 3]
              .map(
                (count) =>
                  `<option value="${count}"${settings.dailyCount === count ? ' selected' : ''}>${count} 条</option>`,
              )
              .join('')}
          </select>
        </label>
        <label class="field field--inline">
          <span>提醒时间</span>
          <input name="notificationTime" type="time" value="${escapeHtml(settings.notificationTime)}">
        </label>
        <label class="switch-row">
          <input type="checkbox" name="notificationsEnabled" ${settings.notificationsEnabled ? 'checked' : ''}>
          <span>本地通知</span>
        </label>
        <p class="hint">网页版只在页面打开时提醒；桌面版关闭窗口后仍留在托盘。</p>
      </section>

      <section class="settings-card">
        <h2>AI 整理</h2>
        <p class="settings-status ${aiStatusClass(input.aiStatus)}">${escapeHtml(aiStatusText(input.aiStatus))}</p>
        ${aiError ? `<p class="settings-error">${escapeHtml(aiError)}</p>` : ''}
        <label class="switch-row">
          <input type="checkbox" name="aiEnabled" ${settings.aiEnabled ? 'checked' : ''}>
          <span>启用 AI 整理</span>
        </label>
        <p class="hint">AI 不会自动改状态。它给的摘要、标签和“建议存档/回顾/丢弃”都只是参考，最后按哪个按钮由你决定。</p>
        <p class="hint">授权：${settings.aiConsentAt ? `已在 ${formatDateTime(settings.aiConsentAt)} 同意` : '首次使用真实 AI 时会请求确认'}。</p>
        <div class="inline-actions">
          <button class="btn btn-quiet" data-action="check-ai" type="button">重新检查配置</button>
          ${settings.aiConsentAt ? '<button class="btn btn-quiet" data-action="revoke-ai-consent" type="button">撤回 AI 授权</button>' : ''}
        </div>
        <p class="hint">“重新检查配置”只确认本地代理是否读到 Key；真正的上游连通性由第一次 AI 整理验证。</p>
      </section>

      <section class="settings-card">
        <h2>灵狐同伴</h2>
        <label class="switch-row">
          <input type="checkbox" data-pet-enabled ${input.petEnabled ? 'checked' : ''}>
          <span>在页面上显示灵狐</span>
        </label>
        <p class="hint">灵狐只负责带路和提醒，不会替你写、分类、归档或删除内容。</p>
      </section>

      <section class="settings-card">
        <h2>数据</h2>
        <div class="stat-row">
          <div><strong>${stats.inbox}</strong><span>收件箱</span></div>
          <div><strong>${stats.archived}</strong><span>已存档</span></div>
          <div><strong>${stats.discarded}</strong><span>已丢弃</span></div>
          <div><strong>${stats.total}</strong><span>全部</span></div>
        </div>
        <p class="hint">导出包含全部字段，再导入不会丢状态、AI 摘要或离线快照。定期导出备份。</p>
        <div class="inline-actions">
          <button class="btn btn-ghost" data-action="export-json" type="button">导出 JSON</button>
          <button class="btn btn-ghost" data-action="export-markdown" type="button">导出 Markdown</button>
          <label class="btn btn-ghost file-button">
            导入 JSON
            <input type="file" accept=".json,application/json" data-import hidden>
          </label>
        </div>
        ${storage}
      </section>

      <section class="settings-card">
        <h2>关于</h2>
        <p>知树 · 本地收件箱 v0.1</p>
        <p class="hint">先收下来，再决定要不要留下。没有账号，没有云端，没有静默上传。</p>
      </section>

      <button class="btn btn-primary settings-save" type="submit">保存设置</button>
    </form>
  </section>`;
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `corepack pnpm --dir apps/local exec vitest run src/views/views.test.ts`

Expected: 视图用例 24 个全部通过（原 12 + 新增 8 + 质量审查补充 4：toggle 双向、discarded 详情、坏 URL、textarea 闭合逃逸）。

- [ ] **Step 6: 检查点**

Run: `corepack pnpm --dir apps/local exec tsc --noEmit`

Expected: 新增的 `views/archive.ts` 与 `views/settings.ts` 无类型错误；剩余错误只来自尚未重写的主壳。

---

### Task 17: 重写主壳、四个 Tab、收件箱动作与 AI 流程

**Files:**
- Rewrite: `apps/local/src/main.ts`
- Modify: `apps/local/src/companion/pet.ts:37-42,117,141-148,292,391,496-530`

- [ ] **Step 1: 用新主壳替换 `apps/local/src/main.ts`**

完整替换为：

```ts
import './style.css';
import { mountCompanion, type Companion } from './companion/pet';
import { localDateKey } from './core/date';
import { filterInbox, type InboxFilter } from './core/items';
import { KnowTreeService } from './core/service';
import type { Settings, Stats } from './core/types';
import { enrichEntry, fetchAiStatus, type AiStatus } from './platform/ai-client';
import { fetchLinkContent } from './platform/content-client';
import {
  isDesktopShell,
  nextReminderAt,
  notificationsSupported,
  requestNotificationPermission,
  showReminder,
} from './platform/notifications';
import { pickDirectory } from './platform/storage-location';
import { openDesktopStorage, type DesktopStorage } from './storage/desktop';
import { IndexedDbRepository } from './storage/idb';
import { emptyState, toast } from './ui/format';
import {
  archiveDetailHtml,
  archiveListHtml,
  archiveView,
  editEntryFormHtml,
} from './views/archive';
import { captureFormHtml } from './views/capture';
import { inboxView } from './views/inbox';
import { cardSlot, reviewView } from './views/review';
import { settingsView } from './views/settings';

type Route = 'inbox' | 'review' | 'archive' | 'settings';
type SheetMode = 'detail' | 'edit' | 'capture';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('页面缺少 #app 容器');
const root: HTMLElement = app;

let service: KnowTreeService | null = null;
let desktopStorage: DesktopStorage | null = null;
let companion: Companion | null = null;
let route: Route = 'inbox';
let inboxFilter: InboxFilter = 'all';
let searchQuery = '';
let activeCard = 0;
let reviewTotal = 0;
let dueToday = 0;
let reminderTimer: number | undefined;
let archiveSearchTimer: number | undefined;
let archiveSearchToken = 0;
let sheetMode: SheetMode | null = null;
let detailId: string | null = null;
let sheetRequest = 0;
let aiStatus: AiStatus | null = null;
let aiError: string | null = null;
const fetching = new Set<string>();
const aiRunning = new Set<string>();

function svc(): KnowTreeService {
  if (!service) throw new Error('本地数据还没有准备好');
  return service;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function escapeRoute(value: string): Route | null {
  return value === 'inbox' || value === 'review' || value === 'archive' || value === 'settings'
    ? value
    : null;
}

function download(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sheetDialog(): HTMLDialogElement | null {
  return root.querySelector<HTMLDialogElement>('#sheet');
}

function sheetPanel(): HTMLElement | null {
  return root.querySelector<HTMLElement>('#sheetPanel');
}

function shell(): void {
  root.innerHTML = `
    <div class="app">
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark">知</span>
          <span class="brand-name">知树</span>
        </div>
        <span class="local-badge">仅存本机</span>
      </header>
      <main id="view" class="view"></main>
      <button class="capture-fab" id="captureFab" data-action="open-capture" type="button" aria-label="收一条">
        <span class="capture-fab__plus" aria-hidden="true">＋</span>
        <span>收一条</span>
      </button>
      <nav class="tabbar" aria-label="主导航">
        <button class="tab" data-route="inbox" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4z"/><path d="M4 13h5l2 3h2l2-3h5"/></svg>
          <span>收件箱</span>
          <span class="tab__badge" id="inboxBadge" hidden></span>
        </button>
        <button class="tab" data-route="review" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="12" height="14" rx="2"/><path d="M8 9h4M8 13h4M18 8l2 2-2 2"/></svg>
          <span>回顾</span>
        </button>
        <button class="tab" data-route="archive" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v13H4z"/><path d="M4 7l2-3h12l2 3M9 12h6"/></svg>
          <span>档案</span>
        </button>
        <button class="tab" data-route="settings" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h10M18 8h2M4 16h2M10 16h10"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/></svg>
          <span>设置</span>
        </button>
      </nav>
      <div id="toast" class="toast" role="status" aria-live="polite"></div>
      <dialog class="sheet" id="sheet" aria-label="详情与操作">
        <div class="sheet__panel" id="sheetPanel"></div>
      </dialog>
    </div>
  `;
}

function syncNav(inboxCount: number): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-route]')) {
    const active = button.dataset.route === route;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }

  const badge = root.querySelector<HTMLElement>('#inboxBadge');
  if (badge) {
    badge.textContent = inboxCount > 99 ? '99+' : String(inboxCount);
    badge.hidden = inboxCount <= 0;
  }
}

function syncFab(): void {
  const fab = root.querySelector<HTMLButtonElement>('#captureFab');
  if (fab) fab.hidden = route === 'review' || route === 'settings';
}

function refreshCompanion(routeOverride?: string): void {
  companion?.refresh({ dueCount: dueToday, route: routeOverride ?? route });
}

function normalizeActive(): void {
  if (reviewTotal <= 0) {
    activeCard = 0;
    return;
  }
  activeCard = ((activeCard % reviewTotal) + reviewTotal) % reviewTotal;
}

function syncOrbit(): void {
  const deck = root.querySelector<HTMLElement>('#orbitDeck');
  if (!deck) return;

  for (const card of deck.querySelectorAll<HTMLElement>('.oracle-card')) {
    const index = Number(card.dataset.cardIndex ?? '-1');
    if (!Number.isInteger(index) || index < 0) continue;
    card.classList.remove('slot-0', 'slot--1', 'slot-1', 'slot-far');
    card.classList.add(cardSlot(index, activeCard, reviewTotal));
    const active = index === activeCard;
    card.classList.toggle('is-active', active);
    const actions = card.querySelector<HTMLElement>('.oracle-actions');
    if (actions) actions.hidden = !(active && card.classList.contains('pending'));
  }

  const counter = root.querySelector<HTMLElement>('#orbitCounter');
  if (counter) counter.textContent = reviewTotal ? `${activeCard + 1} / ${reviewTotal}` : '0 / 0';

  root.querySelectorAll<HTMLElement>('.orbit-dot').forEach((dot, index) => {
    const active = index === activeCard;
    dot.classList.toggle('is-active', active);
    dot.setAttribute('aria-pressed', String(active));
  });
}

async function render(): Promise<void> {
  const view = root.querySelector<HTMLElement>('#view');
  if (!view) return;

  const statsBefore = await svc().stats();

  if (route === 'inbox') {
    const inbox = await svc().listInbox();
    view.innerHTML = inboxView({
      entries: filterInbox(inbox, inboxFilter),
      filter: inboxFilter,
      counts: {
        total: inbox.length,
        aiPending: inbox.filter((entry) => entry.aiStatus === 'none').length,
        duplicate: inbox.filter((entry) => entry.duplicateOf !== null).length,
        aiError: inbox.filter((entry) => entry.aiStatus === 'error').length,
      },
    });
  } else if (route === 'review') {
    const today = await svc().today();
    reviewTotal = today.total;
    normalizeActive();
    view.innerHTML = reviewView({
      date: today.date,
      reviews: today.reviews,
      total: today.total,
      done: today.done,
      activeCard,
      archivedCount: statsBefore.archived,
    });
  } else if (route === 'archive') {
    view.innerHTML = archiveView({
      query: searchQuery,
      entries: await svc().searchArchive(searchQuery),
    });
  } else {
    const [settings, stats] = await Promise.all([svc().getSettings(), svc().stats()]);
    view.innerHTML = settingsView({
      settings,
      stats,
      aiStatus,
      aiError,
      petEnabled: companion?.isEnabled() ?? true,
      isDesktop: Boolean(desktopStorage),
      storageLocation: desktopStorage?.location.currentDir ?? null,
    });
  }

  syncNav(statsBefore.inbox);
  syncFab();
  if (route === 'review') syncOrbit();
  else reviewTotal = 0;

  // 首次 today() 会生成当日牌阵，statsBefore 取得过早，必须重取 dueToday。
  dueToday = route === 'review' ? (await svc().stats()).dueToday : statsBefore.dueToday;
  refreshCompanion();
}

function showFatal(error: unknown): void {
  const view = root.querySelector<HTMLElement>('#view');
  if (!view) return;
  view.innerHTML = emptyState(
    '本地数据暂时打不开',
    errorMessage(error, '未知错误'),
  );
}

function go(next: Route): Promise<void> {
  route = next;
  closeSheet();
  return render().catch(showFatal);
}

function openSheet(html: string, mode: SheetMode): void {
  const dialog = sheetDialog();
  const panel = sheetPanel();
  if (!dialog || !panel) return;
  panel.innerHTML = html;
  sheetMode = mode;
  dialog.setAttribute(
    'aria-label',
    mode === 'capture' ? '收一条' : mode === 'edit' ? '编辑条目' : '详情与操作',
  );
  if (!dialog.open) dialog.showModal();
}

function closeSheet(): void {
  const dialog = sheetDialog();
  const wasCapture = sheetMode === 'capture';
  if (dialog?.open) dialog.close();
  const panel = sheetPanel();
  if (panel) panel.innerHTML = '';
  sheetMode = null;
  detailId = null;
  sheetRequest += 1;
  if (wasCapture) refreshCompanion();
}

function focusCapture(): void {
  window.setTimeout(() => {
    root.querySelector<HTMLTextAreaElement>('#sheetPanel textarea[name="content"]')?.focus();
  }, 30);
}

function openCapture(): void {
  if (sheetMode === 'capture' && sheetDialog()?.open) {
    focusCapture();
    return;
  }
  sheetRequest += 1;
  openSheet(captureFormHtml(), 'capture');
  focusCapture();
  refreshCompanion('capture');
}

async function openDetail(id: string): Promise<void> {
  const request = ++sheetRequest;
  const entry = await svc().getEntry(id);
  if (request !== sheetRequest) return;
  if (!entry) {
    toast('这条内容已经不在了');
    return;
  }
  detailId = id;
  openSheet(archiveDetailHtml(entry), 'detail');
}

async function openEdit(id: string): Promise<void> {
  const request = ++sheetRequest;
  const entry = await svc().getEntry(id);
  if (request !== sheetRequest) return;
  if (!entry) {
    toast('这条内容已经不在了');
    return;
  }
  if (entry.status === 'discarded') {
    toast('已丢弃的条目先恢复再编辑');
    return;
  }
  openSheet(editEntryFormHtml(entry), 'edit');
}

function parseTags(value: string): string[] {
  return value
    .split(/[,，、\n]/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 5);
}

async function loadAiStatus(): Promise<void> {
  try {
    aiStatus = await fetchAiStatus();
    aiError = null;
  } catch (error) {
    aiStatus = null;
    aiError = errorMessage(error, '无法读取 AI 状态');
  }
}

async function refreshAiStatus(): Promise<void> {
  await loadAiStatus();
  if (route === 'settings') await render().catch(showFatal);
}

async function ensureAiConsent(): Promise<boolean> {
  const settings = await svc().getSettings();
  if (settings.aiConsentAt) return true;
  if (!aiStatus) await loadAiStatus();
  if (!aiStatus) {
    toast('无法确认 AI 配置，已取消发送');
    return false;
  }
  if (!aiStatus.configured) return true;

  const accepted = window.confirm(
    '首次使用真实 AI 整理，需要把当前条目的标题、正文和类型发给你本机的代理；代理只把正文前 6000 字符转给你配置的 AI 接口（默认 DeepSeek，模型 deepseek-flash）。\n\n不会上传整个档案库，也不会自动存档或丢弃。\n\n同意状态会保存在本机，可在设置页撤销。\n\n同意并继续吗？',
  );
  if (!accepted) {
    toast('已取消，AI 没有发送任何内容');
    return false;
  }
  await svc().updateSettings({ aiConsentAt: new Date().toISOString() });
  return true;
}

async function runFetch(id: string): Promise<void> {
  if (fetching.has(id)) return;
  fetching.add(id);
  try {
    const entry = await svc().getEntry(id);
    if (!entry?.sourceUrl) {
      toast('这条没有可抓取的链接');
      return;
    }
    try {
      await svc().markFetchPending(id);
      await render().catch(showFatal);
      const content = await fetchLinkContent(entry.sourceUrl);
      await svc().applyFetchResult(id, content);
      toast('正文已离线保存');
    } catch (error) {
      const message = errorMessage(error, '抓取失败，链接已保留');
      try {
        await svc().markFetchError(id, message);
      } catch {
        // 条目可能在抓取期间被删除。
      }
      toast(message);
    } finally {
      await render().catch(showFatal);
      if (sheetMode === 'detail' && detailId === id) await openDetail(id);
    }
  } finally {
    fetching.delete(id);
  }
}

async function runAi(id: string): Promise<void> {
  if (aiRunning.has(id)) return;
  aiRunning.add(id);
  try {
    const settings = await svc().getSettings();
    if (!settings.aiEnabled) {
      toast('先在设置里启用 AI 整理');
      return;
    }
    if (!(await ensureAiConsent())) return;
    const entry = await svc().getEntry(id);
    if (!entry) {
      toast('这条内容已经不在了');
      return;
    }

    try {
      await svc().markAiPending(id);
      await render().catch(showFatal);
      const result = await enrichEntry({
        title: entry.title,
        text: entry.content || entry.sourceUrl || '',
        sourceType: entry.sourceType,
      });
      await svc().applyAiResult(id, result.enrichment, result.model, result.mode);
      aiError = null;
      const truncatedNote = result.truncated
        ? '（正文超过 6000 字，只发送了前 6000 字）'
        : '';
      toast(
        result.mode === 'mock'
          ? `已用模拟 AI 整理（本机生成）${truncatedNote}`
          : `AI 已整理 · ${result.model}${truncatedNote}`,
      );
    } catch (error) {
      const message = errorMessage(error, 'AI 整理失败');
      try {
        await svc().markAiError(id, message);
      } catch {
        // 条目可能在整理期间被删除。
      }
      aiError = message;
      toast(`AI 整理失败：${message}`);
    } finally {
      await render().catch(showFatal);
      if (sheetMode === 'detail' && detailId === id) await openDetail(id);
    }
  } finally {
    aiRunning.delete(id);
  }
}

async function refreshArchiveResults(): Promise<void> {
  if (route !== 'archive') return;
  const token = ++archiveSearchToken;
  const entries = await svc().searchArchive(searchQuery);
  if (token !== archiveSearchToken || route !== 'archive') return;
  const results = root.querySelector<HTMLElement>('#archiveResults');
  if (results) results.innerHTML = archiveListHtml(searchQuery, entries);
  const count = root.querySelector<HTMLElement>('#archiveCount');
  if (count) {
    count.textContent = searchQuery
      ? `找到 ${entries.length} 条`
      : `共 ${entries.length} 条已存档`;
  }
}

async function changeDataDir(dir: string | null): Promise<void> {
  if (!desktopStorage) return;
  const target = dir ?? desktopStorage.location.defaultDir;
  const confirmed = window.confirm(
    `把数据移动到：\n${target}\n\n完成后会自动重新加载。确定继续吗？`,
  );
  if (!confirmed) return;

  try {
    await desktopStorage.changeDirectory(dir);
    window.location.reload();
  } catch (error) {
    window.alert(
      `无法更改数据目录：${errorMessage(error, '未知错误')}\n\n将继续使用原来的位置。`,
    );
    window.location.reload();
  }
}

async function handleAction(
  action: string,
  id: string | undefined,
  element?: HTMLElement,
): Promise<void> {
  switch (action) {
    case 'open-capture':
      openCapture();
      return;
    case 'close-capture':
    case 'close-detail':
    case 'close-edit':
    case 'close-sheet':
      closeSheet();
      return;
    case 'go-inbox':
      await go('inbox');
      return;
    case 'inbox-filter': {
      const filter = element?.dataset.filter;
      if (filter === 'all' || filter === 'pending' || filter === 'duplicate' || filter === 'ai-error') {
        inboxFilter = filter;
        await render().catch(showFatal);
      }
      return;
    }
    case 'open-detail':
      if (id) await openDetail(id);
      return;
    case 'edit-entry':
      if (id) await openEdit(id);
      return;
    case 'fetch-link':
      if (id) await runFetch(id);
      return;
    case 'run-ai':
      if (id) await runAi(id);
      return;
    case 'archive': {
      if (!id) return;
      await svc().archiveEntry(id);
      closeSheet();
      toast('已存档，已进入回顾池');
      await render().catch(showFatal);
      companion?.celebrate();
      return;
    }
    case 'discard': {
      if (!id) return;
      const entry = await svc().getEntry(id);
      if (!entry) return;
      await svc().discardEntry(id);
      closeSheet();
      await render().catch(showFatal);
      toast(entry.status === 'archived' ? '已移出档案' : '已丢弃', {
        label: '撤销',
        action: 'undo-discard',
        id,
      });
      return;
    }
    case 'undo-discard': {
      if (!id) return;
      await svc().restoreEntry(id);
      toast('已撤销');
      await render().catch(showFatal);
      return;
    }
    case 'restore': {
      if (!id) return;
      await svc().restoreEntry(id);
      closeSheet();
      toast('已恢复');
      await render().catch(showFatal);
      return;
    }
    case 'toggle-review': {
      if (!id) return;
      const excluded = element?.dataset.excluded === 'true';
      await svc().setReviewExcluded(id, excluded);
      toast(excluded ? '已排除回顾' : '已加入回顾');
      await render().catch(showFatal);
      if (sheetMode === 'detail') await openDetail(id);
      return;
    }
    case 'delete-entry': {
      if (!id) return;
      const entry = await svc().getEntry(id);
      if (!entry) return;
      const confirmed = window.confirm(
        `永久删除「${entry.title}」？\n\n这会同时删除它的回顾记录，无法恢复。`,
      );
      if (!confirmed) return;
      await svc().deleteEntry(id);
      closeSheet();
      toast('已永久删除');
      await render().catch(showFatal);
      return;
    }
    case 'done':
    case 'skip': {
      if (!id) return;
      closeSheet();
      await svc().markReview(id, action === 'done' ? 'done' : 'skipped');
      const progress = await svc().today();
      const nextPending = progress.reviews.findIndex((view) => view.review.status === 'pending');
      if (nextPending >= 0) activeCard = nextPending;
      await render().catch(showFatal);
      if (action === 'done') companion?.celebrate();
      return;
    }
    case 'select-card': {
      const index = Number(element?.dataset.index ?? '-1');
      if (!Number.isInteger(index) || index < 0) return;
      if (index === activeCard) {
        const entryId = element?.closest<HTMLElement>('.oracle-card')?.dataset.entryId;
        if (entryId) await openDetail(entryId);
        return;
      }
      activeCard = index;
      normalizeActive();
      syncOrbit();
      return;
    }
    case 'orbit-prev':
      activeCard -= 1;
      normalizeActive();
      syncOrbit();
      return;
    case 'orbit-next':
      activeCard += 1;
      normalizeActive();
      syncOrbit();
      return;
    case 'orbit-dot': {
      const index = Number(element?.dataset.index ?? '-1');
      if (!Number.isInteger(index) || index < 0) return;
      activeCard = index;
      normalizeActive();
      syncOrbit();
      return;
    }
    case 'export-json': {
      const json = await svc().exportJson();
      download(`knowtree-${localDateKey()}.json`, json, 'application/json');
      toast('已导出 JSON 备份');
      return;
    }
    case 'export-markdown': {
      const markdown = await svc().exportMarkdown();
      download(`knowtree-${localDateKey()}.md`, markdown, 'text/markdown');
      toast('已导出 Markdown');
      return;
    }
    case 'check-ai':
      await refreshAiStatus();
      toast(
        aiStatus?.configured
          ? `本地代理已配置 ${aiStatus.model}；发送时才会连接上游`
          : aiError ?? '当前使用模拟 AI',
      );
      return;
    case 'revoke-ai-consent': {
      const confirmed = window.confirm('撤回 AI 授权？下次使用真实 AI 前会再次询问。');
      if (!confirmed) return;
      await svc().updateSettings({ aiConsentAt: null });
      aiError = null;
      toast('已撤回 AI 授权');
      await render().catch(showFatal);
      return;
    }
    case 'choose-directory': {
      const dir = await pickDirectory();
      if (dir) await changeDataDir(dir);
      return;
    }
    default:
      return;
  }
}

root.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  const routeButton = target.closest<HTMLElement>('[data-route]');
  const next = routeButton?.dataset.route ? escapeRoute(routeButton.dataset.route) : null;
  if (next) {
    void go(next);
    return;
  }

  const actionButton = target.closest<HTMLElement>('[data-action]');
  if (actionButton?.dataset.action) {
    void handleAction(
      actionButton.dataset.action,
      actionButton.dataset.id,
      actionButton,
    ).catch((error) => {
      toast(errorMessage(error, '操作失败'));
    });
  }
});

root.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();

  if (form.dataset.form === 'capture') {
    const data = new FormData(form);
    const content = String(data.get('content') ?? '').trim();
    const sourceUrl = String(data.get('sourceUrl') ?? '').trim();
    const title = String(data.get('title') ?? '').trim();
    if (!content && !sourceUrl) {
      toast('先写点什么，或贴一个链接');
      return;
    }

    void (async () => {
      try {
        const entry = await svc().capture({
          title,
          content: content || sourceUrl,
          sourceUrl: sourceUrl || null,
        });
        form.reset();
        closeSheet();
        toast('已收进收件箱');
        await go('inbox');
        if (entry.sourceType === 'link' && entry.sourceUrl) void runFetch(entry.id);
      } catch (error) {
        toast(errorMessage(error, '收下失败'));
      }
    })();
    return;
  }

  if (form.dataset.form === 'edit-entry') {
    const data = new FormData(form);
    const id = String(data.get('id') ?? '');
    const mode = String(data.get('mode') ?? 'inbox');
    const title = String(data.get('title') ?? '').trim();
    if (!id) return;

    void (async () => {
      try {
        if (mode === 'archive') {
          await svc().updateArchiveDetails(id, {
            title,
            summary: String(data.get('summary') ?? ''),
            tags: parseTags(String(data.get('tags') ?? '')),
          });
        } else {
          await svc().updateInboxEntry(id, {
            title,
            content: String(data.get('content') ?? ''),
          });
        }
        closeSheet();
        toast('已保存');
        await render().catch(showFatal);
        await openDetail(id);
      } catch (error) {
        toast(errorMessage(error, '保存失败'));
      }
    })();
    return;
  }

  if (form.dataset.form === 'archive-search') {
    const data = new FormData(form);
    searchQuery = String(data.get('query') ?? '').trim();
    void refreshArchiveResults().catch(showFatal);
    return;
  }

  if (form.dataset.form === 'settings') {
    const data = new FormData(form);
    const wantsNotifications = data.get('notificationsEnabled') === 'on';

    void (async () => {
      let notificationsEnabled = wantsNotifications;
      if (wantsNotifications && notificationsSupported()) {
        notificationsEnabled = await requestNotificationPermission();
        if (!notificationsEnabled) toast('浏览器没有授予通知权限');
      } else if (wantsNotifications) {
        notificationsEnabled = false;
        toast('当前环境不支持本地通知');
      }

      const saved = await svc().updateSettings({
        dailyCount: Number(data.get('dailyCount') ?? 3),
        notificationTime: String(data.get('notificationTime') ?? '20:00'),
        notificationsEnabled,
        aiEnabled: data.get('aiEnabled') === 'on',
      });
      toast(saved.notificationsEnabled ? '已保存，提醒已开启' : '设置已保存');
      await render().catch(showFatal);
      void scheduleReminder().catch(() => {});
    })().catch((error) => toast(errorMessage(error, '保存失败')));
  }
});

root.addEventListener('input', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.matches('.archive-search__input')) return;
  searchQuery = input.value;
  window.clearTimeout(archiveSearchTimer);
  archiveSearchTimer = window.setTimeout(() => {
    void refreshArchiveResults().catch(showFatal);
  }, 180);
});

root.addEventListener('change', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;

  if (input.matches('[data-pet-enabled]')) {
    companion?.setEnabled(input.checked);
    toast(input.checked ? '灵狐回来了' : '已收起灵狐');
    return;
  }

  if (!input.matches('[data-import]')) return;
  const file = input.files?.[0];
  if (!file) return;
  if (file.size > 50 * 1024 * 1024) {
    toast('文件超过 50MB，已取消导入');
    input.value = '';
    return;
  }
  void file
    .text()
    .then((text) => svc().importLegacyJson(text))
    .then(async (result) => {
      toast(`导入 ${result.imported} 条，跳过 ${result.skipped} 条`);
      await render().catch(showFatal);
    })
    .catch((error) => toast(errorMessage(error, '导入失败')))
    .finally(() => {
      input.value = '';
    });
});

document.addEventListener('keydown', (event) => {
  if (route !== 'review') return;
  if (sheetDialog()?.open) return;
  const target = event.target;
  if (target instanceof Element && target.closest('.pet-mount')) return;
  if (
    target instanceof HTMLElement
    && (target.matches('input, textarea, select') || target.isContentEditable)
  ) {
    return;
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    activeCard -= 1;
    normalizeActive();
    syncOrbit();
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    activeCard += 1;
    normalizeActive();
    syncOrbit();
  }
});

async function scheduleReminder(): Promise<void> {
  window.clearTimeout(reminderTimer);
  const settings: Settings = await svc().getSettings();
  if (!settings.notificationsEnabled || !notificationsSupported()) return;
  if (!isDesktopShell() && Notification.permission !== 'granted') return;

  const now = new Date();
  const next = nextReminderAt(now, settings.notificationTime);
  reminderTimer = window.setTimeout(() => {
    void (async () => {
      try {
        // 提醒前触发生成当日牌阵，否则新的一天可能还没有可回顾的条目。
        await svc().today();
        const stats: Stats = await svc().stats();
        const todayKey = localDateKey();
        if (
          stats.dueToday > 0
          && window.localStorage.getItem('knowtree:last-notified') !== todayKey
        ) {
          await showReminder(stats.dueToday);
          window.localStorage.setItem('knowtree:last-notified', todayKey);
        }
      } finally {
        // 任何异常都不能让提醒链静默停摆。
        void scheduleReminder().catch(() => {});
      }
    })().catch(() => {});
  }, Math.max(0, next.getTime() - now.getTime()));
}

async function bootstrap(): Promise<void> {
  if (isDesktopShell()) {
    desktopStorage = await openDesktopStorage();
    service = new KnowTreeService(desktopStorage.repository);
  } else {
    service = new KnowTreeService(new IndexedDbRepository());
  }
  await svc().recoverInterruptedJobs();

  const dialog = sheetDialog();
  dialog?.addEventListener('click', (event) => {
    if (event.target === dialog) closeSheet();
  });
  dialog?.addEventListener('close', () => {
    // close() 会异步派发 close 事件；若保存后立刻重开详情，事件到达时 dialog 已再次打开，
    // 此时不能清空刚渲染的详情面板。
    if (dialog.open) return;
    const wasCapture = sheetMode === 'capture';
    sheetRequest += 1;
    sheetMode = null;
    detailId = null;
    const panel = sheetPanel();
    if (panel) panel.innerHTML = '';
    if (wasCapture) refreshCompanion();
  });

  companion = mountCompanion({
    onNavigate(target) {
      if (target === 'capture') {
        openCapture();
        return;
      }
      void go('review');
    },
    onNotice: toast,
    onEnabledChange(enabled) {
      const toggle = root.querySelector<HTMLInputElement>('[data-pet-enabled]');
      if (toggle) toggle.checked = enabled;
    },
  });

  await render();
  void refreshAiStatus();
  void scheduleReminder().catch(() => {});
}

shell();
const loading = root.querySelector<HTMLElement>('#view');
if (loading) {
  loading.innerHTML = emptyState('正在打开本地收件箱', '只读取这台设备上的文件。');
}
void bootstrap().catch(showFatal);
```

- [ ] **Step 2: 收起灵狐菜单里的文档导入并改入口名**

修改 `apps/local/src/companion/pet.ts`：

把接口改成：

```ts
export interface CompanionOptions {
  onNavigate: (route: 'review' | 'capture') => void;
  onNotice?: (message: string) => void;
  onEnabledChange?: (enabled: boolean) => void;
}
```

把初始路由改成：

```ts
let route = 'review';
```

把整个菜单内容改成（保留分隔线和两个位置操作）：

```html
      <button role="menuitem" data-pet-route="capture" type="button">收一条</button>
      <button role="menuitem" data-pet-route="review" type="button">去看回顾</button>
      <div class="pet-menu__separator" role="separator"></div>
      <button role="menuitem" data-pet-reset type="button">回到默认位置</button>
      <button role="menuitem" data-pet-hide type="button">收起灵狐</button>
```

把 `scheduleHint` 的条件改成：

```ts
    if (!enabled || typing || focusMode || route === 'review' || dueCount <= 0) return;
```

把 `refresh` 里的隐藏气泡改成：

```ts
    if (route === 'review') hideBubble(true);
```

把整个 `onMenuClick` 函数改成：

```ts
  function onMenuClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const item = target.closest<HTMLButtonElement>('button');
    if (!item) return;

    const petRoute = item.dataset.petRoute;
    if (petRoute === 'capture' || petRoute === 'review') {
      closeMenu(false);
      options.onNavigate(petRoute);
    } else if (item.hasAttribute('data-pet-reset')) {
      resetPosition();
      options.onNotice?.('灵狐已回到默认位置');
    } else if (item.hasAttribute('data-pet-hide')) {
      setEnabled(false);
      options.onNotice?.('已收起灵狐，可在设置里重新打开');
    }
  }
```

把气泡按钮改成：

```ts
  bubbleGo.addEventListener('click', () => {
    hideBubble(true);
    options.onNavigate('review');
  });
```

- [ ] **Step 2.5: 质量审查修复（已并入上方代码）**

实现后经规格审查与两轮质量审查，主壳补充了以下修复；上方代码已是修复后的最终版：

- `runFetch` / `runAi` 的并发守卫改为首个 `await` 前占位，外层 `try/finally` 覆盖所有早退路径。
- `scheduleReminder` 回调 `try/finally` 保证异常后仍重新调度；三处调用点统一 `.catch(() => {})`。
- dialog `close` 监听（Esc/浏览器关闭）补 `wasCapture → refreshCompanion()`，灵狐不再卡在 focus 模式。
- 新增 `sheetRequest` 令牌：`closeSheet`、dialog close、`openCapture` 自增，`openDetail`/`openEdit` 在 `await` 后校验，避免延迟打开覆盖新界面。
- 回顾页键盘左右键排除 `.pet-mount` 焦点，避免翻牌与移动灵狐冲突。
- 导入 JSON 增加 50MB 上限；sheet 的 `aria-label` 按 capture/edit/detail 区分。
- 未做（记录为后续风险）：`main.ts` 908 行拆分、`data-action` 常量集中、壳层 jsdom 测试；保存完成重开详情视为设计意图。

- [ ] **Step 3: 类型检查**

Run: `corepack pnpm --dir apps/local exec tsc --noEmit`

Expected: `main.ts` 与 `companion/pet.ts` 无类型错误。若报 `today` 路由相关错误，说明还有旧字符串残留，按 Step 2 再搜一遍。

- [ ] **Step 4: 回归测试**

Run: `corepack pnpm --dir apps/local test`

Expected: 24 个测试文件 / 267 个用例全部通过（Task 16 后视图测试为 24 个，tsc 基线归零）。

- [ ] **Step 5: 启动本地页面做一次手动冒烟**

Run: `corepack pnpm --dir apps/local dev`

在浏览器打开 `http://localhost:5173`，确认：

- 默认进入收件箱，底部四个 Tab 都在。
- 点「＋ 收一条」能打开底部表单，提交纯文字后回到收件箱并出现该条。
- 提交一个 `https://example.com` 链接后能看到「抓取中…」再变成「正文已离线」或「抓取失败，链接已保留」。
- 点「存档」后条目从收件箱消失，档案页出现它，回顾页出现一张牌。
- 点「AI 整理」在未配置 Key 时得到「模拟 AI」结果，不弹真实 AI 授权。

停止 dev server 后再进入下一步。

---

### Task 18: 收件箱、档案、详情与移动端单卡样式

**Files:**
- Modify: `apps/local/src/style.css`（原有 `.app` 规则补 dvh 降级 + 文件末尾追加）

- [ ] **Step 0: 补 `.app` 的 vh 降级**

在原有 `.app` 规则（约第 65 行）里，把单一 `min-height: 100dvh;` 改为两行，旧浏览器取 `vh`、现代浏览器取 `dvh`：

```css
.app {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  min-height: 100dvh;
  max-width: 720px;
  margin: 0 auto;
}
```

- [ ] **Step 1: 追加 v0.1 界面样式**

把下面整段追加到 `apps/local/src/style.css` 末尾：

```css
/* ============================================================
   收件箱 v0.1：捕获、分流、档案、详情、移动端单卡
   ============================================================ */

.capture-fab {
  position: fixed;
  right: clamp(18px, 4vw, 64px);
  bottom: calc(92px + var(--sab));
  z-index: 45;
  display: inline-flex;
  height: 50px;
  align-items: center;
  gap: 8px;
  padding: 0 20px;
  border: 1px solid rgba(255, 255, 255, 0.42);
  border-radius: 999px;
  background: linear-gradient(180deg, #f6e2ad, #d3ad66 52%, #b88e47);
  box-shadow:
    0 16px 40px rgba(0, 0, 0, 0.46),
    0 0 0 4px rgba(201, 164, 95, 0.06),
    inset 0 1px 0 rgba(255, 255, 255, 0.55);
  color: #1a1305;
  font-family: var(--font-ui);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition:
    transform var(--motion-fast) ease,
    filter var(--motion-fast) ease;
}

.capture-fab:hover {
  filter: brightness(1.06);
  transform: translateY(-1px);
}

.capture-fab:active {
  transform: translateY(1px);
}

.capture-fab__plus {
  font-size: 20px;
  font-weight: 400;
  line-height: 1;
}

.tab__badge {
  position: absolute;
  top: 1px;
  right: 12px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 999px;
  background: linear-gradient(180deg, #f0d79b, #c79b4d);
  color: #1b1406;
  font-size: 10px;
  font-weight: 700;
  line-height: 15px;
  text-align: center;
  letter-spacing: 0;
}

.tab__badge[hidden] {
  display: none;
}

.toast.has-action {
  z-index: 60;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px 12px;
  border-radius: 16px;
  text-align: left;
  pointer-events: auto;
}

.toast__action {
  padding: 4px 11px;
  border: 1px solid rgba(237, 211, 154, 0.42);
  border-radius: 999px;
  background: rgba(237, 211, 154, 0.1);
  color: var(--gold-soft);
  font-family: var(--font-ui);
  font-size: 12px;
  letter-spacing: 0.06em;
  cursor: pointer;
}

.toast__action:hover {
  border-color: rgba(237, 211, 154, 0.75);
  background: rgba(237, 211, 154, 0.18);
}

/* ---------- 收件箱 ---------- */

.inbox-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 18px;
}

.inbox-head__capture {
  flex: none;
}

.filter-row {
  display: flex;
  gap: 8px;
  margin: -4px 0 22px;
  padding-bottom: 2px;
  overflow-x: auto;
  scrollbar-width: none;
}

.filter-row::-webkit-scrollbar {
  display: none;
}

.filter-chip {
  flex: none;
  min-height: 34px;
  padding: 0 14px;
  border: 1px solid rgba(237, 211, 154, 0.14);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.02);
  color: var(--text-muted);
  font-family: var(--font-ui);
  font-size: 12px;
  letter-spacing: 0.06em;
  cursor: pointer;
  transition:
    border-color var(--motion-fast) ease,
    background var(--motion-fast) ease,
    color var(--motion-fast) ease;
}

.filter-chip:hover {
  border-color: rgba(237, 211, 154, 0.3);
  color: var(--text);
}

.filter-chip.is-active {
  border-color: rgba(237, 211, 154, 0.55);
  background: rgba(237, 211, 154, 0.1);
  color: var(--gold-soft);
}

.inbox-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 14px;
}

.inbox-item {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 20px 20px 16px;
  overflow: hidden;
  border: 1px solid rgba(237, 211, 154, 0.13);
  border-radius: 19px;
  background:
    radial-gradient(90% 60% at 20% 0%, rgba(237, 211, 154, 0.06), transparent 62%),
    linear-gradient(155deg, rgba(28, 34, 25, 0.88), rgba(10, 14, 9, 0.94));
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.025),
    0 18px 48px rgba(0, 0, 0, 0.2);
}

.inbox-item::before {
  content: "";
  position: absolute;
  top: 0;
  right: 18px;
  left: 18px;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(237, 211, 154, 0.32), transparent);
}

.inbox-item__top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.inbox-item__time {
  margin-left: auto;
  color: rgba(243, 236, 220, 0.34);
  font-size: 10.5px;
  letter-spacing: 0.04em;
}

.inbox-item__title {
  margin: 12px 0 0;
  color: var(--text);
  font-family: var(--font-display);
  font-size: 20px;
  font-weight: 600;
  line-height: 1.5;
  letter-spacing: 0.01em;
  overflow-wrap: anywhere;
}

.inbox-item__excerpt {
  display: -webkit-box;
  margin: 7px 0 0;
  overflow: hidden;
  color: rgba(243, 236, 220, 0.58);
  font-size: 13px;
  line-height: 1.8;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.inbox-item__reason {
  margin: 9px 0 0;
  padding-left: 10px;
  border-left: 1px solid rgba(131, 181, 154, 0.35);
  color: rgba(197, 219, 204, 0.6);
  font-size: 11.5px;
  line-height: 1.7;
}

.inbox-item__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 10px;
  color: rgba(243, 236, 220, 0.3);
  font-size: 10.5px;
  letter-spacing: 0.04em;
}

.inbox-item__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: auto;
  padding-top: 15px;
}

.inbox-item__actions .btn {
  min-height: 38px;
  padding: 0 13px;
  border-radius: 10px;
  font-size: 12px;
}

/* ---------- 通用小标签 ---------- */

.pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border: 1px solid rgba(237, 211, 154, 0.14);
  border-radius: 999px;
  color: var(--text-muted);
  font-size: 10px;
  letter-spacing: 0.05em;
  line-height: 1.4;
  white-space: nowrap;
}

.pill--ai {
  border-color: rgba(131, 181, 154, 0.28);
  background: rgba(131, 181, 154, 0.06);
  color: rgba(197, 219, 204, 0.78);
}

.pill--warn {
  border-color: rgba(224, 179, 106, 0.34);
  background: rgba(224, 179, 106, 0.07);
  color: #e0b36a;
}

.pill--muted {
  opacity: 0.58;
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 10px;
}

.tag {
  padding: 2px 8px;
  border: 1px solid rgba(237, 211, 154, 0.1);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.02);
  color: rgba(243, 236, 220, 0.46);
  font-size: 10px;
  letter-spacing: 0.04em;
}

/* ---------- 档案 ---------- */

.archive-search {
  display: flex;
  gap: 10px;
  margin-bottom: 20px;
}

.archive-search__input {
  flex: 1;
  min-width: 0;
  height: 46px;
  padding: 0 15px;
  border: 1px solid rgba(237, 211, 154, 0.13);
  border-radius: 13px;
  background:
    linear-gradient(180deg, rgba(9, 12, 8, 0.42), transparent),
    rgba(12, 16, 11, 0.82);
  box-shadow: inset 0 2px 7px rgba(0, 0, 0, 0.32);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: 14px;
  outline: none;
  transition:
    border-color var(--motion-fast) ease,
    box-shadow var(--motion-fast) ease;
}

.archive-search__input:focus {
  border-color: rgba(237, 211, 154, 0.56);
  box-shadow:
    inset 0 2px 7px rgba(0, 0, 0, 0.32),
    0 0 0 3px rgba(201, 164, 95, 0.08);
}

.archive-search__input::placeholder {
  color: rgba(243, 236, 220, 0.3);
}

.archive-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 14px;
}

.archive-item {
  position: relative;
  padding: 18px 19px 16px;
  border: 1px solid rgba(237, 211, 154, 0.11);
  border-radius: 18px;
  background:
    radial-gradient(80% 50% at 100% 0%, rgba(131, 181, 154, 0.05), transparent 60%),
    linear-gradient(160deg, rgba(24, 30, 21, 0.82), rgba(9, 13, 8, 0.9));
  transition:
    border-color var(--motion-fast) ease,
    transform var(--motion-fast) ease;
}

.archive-item:hover {
  border-color: rgba(237, 211, 154, 0.26);
  transform: translateY(-1px);
}

.archive-item__head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.archive-item__title {
  flex: 1;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 600;
  line-height: 1.5;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.archive-item__title:hover {
  color: var(--gold-soft);
}

.archive-item__time {
  flex: none;
  padding-top: 3px;
  color: rgba(243, 236, 220, 0.3);
  font-size: 10.5px;
  white-space: nowrap;
}

.archive-item__excerpt {
  display: -webkit-box;
  margin: 6px 0 0;
  overflow: hidden;
  color: rgba(243, 236, 220, 0.5);
  font-size: 12.5px;
  line-height: 1.75;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.archive-item__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

/* ---------- 空状态 ---------- */

.empty-state {
  max-width: 480px;
  margin: clamp(34px, 9vh, 100px) auto;
  padding: 34px 26px;
  border: 1px dashed rgba(237, 211, 154, 0.18);
  border-radius: 22px;
  background:
    radial-gradient(70% 60% at 50% 0%, rgba(201, 164, 95, 0.07), transparent 65%),
    rgba(10, 14, 9, 0.4);
  text-align: center;
}

.empty-state__sigil {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  margin: 0 auto 14px;
  border: 1px solid rgba(237, 211, 154, 0.24);
  border-radius: 50%;
  color: var(--gold-soft);
  font-size: 20px;
  box-shadow: 0 0 30px rgba(201, 164, 95, 0.1);
}

.empty-state h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.05em;
}

.empty-state p {
  margin: 10px auto 18px;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.8;
}

/* ---------- 底部面板 / 详情 ---------- */

.sheet {
  width: min(760px, calc(100vw - 28px));
  max-height: 90vh;
  max-height: min(86dvh, 920px);
  padding: 0;
  overflow: hidden;
  border: 1px solid rgba(237, 211, 154, 0.2);
  border-radius: 24px;
  background:
    radial-gradient(80% 50% at 50% 0%, rgba(237, 211, 154, 0.08), transparent 60%),
    linear-gradient(160deg, #191f17, #0b0f0a 62%, #080b07);
  color: var(--text);
  box-shadow:
    0 40px 120px rgba(0, 0, 0, 0.72),
    0 0 0 1px rgba(0, 0, 0, 0.5);
}

.sheet::backdrop {
  background: rgba(4, 7, 4, 0.76);
  backdrop-filter: blur(9px);
}

.sheet__panel {
  max-height: inherit;
  padding: clamp(20px, 3vw, 34px);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.sheet__panel::-webkit-scrollbar {
  width: 6px;
}

.sheet__panel::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: rgba(237, 211, 154, 0.18);
}

.sheet .capture-form,
.sheet .edit-form {
  padding: 0;
  border: 0;
  border-radius: 0;
  background: none;
  box-shadow: none;
}

.capture-form,
.edit-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 6px;
}

.form-hint {
  margin: 0;
  color: rgba(243, 236, 220, 0.4);
  font-size: 12px;
  line-height: 1.75;
}

.detail {
  padding-bottom: 4px;
}

.detail__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.detail__head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(24px, 4vw, 32px);
  font-weight: 600;
  line-height: 1.38;
  overflow-wrap: anywhere;
}

.icon-btn {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid rgba(237, 211, 154, 0.16);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.02);
  color: var(--text-muted);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.icon-btn:hover {
  border-color: rgba(237, 211, 154, 0.42);
  color: var(--text);
}

.detail__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px 12px;
  margin-top: 14px;
  color: rgba(243, 236, 220, 0.42);
  font-size: 11.5px;
}

.detail__link {
  display: inline-block;
  max-width: 100%;
  margin-top: 12px;
  border-bottom: 1px solid rgba(198, 161, 91, 0.3);
  color: var(--gold);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  text-decoration: none;
}

.detail__link:hover {
  border-color: var(--gold);
}

.detail__ai {
  margin-top: 20px;
  padding: 16px 18px;
  border: 1px solid rgba(131, 181, 154, 0.16);
  border-radius: 16px;
  background:
    radial-gradient(80% 80% at 0% 0%, rgba(131, 181, 154, 0.07), transparent 64%),
    rgba(8, 12, 8, 0.5);
}

.detail__ai h3 {
  margin: 0 0 8px;
  color: rgba(197, 219, 204, 0.74);
  font-family: var(--font-ui);
  font-size: 10.5px;
  font-weight: 500;
  letter-spacing: 0.18em;
}

.detail__summary {
  margin: 0;
  color: rgba(243, 236, 220, 0.8);
  font-size: 14px;
  line-height: 1.85;
}

.detail__ai-meta {
  margin: 10px 0 0;
  color: rgba(197, 219, 204, 0.48);
  font-size: 10.5px;
  letter-spacing: 0.05em;
}

.detail__reason {
  margin: 8px 0 0;
  color: rgba(243, 236, 220, 0.44);
  font-size: 11.5px;
  line-height: 1.7;
}

.detail__snapshot {
  margin-top: 20px;
  padding-top: 14px;
  border-top: 1px solid rgba(237, 211, 154, 0.1);
}

.detail__snapshot summary {
  color: var(--gold-soft);
  font-size: 12.5px;
  letter-spacing: 0.08em;
  cursor: pointer;
}

.detail__snapshot .document-preview__frame {
  height: 330px;
  margin-top: 12px;
}

.detail__content {
  margin-top: 20px;
  padding-top: 18px;
  border-top: 1px solid rgba(237, 211, 154, 0.1);
  color: rgba(243, 236, 220, 0.72);
  font-size: 15px;
  line-height: 1.95;
  overflow-wrap: anywhere;
}

.detail__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 24px;
  padding-top: 18px;
  border-top: 1px solid rgba(237, 211, 154, 0.1);
}

.detail__actions .btn {
  min-height: 40px;
  padding: 0 14px;
  border-radius: 10px;
  font-size: 12px;
}

.btn-quiet {
  border-color: rgba(237, 211, 154, 0.14);
  background: rgba(255, 255, 255, 0.02);
  color: var(--text-muted);
}

.btn-quiet:hover {
  border-color: rgba(237, 211, 154, 0.32);
  background: rgba(237, 211, 154, 0.06);
  color: var(--text);
}

.btn-danger {
  border-color: rgba(212, 106, 94, 0.32);
  background: rgba(212, 106, 94, 0.07);
  color: #e4a096;
}

.btn-danger:hover {
  border-color: rgba(212, 106, 94, 0.55);
  background: rgba(212, 106, 94, 0.13);
}

/* ---------- 回顾：新控件 + 移动端单卡 ---------- */

.orbit-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(4px, 1.4vw, 16px) 0 0;
  animation: stage-in 600ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.orbit-controls {
  position: relative;
  z-index: 6;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.orbit-controls .orbit-arrow {
  position: static;
  width: 40px;
  height: 40px;
  transform: none;
  color: var(--gold-soft);
  font-family: var(--font-display);
  font-size: 24px;
  line-height: 1;
}

.orbit-controls .orbit-dot {
  width: 24px;
  height: 24px;
}

.orbit-controls .orbit-dot::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: rgba(237, 211, 154, 0.2);
  transition:
    width var(--motion-base) ease,
    background var(--motion-base) ease,
    box-shadow var(--motion-base) ease;
}

.orbit-controls .orbit-dot.is-active::before {
  width: 22px;
  background: linear-gradient(90deg, var(--gold-soft), var(--gold));
  box-shadow: 0 0 14px rgba(237, 211, 154, 0.55);
}

.orbit-controls .orbit-counter {
  margin: 0 2px;
  justify-self: auto;
  font-size: 10.5px;
}

.review-hint {
  margin: 12px 0 0;
  color: rgba(243, 236, 220, 0.28);
  font-size: 10.5px;
  letter-spacing: 0.08em;
  text-align: center;
}

.oracle-result {
  margin: 10px 0 0;
  color: rgba(243, 236, 220, 0.36);
  font-size: 11.5px;
  letter-spacing: 0.08em;
  text-align: center;
}

.oracle-result.is-done {
  color: rgba(237, 211, 154, 0.7);
}

.oracle-stamp {
  position: absolute;
  top: auto;
  right: 16px;
  bottom: 58px;
  z-index: 5;
  padding: 4px 9px;
  border: 1px solid rgba(131, 181, 154, 0.45);
  border-radius: 5px;
  color: rgba(197, 219, 204, 0.7);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  pointer-events: none;
  transform: rotate(-7deg);
}

.oracle-stamp.is-skip {
  border-color: rgba(237, 211, 154, 0.2);
  color: rgba(243, 236, 220, 0.34);
}

/* ---------- 设置 ---------- */

.settings-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 16px;
  max-width: 1100px;
}

.settings-card {
  padding: 22px;
  border: 1px solid rgba(237, 211, 154, 0.11);
  border-radius: 20px;
  background:
    radial-gradient(80% 55% at 0% 0%, rgba(237, 211, 154, 0.05), transparent 62%),
    linear-gradient(155deg, rgba(25, 31, 22, 0.82), rgba(9, 13, 8, 0.9));
}

.settings-card h2 {
  margin: 0 0 12px;
  color: var(--gold-soft);
  font-family: var(--font-display);
  font-size: 19px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.settings-card .hint {
  margin: 10px 0 0;
  color: rgba(243, 236, 220, 0.38);
  font-size: 11.5px;
  line-height: 1.75;
}

.settings-card > p:not(.hint) {
  margin: 0 0 8px;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.7;
}

.settings-save {
  grid-column: 1 / -1;
  min-width: 190px;
  justify-self: start;
}

.settings-status {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid rgba(237, 211, 154, 0.12);
  border-radius: 12px;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.65;
}

.settings-status::before {
  content: "";
  flex: none;
  width: 6px;
  height: 6px;
  margin-top: 5px;
  border-radius: 50%;
  background: rgba(237, 211, 154, 0.4);
}

.settings-status.is-real {
  border-color: rgba(131, 181, 154, 0.24);
  background: rgba(131, 181, 154, 0.04);
  color: rgba(197, 219, 204, 0.72);
}

.settings-status.is-real::before {
  background: var(--jade);
  box-shadow: 0 0 10px rgba(131, 181, 154, 0.8);
}

.settings-status.is-mock {
  border-color: rgba(224, 179, 106, 0.22);
  background: rgba(224, 179, 106, 0.04);
  color: rgba(224, 179, 106, 0.75);
}

.settings-status.is-mock::before {
  background: #e0b36a;
}

.settings-error {
  margin: 0 0 12px;
  padding: 9px 12px;
  border-left: 2px solid rgba(212, 106, 94, 0.65);
  background: rgba(212, 106, 94, 0.06);
  color: #e4a096;
  font-size: 11.5px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.switch-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  color: var(--text-muted);
  font-size: 13px;
  cursor: pointer;
}

.switch-row input {
  width: 17px;
  height: 17px;
  margin: 0;
  accent-color: var(--gold);
  cursor: pointer;
}

.field--inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 10px;
}

.field--inline > span {
  flex: none;
}

.field--inline select {
  min-width: 130px;
  height: 42px;
  padding: 0 12px;
  border: 1px solid rgba(237, 211, 154, 0.13);
  border-radius: 11px;
  background: rgba(12, 16, 11, 0.82);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: 13px;
  outline: none;
}

.stat-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin: 14px 0 4px;
}

.stat-row > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 11px;
  border: 1px solid rgba(237, 211, 154, 0.09);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.015);
}

.stat-row strong {
  color: var(--gold-soft);
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 600;
  line-height: 1.1;
}

.stat-row span {
  color: rgba(243, 236, 220, 0.4);
  font-size: 10px;
  letter-spacing: 0.04em;
}

.inline-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}

.inline-actions .btn {
  min-height: 38px;
  padding: 0 12px;
  border-radius: 10px;
  font-size: 12px;
}

.file-button {
  position: relative;
  cursor: pointer;
}

.storage-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid rgba(237, 211, 154, 0.09);
  color: var(--text-muted);
  font-size: 11.5px;
}

.storage-row code {
  flex: 1;
  min-width: 0;
  color: rgba(243, 236, 220, 0.58);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.storage-row .btn {
  min-height: 34px;
  padding: 0 11px;
  font-size: 11.5px;
}

/* ---------- 移动端：单卡回顾与底部面板 ---------- */

@media (max-width: 760px) {
  .capture-fab {
    right: 16px;
    bottom: calc(80px + var(--sab));
    height: 46px;
    padding: 0 16px;
    font-size: 12px;
  }

  .toast,
  .toast.has-action {
    bottom: calc(150px + var(--sab));
  }

  .pet-mount {
    top: auto;
    right: auto;
    left: 12px;
    bottom: calc(80px + var(--sab));
    width: 84px;
    height: 69px;
  }

  .view {
    padding-bottom: calc(156px + var(--sab));
  }

  .pet-mount[data-mode="focus"] {
    right: 12px !important;
    left: auto !important;
    top: calc(68px + var(--sat)) !important;
  }

  .inbox-list,
  .archive-list {
    grid-template-columns: 1fr;
  }

  .inbox-head__capture {
    display: none;
  }

  .inbox-item {
    padding: 18px 17px 14px;
  }

  .inbox-item__actions .btn {
    flex: 1 1 auto;
  }

  .settings-grid {
    grid-template-columns: 1fr;
  }

  .settings-save {
    width: 100%;
    justify-self: stretch;
  }

  .inbox-item__actions .btn,
  .detail__actions .btn,
  .inline-actions .btn,
  .storage-row .btn,
  .filter-chip,
  .toast__action,
  .oracle-read,
  .oracle-done,
  .oracle-skip {
    min-height: 44px;
  }

  .icon-btn,
  .orbit-controls .orbit-arrow,
  .orbit-controls .orbit-dot {
    width: 44px;
    height: 44px;
  }

  .archive-item__title {
    min-height: 44px;
  }

  .sheet {
    width: 100%;
    max-width: none;
    max-height: 92vh;
    max-height: 92dvh;
    margin: auto 0 0;
    border-right: 0;
    border-bottom: 0;
    border-left: 0;
    border-radius: 24px 24px 0 0;
  }

  .sheet__panel {
    padding: 20px 18px calc(24px + var(--sab));
  }

  .orbit-stage {
    padding-top: 8px;
  }

  .orbit-deck {
    width: min(86vw, 380px);
    height: clamp(390px, 58dvh, 500px);
    perspective: none;
  }

  .oracle-card {
    transform-style: flat;
  }

  .oracle-card.slot--1,
  .oracle-card.slot-1,
  .oracle-card.slot-far {
    display: none;
  }

  .oracle-card.slot-0 {
    filter: none;
  }

  .orbit-controls .orbit-counter {
    margin: 0 3px;
  }

  .review-hint {
    display: none;
  }

  .detail__actions .btn {
    flex: 1 1 auto;
  }

  .stat-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 420px) {
  .orbit-deck {
    width: min(90vw, 360px);
  }

  .inbox-item__actions .btn {
    flex: 1 1 calc(50% - 7px);
  }
}
```

- [ ] **Step 2: 构建检查**

Run: `corepack pnpm --dir apps/local build`

Expected: 构建成功，无 CSS 解析错误。

- [ ] **Step 3: 手机尺寸自查**

在 dev server 中用浏览器设备模拟器切到 `390 × 844`，确认：

- 收件箱单列，FAB 位于 Tab 上方，不遮挡最后一张卡片。
- 回顾页只显示当前一张牌，左右箭头可用，卡面文字不溢出。
- 详情以底部面板出现，按钮换行后不溢出屏幕。
- 设置页单列，AI 状态块、统计块没有横向滚动。

---

### Task 19: 三套仓库契约测试与完整用户闭环集成测试

**Files:**
- Create: `apps/local/src/test/repositories.ts`
- Create: `apps/local/src/storage/contract.test.ts`
- Create: `apps/local/src/core/workflow.test.ts`

这一组测试不引入新功能，而是锁住三件事：

1. Memory、IndexedDB、SQLite 三个仓库对同一份数据给出同样的行为。
2. 收件箱 → AI 建议 → 用户存档 → 回顾 → 档案搜索的闭环，在三套存储上都能跑通。
3. 抓取失败、AI 失败、丢弃撤销、导出再导入这些边界，不会悄悄改坏用户内容。

- [ ] **Step 1: 写仓库测试夹具**

创建 `apps/local/src/test/repositories.ts`：

```ts
import 'fake-indexeddb/auto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Repository } from '../core/repository';
import { IndexedDbRepository } from '../storage/idb';
import { MemoryRepository } from '../storage/memory';
import { SqliteRepository, type SqlDatabase } from '../storage/sqlite';

/** 用 Node 自带的 SQLite 跑真实 SQL，避免 mock 掉仓库行为。 */
export class NodeSqlDatabase implements SqlDatabase {
  private readonly db = new DatabaseSync(':memory:');

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    this.db.prepare(sql).run(...(params as SQLInputValue[]));
  }

  async select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as SQLInputValue[])) as T[];
  }
}

export interface RepositoryHarness {
  name: string;
  create(): Promise<Repository>;
}

export const repositoryHarnesses: RepositoryHarness[] = [
  {
    name: 'memory',
    create: async () => new MemoryRepository(),
  },
  {
    name: 'indexeddb',
    create: async () => new IndexedDbRepository(`contract-${crypto.randomUUID()}`),
  },
  {
    name: 'sqlite',
    create: async () => {
      const repo = new SqliteRepository(new NodeSqlDatabase());
      await repo.initialize();
      return repo;
    },
  },
];
```

- [ ] **Step 2: 写仓库契约测试**

创建 `apps/local/src/storage/contract.test.ts`：

```ts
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
```

- [ ] **Step 3: 写完整用户闭环测试**

创建 `apps/local/src/core/workflow.test.ts`：

```ts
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
```

- [ ] **Step 4: 运行新增测试**

Run:

```bash
corepack pnpm --dir apps/local exec vitest run src/storage/contract.test.ts src/core/workflow.test.ts
```

Expected: `Test Files  2 passed`，`Tests  27 passed`（契约 5 × 3 套存储 = 15，闭环 4 × 3 套存储 = 12）。

如果某个存储失败，先修 `idb.ts` 或 `sqlite.ts` 的实现，不要降低断言。特别是：

- SQLite 搜索必须对 `知识收`、`移动端`、`example` 和大小写变体都返回同一结果。
- SQLite 保存后再读回，布尔值必须还原成 `true/false`，`aiTags` 必须还原成数组。
- IndexedDB 删除条目时必须同时清理关联回顾。

- [ ] **Step 5: 跑完整测试并检查类型**

Run:

```bash
corepack pnpm --dir apps/local test
corepack pnpm --dir apps/local build
```

Expected: 全部测试通过；TypeScript 构建通过。若出现 `Entry` 等未使用导入，按 TypeScript 报错删除。

- [ ] **Step 6: 检查点**

```bash
corepack pnpm --dir apps/local exec vitest run src/storage src/core
```

Expected: 仓库契约、Service、导入、回顾、搜索测试全部通过。

---
### Task 20: 产品说明、页面元信息与双尺寸手工验收

**Files:**
- Modify: `apps/local/README.md`
- Modify: `apps/local/index.html`

- [ ] **Step 1: 重写 README**

把 `apps/local/README.md` 整体替换为：

````markdown
# 知树 · 知识收件箱（本地版 v0.1）

手机优先的个人知识收件箱：看到值得留下的内容，先收进来；AI 给出摘要、标签和建议；你只决定存档还是丢弃；留下来的内容进入本地离线档案，之后能搜到、能回顾。

它解决三个具体问题：

- **收不进来**：碎片阅读发生在手机上的公众号、知乎、小红书和浏览器里，读完就散。
- **筛不出来**：收藏夹只进不出，没有判断，也没有时间处理。
- **以后找不到**：内容散落在多个 App，无法用自己的话和关键词重新找回。

知树不替你做决定。AI 只写建议字段，不会自动存档、自动丢弃，也不会上传整份档案。

## v0.1 能做什么

- 收纯文本，或粘贴一个链接。
- 链接在本地代理可用时抓取正文、生成净化快照；抓取失败保留原链接，仍然可以手动存档。
- AI 整理：摘要、标签、价值分、建议动作和理由；必须由用户点击触发。
- 收件箱筛选：全部、待整理、疑似重复、AI 失败。
- 用户确认后存档或丢弃；丢弃可以撤销；也可以彻底删除。
- 档案：全文搜索、详情、编辑标题/摘要/标签、加入或排除回顾。
- 回顾：只抽取已存档且未排除的条目；手机单卡，桌面保留 3D 牌阵。
- 设置：AI 开关与同意状态、提醒、导出 JSON / Markdown、导入旧版 JSON、桌面数据目录。
- 数据只存在本机：网页版 IndexedDB，桌面版 SQLite。

### v0.1 暂不支持

- 图片、截图、PDF、DOCX、OCR 和附件。
- Android 系统分享入口、后台扫描、Capacitor 安装包。
- 账号、云同步、端到端加密。
- 自动存档、自动丢弃、批量多选。
- 链接内图片下载、语义搜索。
- 打包后的桌面版内置 AI 代理或链接抓取服务。

图片和文档在 v0.2；Android 分享与离线存储在 v0.3。

## 快速开始

以下命令都在仓库根目录执行，需要 Node 24 与 corepack。

```bash
corepack pnpm --dir apps/local dev       # 开发模式，含本地 AI / 抓取代理
corepack pnpm --dir apps/local test      # 前端自动化测试
corepack pnpm --dir apps/local build     # 类型检查 + 生产构建
corepack pnpm --dir apps/local preview   # 预览构建产物
```

打开终端提示的地址，建议先用浏览器设备模拟器切到 `390 × 844` 走一遍完整流程。

### 在手机上打开开发版

手机与电脑连同一个 Wi-Fi，然后：

```bash
corepack pnpm --dir apps/local dev -- --host
```

用手机访问终端显示的局域网地址。此时页面和本地代理同源，AI 与链接抓取可用。不要把开发服务器暴露到公网。

## 配置真实 AI

在本地开发或预览代理运行时，不配置 Key 也能用：AI 整理使用明确标注的“模拟 AI”，只在本机生成确定性结果，不联网。打包后的桌面壳没有代理，真实 AI 不可用。

需要真实 AI 时：

```powershell
Copy-Item apps/local/.env.example apps/local/.env.local
```

在 `apps/local/.env.local` 里填入：

```dotenv
DEEPSEEK_API_KEY=你的本地密钥
DEEPSEEK_BASE_URL=https://api.deepseek.com
```

规则：

- 变量名只能是 `DEEPSEEK_API_KEY`，**不要加 `VITE_` 前缀**。加了就会进入前端 bundle。
- Key 只由 Vite 的 Node 代理读取；不要写进代码、HTML、日志、导出文件或 Git。
- `.env.local` 已被 Git 忽略。不要把真实 Key 填进 `.env.example`。
- 模型在代理里锁死为 `deepseek-flash`。前端不能指定模型；上游拒绝该模型时，代理直接报错，不会静默切换其他模型或服务商。
- 真实 AI 只在本地开发或预览代理运行时可用。打包后的桌面壳没有内置代理，v0.1 只把它当作界面与本地数据测试壳。

检查代理状态（不会返回 Key）：

```bash
curl.exe -s http://localhost:5173/api/ai/status
```

（`preview` 默认端口是 4173，按终端提示替换。）

没有 Key 时预期：

```json
{"configured":false,"model":"deepseek-flash","mode":"mock"}
```

### AI 会看到什么

首次点击“AI 整理”时会弹出同意说明：

- 只把当前条目的标题、正文和类型交给本机代理；代理只把正文前 6000 字符转给你配置的 AI 接口（默认 DeepSeek），模型固定为 `deepseek-flash`。
- 不发送整份档案，不自动改变存档状态。
- 同意状态保存在本机设置里，可以在设置页撤销。

模拟 AI 不联网，不需要同意。

## 本地抓取与隐私

- 链接抓取由本地开发或预览代理发起，带 SSRF 防护：只允许 `http` / `https`，拒绝本机、内网、凭据地址和跳转到内网的响应。
- 单跳 15 秒超时（客户端总上限 25 秒），最多读取 2 MB HTML；只保留 Readability 提取的正文和净化后的快照。
- 净化会移除脚本、事件、表单、外链资源和 iframe 网络请求；快照在沙箱 iframe 中显示。
- 抓取失败只写入错误状态，原始链接和用户补充的文字不会被覆盖。
- 没有账号，没有云端，不做任何后台上传。

## 数据存在哪里

- **网页版**：浏览器 IndexedDB，库名 `knowtree-local`，版本 2。清除站点数据会丢失全部内容。
- **桌面版**：SQLite，默认 `%APPDATA%\com.knowtree.local\knowtree.sqlite3`；设置页可以更换目录，目标已有数据库时不会覆盖。
- **旧数据**：首次使用 SQLite 时会尝试迁移旧版 IndexedDB 记录；旧版没有状态的条目按“已存档”处理。
- **备份**：设置页导出完整 JSON 与可读 Markdown；旧版 JSON 仍可导入，按条目 ID 去重。
- **多设备**：v0.1 不支持同步。

## 桌面版（Tauri，可选）

桌面版沿用现有 Tauri 2 壳，主要作为本地测试和 SQLite 验证环境。

本机工具链全部位于 E 盘，不需要管理员权限：

- Rust：`E:\DevTools\rustup`、`E:\DevTools\cargo`
- MinGW-w64（MSYS2）：`E:\DevTools\msys64`
- Cargo 构建缓存：`E:\DevTools\cargo-target`（由 `E:\DevTools\cargo\config.toml` 指定）

```powershell
corepack pnpm --dir apps/local desktop:dev:gnu     # 桌面窗口开发模式
corepack pnpm --dir apps/local desktop:build:gnu   # 构建 exe（不生成安装包）
```

产物：`E:\DevTools\cargo-target\release\knowtree-local.exe`。运行时目录里必须有 `WebView2Loader.dll`，构建脚本会自动复制。

注意：

- 打包后的桌面版没有 Node 代理：AI 状态读不到，界面会提示无法读取 AI 状态；链接抓取直接失败但内容保留。需要真实能力时使用 `dev` 或 `preview`。
- 关闭窗口不会退出应用，而是隐藏到系统托盘；从托盘选择“退出”才会结束进程。
- 开发模式与发布版共用同一个 SQLite 文件；调试前先导出备份，或使用独立数据目录。
- `build.rs` 会把图标复制到 ASCII 路径再嵌入资源，因为 MinGW 的 `windres` 无法打开含中文的路径。

## 界面

- **收件箱**：手机首页。顶部显示待确认、疑似重复、AI 未处理数量；卡片显示来源、类型、标题、摘要、标签和状态。主操作是存档、丢弃，次操作是 AI 整理、编辑、重试抓取。
- **档案**：只放已存档内容。搜索会同时匹配标题、正文、AI 摘要、标签、来源 App 和 URL；详情里可以编辑摘要和标签、排除或恢复回顾、移出档案或彻底删除。
- **回顾**：只抽取已存档且未排除的条目。手机显示单卡，桌面显示完整 3D 牌阵；支持“记住了 / 跳过”。
- **设置**：AI 模式与最近错误、同意撤销、提醒、导出、导入、数据目录。

捕获遵循“先落库，后处理”：即使抓取或 AI 失败，条目也已经在本机，仍可手动整理。

## 代码结构

```text
src/
  core/
    types.ts       数据模型
    items.ts       状态机、旧数据归一化、收件箱筛选
    dedupe.ts      URL 规范化、内容哈希、重复检测
    capture.ts     捕获输入归一化
    search.ts      跨存储的过滤与搜索规则
    ai.ts          AI 类型、响应校验、模拟结果
    repository.ts  存储接口
    service.ts     捕获、存档、回顾、设置、导入导出
    date.ts        本地日期
    recall.ts      回顾抽取
    import.ts      旧版与 v2 导出映射
  storage/
    memory.ts      测试用内存实现
    idb.ts         浏览器 IndexedDB 实现
    sqlite.ts      SQLite 实现（桌面端与测试共用 SQL）
    desktop.ts     桌面 SQLite 连接与旧数据迁移
  server/
    safe-fetch.ts  SSRF 安全抓取
    fetch.ts       Readability 正文提取与净化快照
    ai.ts          deepseek-flash 专用代理
    plugin.ts      Vite 本地 API 中间件
  platform/
    ai-client.ts       前端 AI 客户端与模拟降级
    content-client.ts  前端抓取客户端
    notifications.ts   通知封装
    storage-location.ts 数据目录命令封装
    sqlite-path.ts     SQLite 连接串生成
  ui/
    format.ts      转义、日期、Toast、空状态
    entry-text.ts  正文、摘要、来源标签
    entry-preview.ts 净化快照 iframe
  views/
    inbox.ts       收件箱
    capture.ts     收一条表单
    archive.ts     档案列表、详情、编辑
    review.ts      牌阵与单卡
    settings.ts    设置页
  companion/       灵狐同伴
  documents/       HTML 净化与预览排版；parse.ts 保留给 v0.2 文档导入
  main.ts          壳层、四个 Tab、动作与 AI 流程
  style.css        界面样式
```

网页版与桌面版共用 `core/` 和 `Repository` 接口；IndexedDB 与 SQLite 必须通过同一组契约测试。

## 验证

```bash
corepack pnpm --dir apps/local test
corepack pnpm --dir apps/local build
```

自动化覆盖：状态机、URL 规范化与去重、捕获归一化、搜索、三套仓库契约、AI 代理、SSRF 抓取、HTML 净化、视图转义、完整用户闭环。

手工验收至少覆盖：

1. `390 × 844` 下捕获文本、捕获链接、AI 整理、存档、档案搜索、回顾完成、设置。
2. 桌面宽度下完整 3D 牌阵可翻牌，详情和设置不溢出。
3. 断网或抓取失败时条目仍保留；AI 失败时原文不被清空。
4. 导出 JSON 后再导入，状态、AI 字段和时间不丢。
5. 控制台无错误，无横向滚动，FAB 不遮挡 Tab。

## 下一步

1. v0.2：图片、PDF、DOCX、OCR、附件表。
2. v0.3：Capacitor Android、系统分享入口、应用私有存储、Android 通知、SQLCipher。
3. 真实 AI 的托管 / BYOK 方案；后台扫描与更聪明的回顾安排在闭环验证之后。
4. 可选端到端加密同步；同步必须是显式选择，而不是默认上传。
````

- [ ] **Step 2: 更新页面标题与描述**

把 `apps/local/index.html` 的 `description` 和 `title` 改为：

```html
<meta name="description" content="知树本地版：手机优先的个人知识收件箱，捕获与存档都在本机完成。" />
<title>知树 · 知识收件箱</title>
```

- [ ] **Step 3: 全量测试与构建**

Run:

```bash
corepack pnpm --dir apps/local test
corepack pnpm --dir apps/local build
```

Expected:

- 所有测试文件通过，无失败、无未处理 Promise。
- `tsc --noEmit` 无错误；Vite 构建成功。
- 构建输出里不出现 `DEEPSEEK_API_KEY`、`Authorization` 或真实 Key 的字样：

```bash
corepack pnpm --dir apps/local build
grep -R "DEEPSEEK_API_KEY\|Authorization" apps/local/dist || true
```

Expected: 第二条命令无输出。出现任何命中都停下检查，不要把 Key 打进 bundle。

- [ ] **Step 4: 启动开发服务器**

Run:

```bash
corepack pnpm --dir apps/local dev
```

Expected: Vite 启动在 `http://localhost:5173`，终端没有 `DEEPSEEK_API_KEY` 或请求头日志。

- [ ] **Step 5: 手机尺寸手工验收（390 × 844）**

在浏览器设备模拟器中依次执行，每步都检查控制台：

1. 打开首页：默认是收件箱；空状态有“收一条”入口；底部四个 Tab 正常；右下角 FAB 位于 Tab 上方。
2. 点击 FAB：底部面板出现；输入“知识管理的核心是建立可检索的第二大脑”，提交。条目进入收件箱，状态为待整理。
3. 再收一次相同文本：显示“疑似重复”；两条都在，没有被自动合并或删除。
4. 收一个链接 `https://example.com`：条目先落库；抓取完成后标题变为主机名或页面标题，正文和快照可看；若代理不可用，显示抓取错误但链接仍在。
5. 点“AI 整理”：没有 Key 时显示“模拟 AI”；摘要、标签、分数、建议和理由出现；条目的存档状态不变。
6. 点“存档”：条目从收件箱消失，档案里能搜到标题和摘要。
7. 进档案，搜关键词：列表实时更新，输入框不丢焦点；打开详情，编辑摘要和标签，保存后详情刷新。
8. 进回顾：手机上只显示一张卡；左右箭头和圆点可用；点“记住了”，进度变化；刷新后同一天不重复抽题。
9. 回收件箱，打开另一条详情：丢弃，再撤销；彻底删除前有确认。
10. 进设置：根页显示“回顾 / AI 整理 / 灵狐同伴 / 数据与备份 / 关于”5 个入口行和状态摘要；点进各子页后 `‹ 设置` 可返回；改动即时保存，无“保存设置”按钮；AI 模式显示“模拟 AI”或“真实 AI”；导出 JSON 和 Markdown；导入刚导出的 JSON；桌面版才显示数据目录。
11. 检查所有页面：无横向滚动；底部内容不被 Tab 或 FAB 遮挡；详情面板可滚动，关闭按钮可点。

- [ ] **Step 6: 桌面尺寸手工验收**

把窗口拉到至少 `1280 × 800`：

1. 回顾页显示完整 3D 牌阵，非当前卡在后方；左右箭头、圆点和 `←` / `→` 可用。
2. 收件箱和档案为多列网格，卡片不重叠。
3. 详情以居中面板出现，背景有遮罩；长正文可滚动。
4. 设置根页为单分组 5 行入口（回顾 / AI 整理 / 灵狐同伴 / 数据与备份 / 关于），右侧摘要与 `›` 对齐；进入子页后返回正常；即时保存生效；不出现卡片平铺或“保存设置”按钮。
5. 拖动灵狐并刷新，位置保持；菜单包含“收一条”“去看回顾”“回到默认位置”“收起灵狐”。

- [ ] **Step 7: 可选桌面构建**

如果本轮需要验证桌面壳：

```powershell
corepack pnpm --dir apps/local desktop:build:gnu
```

Expected: 产物在 `E:\DevTools\cargo-target\release\knowtree-local.exe`，同目录有 `WebView2Loader.dll`。

只验证：窗口能打开、SQLite 数据能读写、导出可用、托盘退出正常。不要在打包版里期待真实 AI 或链接抓取，v0.1 没有内置代理。

- [ ] **Step 8: 最终检查点**

Run:

```bash
corepack pnpm --dir apps/local test
corepack pnpm --dir apps/local build
git status --short
```

Expected: 测试与构建通过；`git status` 只包含本次预期修改，没有 `.env.local`、数据库文件、构建产物或导出的私人数据。不要提交，除非用户明确要求。

---

## 实施后变更（2026-11-24）：设置页多级目录重做

用户验收后要求设置页改为多级目录、不要平铺卡片。以下内容取代本计划 Task 16 的 `settingsView` 代码块、Task 17 中的设置 submit 处理、Task 18 中的 `.settings-grid/.settings-card/.settings-save` 样式及对应视图测试；**代码是最终事实来源**。

- **结构**：设置根页单分组 5 个入口行（回顾 / AI 整理 / 灵狐同伴 / 数据与备份 / 关于），右侧显示状态摘要与 `›`；子页顶部为 `‹ 设置` 返回按钮 + 标题。
- **行为**：所有控件即时保存，无底部“保存设置”；`settingsPatchFromForm` / `buildSettingsPatch` 只提交当前子页实际存在的字段，避免跨子页覆盖；保存队列串行化。
- **通知**：仅在通知开关由关闭→开启时申请权限；拒绝或不支持时复位开关并提示。
- **数据**：网页版显示存储占用（`navigator.storage.estimate()`，0 字节显示 `0 B`）；桌面版显示数据目录与“更改”。
- **关于**：版本号经 Vite `define` 从 `package.json` 注入 `__APP_VERSION__`。
- **可访问性**：返回按钮 44px；导入 file input 视觉隐藏但保留焦点；select/time 有 `:focus-visible`；开关复用 `.switch`。
- **验证**：26 个测试文件 / 315 个用例通过；`tsc --noEmit` 与构建通过。
- **后续（不阻塞）**：子页导航焦点管理、旧设置 CSS 死代码清理、`render()` 令牌竞态、清空时间输入的字段级提示。
