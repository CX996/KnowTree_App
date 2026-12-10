# 知树本地版 AI 配置与知识树 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让本地桌面版在设置页配置 OpenAI 兼容 AI（Key 存 Windows 凭据管理器），AI 整理时返回知识树节点路径建议，用户在归档确认或批量整理中确认后，把档案放入最多 3 级的可视化知识树；同时建立 `@knowtree/contract`，作为 HTML 与本地客户端共用的唯一接口契约。

**Architecture:** 新增 `packages/contract` 存放 DTO、错误、校验、AI 解析、`KnowTreeApi` 接口和框架无关的契约测试；本地实现由 SQLite/IndexedDB 仓库、`TreeService`、`createLocalApi()` 适配器和 Rust 原生 AI 通道组成。Tauri 的 Rust 层持有 Key（Windows Credential Manager）并直接请求上游，WebView 只拿到脱敏状态；浏览器开发模式继续走 Vite 代理。服务端 Supabase 的完整路由映射放在后续计划，本计划只落契约、HTTP 客户端和服务端纯映射函数。

**Tech Stack:** TypeScript, Tauri 2, Rust (`reqwest`, `keyring`), SQLite (`tauri-plugin-sql` / `node:sqlite`), IndexedDB (`idb`), Vitest, pnpm, Express（仅映射函数）。

**Out of scope（本计划不实现）:**
- 网页版页面重构、云端账号与同步。
- 打包桌面版的链接正文抓取。
- 服务端 Supabase 路由挂载、3 级分类迁移和真实数据库契约测试。Task 11 只落纯映射函数和 HTTP 客户端；路由接线另立计划。
- HTML 预览回归修复（line B）和版本升级路线（line C），在按约定顺序完成本计划后另行处理。

**Branch:** 从 `develop` 创建 `test/ai-tree-local`，完成并验证后合回 `develop`。不要使用 `feature/*`。

```powershell
git fetch origin --prune
git switch develop
git pull --ff-only origin develop
git switch -c test/ai-tree-local
```

---

## 文件结构

### 新增

| 路径 | 职责 |
| --- | --- |
| `packages/contract/package.json` | 契约包；只导出 TS 源码，不单独构建 |
| `packages/contract/src/types.ts` | `NodeDTO`、`EntryDTO`、`AiEnrichmentDTO` 等 DTO |
| `packages/contract/src/errors.ts` | `KnowTreeError` 与统一错误码 |
| `packages/contract/src/validate.ts` | 节点名、路径校验（用户输入与 AI 输入分开报错） |
| `packages/contract/src/ai.ts` | AI 返回解析、标签清洗、节点建议解析 |
| `packages/contract/src/api.ts` | `KnowTreeApi` 接口与过滤条件 |
| `packages/contract/src/http.ts` | 参考 HTTP 客户端 |
| `packages/contract/src/suite.ts` | 与测试框架无关的契约测试用例 |
| `packages/contract/src/index.ts` | 统一出口 |
| `apps/local/src/core/tree.ts` | 节点 CRUD、路径匹配、条目归类、计数 |
| `apps/local/src/adapters/local-api.ts` | `KnowTreeApi` 的本地实现 |
| `apps/local/src/adapters/fake-http-api.ts` | HTTP 契约测试用的内存 API 假实现 |
| `apps/local/src/platform/ai-config.ts` | Tauri AI 配置命令的浏览器侧封装 |
| `apps/local/src/views/tree.ts` | 树页、节点抽屉、归档确认、节点选择器 |
| `apps/local/src/views/organize.ts` | 批量整理界面 |
| `apps/local/src-tauri/src/ai/mod.rs` | Rust AI 命令注册 |
| `apps/local/src-tauri/src/ai/config.rs` | Keyring + 配置文件 |
| `apps/local/src-tauri/src/ai/enrich.rs` | Prompt 构造、上游请求、响应解析 |
| `apps/local/src-tauri/src/ai/client.rs` | 上游 HTTP、重试、错误映射 |
| `apps/api/src/contract/mapping.ts` | 服务端 AI 请求/响应与契约 DTO 的纯映射 |
| `docs/api/统一接口契约.md` | `@knowtree/contract` 与 HTTP 映射说明 |

### 修改

| 路径 | 改动 |
| --- | --- |
| `pnpm-workspace.yaml` | 加入 `packages/*` |
| `apps/local/package.json` | 依赖 `@knowtree/contract` |
| `apps/api/package.json` | 依赖 `@knowtree/contract` |
| `apps/local/src/core/types.ts` | 新增 `Node`、`nodeId`、`aiNodeSuggestion` |
| `apps/local/src/core/repository.ts` | 节点读写与按节点列条目 |
| `apps/local/src/storage/memory.ts` | 内存节点实现 |
| `apps/local/src/storage/sqlite.ts` | `nodes` 表、迁移、映射、节点方法 |
| `apps/local/src/storage/idb.ts` | `nodes` store、DB v3 |
| `apps/local/src/core/service.ts` | 初始化新字段、AI 节点建议、导入导出、按节点列出 |
| `apps/local/src/core/items.ts` | 旧记录补 `nodeId` / `aiNodeSuggestion` |
| `apps/local/src/core/import.ts` | 导入 nodes 与节点字段，版本上限 3 |
| `apps/local/src/core/ai.ts` | 委托契约解析，`AiEnrichment` 增加 `node` |
| `apps/local/src/core/ai.test.ts` | 节点建议用例 |
| `apps/local/src/platform/ai-client.ts` | 桌面原生分支、`tree` 入参 |
| `apps/local/src/server/ai.ts` | 浏览器代理的 `tree` 与 `node` 输出 |
| `apps/local/src/main.ts` | 树路由、抽屉、归档确认、批量、AI 配置表单 |
| `apps/local/src/views/settings.ts` | AI Key / Base URL / Model 表单 |
| `apps/local/src/views/archive.ts` | 归档详情展示节点建议 |
| `apps/local/src/storage/contract.test.ts` | 节点仓储契约 |
| `apps/local/src/test/factories.ts` | 新字段默认值 |
| `apps/local/src-tauri/Cargo.toml` | reqwest / keyring / url |
| `apps/local/src-tauri/src/main.rs` | 注册 AI 命令 |
| `apps/local/src-tauri/src/lib.rs` | 若存在，同步模块注册 |
| `apps/api/src/services/categories.ts` | 分类深度改为 3 级，补循环检测 |
| `apps/api/src/lib/errors.ts` | 增加 AI 细分错误码 |
| `apps/api/src/routes/index.ts` | 增加无状态 `POST /ai/enrich` |
| `apps/web/categories.html` | 分类页支持三级展示与父级选择（兼容契约，不改页面结构） |
| `docs/api/后端接口契约.md` | 同步三级分类与 AI 整理接口 |
| `docs/ops/deployment.md` | 同步三级分类说明 |
| `AGENTS.md` | 增加 `packages/` 职责；更新 AI Key 规则（P1，执行前必须再次取得用户确认） |

### 测试命令

```powershell
pnpm --dir apps/local test
pnpm --dir apps/local build
pnpm --dir apps/local exec tauri build --debug --no-bundle
pnpm --dir apps/api test
pnpm --dir apps/api lint
pnpm test
pnpm build
git diff --check
```

> 根 `pnpm test` 不包含 `apps/local`，所以本地改动必须显式运行 `pnpm --dir apps/local test`。

---

## Task 1: 建立共用契约包

**Files:**
- Create: `packages/contract/package.json`
- Create: `packages/contract/src/types.ts`
- Create: `packages/contract/src/errors.ts`
- Create: `packages/contract/src/validate.ts`
- Create: `packages/contract/src/ai.ts`
- Create: `packages/contract/src/api.ts`
- Create: `packages/contract/src/index.ts`
- Modify: `pnpm-workspace.yaml`
- Modify: `apps/local/package.json`
- Modify: `apps/api/package.json`
- Test: `apps/local/src/core/contract.test.ts`

- [ ] **Step 1: 写失败测试**

创建 `apps/local/src/core/contract.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import {
  KnowTreeError,
  assertNodeName,
  assertNodePath,
  parseAiEnrichment,
  sanitizeTags,
} from '@knowtree/contract';

function errorOf(run: () => unknown): KnowTreeError {
  try {
    run();
  } catch (error) {
    if (error instanceof KnowTreeError) return error;
    throw error;
  }
  throw new Error('expected KnowTreeError');
}

describe('契约校验', () => {
  it('节点名去空格并限制 1–20 字符、不能含斜杠', () => {
    expect(assertNodeName('  技术  ')).toBe('技术');
    expect(assertNodeName('产品  设计')).toBe('产品 设计');
    expect(errorOf(() => assertNodeName('')).code).toBe('VALIDATION_FAILED');
    expect(errorOf(() => assertNodeName('a/b')).code).toBe('VALIDATION_FAILED');
    expect(errorOf(() => assertNodeName('字'.repeat(21))).code).toBe('VALIDATION_FAILED');
  });

  it('AI 路径只接受 1–3 段，且每段都是合法节点名', () => {
    expect(assertNodePath(['技术', '机器人'])).toEqual(['技术', '机器人']);
    expect(errorOf(() => assertNodePath([])).code).toBe('AI_INVALID_RESPONSE');
    expect(errorOf(() => assertNodePath(['a', 'b', 'c', 'd'])).code).toBe('AI_INVALID_RESPONSE');
    expect(errorOf(() => assertNodePath(['a/b'])).code).toBe('AI_INVALID_RESPONSE');
  });

  it('清洗标签：去 #、去重、最多 5 个、每个最多 20 字', () => {
    expect(sanitizeTags(['#产品', ' 产品 ', '移动端', 42])).toEqual(['产品', '移动端']);
    expect(sanitizeTags(['1', '2', '3', '4', '5', '6'])).toHaveLength(5);
    expect(sanitizeTags('产品')).toEqual([]);
    expect(sanitizeTags(['字'.repeat(30)])[0]).toHaveLength(20);
  });
});

describe('AI 返回解析', () => {
  const base = {
    summary: '摘要',
    tags: ['产品'],
    valueScore: 0.8,
    suggestedAction: 'archive',
    reason: '有复用价值',
    duplicateHint: null,
  };

  it('解析节点建议并夹紧把握度', () => {
    const value = parseAiEnrichment({
      ...base,
      node: { path: ['技术', '机器人'], confidence: 1.7, reason: '同主题' },
    });
    expect(value.node).toEqual({
      path: ['技术', '机器人'],
      confidence: 1,
      reason: '同主题',
    });
  });

  it('没有 node 字段时返回 null，而不是丢整条建议', () => {
    expect(parseAiEnrichment(base).node).toBeNull();
    expect(parseAiEnrichment({ ...base, node: null }).node).toBeNull();
  });

  it('节点路径无效时整条响应判为 AI_INVALID_RESPONSE', () => {
    expect(
      errorOf(() => parseAiEnrichment({ ...base, node: { path: [], confidence: 0.5 } })).code,
    ).toBe('AI_INVALID_RESPONSE');
    expect(
      errorOf(() => parseAiEnrichment({ ...base, node: { path: ['技术'], confidence: 'x' } })).code,
    ).toBe('AI_INVALID_RESPONSE');
  });

  it('未知建议动作退回 unsure，价值分夹紧到 0–1', () => {
    expect(parseAiEnrichment({ ...base, suggestedAction: 'remove' }).suggestedAction).toBe('unsure');
    expect(parseAiEnrichment({ ...base, valueScore: -1 }).valueScore).toBe(0);
    expect(parseAiEnrichment({ ...base, valueScore: 2 }).valueScore).toBe(1);
  });
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm --dir apps/local test -- src/core/contract.test.ts`
Expected: FAIL，报错 `Failed to resolve import "@knowtree/contract"`。

- [ ] **Step 3: 创建契约包**

`pnpm-workspace.yaml`：

```yaml
packages:
  - apps/*
  - packages/*

allowBuilds:
  esbuild: true
```

`packages/contract/package.json`：

```json
{
  "name": "@knowtree/contract",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "types": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts"
  }
}
```

`packages/contract/src/errors.ts`：

```ts
export type KnowTreeErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'AI_NOT_CONFIGURED'
  | 'AI_TIMEOUT'
  | 'AI_INVALID_RESPONSE'
  | 'AI_REQUEST_FAILED'
  | 'NETWORK_UNAVAILABLE'
  | 'SERVER_ERROR';

const DEFAULT_STATUS: Record<KnowTreeErrorCode, number> = {
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  AI_NOT_CONFIGURED: 503,
  AI_TIMEOUT: 504,
  AI_INVALID_RESPONSE: 502,
  AI_REQUEST_FAILED: 502,
  NETWORK_UNAVAILABLE: 503,
  SERVER_ERROR: 500,
};

const RETRYABLE: readonly KnowTreeErrorCode[] = [
  'AI_TIMEOUT',
  'AI_REQUEST_FAILED',
  'NETWORK_UNAVAILABLE',
  'SERVER_ERROR',
];

export interface KnowTreeErrorOptions {
  status?: number;
  fields?: Record<string, string>;
  retryable?: boolean;
}

export class KnowTreeError extends Error {
  readonly code: KnowTreeErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string>;
  readonly retryable: boolean;

  constructor(code: KnowTreeErrorCode, message: string, options: KnowTreeErrorOptions = {}) {
    super(message);
    this.name = 'KnowTreeError';
    this.code = code;
    this.status = options.status ?? DEFAULT_STATUS[code];
    this.fields = options.fields;
    this.retryable = options.retryable ?? RETRYABLE.includes(code);
  }
}

export function isKnowTreeError(error: unknown): error is KnowTreeError {
  return error instanceof KnowTreeError;
}

export function toKnowTreeError(error: unknown): KnowTreeError {
  if (error instanceof KnowTreeError) return error;
  if (error instanceof Error) return new KnowTreeError('SERVER_ERROR', error.message);
  return new KnowTreeError('SERVER_ERROR', '服务暂时不可用');
}
```

`packages/contract/src/validate.ts`：

```ts
import { KnowTreeError } from './errors.js';

export const NODE_NAME_MAX = 20;
export const NODE_PATH_MAX = 3;

export function normalizeNodeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** 用户输入的节点名：1–20 个字符，不能包含路径分隔符。 */
export function assertNodeName(value: string): string {
  const name = normalizeNodeName(value);
  const length = Array.from(name).length;
  if (length < 1 || length > NODE_NAME_MAX || name.includes('/')) {
    throw new KnowTreeError(
      'VALIDATION_FAILED',
      `节点名称需要 1–${NODE_NAME_MAX} 个字符，且不能包含“/”`,
      { fields: { name: `请输入 1–${NODE_NAME_MAX} 个字符，不能包含“/”` } },
    );
  }
  return name;
}

/** AI 返回的路径：任何不合法都视为整条 AI 响应无效。 */
export function assertNodePath(path: readonly string[]): string[] {
  if (path.length < 1 || path.length > NODE_PATH_MAX) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点路径无效');
  }
  return path.map((segment) => {
    try {
      return assertNodeName(segment);
    } catch {
      throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点路径无效');
    }
  });
}
```

`packages/contract/src/types.ts`：

```ts
export type EntryStatusDTO = 'inbox' | 'archived' | 'discarded';
export type EntrySourceTypeDTO = 'text' | 'link' | 'file';
export type CaptureTypeDTO = 'text' | 'link' | 'image' | 'pdf' | 'docx';
export type AiStatusValueDTO = 'none' | 'pending' | 'done' | 'error' | 'mock';
export type AiSuggestionDTO = 'archive' | 'review' | 'discard' | 'unsure';
export type NodeOriginDTO = 'manual' | 'ai';

export interface NodeDTO {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  origin: NodeOriginDTO;
  entryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NodeListDTO {
  nodes: NodeDTO[];
  unclassifiedCount: number;
}

export interface AiNodeSuggestionDTO {
  path: string[];
  confidence: number;
  reason: string;
}

export interface EntrySummaryDTO {
  id: string;
  title: string;
  summary: string | null;
  tags: string[];
  status: EntryStatusDTO;
  nodeId: string | null;
  sourceUrl: string | null;
  sourceType: EntrySourceTypeDTO;
  savedAt: string;
  updatedAt: string;
}

export interface EntryDTO extends EntrySummaryDTO {
  content: string;
  previewHtml: string | null;
  captureType: CaptureTypeDTO;
  aiStatus: AiStatusValueDTO;
  aiScore: number | null;
  aiSuggestion: AiSuggestionDTO | null;
  aiReason: string | null;
  aiNodeSuggestion: AiNodeSuggestionDTO | null;
  archivedAt: string | null;
  reviewExcluded: boolean;
}

export interface EntryFilterDTO {
  status?: EntryStatusDTO;
  /** 省略 = 全部；null = 未归类；字符串 = 指定节点。 */
  nodeId?: string | null;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface AiStatusDTO {
  configured: boolean;
  model: string;
  baseUrl: string;
  mode: 'real' | 'mock';
}

export interface AiEnrichInputDTO {
  title: string;
  text: string;
  sourceType: EntrySourceTypeDTO;
  tree: string[];
}

export interface AiEnrichmentDTO {
  summary: string;
  tags: string[];
  valueScore: number;
  suggestedAction: AiSuggestionDTO;
  reason: string;
  duplicateHint: string | null;
  node: AiNodeSuggestionDTO | null;
}
```

`packages/contract/src/api.ts`：

```ts
import type {
  AiEnrichInputDTO,
  AiEnrichmentDTO,
  AiStatusDTO,
  EntryDTO,
  EntryFilterDTO,
  EntrySummaryDTO,
  NodeDTO,
  NodeListDTO,
} from './types.js';

export interface KnowTreeApi {
  nodes: {
    list(): Promise<NodeListDTO>;
    create(input: { name: string; parentId: string | null }): Promise<NodeDTO>;
    rename(id: string, name: string): Promise<NodeDTO>;
    move(id: string, parentId: string | null): Promise<NodeDTO>;
    remove(id: string, options?: { moveEntriesTo?: string | null }): Promise<void>;
  };
  entries: {
    list(filter: EntryFilterDTO): Promise<EntrySummaryDTO[]>;
    get(id: string): Promise<EntryDTO>;
    assignNode(id: string, nodeId: string | null): Promise<EntryDTO>;
  };
  ai: {
    status(): Promise<AiStatusDTO>;
    enrich(input: AiEnrichInputDTO): Promise<AiEnrichmentDTO>;
  };
}
```

`packages/contract/src/ai.ts`：

```ts
import { KnowTreeError } from './errors.js';
import type {
  AiEnrichmentDTO,
  AiNodeSuggestionDTO,
  AiSuggestionDTO,
} from './types.js';
import { assertNodePath } from './validate.js';

export const AI_MAX_TAGS = 5;
const SUGGESTIONS: readonly AiSuggestionDTO[] = ['archive', 'review', 'discard', 'unsure'];

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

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

export function parseNodeSuggestion(value: unknown): AiNodeSuggestionDTO | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点建议格式不正确');
  }
  const record = value as Record<string, unknown>;
  const rawPath = record.path;
  if (!Array.isArray(rawPath) || rawPath.length === 0 || rawPath.length > 3) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点路径无效');
  }
  const path = assertNodePath(
    rawPath.map((segment) => {
      if (typeof segment !== 'string') {
        throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点路径无效');
      }
      return segment;
    }),
  );
  const confidence =
    typeof record.confidence === 'number' && Number.isFinite(record.confidence)
      ? record.confidence
      : Number.NaN;
  if (!Number.isFinite(confidence)) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点把握度无效');
  }
  return {
    path,
    confidence: Math.min(1, Math.max(0, confidence)),
    reason: clip(text(record.reason), 200),
  };
}

/** 解析 AI 原始返回：无效输入抛 `AI_INVALID_RESPONSE`，未知建议动作退回 `unsure`。 */
export function parseAiEnrichment(value: unknown): AiEnrichmentDTO {
  if (typeof value !== 'object' || value === null) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回格式不正确');
  }
  const raw = value as Record<string, unknown>;
  const summary = text(raw.summary);
  const reason = text(raw.reason);
  const score = typeof raw.valueScore === 'number' ? raw.valueScore : Number.NaN;
  if (!summary || !reason || !Number.isFinite(score)) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回缺少摘要、理由或价值分');
  }
  const suggestion = SUGGESTIONS.includes(raw.suggestedAction as AiSuggestionDTO)
    ? (raw.suggestedAction as AiSuggestionDTO)
    : 'unsure';
  return {
    summary: clip(summary, 300),
    tags: sanitizeTags(raw.tags),
    valueScore: Math.min(1, Math.max(0, score)),
    suggestedAction: suggestion,
    reason: clip(reason, 300),
    duplicateHint: clip(text(raw.duplicateHint), 200) || null,
    node: parseNodeSuggestion(raw.node),
  };
}
```

`packages/contract/src/index.ts`：

```ts
export * from './ai.js';
export * from './api.js';
export * from './errors.js';
export * from './types.js';
export * from './validate.js';
```

- [ ] **Step 4: 接入 workspace 并安装**

`apps/local/package.json` 的 `dependencies` 增加：

```json
"@knowtree/contract": "workspace:*",
```

`apps/api/package.json` 的 `dependencies` 增加：

```json
"@knowtree/contract": "workspace:*",
```

Run: `pnpm install`
Expected: lockfile 更新，`node_modules/@knowtree/contract` 指向 `packages/contract`。

- [ ] **Step 5: 运行测试，确认通过**

Run: `pnpm --dir apps/local test -- src/core/contract.test.ts`
Expected: PASS，4 个 describe 用例全部通过。

- [ ] **Step 6: 提交**

```powershell
git add packages/contract apps/local/package.json apps/api/package.json pnpm-workspace.yaml pnpm-lock.yaml apps/local/src/core/contract.test.ts
git diff --cached --check
git commit -m @'
feat(repo): 建立共用知识树契约包

变更：新增 @knowtree/contract，集中 DTO、错误、节点校验、AI 解析和 KnowTreeApi 接口。
原因：HTML 与本地客户端需要共用一套接口，避免两套数据模型继续分叉。
验证：pnpm --dir apps/local test -- src/core/contract.test.ts。
风险：仅新增包与依赖，不改运行时代码；回滚为移除 packages/contract 与依赖声明。
'@
```

---

## Task 2: 本地节点存储与 Entry 新字段

**Files:**
- Modify: `apps/local/src/core/types.ts`
- Modify: `apps/local/src/core/repository.ts`
- Modify: `apps/local/src/storage/memory.ts`
- Modify: `apps/local/src/storage/sqlite.ts`
- Modify: `apps/local/src/storage/idb.ts`
- Modify: `apps/local/src/core/items.ts`
- Modify: `apps/local/src/core/service.ts:148-175`
- Modify: `apps/local/src/core/import.ts:114-162`
- Modify: `apps/local/src/test/factories.ts`
- Test: `apps/local/src/storage/contract.test.ts`

- [ ] **Step 1: 写失败测试**

在 `apps/local/src/storage/contract.test.ts` 的既有 round-trip 用例里，给 `makeEntry` 补两个字段：

```ts
      nodeId: 'node-tech',
      aiNodeSuggestion: {
        path: ['技术', '机器人'],
        confidence: 0.82,
        reason: '与机器人系列同主题',
      },
```

在同文件末尾、`describe.each` 结束前追加：

```ts
  it('保存节点、按节点计数并列出档案', async () => {
    const repo = await create();
    const root: Node = {
      id: 'node-tech',
      parentId: null,
      name: '技术',
      sortOrder: 0,
      origin: 'manual',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const child: Node = {
      id: 'node-robot',
      parentId: root.id,
      name: '机器人',
      sortOrder: 0,
      origin: 'ai',
      createdAt: '2026-12-01T01:00:00.000Z',
      updatedAt: '2026-12-01T01:00:00.000Z',
    };

    await repo.putNode(root);
    await repo.putNode(child);
    await repo.putEntry(makeEntry({ id: 'a', status: 'archived', nodeId: child.id }));
    await repo.putEntry(makeEntry({ id: 'b', status: 'archived', nodeId: null }));
    await repo.putEntry(makeEntry({ id: 'c', status: 'inbox', nodeId: child.id }));
    await repo.putEntry(makeEntry({ id: 'd', status: 'discarded', nodeId: child.id }));

    expect(await repo.listNodes()).toEqual([root, child]);
    expect(await repo.getNode(child.id)).toEqual(child);
    expect(await repo.getNode('missing')).toBeNull();

    const counts = await repo.countEntriesByNode();
    expect(counts.get(child.id)).toBe(1);
    expect(counts.get(root.id)).toBeUndefined();

    expect((await repo.listEntriesByNode(child.id)).map((entry) => entry.id)).toEqual(['a']);
    expect((await repo.listEntriesByNode(null)).map((entry) => entry.id)).toEqual(['b']);

    await repo.putNode({ ...child, name: '智能机器人', updatedAt: '2026-12-02T00:00:00.000Z' });
    expect((await repo.getNode(child.id))?.name).toBe('智能机器人');

    await repo.deleteNode(child.id);
    expect(await repo.getNode(child.id)).toBeNull();
    expect(await repo.listNodes()).toEqual([root]);
  });
```

并在文件顶部补类型导入：

```ts
import type { Node } from '../core/types';
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm --dir apps/local test -- src/storage/contract.test.ts`
Expected: FAIL，TypeScript 报 `Node` 未定义、`putNode` 不存在、`nodeId` 不在 `Entry` 中。

- [ ] **Step 3: 扩展领域类型**

`apps/local/src/core/types.ts` 顶部增加：

```ts
import type { AiNodeSuggestionDTO } from '@knowtree/contract';
```

在全文中增加：

```ts
export type AiNodeSuggestion = AiNodeSuggestionDTO;

export interface Node {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  origin: 'manual' | 'ai';
  createdAt: string;
  updatedAt: string;
}
```

`Entry` 增加两个必填字段（放在 `aiDuplicateHint` 后面）：

```ts
  nodeId: string | null;
  aiNodeSuggestion: AiNodeSuggestion | null;
```

- [ ] **Step 4: 扩展 Repository 契约**

`apps/local/src/core/repository.ts` 改为：

```ts
import type { Entry, EntryStatus, Node, Review, Settings } from './types';

export interface EntryFilter {
  statuses?: EntryStatus[];
  text?: string;
  limit?: number;
}

export interface Repository {
  listEntries(filter?: EntryFilter): Promise<Entry[]>;
  getEntry(id: string): Promise<Entry | null>;
  putEntry(entry: Entry): Promise<void>;
  deleteEntry(id: string): Promise<void>;
  listEntriesByNode(nodeId: string | null): Promise<Entry[]>;
  countEntriesByNode(): Promise<Map<string, number>>;
  listNodes(): Promise<Node[]>;
  getNode(id: string): Promise<Node | null>;
  putNode(node: Node): Promise<void>;
  deleteNode(id: string): Promise<void>;
  listReviews(date: string): Promise<Review[]>;
  getReview(id: string): Promise<Review | null>;
  putReview(review: Review): Promise<void>;
  getSettings(): Promise<Settings | null>;
  putSettings(settings: Settings): Promise<void>;
}
```

> `countEntriesByNode()` 和 `listEntriesByNode()` 只统计/返回 `status === 'archived'` 的条目；知识树只展示档案。把这条规则写进实现处的注释。

- [ ] **Step 5: 内存仓库实现**

`apps/local/src/storage/memory.ts` 增加：

```ts
import type { Entry, Node, Review, Settings } from '../core/types';

// 类字段
  private readonly nodes = new Map<string, Node>();

// 方法
  async listNodes(): Promise<Node[]> {
    return [...this.nodes.values()]
      .map((node) => ({ ...node }))
      .sort((left, right) =>
        left.sortOrder - right.sortOrder
        || left.createdAt.localeCompare(right.createdAt)
        || left.id.localeCompare(right.id),
      );
  }

  async getNode(id: string): Promise<Node | null> {
    const node = this.nodes.get(id);
    return node ? { ...node } : null;
  }

  async putNode(node: Node): Promise<void> {
    this.nodes.set(node.id, { ...node });
  }

  async deleteNode(id: string): Promise<void> {
    this.nodes.delete(id);
  }

  async countEntriesByNode(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const entry of this.entries.values()) {
      if (entry.status !== 'archived' || !entry.nodeId) continue;
      counts.set(entry.nodeId, (counts.get(entry.nodeId) ?? 0) + 1);
    }
    return counts;
  }

  async listEntriesByNode(nodeId: string | null): Promise<Entry[]> {
    return [...this.entries.values()]
      .filter((entry) => entry.status === 'archived' && entry.nodeId === nodeId)
      .map((entry) => ({ ...entry }))
      .sort((left, right) => right.savedAt.localeCompare(left.savedAt));
  }
```

- [ ] **Step 6: SQLite 仓库实现**

`apps/local/src/storage/sqlite.ts`：

顶部导入：

```ts
import { parseNodeSuggestion } from '@knowtree/contract';
```

`EntryRow` 增加：

```ts
  node_id: string | null;
  ai_node_json: string | null;
```

新增 `NodeRow`：

```ts
interface NodeRow {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  origin: string;
  created_at: string;
  updated_at: string;
}
```

`SCHEMA` 数组在 entries 之后、reviews 之前加入：

```ts
  `CREATE TABLE IF NOT EXISTS nodes (
    id TEXT PRIMARY KEY,
    parent_id TEXT REFERENCES nodes(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    origin TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS nodes_sibling_name
    ON nodes (IFNULL(parent_id, ''), name COLLATE NOCASE)`,
  'CREATE INDEX IF NOT EXISTS nodes_by_parent ON nodes (parent_id, sort_order)',
```

`ENTRY_MIGRATIONS` 末尾加入：

```ts
  ['node_id', 'TEXT'],
  ['ai_node_json', 'TEXT'],
```

`ENTRY_COLUMNS` 末尾加入：

```ts
  'node_id',
  'ai_node_json',
```

新增映射函数：

```ts
function rowToNode(row: NodeRow): Node {
  return {
    id: String(row.id),
    parentId: row.parent_id === null ? null : String(row.parent_id),
    name: String(row.name),
    sortOrder: Number(row.sort_order),
    origin: row.origin === 'ai' ? 'ai' : 'manual',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function parseAiNodeSuggestion(value: unknown): Entry['aiNodeSuggestion'] {
  if (typeof value !== 'string' || !value) return null;
  try {
    return parseNodeSuggestion(JSON.parse(value));
  } catch {
    return null;
  }
}
```

`rowToEntry` 在 `aiDuplicateHint` 之后增加：

```ts
    nodeId: row.node_id === null ? null : String(row.node_id),
    aiNodeSuggestion: parseAiNodeSuggestion(row.ai_node_json),
```

`entryValues` 末尾增加：

```ts
    entry.nodeId,
    entry.aiNodeSuggestion ? JSON.stringify(entry.aiNodeSuggestion) : null,
```

类中增加方法：

```ts
  async listNodes(): Promise<Node[]> {
    await this.initialize();
    const rows = await this.db.select<NodeRow>(
      'SELECT * FROM nodes ORDER BY sort_order ASC, created_at ASC, id ASC',
    );
    return rows.map(rowToNode);
  }

  async getNode(id: string): Promise<Node | null> {
    await this.initialize();
    const rows = await this.db.select<NodeRow>('SELECT * FROM nodes WHERE id = ? LIMIT 1', [id]);
    return rows.length ? rowToNode(rows[0]!) : null;
  }

  async putNode(node: Node): Promise<void> {
    await this.initialize();
    await this.db.execute(
      `INSERT INTO nodes (id, parent_id, name, sort_order, origin, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         parent_id = excluded.parent_id,
         name = excluded.name,
         sort_order = excluded.sort_order,
         origin = excluded.origin,
         updated_at = excluded.updated_at`,
      [
        node.id,
        node.parentId,
        node.name,
        node.sortOrder,
        node.origin,
        node.createdAt,
        node.updatedAt,
      ],
    );
  }

  async deleteNode(id: string): Promise<void> {
    await this.initialize();
    await this.db.execute('DELETE FROM nodes WHERE id = ?', [id]);
  }

  async countEntriesByNode(): Promise<Map<string, number>> {
    await this.initialize();
    const rows = await this.db.select<{ node_id: string; count: number }>(
      `SELECT node_id, COUNT(*) AS count FROM entries
       WHERE status = 'archived' AND node_id IS NOT NULL GROUP BY node_id`,
    );
    return new Map(rows.map((row) => [String(row.node_id), Number(row.count)]));
  }

  async listEntriesByNode(nodeId: string | null): Promise<Entry[]> {
    await this.initialize();
    const rows =
      nodeId === null
        ? await this.db.select<EntryRow>(
            `SELECT * FROM entries WHERE status = 'archived' AND node_id IS NULL
             ORDER BY saved_at DESC, id DESC`,
          )
        : await this.db.select<EntryRow>(
            `SELECT * FROM entries WHERE status = 'archived' AND node_id = ?
             ORDER BY saved_at DESC, id DESC`,
            [nodeId],
          );
    return rows.map(rowToEntry);
  }
```

- [ ] **Step 7: IndexedDB 仓库实现**

`apps/local/src/storage/idb.ts`：

```ts
const DB_VERSION = 3;
```

`KnowTreeDB` 增加：

```ts
  nodes: { key: string; value: Node };
```

导入 `Node`：

```ts
import type { Entry, EntryStatus, Node, Review, Settings } from '../core/types';
```

`upgrade()` 末尾增加：

```ts
        if (!db.objectStoreNames.contains('nodes')) {
          db.createObjectStore('nodes', { keyPath: 'id' });
        }
```

类中增加：

```ts
  async listNodes(): Promise<Node[]> {
    const db = await this.dbPromise;
    const nodes = await db.getAll('nodes');
    return [...nodes].sort(
      (left, right) =>
        left.sortOrder - right.sortOrder
        || left.createdAt.localeCompare(right.createdAt)
        || left.id.localeCompare(right.id),
    );
  }

  async getNode(id: string): Promise<Node | null> {
    const db = await this.dbPromise;
    return (await db.get('nodes', id)) ?? null;
  }

  async putNode(node: Node): Promise<void> {
    const db = await this.dbPromise;
    await db.put('nodes', node);
  }

  async deleteNode(id: string): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('nodes', id);
  }

  async countEntriesByNode(): Promise<Map<string, number>> {
    const db = await this.dbPromise;
    const counts = new Map<string, number>();
    for (const entry of await db.getAll('entries')) {
      if (entry.status !== 'archived' || !entry.nodeId) continue;
      counts.set(entry.nodeId, (counts.get(entry.nodeId) ?? 0) + 1);
    }
    return counts;
  }

  async listEntriesByNode(nodeId: string | null): Promise<Entry[]> {
    const db = await this.dbPromise;
    return normalizeRows(await db.getAll('entries'))
      .filter((entry) => entry.status === 'archived' && entry.nodeId === nodeId)
      .sort((left, right) => right.savedAt.localeCompare(left.savedAt));
  }
```

- [ ] **Step 8: 补全旧记录与构造函数**

`apps/local/src/core/items.ts` 顶部加入：

```ts
import { parseNodeSuggestion } from '@knowtree/contract';
```

新增：

```ts
function parseAiNodeSuggestion(value: unknown): Entry['aiNodeSuggestion'] {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  try {
    return parseNodeSuggestion(value);
  } catch {
    return null;
  }
}
```

`normalizeStoredEntry` 的返回对象中、`aiDuplicateHint` 之后加入：

```ts
    nodeId: asText(record.nodeId) || asText(record.node_id) || null,
    aiNodeSuggestion: parseAiNodeSuggestion(
      pick(record, 'aiNodeSuggestion', 'ai_node', 'ai_node_json'),
    ),
```

`apps/local/src/core/import.ts` 顶部加入：

```ts
import { parseNodeSuggestion } from '@knowtree/contract';
```

新增：

```ts
function parseImportedNodeSuggestion(value: unknown): Entry['aiNodeSuggestion'] {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  try {
    return parseNodeSuggestion(value);
  } catch {
    return null;
  }
}
```

`normalizeLegacyEntry` 的返回对象中、`aiDuplicateHint` 之后加入：

```ts
    nodeId: asString(record.node_id) || asString(record.nodeId) || null,
    aiNodeSuggestion: parseImportedNodeSuggestion(
      record.ai_node ?? record.aiNodeSuggestion ?? record.ai_node_json,
    ),
```

`apps/local/src/core/service.ts` 的 `capture()` 中、`aiDuplicateHint: null` 之后加入：

```ts
      nodeId: null,
      aiNodeSuggestion: null,
```

`apps/local/src/test/factories.ts` 的默认 Entry 中、`aiDuplicateHint: null` 之后加入：

```ts
    nodeId: null,
    aiNodeSuggestion: null,
```

- [ ] **Step 9: 运行测试，确认通过**

Run: `pnpm --dir apps/local test -- src/storage/contract.test.ts src/storage/sqlite.test.ts src/storage/idb.test.ts src/core/items.test.ts src/core/import.test.ts`
Expected: PASS。若 `sqlite.test.ts` 的旧库迁移用例报 `nodes` 表不存在，检查 `SCHEMA` 是否包含 `CREATE TABLE IF NOT EXISTS nodes`。

Run: `pnpm --dir apps/local build`
Expected: PASS，无 TypeScript 错误。

- [ ] **Step 10: 提交**

```powershell
git add apps/local/src/core/types.ts apps/local/src/core/repository.ts apps/local/src/storage/memory.ts apps/local/src/storage/sqlite.ts apps/local/src/storage/idb.ts apps/local/src/core/items.ts apps/local/src/core/import.ts apps/local/src/core/service.ts apps/local/src/test/factories.ts apps/local/src/storage/contract.test.ts
git diff --cached --check
git commit -m @'
feat(local): 增加知识树节点存储

变更：Entry 增加 nodeId 与 aiNodeSuggestion；Repository 增加节点 CRUD、按节点计数和列条目；SQLite 新增 nodes 表与可重复执行迁移，IndexedDB 升到 v3。
原因：知识树需要本地持久化节点，并让旧数据无损升级。
验证：pnpm --dir apps/local test -- src/storage/contract.test.ts src/storage/sqlite.test.ts src/storage/idb.test.ts src/core/items.test.ts src/core/import.test.ts；pnpm --dir apps/local build。
风险：迁移只新增表和列，不删除旧数据；回滚需保留旧版本数据库文件，旧代码会忽略新表和新字段。
'@
```

---

## Task 3: 知识树服务

**Files:**
- Create: `apps/local/src/core/tree.ts`
- Test: `apps/local/src/core/tree.test.ts`

- [ ] **Step 1: 写失败测试**

创建 `apps/local/src/core/tree.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../storage/memory';
import { makeEntry } from '../test/factories';
import { TreeService } from './tree';

function setup(): { repo: MemoryRepository; tree: TreeService } {
  const repo = new MemoryRepository();
  let sequence = 0;
  const tree = new TreeService(
    repo,
    () => new Date('2026-12-10T00:00:00.000Z'),
    () => `node-${++sequence}`,
  );
  return { repo, tree };
}

describe('TreeService', () => {
  it('创建最多 3 级节点，拒绝第 4 级和同级重名', async () => {
    const { tree } = setup();
    const tech = await tree.create({ name: ' 技术 ', parentId: null });
    expect(tech.name).toBe('技术');
    expect(tech.origin).toBe('manual');

    const robot = await tree.create({ name: '机器人', parentId: tech.id });
    const control = await tree.create({ name: '控制', parentId: robot.id });
    expect((await tree.listNodes()).map((node) => node.name)).toEqual(['技术', '机器人', '控制']);

    await expect(
      tree.create({ name: '第四级', parentId: control.id }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      tree.create({ name: '技术', parentId: null }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      tree.create({ name: 'AI', parentId: null }),
    ).resolves.toMatchObject({ name: 'AI' });
    await expect(
      tree.create({ name: 'ai', parentId: null }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('重命名与移动，禁止移到自身或后代，禁止超过 3 级', async () => {
    const { tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    const reading = await tree.create({ name: '阅读', parentId: null });
    const robot = await tree.create({ name: '机器人', parentId: tech.id });
    const control = await tree.create({ name: '控制', parentId: robot.id });

    const renamed = await tree.rename(robot.id, '智能机器人');
    expect(renamed.name).toBe('智能机器人');

    await expect(tree.move(tech.id, control.id)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(tree.move(tech.id, reading.id)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(tree.move(robot.id, robot.id)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(tree.move(robot.id, reading.id)).resolves.toMatchObject({
      parentId: reading.id,
    });
    await expect(tree.move('missing', null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('删除节点：有子节点先拦下；有条目时移到父节点或未归类', async () => {
    const { repo, tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    const robot = await tree.create({ name: '机器人', parentId: tech.id });
    const fallback = await tree.create({ name: '待整理', parentId: null });

    await expect(tree.remove(tech.id)).rejects.toMatchObject({ code: 'CONFLICT' });

    await repo.putEntry(makeEntry({ id: 'a', status: 'archived', nodeId: robot.id }));
    await repo.putEntry(makeEntry({ id: 'b', status: 'archived', nodeId: robot.id }));
    await tree.remove(robot.id, { moveEntriesTo: null });
    expect((await repo.getEntry('a'))?.nodeId).toBeNull();
    expect((await repo.getEntry('b'))?.nodeId).toBeNull();
    expect(await repo.getNode(robot.id)).toBeNull();

    const other = await tree.create({ name: '控制', parentId: tech.id });
    await repo.putEntry(makeEntry({ id: 'c', status: 'archived', nodeId: other.id }));
    await tree.remove(other.id, { moveEntriesTo: fallback.id });
    expect((await repo.getEntry('c'))?.nodeId).toBe(fallback.id);
  });

  it('ensurePath 复用已有节点，缺失时以 AI 来源创建', async () => {
    const { tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    await tree.create({ name: '机器人', parentId: tech.id });

    const control = await tree.ensurePath(['技术', '机器人', '控制']);
    expect(control.name).toBe('控制');
    expect(control.origin).toBe('ai');

    const again = await tree.ensurePath(['技术', '机器人', '控制']);
    expect(again.id).toBe(control.id);
    expect(await tree.listNodes()).toHaveLength(3);
    expect(await tree.pathOf(control.id)).toEqual(['技术', '机器人', '控制']);
  });

  it('条目归类只接受已存档条目，重复归类是幂等的', async () => {
    const { repo, tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    await repo.putEntry(makeEntry({ id: 'inbox' }));
    await repo.putEntry(makeEntry({ id: 'archived', status: 'archived' }));

    await expect(tree.assignEntry('inbox', tech.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(tree.assignEntry('archived', 'missing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const first = await tree.assignEntry('archived', tech.id);
    expect(first.nodeId).toBe(tech.id);
    const second = await tree.assignEntry('archived', tech.id);
    expect(second.updatedAt).toBe(first.updatedAt);
    expect((await tree.assignEntry('archived', null)).nodeId).toBeNull();
  });

  it('统计节点条目、未归类和待确认建议，并给出合法移动目标', async () => {
    const { repo, tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    const robot = await tree.create({ name: '机器人', parentId: tech.id });
    const control = await tree.create({ name: '控制', parentId: robot.id });
    const reading = await tree.create({ name: '阅读', parentId: null });

    await repo.putEntry(makeEntry({ id: 'a', status: 'archived', nodeId: robot.id }));
    await repo.putEntry(makeEntry({ id: 'b', status: 'archived', nodeId: null }));
    await repo.putEntry(
      makeEntry({
        id: 'c',
        status: 'archived',
        nodeId: null,
        aiNodeSuggestion: { path: ['技术'], confidence: 0.8, reason: '同主题' },
      }),
    );
    await repo.putEntry(makeEntry({ id: 'd', status: 'inbox', nodeId: robot.id }));

    const listing = await tree.list();
    expect(listing.entryCounts.get(robot.id)).toBe(1);
    expect(listing.unclassifiedCount).toBe(2);
    expect(listing.pendingCount).toBe(1);

    expect((await tree.moveTargets(tech.id)).map((node) => node.id)).toEqual([reading.id]);
    expect(await tree.listPaths()).toEqual(
      expect.arrayContaining(['技术', '技术 / 机器人', '技术 / 机器人 / 控制', '阅读']),
    );
    expect(await tree.listEntries(robot.id)).toHaveLength(1);
    expect(control.id).not.toBe(robot.id);
  });
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm --dir apps/local test -- src/core/tree.test.ts`
Expected: FAIL，报错 `Cannot find module './tree'`。

- [ ] **Step 3: 实现 TreeService**

创建 `apps/local/src/core/tree.ts`：

```ts
import { KnowTreeError, assertNodeName, assertNodePath } from '@knowtree/contract';
import type { Repository } from './repository';
import type { Entry, Node } from './types';

export const MAX_TREE_DEPTH = 3;
export const MAX_AI_PATHS = 200;

export interface TreeListing {
  nodes: Node[];
  entryCounts: Map<string, number>;
  unclassifiedCount: number;
  pendingCount: number;
}

function sameName(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase('zh-CN') === right.trim().toLocaleLowerCase('zh-CN');
}

function toMap(nodes: Node[]): Map<string, Node> {
  return new Map(nodes.map((node) => [node.id, node]));
}

function childrenOf(nodes: Node[]): Map<string, Node[]> {
  const children = new Map<string, Node[]>();
  for (const node of nodes) {
    const key = node.parentId ?? '';
    const list = children.get(key) ?? [];
    list.push(node);
    children.set(key, list);
  }
  return children;
}

/** 契约要求扁平深度优先；仓库只负责同级顺序，这里负责层级展开。 */
function flattenDepthFirst(nodes: Node[]): Node[] {
  const children = childrenOf(nodes);
  const ordered: Node[] = [];
  const seen = new Set<string>();
  const visit = (node: Node) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    ordered.push(node);
    for (const child of children.get(node.id) ?? []) visit(child);
  };
  for (const node of nodes) {
    if (node.parentId === null) visit(node);
  }
  // 数据异常（父节点缺失）时仍要返回全部节点，避免契约客户端丢数据。
  for (const node of nodes) visit(node);
  return ordered;
}

function depthOf(nodes: Map<string, Node>, id: string | null): number {
  let depth = 0;
  let cursor = id;
  const seen = new Set<string>();
  while (cursor !== null) {
    if (seen.has(cursor)) throw new KnowTreeError('CONFLICT', '节点层级出现循环');
    seen.add(cursor);
    const node = nodes.get(cursor);
    if (!node) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    depth += 1;
    cursor = node.parentId;
  }
  return depth;
}

function heightOf(children: Map<string, Node[]>, id: string): number {
  const direct = children.get(id) ?? [];
  if (direct.length === 0) return 1;
  return 1 + Math.max(...direct.map((child) => heightOf(children, child.id)));
}

function buildPath(nodes: Map<string, Node>, node: Node): string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  let cursor: Node | null = node;
  while (cursor !== null) {
    if (seen.has(cursor.id)) throw new KnowTreeError('CONFLICT', '节点层级出现循环');
    seen.add(cursor.id);
    path.unshift(cursor.name);
    const parentId = cursor.parentId;
    cursor = parentId === null ? null : nodes.get(parentId) ?? null;
    if (parentId !== null && cursor === null) {
      throw new KnowTreeError('NOT_FOUND', '节点的上级不存在');
    }
  }
  return path;
}

/**
 * 知识树服务：节点 CRUD、路径复用、条目归类和计数。
 * 所有会改变数据的操作都在写入前完成校验；建议节点不会自动写入条目。
 */
export class TreeService {
  constructor(
    private readonly repo: Repository,
    private readonly clock: () => Date = () => new Date(),
    private readonly idFactory: () => string = () => crypto.randomUUID(),
  ) {}

  async list(): Promise<TreeListing> {
    const [rawNodes, entryCounts, archived] = await Promise.all([
      this.repo.listNodes(),
      this.repo.countEntriesByNode(),
      this.repo.listEntries({ statuses: ['archived'] }),
    ]);
    const unclassified = archived.filter((entry) => entry.nodeId === null);
    return {
      nodes: flattenDepthFirst(rawNodes),
      entryCounts,
      unclassifiedCount: unclassified.length,
      pendingCount: unclassified.filter((entry) => entry.aiNodeSuggestion !== null).length,
    };
  }

  async listNodes(): Promise<Node[]> {
    return flattenDepthFirst(await this.repo.listNodes());
  }

  listEntries(nodeId: string | null): Promise<Entry[]> {
    return this.repo.listEntriesByNode(nodeId);
  }

  async create(input: { name: string; parentId: string | null }): Promise<Node> {
    const all = await this.repo.listNodes();
    return this.createWith(all, input.name, input.parentId, 'manual');
  }

  private async createWith(
    all: Node[],
    rawName: string,
    parentId: string | null,
    origin: Node['origin'],
  ): Promise<Node> {
    const name = assertNodeName(rawName);
    const byId = toMap(all);
    if (parentId !== null) {
      if (!byId.has(parentId)) throw new KnowTreeError('NOT_FOUND', '上级节点不存在');
      if (depthOf(byId, parentId) + 1 > MAX_TREE_DEPTH) {
        throw new KnowTreeError('VALIDATION_FAILED', `知识树最多 ${MAX_TREE_DEPTH} 级`);
      }
    }
    if (all.some((node) => node.parentId === parentId && sameName(node.name, name))) {
      throw new KnowTreeError('CONFLICT', `同级已有同名节点「${name}」`, {
        fields: { name: '同级已有同名节点' },
      });
    }
    const sortOrder =
      all
        .filter((node) => node.parentId === parentId)
        .reduce((max, node) => Math.max(max, node.sortOrder), -1) + 1;
    const timestamp = this.clock().toISOString();
    const node: Node = {
      id: this.idFactory(),
      parentId,
      name,
      sortOrder,
      origin,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.repo.putNode(node);
    return node;
  }

  async rename(id: string, rawName: string): Promise<Node> {
    const all = await this.repo.listNodes();
    const node = toMap(all).get(id);
    if (!node) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    const name = assertNodeName(rawName);
    if (name === node.name) return node;
    if (all.some((item) => item.id !== id && item.parentId === node.parentId && sameName(item.name, name))) {
      throw new KnowTreeError('CONFLICT', `同级已有同名节点「${name}」`, {
        fields: { name: '同级已有同名节点' },
      });
    }
    const updated: Node = { ...node, name, updatedAt: this.clock().toISOString() };
    await this.repo.putNode(updated);
    return updated;
  }

  async move(id: string, parentId: string | null): Promise<Node> {
    const all = await this.repo.listNodes();
    const byId = toMap(all);
    const node = byId.get(id);
    if (!node) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    if (node.parentId === parentId) return node;
    if (parentId === id) {
      throw new KnowTreeError('VALIDATION_FAILED', '不能把节点移到它自己下面');
    }
    if (parentId !== null) {
      if (!byId.has(parentId)) throw new KnowTreeError('NOT_FOUND', '目标上级不存在');
      let cursor: string | null = parentId;
      const seen = new Set<string>();
      while (cursor !== null) {
        if (cursor === id) {
          throw new KnowTreeError('VALIDATION_FAILED', '不能把节点移到它自己的子节点下');
        }
        if (seen.has(cursor)) throw new KnowTreeError('CONFLICT', '节点层级出现循环');
        seen.add(cursor);
        cursor = byId.get(cursor)?.parentId ?? null;
      }
      if (depthOf(byId, parentId) + heightOf(childrenOf(all), id) > MAX_TREE_DEPTH) {
        throw new KnowTreeError('VALIDATION_FAILED', `移动后超过 ${MAX_TREE_DEPTH} 级`);
      }
    }
    if (
      all.some(
        (item) =>
          item.id !== id && item.parentId === parentId && sameName(item.name, node.name),
      )
    ) {
      throw new KnowTreeError('CONFLICT', `目标层级已有同名节点「${node.name}」`);
    }
    const sortOrder =
      all
        .filter((item) => item.parentId === parentId && item.id !== id)
        .reduce((max, item) => Math.max(max, item.sortOrder), -1) + 1;
    const updated: Node = {
      ...node,
      parentId,
      sortOrder,
      updatedAt: this.clock().toISOString(),
    };
    await this.repo.putNode(updated);
    return updated;
  }

  async remove(id: string, options: { moveEntriesTo?: string | null } = {}): Promise<void> {
    const all = await this.repo.listNodes();
    const byId = toMap(all);
    if (!byId.has(id)) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    if (all.some((node) => node.parentId === id)) {
      throw new KnowTreeError('CONFLICT', '先处理子节点，再删除这个节点');
    }
    const target = options.moveEntriesTo ?? null;
    if (target === id) throw new KnowTreeError('VALIDATION_FAILED', '条目不能移到正在删除的节点');
    if (target !== null && !byId.has(target)) {
      throw new KnowTreeError('NOT_FOUND', '目标节点不存在');
    }
    const entries = await this.repo.listEntriesByNode(id);
    if (entries.length > 0) {
      const timestamp = this.clock().toISOString();
      for (const entry of entries) {
        await this.repo.putEntry({ ...entry, nodeId: target, updatedAt: timestamp });
      }
    }
    await this.repo.deleteNode(id);
  }

  async assignEntry(id: string, nodeId: string | null): Promise<Entry> {
    const entry = await this.repo.getEntry(id);
    if (!entry) throw new KnowTreeError('NOT_FOUND', '条目不存在');
    if (entry.status === 'discarded') {
      throw new KnowTreeError('CONFLICT', '已丢弃条目不能归类');
    }
    if (entry.status !== 'archived') {
      throw new KnowTreeError('CONFLICT', '先存档，再放入知识树');
    }
    if (nodeId !== null && !(await this.repo.getNode(nodeId))) {
      throw new KnowTreeError('NOT_FOUND', '节点不存在');
    }
    if (entry.nodeId === nodeId) return entry;
    const updated: Entry = {
      ...entry,
      nodeId,
      updatedAt: this.clock().toISOString(),
    };
    await this.repo.putEntry(updated);
    return updated;
  }

  async ensurePath(path: readonly string[]): Promise<Node> {
    const names = assertNodePath(path);
    let all = await this.repo.listNodes();
    let parentId: string | null = null;
    let current: Node | null = null;
    for (const name of names) {
      let node = all.find((item) => item.parentId === parentId && sameName(item.name, name));
      if (!node) {
        node = await this.createWith(all, name, parentId, 'ai');
        all = [...all, node];
      }
      current = node;
      parentId = node.id;
    }
    if (!current) throw new KnowTreeError('VALIDATION_FAILED', '节点路径不能为空');
    return current;
  }

  async pathOf(nodeId: string): Promise<string[]> {
    const nodes = await this.repo.listNodes();
    const node = toMap(nodes).get(nodeId);
    if (!node) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    return buildPath(toMap(nodes), node);
  }

  /** 发给 AI 的现有路径；超过上限时只保留 1–2 级，避免 prompt 失控。 */
  async listPaths(): Promise<string[]> {
    const nodes = await this.repo.listNodes();
    const byId = toMap(nodes);
    const paths = nodes.map((node) => buildPath(byId, node).join(' / '));
    const limited = paths.length > MAX_AI_PATHS
      ? paths
          .filter((path) => path.split(' / ').length <= 2)
          .sort((left, right) => left.localeCompare(right, 'zh-CN'))
      : paths;
    return limited.slice(0, MAX_AI_PATHS);
  }

  /** 移动选择器可选的目标：排除自身与全部后代。 */
  async moveTargets(nodeId: string): Promise<Node[]> {
    const nodes = await this.repo.listNodes();
    const excluded = new Set<string>([nodeId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of nodes) {
        if (node.parentId !== null && excluded.has(node.parentId) && !excluded.has(node.id)) {
          excluded.add(node.id);
          changed = true;
        }
      }
    }
    return nodes.filter((node) => !excluded.has(node.id));
  }
}
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `pnpm --dir apps/local test -- src/core/tree.test.ts`
Expected: PASS，6 个用例全部通过。

- [ ] **Step 5: 提交**

```powershell
git add apps/local/src/core/tree.ts apps/local/src/core/tree.test.ts
git diff --cached --check
git commit -m @'
feat(local): 实现知识树服务

变更：新增 TreeService，负责 3 级节点 CRUD、同级重名与移动深度校验、路径复用、条目归类和按节点计数。
原因：AI 建议、归档确认和树页面需要同一套规则，不能把校验散落在 UI。
验证：pnpm --dir apps/local test -- src/core/tree.test.ts。
风险：新增纯服务，不改现有调用；回滚为删除 tree.ts 与测试。
'@
```

---

## Task 4: AI 整理返回节点建议

**Files:**
- Modify: `apps/local/src/core/ai.ts`
- Modify: `apps/local/src/core/service.ts:284-310`
- Modify: `apps/local/src/core/service.test.ts:30-40`
- Test: `apps/local/src/core/ai.test.ts`
- Test: `apps/local/src/core/service.test.ts`

- [ ] **Step 1: 写失败测试**

在 `apps/local/src/core/ai.test.ts` 的 `describe('parseAiEnrichment')` 内追加：

```ts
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
```

在 `describe('mockEnrichment')` 内追加：

```ts
  it('模拟 AI 不给节点建议', () => {
    expect(mockEnrichment({ title: '标题', text: '正文' }).node).toBeNull();
  });
```

在 `apps/local/src/core/service.test.ts` 的 `enrichment()` 工厂里补 `node: null`：

```ts
    duplicateHint: null,
    node: null,
    ...overrides,
```

在 `describe('AI 整理')`（或最近的 `applyAiResult` 用例）内追加：

```ts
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
```

> 若 `service.test.ts` 中没有 `describe('AI 整理')`，把该用例放进最外层 `describe('KnowTreeService')` 内；`repo` 与 `createService()` 的返回类型已支持。

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm --dir apps/local test -- src/core/ai.test.ts src/core/service.test.ts`
Expected: FAIL，`node` 不在 `AiEnrichment` / `Entry` 中，或解析结果没有节点。

- [ ] **Step 3: 让本地 AI 委托契约解析**

把 `apps/local/src/core/ai.ts` 整体替换为：

```ts
import {
  AI_MAX_TAGS,
  parseAiEnrichment as parseContractEnrichment,
  sanitizeTags,
  type AiEnrichmentDTO,
} from '@knowtree/contract';
import type { AiSuggestion } from './types';

export const AI_MODEL = 'deepseek-flash';
export { AI_MAX_TAGS, sanitizeTags };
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

export type AiEnrichment = AiEnrichmentDTO;

/** 本地保留 AiError，让既有 UI 与代理的错误分支不需要改类型。 */
export function parseAiEnrichment(value: unknown): AiEnrichment {
  try {
    return parseContractEnrichment(value);
  } catch (error) {
    throw new AiError(
      'AI_INVALID_RESPONSE',
      error instanceof Error ? error.message : 'AI 返回格式不正确',
    );
  }
}

function clip(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('') : value;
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
 * 它永远不改变条目状态，只给建议；也不猜测节点。
 */
export function mockEnrichment(input: { title: string; text: string }): AiEnrichment {
  const body = input.text.replace(/\s+/g, ' ').trim();
  const plain = body || input.title.trim() || '（无内容）';
  const clipped = clip(plain, 110);
  const summary = clipped === plain ? plain : `${clipped}…`;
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
    node: null,
  };
}
```

> `verbatimModuleSyntax` 下 `export { AI_MAX_TAGS }` 重新导出值没有问题；`sanitizeTags` 同理。若 TypeScript 报 “cannot be used as a value because it was exported using export type”，检查导入没有加 `type`。

- [ ] **Step 4: 让服务写入节点建议**

`apps/local/src/core/service.ts` 的 `applyAiResult` 返回对象中、`aiDuplicateHint` 之后加入：

```ts
      aiNodeSuggestion: result.node,
```

不要改 `nodeId`：AI 建议在用户确认前不落树。

- [ ] **Step 5: 运行测试，确认通过**

Run: `pnpm --dir apps/local test -- src/core/ai.test.ts src/core/service.test.ts src/server/ai.test.ts`
Expected: PASS。`server/ai.test.ts` 的旧断言仍应通过；如果失败，检查 `parseAiEnrichment` 是否仍然把契约错误转换成 `AiError`。

- [ ] **Step 6: 提交**

```powershell
git add apps/local/src/core/ai.ts apps/local/src/core/ai.test.ts apps/local/src/core/service.ts apps/local/src/core/service.test.ts
git diff --cached --check
git commit -m @'
feat(local): AI 整理返回节点建议

变更：本地 AI 解析委托给契约包，AiEnrichment 增加 node；applyAiResult 只保存 aiNodeSuggestion，不写 nodeId。
原因：AI 可以建议节点，但必须由用户确认后才能落树。
验证：pnpm --dir apps/local test -- src/core/ai.test.ts src/core/service.test.ts src/server/ai.test.ts。
风险：AI 返回的 node 无效时整条建议按 AI_INVALID_RESPONSE 处理，和现有格式错误一致。
'@
```

---

## Task 5: 本地适配器与契约测试套件

**Files:**
- Create: `packages/contract/src/suite.ts`
- Create: `apps/local/src/adapters/local-api.ts`
- Modify: `packages/contract/src/index.ts`
- Modify: `apps/local/src/core/service.ts:1-27`
- Modify: `apps/local/src/core/service.ts:186-194`
- Test: `apps/local/src/adapters/local-api.test.ts`

- [ ] **Step 1: 写失败测试**

创建 `packages/contract/src/suite.ts`：

```ts
import type { KnowTreeApi } from './api.js';
import { KnowTreeError, type KnowTreeErrorCode } from './errors.js';
import type {
  AiEnrichmentDTO,
  EntryDTO,
  EntrySummaryDTO,
  NodeDTO,
  NodeListDTO,
} from './types.js';

export interface ContractSeedEntry {
  title: string;
  status: 'inbox' | 'archived' | 'discarded';
  nodeId?: string | null;
}

export interface ContractHarness {
  api: KnowTreeApi;
  /** 契约没有 capture/archive 写接口，用例通过宿主自己的入口造数据。 */
  seedEntry(input: ContractSeedEntry): Promise<string>;
}

export interface ContractCase {
  name: string;
  run(harness: ContractHarness): Promise<void>;
}

function fail(message: string): never {
  throw new Error(message);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) fail(message);
}

function equal(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(`${label}: 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
}

async function expectCode(
  run: () => Promise<unknown>,
  code: KnowTreeErrorCode,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof KnowTreeError) {
      assert(error.code === code, `期望 ${code}，实际 ${error.code}`);
      return;
    }
    const record = error as { code?: unknown };
    assert(record?.code === code, `期望 ${code}，实际 ${JSON.stringify(error)}`);
    return;
  }
  fail(`期望抛出 ${code}，实际成功`);
}

function ids(entries: EntrySummaryDTO[]): string[] {
  return entries.map((entry) => entry.id);
}

export function contractCases(): ContractCase[] {
  return [
    {
      name: '空树与空条目',
      async run({ api }) {
        equal(await api.nodes.list(), { nodes: [], unclassifiedCount: 0 }, '空节点列表');
        equal(await api.entries.list({ status: 'archived' }), [], '空档案列表');
      },
    },
    {
      name: '节点 CRUD、同级重名与 3 级限制',
      async run({ api }) {
        const tech = await api.nodes.create({ name: '技术', parentId: null });
        const robot = await api.nodes.create({ name: '机器人', parentId: tech.id });
        const control = await api.nodes.create({ name: '控制', parentId: robot.id });

        const listed = await api.nodes.list();
        equal(listed.nodes.map((node) => node.name), ['技术', '机器人', '控制'], '节点顺序');
        equal(
          listed.nodes.map((node) => node.entryCount),
          [0, 0, 0],
          '空节点计数',
        );
        equal(listed.unclassifiedCount, 0, '未归类计数');

        await expectCode(
          () => api.nodes.create({ name: '第四级', parentId: control.id }),
          'VALIDATION_FAILED',
        );
        await expectCode(
          () => api.nodes.create({ name: '技术', parentId: null }),
          'CONFLICT',
        );
        await expectCode(
          () => api.nodes.create({ name: '   ', parentId: null }),
          'VALIDATION_FAILED',
        );

        const renamed = await api.nodes.rename(robot.id, '智能机器人');
        assert(renamed.name === '智能机器人', '重命名没有生效');

        const moved = await api.nodes.move(control.id, null);
        assert(moved.parentId === null, '移动没有生效');
        await expectCode(() => api.nodes.move(tech.id, robot.id), 'VALIDATION_FAILED');
        await api.nodes.remove(control.id);
        equal(
          (await api.nodes.list()).nodes.map((node) => node.name),
          ['技术', '智能机器人'],
          '删除叶子节点',
        );
      },
    },
    {
      name: '删除节点前先处理子节点，条目按选择迁移',
      async run({ api, seedEntry }) {
        const root = await api.nodes.create({ name: '技术', parentId: null });
        const child = await api.nodes.create({ name: '机器人', parentId: root.id });
        const entryId = await seedEntry({
          title: '焊接机器人',
          status: 'archived',
          nodeId: child.id,
        });

        const listing = await api.nodes.list();
        equal(
          listing.nodes.find((node) => node.id === child.id)?.entryCount,
          1,
          '节点直接条目计数',
        );

        await expectCode(() => api.nodes.remove(root.id), 'CONFLICT');
        await api.nodes.remove(child.id, { moveEntriesTo: null });
        const entry = await api.entries.get(entryId);
        assert(entry.nodeId === null, '删除节点后条目应回到未归类');
      },
    },
    {
      name: '条目筛选、分页与归档状态',
      async run({ api, seedEntry }) {
        const tech = await api.nodes.create({ name: '技术', parentId: null });
        const child = await api.nodes.create({ name: '机器人', parentId: tech.id });
        const robotId = await seedEntry({
          title: '焊接机器人方案',
          status: 'archived',
          nodeId: tech.id,
        });
        const controlId = await seedEntry({
          title: '控制手册',
          status: 'archived',
          nodeId: child.id,
        });
        const looseId = await seedEntry({
          title: '随手记',
          status: 'archived',
          nodeId: null,
        });
        const inboxId = await seedEntry({
          title: '收件箱草稿',
          status: 'inbox',
          nodeId: null,
        });

        equal(ids(await api.entries.list({ status: 'archived' })).sort(), [
          robotId,
          controlId,
          looseId,
        ].sort(), '全部档案');
        equal(
          ids(await api.entries.list({ status: 'archived', nodeId: tech.id })),
          [robotId],
          '按节点过滤',
        );
        equal(
          ids(await api.entries.list({ status: 'archived', nodeId: null })),
          [looseId],
          '未归类过滤',
        );
        equal(
          ids(await api.entries.list({ status: 'archived', query: '焊接' })),
          [robotId],
          '关键字过滤',
        );
        equal(ids(await api.entries.list({ status: 'inbox' })), [inboxId], '状态过滤');

        const first = await api.entries.list({ status: 'archived', limit: 1, offset: 0 });
        const second = await api.entries.list({ status: 'archived', limit: 1, offset: 1 });
        equal(first.length, 1, 'limit 生效');
        equal(second.length, 1, 'offset 生效');
        assert(first[0]?.id !== second[0]?.id, '分页不应重复同一条');

        const listing = await api.nodes.list();
        equal(listing.unclassifiedCount, 1, '未归类计数');
        equal(
          listing.nodes.find((node) => node.id === tech.id)?.entryCount,
          1,
          '技术节点直接计数',
        );
      },
    },
    {
      name: '条目归类：只接受已归档，缺失资源返回 NOT_FOUND',
      async run({ api, seedEntry }) {
        const node = await api.nodes.create({ name: '技术', parentId: null });
        const entryId = await seedEntry({
          title: '已归档',
          status: 'archived',
          nodeId: null,
        });

        const assigned = await api.entries.assignNode(entryId, node.id);
        assert(assigned.nodeId === node.id, '归类没有返回 nodeId');
        assert((await api.entries.get(entryId)).nodeId === node.id, '归类没有持久化');

        await expectCode(() => api.entries.assignNode(entryId, 'missing'), 'NOT_FOUND');
        const inboxId = await seedEntry({ title: '未归档', status: 'inbox' });
        await expectCode(() => api.entries.assignNode(inboxId, node.id), 'CONFLICT');
        await expectCode(() => api.entries.assignNode('missing', node.id), 'NOT_FOUND');

        const cleared = await api.entries.assignNode(entryId, null);
        assert(cleared.nodeId === null, '取消归类没有生效');

        await expectCode(() => api.entries.get('missing'), 'NOT_FOUND');
        await expectCode(() => api.nodes.rename('missing', 'x'), 'NOT_FOUND');
        await expectCode(() => api.nodes.move('missing', null), 'NOT_FOUND');
        await expectCode(() => api.nodes.remove('missing'), 'NOT_FOUND');
      },
    },
    {
      name: 'AI 状态与建议结构，建议不自动落树',
      async run({ api, seedEntry }) {
        const status = await api.ai.status();
        assert(typeof status.configured === 'boolean', 'configured 应为布尔值');
        assert(typeof status.model === 'string' && status.model.length > 0, 'model 不能为空');
        assert(typeof status.baseUrl === 'string', 'baseUrl 应为字符串');
        assert(status.mode === 'real' || status.mode === 'mock', 'mode 无效');

        const entryId = await seedEntry({
          title: 'AI 整理目标',
          status: 'archived',
          nodeId: null,
        });
        const result: AiEnrichmentDTO = await api.ai.enrich({
          title: 'AI 整理目标',
          text: '正文',
          sourceType: 'text',
          tree: ['技术'],
        });
        assert(typeof result.summary === 'string', 'summary 应为字符串');
        assert(Array.isArray(result.tags), 'tags 应为数组');
        assert(
          result.valueScore >= 0 && result.valueScore <= 1,
          'valueScore 应在 0–1',
        );
        assert(
          ['archive', 'review', 'discard', 'unsure'].includes(result.suggestedAction),
          'suggestedAction 无效',
        );
        assert(typeof result.reason === 'string', 'reason 应为字符串');
        if (result.node) {
          assert(result.node.path.length >= 1 && result.node.path.length <= 3, '节点路径应为 1–3 段');
        }
        const stored: EntryDTO = await api.entries.get(entryId);
        assert(stored.nodeId === null, 'AI 建议不能自动写入 nodeId');
      },
    },
  ];
}

/** 让 Vitest / node:test 共用同一套用例，宿主只负责注册。 */
export function runContractSuite(
  createHarness: () => Promise<ContractHarness>,
  register: (name: string, run: () => Promise<void>) => void,
): void {
  for (const testCase of contractCases()) {
    register(testCase.name, async () => {
      await testCase.run(await createHarness());
    });
  }
}
```

创建 `apps/local/src/adapters/local-api.test.ts`：

```ts
import { describe, it } from 'vitest';
import { runContractSuite } from '@knowtree/contract';
import type { AiEnrichmentDTO, AiStatusDTO } from '@knowtree/contract';
import { KnowTreeService } from '../core/service';
import { TreeService } from '../core/tree';
import { MemoryRepository } from '../storage/memory';
import { createLocalApi, type LocalAiPort } from './local-api';

function createHarness() {
  const repo = new MemoryRepository();
  let tick = 0;
  const clock = () =>
    new Date(Date.parse('2026-12-10T00:00:00.000Z') + tick++ * 1_000);
  const service = new KnowTreeService(repo, clock, () => 0.5, () => crypto.randomUUID());
  const tree = new TreeService(repo, clock, () => crypto.randomUUID());
  const enrichment: AiEnrichmentDTO = {
    summary: '摘要',
    tags: ['测试'],
    valueScore: 0.5,
    suggestedAction: 'review',
    reason: '契约测试',
    duplicateHint: null,
    node: null,
  };
  const status: AiStatusDTO = {
    configured: false,
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com',
    mode: 'mock',
  };
  const ai: LocalAiPort = {
    async status() {
      return status;
    },
    async enrich() {
      return enrichment;
    },
  };
  const api = createLocalApi({ service, tree, ai });

  return {
    api,
    async seedEntry(input: {
      title: string;
      status: 'inbox' | 'archived' | 'discarded';
      nodeId?: string | null;
    }): Promise<string> {
      const entry = await service.capture({
        title: input.title,
        content: `${input.title} 的正文`,
      });
      if (input.status === 'archived') {
        await service.archiveEntry(entry.id);
        if (input.nodeId !== undefined) {
          await tree.assignEntry(entry.id, input.nodeId);
        }
      } else if (input.status === 'discarded') {
        await service.discardEntry(entry.id);
      }
      return entry.id;
    },
  };
}

describe('KnowTreeApi 本地适配器契约', () => {
  runContractSuite(createHarness, (name, run) => {
    it(name, run);
  });
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm --dir apps/local test -- src/adapters/local-api.test.ts`
Expected: FAIL，报错 `Cannot find module './local-api'` 或 `runContractSuite` 未导出。

- [ ] **Step 3: 给服务增加查询入口**

`apps/local/src/core/service.ts` 顶部类型导入加入 `EntryStatus`：

```ts
import type {
  CaptureInput,
  Entry,
  EntryStatus,
  ImportResult,
  Review,
  ReviewStatus,
  ReviewView,
  Settings,
  Stats,
} from './types';
```

在 `searchArchive` 后面加入：

```ts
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
    const filtered = Object.hasOwn(filter, 'nodeId')
      ? entries.filter((entry) => entry.nodeId === filter.nodeId)
      : entries;
    const offset = Math.max(0, Math.floor(filter.offset ?? 0));
    const limit = Math.min(200, Math.max(0, Math.floor(filter.limit ?? 200)));
    return [...filtered]
      .sort((left, right) => right.savedAt.localeCompare(left.savedAt))
      .slice(offset, offset + limit);
  }
```

- [ ] **Step 4: 实现本地适配器**

创建 `apps/local/src/adapters/local-api.ts`：

```ts
import { KnowTreeError } from '@knowtree/contract';
import type {
  AiEnrichInputDTO,
  AiEnrichmentDTO,
  AiStatusDTO,
  EntryDTO,
  EntryFilterDTO,
  EntrySummaryDTO,
  KnowTreeApi,
  NodeDTO,
} from '@knowtree/contract';
import type { KnowTreeService } from '../core/service';
import type { TreeService } from '../core/tree';
import type { Entry, Node } from '../core/types';

export interface LocalAiPort {
  status(): Promise<AiStatusDTO>;
  enrich(input: AiEnrichInputDTO): Promise<AiEnrichmentDTO>;
}

export interface LocalApiDeps {
  service: Pick<KnowTreeService, 'getEntry' | 'queryEntries'>;
  tree: Pick<
    TreeService,
    'list' | 'create' | 'rename' | 'move' | 'remove' | 'assignEntry'
  >;
  ai: LocalAiPort;
}

function toNode(node: Node, entryCount: number): NodeDTO {
  return {
    id: node.id,
    parentId: node.parentId,
    name: node.name,
    sortOrder: node.sortOrder,
    origin: node.origin,
    entryCount,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
  };
}

function toSummary(entry: Entry): EntrySummaryDTO {
  return {
    id: entry.id,
    title: entry.title,
    summary: entry.aiSummary,
    tags: [...entry.aiTags],
    status: entry.status,
    nodeId: entry.nodeId,
    sourceUrl: entry.sourceUrl,
    sourceType: entry.sourceType,
    savedAt: entry.savedAt,
    updatedAt: entry.updatedAt,
  };
}

function toEntry(entry: Entry): EntryDTO {
  return {
    ...toSummary(entry),
    content: entry.content,
    previewHtml: entry.previewHtml,
    captureType: entry.captureType,
    aiStatus: entry.aiStatus,
    aiScore: entry.aiScore,
    aiSuggestion: entry.aiSuggestion,
    aiReason: entry.aiReason,
    aiNodeSuggestion: entry.aiNodeSuggestion,
    archivedAt: entry.archivedAt,
    reviewExcluded: entry.reviewExcluded,
  };
}

export function createLocalApi(deps: LocalApiDeps): KnowTreeApi {
  async function withCount(node: Node): Promise<NodeDTO> {
    const listing = await deps.tree.list();
    return toNode(node, listing.entryCounts.get(node.id) ?? 0);
  }

  return {
    nodes: {
      async list() {
        const listing = await deps.tree.list();
        return {
          nodes: listing.nodes.map((node) =>
            toNode(node, listing.entryCounts.get(node.id) ?? 0),
          ),
          unclassifiedCount: listing.unclassifiedCount,
        };
      },
      async create(input) {
        return withCount(await deps.tree.create(input));
      },
      async rename(id, name) {
        return withCount(await deps.tree.rename(id, name));
      },
      async move(id, parentId) {
        return withCount(await deps.tree.move(id, parentId));
      },
      async remove(id, options) {
        await deps.tree.remove(id, options);
      },
    },
    entries: {
      async list(filter: EntryFilterDTO) {
        return (await deps.service.queryEntries(filter)).map(toSummary);
      },
      async get(id) {
        const entry = await deps.service.getEntry(id);
        if (!entry) throw new KnowTreeError('NOT_FOUND', '条目不存在');
        return toEntry(entry);
      },
      async assignNode(id, nodeId) {
        return toEntry(await deps.tree.assignEntry(id, nodeId));
      },
    },
    ai: {
      status() {
        return deps.ai.status();
      },
      enrich(input) {
        return deps.ai.enrich(input);
      },
    },
  };
}
```

- [ ] **Step 5: 导出测试套件并运行**

`packages/contract/src/index.ts` 增加：

```ts
export * from './suite.js';
```

Run: `pnpm --dir apps/local test -- src/adapters/local-api.test.ts`
Expected: PASS，6 个契约用例全部通过。

- [ ] **Step 6: 提交**

```powershell
git add packages/contract/src/suite.ts packages/contract/src/index.ts apps/local/src/adapters/local-api.ts apps/local/src/adapters/local-api.test.ts apps/local/src/core/service.ts
git diff --cached --check
git commit -m @'
feat(local): 增加本地接口适配器

变更：新增 KnowTreeApi 的本地实现和 6 条框架无关契约用例；服务层增加 queryEntries 统一状态、节点、关键字与分页查询。
原因：HTML 与本地客户端必须用同一套接口语义，契约测试要在两种实现上复用。
验证：pnpm --dir apps/local test -- src/adapters/local-api.test.ts。
风险：只新增适配器与查询方法，现有调用不变；回滚为删除适配器与 suite 导出。
'@
```

---

## Task 6: Rust 原生 AI 配置与设置页表单

**Files:**
- Modify: `apps/local/src-tauri/Cargo.toml`
- Create: `apps/local/src-tauri/src/ai/mod.rs`
- Create: `apps/local/src-tauri/src/ai/config.rs`
- Create: `apps/local/src-tauri/src/ai/client.rs`
- Modify: `apps/local/src-tauri/src/main.rs:1-25`
- Create: `apps/local/src/platform/ai-config.ts`
- Modify: `apps/local/src/views/settings.ts:41-52`
- Modify: `apps/local/src/views/settings.ts:151-186`
- Modify: `apps/local/src/main.ts:7-17`
- Modify: `apps/local/src/main.ts:53-57`
- Modify: `apps/local/src/main.ts:242-255`
- Modify: `apps/local/src/main.ts:370-404`
- Modify: `apps/local/src/main.ts:689-705`
- Modify: `apps/local/src/main.ts:739-811`
- Modify: `apps/local/src/style.css:4306-4342`
- Test: `apps/local/src/views/views.test.ts:469-487`

- [ ] **Step 1: 加 Rust 依赖并实现配置模块**

`apps/local/src-tauri/Cargo.toml` 的 `[dependencies]` 追加：

```toml
keyring = { version = "3", features = ["windows-native"] }
reqwest = { version = "0.12", default-features = false, features = ["json", "rustls-tls"] }
chrono = { version = "0.4", default-features = false, features = ["clock"] }
```

创建 `apps/local/src-tauri/src/ai/config.rs`：

```rust
//! AI 配置：Key 只进 Windows 凭据管理器，其余字段进应用配置目录。

use std::fs;
use std::path::{Path, PathBuf};

use keyring::Entry;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const CONFIG_FILE: &str = "ai-config.json";
const KEYRING_SERVICE: &str = "knowtree.local";
const KEYRING_USER: &str = "ai";
pub const DEFAULT_BASE_URL: &str = "https://api.deepseek.com";
pub const DEFAULT_MODEL: &str = "deepseek-flash";

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiConfigFile {
    #[serde(default)]
    base_url: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    last_tested_at: Option<String>,
}

impl Default for AiConfigFile {
    fn default() -> Self {
        Self {
            base_url: DEFAULT_BASE_URL.to_string(),
            model: DEFAULT_MODEL.to_string(),
            last_tested_at: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfigView {
    pub configured: bool,
    pub base_url: String,
    pub model: String,
    pub masked_key: Option<String>,
    pub last_tested_at: Option<String>,
    pub mode: String,
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join(CONFIG_FILE))
        .map_err(|error| format!("无法定位 AI 配置目录：{error}"))
}

fn read_config(path: &Path) -> AiConfigFile {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str::<AiConfigFile>(&text).ok())
        .map(normalize)
        .unwrap_or_default()
}

fn write_config(path: &Path, config: &AiConfigFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("无法创建 AI 配置目录：{error}"))?;
    }
    let text =
        serde_json::to_string_pretty(config).map_err(|error| format!("无法序列化 AI 配置：{error}"))?;
    fs::write(path, text).map_err(|error| format!("无法写入 AI 配置：{error}"))
}

fn normalize(mut config: AiConfigFile) -> AiConfigFile {
    let base_url = config.base_url.trim().trim_end_matches('/');
    config.base_url = if base_url.is_empty() {
        DEFAULT_BASE_URL.to_string()
    } else {
        base_url.to_string()
    };
    let model = config.model.trim();
    config.model = if model.is_empty() {
        DEFAULT_MODEL.to_string()
    } else {
        model.to_string()
    };
    config
}

pub fn validate_base_url(value: &str) -> Result<String, String> {
    let trimmed = value.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Base URL 不能为空".to_string());
    }
    let scheme = if trimmed.starts_with("https://") {
        "https"
    } else if trimmed.starts_with("http://") {
        "http"
    } else {
        return Err("Base URL 必须以 https:// 开头".to_string());
    };
    if trimmed.chars().any(char::is_whitespace) {
        return Err("Base URL 不能包含空格".to_string());
    }
    if trimmed.len() > 500 {
        return Err("Base URL 过长".to_string());
    }
    let rest = trimmed
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or_default();
    let authority = rest.split('/').next().unwrap_or_default();
    let host = authority
        .rsplit('@')
        .next()
        .unwrap_or(authority)
        .split(':')
        .next()
        .unwrap_or_default();
    if host.is_empty() {
        return Err("Base URL 缺少主机名".to_string());
    }
    if scheme == "http" && host != "localhost" && host != "127.0.0.1" {
        return Err("只允许 https://，本地地址可使用 http://localhost 或 http://127.0.0.1".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn validate_model(value: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err("模型名不能为空".to_string());
    }
    if trimmed.len() > 120 {
        return Err("模型名过长".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn mask_secret(secret: &str) -> String {
    let chars: Vec<char> = secret.chars().collect();
    if chars.len() <= 8 {
        return "****".to_string();
    }
    let prefix: String = chars.iter().take(3).collect();
    let suffix: String = chars.iter().rev().take(4).rev().collect();
    format!("{prefix}****{suffix}")
}

fn keyring_entry() -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|error| format!("无法访问 Windows 凭据管理器：{error}"))
}

pub fn read_key() -> Result<Option<String>, String> {
    match keyring_entry()?.get_password() {
        Ok(secret) if !secret.trim().is_empty() => Ok(Some(secret)),
        Ok(_) => Ok(None),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!("无法读取 AI Key：{error}")),
    }
}

pub fn write_key(secret: &str) -> Result<(), String> {
    keyring_entry()?
        .set_password(secret)
        .map_err(|error| format!("无法保存 AI Key：{error}"))
}

pub fn clear_key() -> Result<(), String> {
    match keyring_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("无法清除 AI Key：{error}")),
    }
}

fn view(config: &AiConfigFile, key: Option<&str>) -> AiConfigView {
    let configured = key.is_some();
    AiConfigView {
        configured,
        base_url: config.base_url.clone(),
        model: config.model.clone(),
        masked_key: key.map(mask_secret),
        last_tested_at: config.last_tested_at.clone(),
        mode: if configured { "real" } else { "mock" }.to_string(),
    }
}

pub fn load(app: &AppHandle) -> Result<AiConfigView, String> {
    let config = read_config(&config_path(app)?);
    let key = read_key()?;
    Ok(view(&config, key.as_deref()))
}

pub fn save(
    app: &AppHandle,
    base_url: &str,
    model: &str,
    api_key: Option<&str>,
) -> Result<AiConfigView, String> {
    let base_url = validate_base_url(base_url)?;
    let model = validate_model(model)?;
    let path = config_path(app)?;
    let previous = read_config(&path);

    if let Some(secret) = api_key.map(str::trim).filter(|value| !value.is_empty()) {
        write_key(secret)?;
    }

    let config = AiConfigFile {
        base_url,
        model,
        last_tested_at: previous.last_tested_at,
    };
    write_config(&path, &config)?;
    let key = read_key()?;
    Ok(view(&config, key.as_deref()))
}

pub fn clear(app: &AppHandle) -> Result<AiConfigView, String> {
    clear_key()?;
    let path = config_path(app)?;
    let mut config = read_config(&path);
    config.last_tested_at = None;
    write_config(&path, &config)?;
    Ok(view(&config, None))
}

pub fn mark_tested(app: &AppHandle, tested_at: &str) -> Result<AiConfigView, String> {
    let path = config_path(app)?;
    let mut config = read_config(&path);
    config.last_tested_at = Some(tested_at.to_string());
    write_config(&path, &config)?;
    let key = read_key()?;
    Ok(view(&config, key.as_deref()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "knowtree-ai-{}-{name}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn masks_keys_without_exposing_the_middle() {
        assert_eq!(mask_secret("sk-1234567890abcd"), "sk-****abcd");
        assert_eq!(mask_secret("short"), "****");
        assert_eq!(mask_secret("12345678"), "****");
    }

    #[test]
    fn validates_and_normalizes_base_url() {
        assert_eq!(
            validate_base_url(" https://api.deepseek.com/ ").unwrap(),
            "https://api.deepseek.com"
        );
        assert!(validate_base_url("api.deepseek.com").is_err());
        assert!(validate_base_url("ftp://api.deepseek.com").is_err());
        assert!(validate_base_url("https://api deepseek.com").is_err());
        assert!(validate_base_url("http://api.deepseek.com").is_err());
        assert!(validate_base_url("http://localhost:11434").is_ok());
        assert!(validate_base_url("http://127.0.0.1:8080/v1").is_ok());
        assert!(validate_base_url("https://example.com").is_ok());
    }

    #[test]
    fn empty_config_falls_back_to_defaults() {
        let config = normalize(AiConfigFile {
            base_url: "  ".to_string(),
            model: "".to_string(),
            last_tested_at: None,
        });
        assert_eq!(config.base_url, DEFAULT_BASE_URL);
        assert_eq!(config.model, DEFAULT_MODEL);
    }

    #[test]
    fn round_trips_config_file() {
        let root = temp_dir("config");
        let path = root.join(CONFIG_FILE);
        let config = AiConfigFile {
            base_url: "https://example.com".to_string(),
            model: "demo-model".to_string(),
            last_tested_at: Some("2026-12-10T08:00:00Z".to_string()),
        };

        write_config(&path, &config).unwrap();
        let read = read_config(&path);

        assert_eq!(read.base_url, "https://example.com");
        assert_eq!(read.model, "demo-model");
        assert_eq!(read.last_tested_at.as_deref(), Some("2026-12-10T08:00:00Z"));

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn broken_config_falls_back_to_defaults() {
        let root = temp_dir("broken");
        let path = root.join(CONFIG_FILE);
        fs::write(&path, b"{not json").unwrap();

        let read = read_config(&path);

        assert_eq!(read.base_url, DEFAULT_BASE_URL);
        assert_eq!(read.model, DEFAULT_MODEL);

        fs::remove_dir_all(root).unwrap();
    }
}
```

创建 `apps/local/src-tauri/src/ai/client.rs`：

```rust
//! 只负责连通性测试；真正的整理请求在 Task 7 的 enrich 模块里。

use std::time::Duration;

use serde_json::json;

pub async fn test_connection(base_url: &str, model: &str, api_key: &str) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|error| format!("无法创建网络客户端：{error}"))?;

    let response = client
        .post(format!("{base_url}/chat/completions"))
        .bearer_auth(api_key)
        .json(&json!({
            "model": model,
            "messages": [{ "role": "user", "content": "ping" }],
            "max_tokens": 1,
            "stream": false
        }))
        .send()
        .await
        .map_err(|error| {
            if error.is_timeout() {
                "连接超时，请检查 Base URL 与网络".to_string()
            } else {
                format!("无法连接 AI 接口：{error}")
            }
        })?;

    match response.status().as_u16() {
        200..=299 => Ok(()),
        401 | 403 => Err("API Key 无效或没有该模型的权限".to_string()),
        404 => Err("接口地址或模型不存在，请检查 Base URL 与模型名".to_string()),
        429 => Err("请求过于频繁或额度不足，请稍后再试".to_string()),
        status => Err(format!("AI 接口返回 HTTP {status}")),
    }
}
```

创建 `apps/local/src-tauri/src/ai/mod.rs`：

```rust
pub mod client;
pub mod config;

use chrono::Utc;
use serde::Serialize;
use tauri::AppHandle;

#[tauri::command]
pub fn ai_config_get(app: AppHandle) -> Result<config::AiConfigView, String> {
    config::load(&app)
}

#[tauri::command]
pub fn ai_config_save(
    app: AppHandle,
    base_url: String,
    model: String,
    api_key: Option<String>,
) -> Result<config::AiConfigView, String> {
    config::save(&app, &base_url, &model, api_key.as_deref())
}

#[tauri::command]
pub fn ai_config_clear(app: AppHandle) -> Result<config::AiConfigView, String> {
    config::clear(&app)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestResult {
    pub message: String,
    pub config: config::AiConfigView,
}

#[tauri::command]
pub async fn ai_test(
    app: AppHandle,
    base_url: String,
    model: String,
    api_key: Option<String>,
) -> Result<AiTestResult, String> {
    let base_url = config::validate_base_url(&base_url)?;
    let model = config::validate_model(&model)?;
    let provided_key = api_key
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let key = match provided_key.as_deref() {
        Some(value) => value.to_string(),
        None => config::read_key()?.ok_or_else(|| "还没有保存 API Key".to_string())?,
    };

    client::test_connection(&base_url, &model, &key).await?;
    config::save(&app, &base_url, &model, provided_key.as_deref())?;
    let tested_at = Utc::now().to_rfc3339();
    let config = config::mark_tested(&app, &tested_at)?;

    Ok(AiTestResult {
        message: "连接成功，配置已保存".to_string(),
        config,
    })
}
```

`apps/local/src-tauri/src/main.rs` 顶部改为：

```rust
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai;
mod storage;
```

并把 `invoke_handler` 改为：

```rust
        .invoke_handler(tauri::generate_handler![
            storage::storage_location,
            storage::set_storage_dir,
            ai::ai_config_get,
            ai::ai_config_save,
            ai::ai_config_clear,
            ai::ai_test
        ])
```

- [ ] **Step 2: 运行 Rust 测试**

Run: `cargo test --manifest-path apps/local/src-tauri/Cargo.toml`
Expected: PASS；`ai::config::tests` 5 条测试通过。首次编译会下载 `keyring`、`reqwest`、`chrono`，耗时较长。

- [ ] **Step 3: 写前端平台封装**

创建 `apps/local/src/platform/ai-config.ts`：

```ts
import { invoke } from '@tauri-apps/api/core';

export interface AiConfigView {
  configured: boolean;
  baseUrl: string;
  model: string;
  maskedKey: string | null;
  lastTestedAt: string | null;
  mode: 'real' | 'mock';
}

export interface AiConfigInput {
  baseUrl: string;
  model: string;
  apiKey?: string;
}

export interface AiTestResult {
  message: string;
  config: AiConfigView;
}

function args(input: AiConfigInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    baseUrl: input.baseUrl,
    model: input.model,
  };
  if (input.apiKey) payload.apiKey = input.apiKey;
  return payload;
}

export function getAiConfig(): Promise<AiConfigView> {
  return invoke<AiConfigView>('ai_config_get');
}

export function saveAiConfig(input: AiConfigInput): Promise<AiConfigView> {
  return invoke<AiConfigView>('ai_config_save', args(input));
}

export function clearAiConfig(): Promise<AiConfigView> {
  return invoke<AiConfigView>('ai_config_clear');
}

export function testAiConnection(input: AiConfigInput): Promise<AiTestResult> {
  return invoke<AiTestResult>('ai_test', args(input));
}
```

- [ ] **Step 4: 先写设置页测试，确认失败**

在 `apps/local/src/views/views.test.ts` 的 `shows the AI mode and consent actions` 后面加：

```ts
  it('renders the desktop AI config form with a masked key', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: emptyStats,
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: true,
      isDesktop: true,
      storageLocation: null,
      page: 'ai',
      storageUsage: null,
      version: 'v0.1.0',
      aiConfig: {
        configured: true,
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-flash',
        maskedKey: 'sk-****abcd',
        lastTestedAt: '2026-12-10T08:00:00Z',
        mode: 'real',
      },
    });

    expect(html).toContain('data-form="ai-config"');
    expect(html).toContain('name="apiKey"');
    expect(html).toContain('name="baseUrl"');
    expect(html).toContain('name="model"');
    expect(html).toContain('sk-****abcd');
    expect(html).toContain('data-action="test-ai-config"');
    expect(html).toContain('data-action="clear-ai-config"');
    expect(html).toContain('Windows 凭据管理器');
    expect(html).not.toContain('sk-real-secret');
  });
```

Run: `pnpm --dir apps/local test -- src/views/views.test.ts`
Expected: FAIL，`aiConfig` 不是 `SettingsViewInput` 的字段，桌面 AI 页也没有配置表单。

- [ ] **Step 5: 实现设置页表单**

`apps/local/src/views/settings.ts` 在 `SettingsViewInput` 前加：

```ts
export interface AiConfigForm {
  configured: boolean;
  baseUrl: string;
  model: string;
  maskedKey: string | null;
  lastTestedAt: string | null;
  mode: 'real' | 'mock';
}
```

`SettingsViewInput` 末尾加：

```ts
  aiConfig?: AiConfigForm | null;
```

把 `aiPage` 整体替换为：

```ts
function aiPage(input: SettingsViewInput): string {
  const { settings } = input;
  const aiError = input.aiError ?? settings.aiLastError;
  const config = input.aiConfig ?? null;
  const desktop = input.isDesktop;
  const statusText = desktop
    ? config
      ? config.configured
        ? `真实 AI · ${config.model}`
        : '未配置'
      : '检查中'
    : aiStateText(input.aiStatus);
  const statusClass = desktop
    ? config?.configured
      ? 'is-real'
      : 'is-mock'
    : aiStateClass(input.aiStatus);
  const keyPlaceholder = config?.configured
    ? `已保存 ${config.maskedKey ?? '****'}，留空表示不修改`
    : 'sk-...';
  const configForm = desktop
    ? `<form class="settings-list" data-form="ai-config">
      <section class="settings-group">
        <label class="settings-control settings-control--stack">
          <span class="settings-row__label">API Key</span>
          <input name="apiKey" type="password" autocomplete="off" placeholder="${escapeHtml(keyPlaceholder)}">
        </label>
        <label class="settings-control settings-control--stack">
          <span class="settings-row__label">Base URL</span>
          <input name="baseUrl" type="url" required value="${escapeHtml(config?.baseUrl ?? 'https://api.deepseek.com')}">
        </label>
        <label class="settings-control settings-control--stack">
          <span class="settings-row__label">模型</span>
          <input name="model" type="text" required value="${escapeHtml(config?.model ?? 'deepseek-flash')}">
        </label>
        <div class="settings-row">
          <span class="settings-row__label">最近测试</span>
          <span class="settings-row__value">${config?.lastTestedAt ? escapeHtml(formatDateTime(config.lastTestedAt)) : '尚未测试'}</span>
        </div>
        <button class="settings-row" type="submit">
          <span class="settings-row__label">保存配置</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
        <button class="settings-row" type="button" data-action="test-ai-config">
          <span class="settings-row__label">测试连接</span>
          <span class="settings-row__value">成功后保存当前配置</span>
        </button>
        <button class="settings-row" type="button" data-action="clear-ai-config">
          <span class="settings-row__label">清除 Key</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
      </section>
      <p class="settings-group__hint">Key 只存本机 Windows 凭据管理器，不上传、不导出、不进入日志；请求由本机直连上面的接口。</p>
    </form>`
    : '';

  return `<section class="view view--settings">
    ${subpageHead('AI 整理')}
    <form class="settings-list" data-form="settings">
      <section class="settings-group">
        <label class="settings-control">
          <span class="settings-row__label">启用 AI 整理</span>
          <span class="switch">
            <input type="checkbox" name="aiEnabled" ${settings.aiEnabled ? 'checked' : ''}>
            <span class="switch-track" aria-hidden="true"></span>
          </span>
        </label>
        <div class="settings-row">
          <span class="settings-row__label">状态</span>
          <span class="settings-row__value ${statusClass}">${escapeHtml(statusText)}</span>
        </div>
        <div class="settings-row">
          <span class="settings-row__label">授权</span>
          <span class="settings-row__value">${settings.aiConsentAt ? `已同意 · ${formatDateTime(settings.aiConsentAt)}` : '首次使用真实 AI 时需确认'}</span>
        </div>
        ${settings.aiConsentAt ? `<button class="settings-row" type="button" data-action="revoke-ai-consent">
          <span class="settings-row__label">撤回 AI 授权</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>` : ''}
        <button class="settings-row" type="button" data-action="check-ai">
          <span class="settings-row__label">重新检查配置</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
      </section>
      ${aiError ? `<p class="settings-error">${escapeHtml(aiError)}</p>` : ''}
      <p class="settings-group__hint">${desktop ? 'AI 不会自动改状态；摘要、标签和建议都只是参考。' : '网页版通过本地代理的环境变量配置 AI；桌面版可在这里填写 Key。'}</p>
    </form>
    ${configForm}
  </section>`;
}
```

`apps/local/src/style.css` 在 `.settings-control select` 前加：

```css
.settings-control--stack {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

.settings-control--stack input {
  width: 100%;
  height: 40px;
  padding: 0 10px;
  border: 1px solid rgba(237, 211, 154, 0.13);
  border-radius: 11px;
  background: rgba(12, 16, 11, 0.82);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: 13px;
  outline: none;
}

.settings-control--stack input:focus-visible {
  border-color: rgba(198, 161, 91, 0.65);
  outline: 2px solid rgba(198, 161, 91, 0.6);
  outline-offset: 2px;
}
```

Run: `pnpm --dir apps/local test -- src/views/views.test.ts`
Expected: PASS，新增用例与原有设置页用例全部通过。

- [ ] **Step 6: 接线主界面**

`apps/local/src/main.ts` 导入区加：

```ts
import {
  clearAiConfig,
  getAiConfig,
  saveAiConfig,
  testAiConnection,
  type AiConfigView,
} from './platform/ai-config';
```

状态区加：

```ts
let aiConfig: AiConfigView | null = null;
```

`render()` 的 `settingsView({...})` 参数加：

```ts
      aiConfig,
```

把 `loadAiStatus` 改为：

```ts
async function loadAiStatus(): Promise<void> {
  try {
    if (isDesktopShell()) {
      aiConfig = await getAiConfig();
      aiStatus = {
        configured: aiConfig.configured,
        model: aiConfig.model,
        mode: aiConfig.mode,
      };
      aiError = null;
      return;
    }
    aiStatus = await fetchAiStatus();
    aiConfig = null;
    aiError = null;
  } catch (error) {
    aiStatus = null;
    aiError = errorMessage(error, '无法读取 AI 状态');
  }
}
```

把 `ensureAiConsent` 的确认文案第一段改为：

```ts
  const target = desktopStorage ? '本机 AI 通道' : '本机的本地代理';
  const model = aiStatus?.model ?? 'deepseek-flash';
  const accepted = window.confirm(
    `首次使用真实 AI 整理，需要把当前条目的标题、正文和类型交给${target}；它只把正文前 6000 字符转给你配置的 AI 接口（模型 ${model}）。\n\n不会上传整个档案库，也不会自动存档或丢弃。\n\n同意状态会保存在本机，可在设置页撤销。\n\n同意并继续吗？`,
  );
```

`handleAction` 在 `check-ai` 前加：

```ts
    case 'test-ai-config': {
      const form = element?.closest<HTMLFormElement>('form[data-form="ai-config"]');
      if (!form) return;
      try {
        const result = await testAiConnection(readAiConfigForm(form));
        aiConfig = result.config;
        aiStatus = {
          configured: aiConfig.configured,
          model: aiConfig.model,
          mode: aiConfig.mode,
        };
        aiError = null;
        toast(result.message);
        await render().catch(showFatal);
      } catch (error) {
        toast(`连接失败：${errorMessage(error, '未知错误')}`);
      }
      return;
    }
    case 'clear-ai-config': {
      const confirmed = window.confirm(
        '清除本机保存的 AI Key？之后需要重新填写才能使用真实 AI。',
      );
      if (!confirmed) return;
      try {
        aiConfig = await clearAiConfig();
        aiStatus = {
          configured: aiConfig.configured,
          model: aiConfig.model,
          mode: aiConfig.mode,
        };
        aiError = null;
        toast('已清除 AI Key');
        await render().catch(showFatal);
      } catch (error) {
        toast(errorMessage(error, '清除失败'));
      }
      return;
    }
```

把 `check-ai` 的 toast 改为：

```ts
      toast(
        aiStatus?.configured
          ? `${desktopStorage ? '本机' : '本地代理'}已配置 ${aiStatus.model}；发送时才会连接上游`
          : aiError ?? '当前使用模拟 AI',
      );
```

在 `saveSettingsChange` 前加：

```ts
function readAiConfigForm(form: HTMLFormElement): {
  baseUrl: string;
  model: string;
  apiKey?: string;
} {
  const data = new FormData(form);
  const baseUrl = String(data.get('baseUrl') ?? '').trim();
  const model = String(data.get('model') ?? '').trim();
  const apiKey = String(data.get('apiKey') ?? '').trim();
  if (!baseUrl) throw new Error('请填写 Base URL');
  if (!model) throw new Error('请填写模型名');
  return { baseUrl, model, apiKey: apiKey || undefined };
}
```

`submit` 监听器在 `archive-search` 分支后加：

```ts
  if (form.dataset.form === 'ai-config') {
    void (async () => {
      try {
        aiConfig = await saveAiConfig(readAiConfigForm(form));
        aiStatus = {
          configured: aiConfig.configured,
          model: aiConfig.model,
          mode: aiConfig.mode,
        };
        aiError = null;
        toast('AI 配置已保存');
        await render().catch(showFatal);
      } catch (error) {
        toast(errorMessage(error, '保存失败'));
      }
    })();
    return;
  }
```

- [ ] **Step 7: 运行类型检查与前端测试**

Run: `pnpm --dir apps/local exec tsc --noEmit`
Expected: PASS，无类型错误。

Run: `pnpm --dir apps/local test`
Expected: PASS，全部前端测试通过。

- [ ] **Step 8: 提交**

```powershell
git add apps/local/src-tauri/Cargo.toml apps/local/src-tauri/Cargo.lock apps/local/src-tauri/src/ai apps/local/src-tauri/src/main.rs apps/local/src/platform/ai-config.ts apps/local/src/views/settings.ts apps/local/src/views/views.test.ts apps/local/src/main.ts apps/local/src/style.css
git diff --cached --check
git commit -m @'
feat(local): 支持在设置页配置 AI

变更：新增 Rust AI 配置模块，Key 存 Windows 凭据管理器，Base URL、模型与测试时间存应用配置目录；设置页增加保存、测试连接、清除 Key 表单。
原因：桌面版打包后没有 Vite 代理，用户需要在界面内配置 AI，且 Key 不能进入 WebView 或数据库。
验证：cargo test --manifest-path apps/local/src-tauri/Cargo.toml；pnpm --dir apps/local exec tsc --noEmit；pnpm --dir apps/local test。
风险：新增 keyring/reqwest 依赖；凭据管理器不可用时仅 AI 配置失败，不影响本地数据；回滚为移除表单与命令。
'@
```

---

## Task 7: 桌面版原生 AI 整理与节点建议

**Files:**
- Create: `apps/local/src-tauri/src/ai/enrich.rs`
- Modify: `apps/local/src-tauri/src/ai/mod.rs`
- Modify: `apps/local/src-tauri/src/main.rs:22-31`
- Modify: `apps/local/src/platform/ai-client.ts`
- Modify: `apps/local/src/server/ai.ts`
- Test: `apps/local/src/platform/ai-client.test.ts`
- Test: `apps/local/src/server/ai.test.ts`

- [ ] **Step 1: 实现 Rust 整理通道**

创建 `apps/local/src-tauri/src/ai/enrich.rs`：

```rust
//! AI 整理：提示词、30 秒超时、5xx 重试一次、严格解析节点建议。

use std::collections::HashSet;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::AiCommandError;

const MAX_TITLE: usize = 200;
const MAX_TEXT: usize = 6_000;
const MAX_TREE_PATHS: usize = 200;
const MAX_TREE_PATH_CHARS: usize = 80;
const MAX_RESPONSE_CHARS: usize = 2_000;
const REQUEST_TIMEOUT_SECS: u64 = 30;

const SYSTEM_PROMPT: &str = "你是个人知识收件箱的整理助手。\n只输出一个 JSON 对象，字段必须是：summary、tags、valueScore、suggestedAction、reason、duplicateHint、node。\nsummary 用中文，不超过 90 字，只概括原文，不编造。\ntags 是 0 到 5 个短标签，每个不超过 20 字。\nvalueScore 是 0 到 1 的数字，表示这条内容未来被重新使用的可能性。\nsuggestedAction 只能是 archive、review、discard、unsure 之一。\ndiscard 只是建议，不是删除动作；不确定时用 unsure。\nreason 用一句中文说明建议理由。\nduplicateHint 没有重复就返回 null。\nnode 是节点建议：没有合适的现有节点时返回 null；有则返回 {\"path\":[\"一级\",\"二级\"],\"confidence\":0到1,\"reason\":\"一句中文\"}。\nnode.path 优先从用户提供的现有树路径中选择；没有合适的现有节点时，可以给出最多 3 段的新路径，每段不超过 20 字，不要包含“/”。";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeSuggestion {
    pub path: Vec<String>,
    pub confidence: f64,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiEnrichment {
    pub summary: String,
    pub tags: Vec<String>,
    pub value_score: f64,
    pub suggested_action: String,
    pub reason: String,
    pub duplicate_hint: Option<String>,
    pub node: Option<NodeSuggestion>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiEnrichResult {
    pub enrichment: AiEnrichment,
    pub model: String,
    pub truncated: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawEnrichment {
    summary: String,
    #[serde(default)]
    tags: Vec<Value>,
    value_score: f64,
    #[serde(default)]
    suggested_action: String,
    reason: String,
    #[serde(default)]
    duplicate_hint: Option<String>,
    #[serde(default)]
    node: Option<RawNode>,
}

#[derive(Debug, Deserialize)]
struct RawNode {
    path: Vec<Value>,
    confidence: f64,
    #[serde(default)]
    reason: String,
}

pub struct EnrichInput<'a> {
    pub title: &'a str,
    pub text: &'a str,
    pub source_type: &'a str,
    pub tree: &'a [String],
}

struct Normalized {
    title: String,
    text: String,
    source_type: String,
    tree: Vec<String>,
    truncated: bool,
}

fn clip_chars(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

fn invalid(message: impl Into<String>) -> AiCommandError {
    AiCommandError::new("AI_INVALID_RESPONSE", message)
}

fn normalize(input: EnrichInput<'_>) -> Result<Normalized, AiCommandError> {
    let source = input.text.trim();
    if source.is_empty() {
        return Err(AiCommandError::new("AI_REQUEST_FAILED", "正文为空"));
    }
    let truncated = source.chars().count() > MAX_TEXT;
    let source_type = match input.source_type {
        "link" | "file" => input.source_type,
        _ => "text",
    };
    let tree = input
        .tree
        .iter()
        .map(|path| path.trim())
        .filter(|path| !path.is_empty())
        .map(|path| clip_chars(path, MAX_TREE_PATH_CHARS))
        .take(MAX_TREE_PATHS)
        .collect();

    Ok(Normalized {
        title: clip_chars(input.title.trim(), MAX_TITLE),
        text: clip_chars(source, MAX_TEXT),
        source_type: source_type.to_string(),
        tree,
        truncated,
    })
}

fn sanitize_tags(values: &[Value]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut tags = Vec::new();
    for value in values {
        let Some(text) = value.as_str() else { continue };
        let tag = clip_chars(text.trim_start_matches('#').trim(), 20);
        if tag.is_empty() || !seen.insert(tag.clone()) {
            continue;
        }
        tags.push(tag);
        if tags.len() >= 5 {
            break;
        }
    }
    tags
}

fn parse_node(value: Option<RawNode>) -> Result<Option<NodeSuggestion>, AiCommandError> {
    let Some(raw) = value else { return Ok(None) };
    if raw.path.is_empty() || raw.path.len() > 3 || !raw.confidence.is_finite() {
        return Err(invalid("AI 返回的节点路径无效"));
    }
    let mut path = Vec::new();
    for segment in raw.path {
        let Some(segment) = segment.as_str() else {
            return Err(invalid("AI 返回的节点路径无效"));
        };
        let segment = segment.trim();
        let length = segment.chars().count();
        if length == 0 || length > 20 || segment.contains('/') {
            return Err(invalid("AI 返回的节点路径无效"));
        }
        path.push(segment.to_string());
    }
    Ok(Some(NodeSuggestion {
        path,
        confidence: raw.confidence.clamp(0.0, 1.0),
        reason: clip_chars(raw.reason.trim(), 200),
    }))
}

fn parse_enrichment(content: &str) -> Result<AiEnrichment, AiCommandError> {
    if content.chars().count() > MAX_RESPONSE_CHARS {
        return Err(invalid("AI 返回内容过长"));
    }
    let trimmed = content.trim();
    let without_start = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```"))
        .unwrap_or(trimmed);
    let cleaned = without_start
        .strip_suffix("```")
        .unwrap_or(without_start)
        .trim();

    let raw: RawEnrichment =
        serde_json::from_str(cleaned).map_err(|_| invalid("AI 返回的不是有效 JSON"))?;
    let summary = raw.summary.trim();
    let reason = raw.reason.trim();
    if summary.is_empty() || reason.is_empty() || !raw.value_score.is_finite() {
        return Err(invalid("AI 返回缺少摘要、理由或价值分"));
    }
    let suggested_action = match raw.suggested_action.as_str() {
        "archive" | "review" | "discard" | "unsure" => raw.suggested_action.clone(),
        _ => "unsure".to_string(),
    };
    let duplicate_hint = raw
        .duplicate_hint
        .map(|hint| clip_chars(hint.trim(), 200))
        .filter(|hint| !hint.is_empty());

    Ok(AiEnrichment {
        summary: clip_chars(summary, 300),
        tags: sanitize_tags(&raw.tags),
        value_score: raw.value_score.clamp(0.0, 1.0),
        suggested_action,
        reason: clip_chars(reason, 300),
        duplicate_hint,
        node: parse_node(raw.node)?,
    })
}

fn completion_content(payload: &Value) -> Option<&str> {
    payload
        .get("choices")
        .and_then(|choices| choices.get(0))
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"))
        .and_then(Value::as_str)
}

pub async fn enrich(
    base_url: &str,
    model: &str,
    api_key: &str,
    input: EnrichInput<'_>,
) -> Result<AiEnrichResult, AiCommandError> {
    let request = normalize(input)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .build()
        .map_err(|error| {
            AiCommandError::new("AI_REQUEST_FAILED", format!("无法创建网络客户端：{error}"))
        })?;
    let body = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": SYSTEM_PROMPT },
            {
                "role": "user",
                "content": json!({
                    "title": request.title,
                    "text": request.text,
                    "sourceType": request.source_type,
                    "tree": request.tree
                })
                .to_string()
            }
        ],
        "temperature": 0.2,
        "thinking": { "type": "disabled" },
        "response_format": { "type": "json_object" },
        "max_tokens": 800
    });

    for attempt in 0..2 {
        let response = client
            .post(format!("{base_url}/chat/completions"))
            .bearer_auth(api_key)
            .json(&body)
            .send()
            .await;

        match response {
            Ok(response) => {
                let status = response.status().as_u16();
                if status >= 500 && attempt == 0 {
                    continue;
                }
                if status == 401 || status == 403 {
                    return Err(AiCommandError::new(
                        "AI_REQUEST_FAILED",
                        "API Key 无效或没有权限",
                    ));
                }
                if status == 400 {
                    return Err(AiCommandError::new(
                        "AI_REQUEST_FAILED",
                        "模型不可用或请求参数被拒绝，已停止，不会切换模型",
                    ));
                }
                if !(200..=299).contains(&status) {
                    return Err(AiCommandError::new(
                        "AI_REQUEST_FAILED",
                        format!("AI 请求失败（HTTP {status}）"),
                    ));
                }

                let payload: Value = response.json().await.map_err(|error| {
                    if error.is_timeout() {
                        AiCommandError::new("AI_TIMEOUT", "AI 请求超时")
                    } else {
                        invalid("AI 返回格式不正确")
                    }
                })?;
                let content = completion_content(&payload)
                    .filter(|content| !content.trim().is_empty())
                    .ok_or_else(|| invalid("AI 没有返回内容"))?;

                return Ok(AiEnrichResult {
                    enrichment: parse_enrichment(content)?,
                    model: model.to_string(),
                    truncated: request.truncated,
                });
            }
            Err(error) => {
                if error.is_timeout() {
                    return Err(AiCommandError::new("AI_TIMEOUT", "AI 请求超时"));
                }
                if attempt == 1 {
                    return Err(AiCommandError::new("AI_REQUEST_FAILED", "无法连接 AI 服务"));
                }
            }
        }
    }

    Err(AiCommandError::new("AI_REQUEST_FAILED", "无法连接 AI 服务"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw_with_node() -> &'static str {
        r#"{
            "summary": "摘要",
            "tags": ["#技术", "技术", 42, "机器人"],
            "valueScore": 1.7,
            "suggestedAction": "archive",
            "reason": "有复用价值",
            "duplicateHint": "  ",
            "node": { "path": ["技术", "机器人"], "confidence": 0.82, "reason": "同主题" }
        }"#
    }

    #[test]
    fn parses_node_and_clamps_values() {
        let value = parse_enrichment(raw_with_node()).unwrap();

        assert_eq!(value.summary, "摘要");
        assert_eq!(value.tags, vec!["技术", "机器人"]);
        assert_eq!(value.value_score, 1.0);
        assert_eq!(value.duplicate_hint, None);
        assert_eq!(
            value.node,
            Some(NodeSuggestion {
                path: vec!["技术".to_string(), "机器人".to_string()],
                confidence: 0.82,
                reason: "同主题".to_string(),
            })
        );
    }

    #[test]
    fn missing_node_is_allowed_but_invalid_path_fails() {
        let without_node = parse_enrichment(
            r#"{"summary":"摘要","tags":[],"valueScore":0.4,"suggestedAction":"review","reason":"有主题"}"#,
        )
        .unwrap();
        assert_eq!(without_node.node, None);
        assert_eq!(without_node.suggested_action, "review");

        let error = parse_enrichment(
            r#"{"summary":"摘要","tags":[],"valueScore":0.4,"suggestedAction":"review","reason":"有主题","node":{"path":[],"confidence":0.5,"reason":"x"}}"#,
        )
        .unwrap_err();
        assert_eq!(error.code, "AI_INVALID_RESPONSE");
    }

    #[test]
    fn unknown_action_falls_back_to_unsure() {
        let value = parse_enrichment(
            r#"{"summary":"摘要","tags":[],"valueScore":0.4,"suggestedAction":"remove","reason":"有主题"}"#,
        )
        .unwrap();
        assert_eq!(value.suggested_action, "unsure");
    }

    #[test]
    fn strips_code_fences_and_rejects_non_json() {
        let fenced = format!("```json\n{}\n```", raw_with_node());
        assert_eq!(parse_enrichment(&fenced).unwrap().summary, "摘要");
        assert_eq!(
            parse_enrichment("不是 JSON").unwrap_err().code,
            "AI_INVALID_RESPONSE"
        );
    }

    #[test]
    fn normalizes_input_and_limits_tree() {
        let text = "a".repeat(MAX_TEXT + 10);
        let tree: Vec<String> = (0..MAX_TREE_PATHS + 5)
            .map(|index| format!("路径{index}"))
            .collect();
        let value = normalize(EnrichInput {
            title: "标题",
            text: &text,
            source_type: "video",
            tree: &tree,
        })
        .unwrap();

        assert_eq!(value.text.chars().count(), MAX_TEXT);
        assert!(value.truncated);
        assert_eq!(value.source_type, "text");
        assert_eq!(value.tree.len(), MAX_TREE_PATHS);
    }
}
```

`apps/local/src-tauri/src/ai/mod.rs` 顶部改为：

```rust
pub mod client;
pub mod config;
pub mod enrich;

use chrono::Utc;
use serde::Serialize;
use tauri::AppHandle;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCommandError {
    pub code: &'static str,
    pub message: String,
}

impl AiCommandError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}
```

在文件末尾追加：

```rust
#[tauri::command]
pub async fn ai_enrich(
    app: AppHandle,
    title: String,
    text: String,
    source_type: String,
    tree: Vec<String>,
) -> Result<enrich::AiEnrichResult, AiCommandError> {
    let config = config::load(&app)
        .map_err(|message| AiCommandError::new("AI_REQUEST_FAILED", message))?;
    if !config.configured {
        return Err(AiCommandError::new(
            "AI_NOT_CONFIGURED",
            "还没有配置 AI Key，使用模拟 AI",
        ));
    }
    let key = config::read_key()
        .map_err(|message| AiCommandError::new("AI_REQUEST_FAILED", message))?
        .ok_or_else(|| AiCommandError::new("AI_NOT_CONFIGURED", "还没有配置 AI Key"))?;

    enrich::enrich(
        &config.base_url,
        &config.model,
        &key,
        enrich::EnrichInput {
            title: &title,
            text: &text,
            source_type: &source_type,
            tree: &tree,
        },
    )
    .await
}
```

`apps/local/src-tauri/src/main.rs` 的 `invoke_handler` 增加：

```rust
            ai::ai_enrich
```

- [ ] **Step 2: 运行 Rust 测试**

Run: `cargo test --manifest-path apps/local/src-tauri/Cargo.toml`
Expected: PASS；`ai::config` 5 条、`ai::enrich` 5 条测试通过。

- [ ] **Step 3: 写失败的前端测试**

先把 `apps/local/src/platform/ai-client.test.ts` 里现有的 `sends only title/text/sourceType to the local proxy` 用例整体替换为：

```ts
  it('sends title/text/sourceType and the current tree to the local proxy', async () => {
    let body: Record<string, unknown> | null = null;
    const result = await enrichEntry(
      { title: '标题', text: '正文', sourceType: 'link', tree: ['技术 / 机器人'] },
      async (input, init) => {
        if (input === '/api/ai/status') {
          return jsonResponse({ configured: true, model: 'deepseek-flash', mode: 'real' });
        }
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return jsonResponse(realPayload);
      },
    );

    expect(body).toEqual({
      title: '标题',
      text: '正文',
      sourceType: 'link',
      tree: ['技术 / 机器人'],
    });
    expect(result.mode).toBe('real');
    expect(result.enrichment.summary).toBe('真实摘要');
  });
```

在 `describe('enrichEntry')` 内追加：

```ts
  it('uses the native AI channel on desktop and keeps the node suggestion', async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
    const result = await enrichEntry(
      { title: '标题', text: '正文', sourceType: 'link', tree: ['技术 / 机器人'] },
      undefined,
      async (command, args) => {
        calls.push({ command, args });
        return {
          enrichment: {
            ...realPayload.enrichment,
            node: { path: ['技术', '机器人'], confidence: 0.8, reason: '同主题' },
          },
          model: 'deepseek-flash',
          truncated: false,
        };
      },
    );

    expect(calls[0]?.command).toBe('ai_enrich');
    expect(calls[0]?.args).toEqual({
      title: '标题',
      text: '正文',
      sourceType: 'link',
      tree: ['技术 / 机器人'],
    });
    expect(result.mode).toBe('real');
    expect(result.enrichment.node).toEqual({
      path: ['技术', '机器人'],
      confidence: 0.8,
      reason: '同主题',
    });
  });

  it('falls back to mock when the native channel has no key', async () => {
    const result = await enrichEntry(
      { title: '标题', text: '一段足够长的正文，用来生成模拟整理结果。' },
      undefined,
      async () => {
        throw { code: 'AI_NOT_CONFIGURED', message: '还没有配置 AI Key' };
      },
    );
    expect(result.mode).toBe('mock');
    expect(result.model).toBe('mock-local');
  });

  it('maps native errors without exposing the key', async () => {
    await expect(
      enrichEntry({ title: '标题', text: '正文' }, undefined, async () => {
        throw { code: 'AI_TIMEOUT', message: 'AI 请求超时' };
      }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT', message: 'AI 请求超时' });
  });
```

在 `apps/local/src/server/ai.test.ts` 的 `sends only title/text/sourceType...` 用例中，把用户消息断言改为：

```ts
    expect(JSON.parse(messages[1]?.content ?? '')).toEqual({
      title: '标题',
      text: '正文',
      sourceType: 'link',
      tree: [],
    });
```

并在该 `describe` 内追加：

```ts
  it('passes sanitized tree paths and parses the node suggestion', async () => {
    let requestBody: Record<string, unknown> | null = null;
    const payload = JSON.stringify({
      ...(JSON.parse(validEnrichment) as Record<string, unknown>),
      node: { path: ['技术', '机器人'], confidence: 0.82, reason: '同主题' },
    });
    const fetchImpl = async (
      _input: string | URL | Request,
      init?: RequestInit,
    ): Promise<Response> => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return completion(payload);
    };

    const result = await enrichWithAi(
      {
        title: '标题',
        text: '正文',
        tree: ['技术 / 机器人', '   ', 42, 'x'.repeat(120)],
      },
      config,
      fetchImpl,
    );

    const body = requestBody as Record<string, unknown> | null;
    const messages = (body?.messages ?? []) as Array<{ role: string; content: string }>;
    const user = JSON.parse(messages[1]?.content ?? '') as Record<string, unknown>;
    expect(user.tree).toEqual(['技术 / 机器人', 'x'.repeat(80)]);
    expect(result.enrichment.node).toEqual({
      path: ['技术', '机器人'],
      confidence: 0.82,
      reason: '同主题',
    });
  });
```

Run: `pnpm --dir apps/local test -- src/platform/ai-client.test.ts src/server/ai.test.ts`
Expected: FAIL，原生分支不存在，代理返回也没有 tree 与 node。

- [ ] **Step 4: 实现前端原生分支与代理 tree**

`apps/local/src/platform/ai-client.ts` 顶部加：

```ts
import { invoke } from '@tauri-apps/api/core';
import { isDesktopShell } from './notifications';
```

`AiRunResult` 后加：

```ts
export interface AiEnrichInput {
  title: string;
  text: string;
  sourceType?: EntrySourceType;
  tree?: string[];
}

export type InvokeLike = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
```

把 `enrichEntry` 的签名与开头改为：

```ts
export async function enrichEntry(
  input: AiEnrichInput,
  fetchImpl: FetchLike = fetch,
  invokeImpl?: InvokeLike,
): Promise<AiRunResult> {
  if (invokeImpl || isDesktopShell()) {
    return nativeEnrich(input, invokeImpl ?? invoke);
  }

  let status: AiStatus;
```

浏览器分支的请求体在 `sourceType` 后补一行：

```ts
        tree: input.tree ?? [],
```

在 `enrichEntry` 前加：

```ts
function nativeError(error: unknown): AiError {
  if (typeof error === 'object' && error !== null) {
    const record = error as { code?: unknown; message?: unknown };
    if (ERROR_CODES.includes(record.code as AiErrorCode)) {
      return new AiError(
        record.code as AiErrorCode,
        typeof record.message === 'string' ? record.message : 'AI 请求失败',
      );
    }
  }
  return new AiError(
    'AI_REQUEST_FAILED',
    typeof error === 'string' ? error : '无法连接本机 AI 通道',
  );
}

async function nativeEnrich(input: AiEnrichInput, invokeImpl: InvokeLike): Promise<AiRunResult> {
  let payload: unknown;
  try {
    payload = await invokeImpl('ai_enrich', {
      title: input.title,
      text: input.text,
      sourceType: input.sourceType ?? 'text',
      tree: input.tree ?? [],
    });
  } catch (error) {
    const mapped = nativeError(error);
    if (mapped.code === 'AI_NOT_CONFIGURED') return mockResult(input);
    throw mapped;
  }

  const record = payload as {
    enrichment?: unknown;
    model?: unknown;
    truncated?: unknown;
  };
  return {
    enrichment: parseAiEnrichment(record?.enrichment),
    model: typeof record?.model === 'string' ? record.model : AI_MODEL,
    mode: 'real',
    truncated: Boolean(record?.truncated),
  };
}
```

`apps/local/src/server/ai.ts` 常量区加：

```ts
const MAX_TREE_PATHS = 200;
const MAX_TREE_PATH = 80;
```

`NormalizedAiRequest` 加：

```ts
  tree: string[];
```

`SYSTEM_PROMPT` 在 `duplicateHint` 一行后加：

```ts
  'node 是节点建议：没有合适的现有节点时返回 null；有则返回 {"path":["一级","二级"],"confidence":0到1,"reason":"一句中文"}。',
  'node.path 优先从用户提供的现有树路径中选择；没有合适的现有节点时，可以给出最多 3 段的新路径，每段不超过 20 字。',
```

`normalizeAiRequest` 在 `sourceType` 后加：

```ts
  const tree = Array.isArray(record.tree)
    ? record.tree
        .filter((path): path is string => typeof path === 'string')
        .map((path) => path.trim())
        .filter(Boolean)
        .slice(0, MAX_TREE_PATHS)
        .map((path) => path.slice(0, MAX_TREE_PATH))
    : [];
```

`normalizeAiRequest` 的返回对象加：

```ts
    tree,
```

`enrichWithAi` 的用户消息内容改为：

```ts
        content: JSON.stringify({
          title: request.title,
          text: request.text,
          sourceType: request.sourceType,
          tree: request.tree,
        }),
```

- [ ] **Step 5: 运行前端测试与类型检查**

Run: `pnpm --dir apps/local test -- src/platform/ai-client.test.ts src/server/ai.test.ts`
Expected: PASS。

Run: `pnpm --dir apps/local exec tsc --noEmit`
Expected: PASS。

- [ ] **Step 6: 提交**

```powershell
git add apps/local/src-tauri/src/ai apps/local/src-tauri/src/main.rs apps/local/src/platform/ai-client.ts apps/local/src/platform/ai-client.test.ts apps/local/src/server/ai.ts apps/local/src/server/ai.test.ts
git diff --cached --check
git commit -m @'
feat(local): 桌面版原生 AI 整理与节点建议

变更：Rust 侧增加整理提示词、30 秒超时、5xx 重试与节点建议解析；桌面版经 invoke 调用本机 AI 通道，浏览器代理同步接收现有树路径。
原因：打包后的桌面版没有 Vite 代理，AI 必须由本机直连，同时让 AI 看到现有树以给出可用的节点建议。
验证：cargo test --manifest-path apps/local/src-tauri/Cargo.toml；pnpm --dir apps/local test -- src/platform/ai-client.test.ts src/server/ai.test.ts；pnpm --dir apps/local exec tsc --noEmit。
风险：AI 返回的节点路径无效时整条建议按 AI_INVALID_RESPONSE 处理；未配置 Key 时仍回退到明确标注的模拟 AI。
'@
```

---

## Task 8: 可视化知识树页面与节点抽屉

**Files:**
- Create: `apps/local/src/views/tree.ts`
- Modify: `apps/local/src/views/archive.ts:12-81`
- Modify: `apps/local/src/views/archive.ts:130-180`
- Modify: `apps/local/src/views/views.test.ts:1-9`
- Modify: `apps/local/src/test/factories.ts`
- Modify: `apps/local/src/main.ts:1-57`
- Modify: `apps/local/src/main.ts:107-147`
- Modify: `apps/local/src/main.ts:206-265`
- Modify: `apps/local/src/main.ts:285-316`
- Modify: `apps/local/src/main.ts:438-503`
- Modify: `apps/local/src/main.ts:524-714`
- Modify: `apps/local/src/main.ts:739-811`
- Modify: `apps/local/src/main.ts:954-961`
- Modify: `apps/local/src/style.css`（文件末尾追加树样式）
- Test: `apps/local/src/views/views.test.ts`

- [ ] **Step 1: 写树页面测试**

`apps/local/src/test/factories.ts` 顶部类型导入加入 `Node`：

```ts
import type { Entry, Node, Review, ReviewStatus, Settings } from '../core/types';
```

文件末尾加：

```ts
export function makeNode(overrides: Partial<Node> = {}): Node {
  const createdAt = overrides.createdAt ?? '2026-11-18T08:00:00.000Z';
  return {
    id: 'node-1',
    parentId: null,
    name: '测试节点',
    sortOrder: 0,
    origin: 'manual',
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}
```

`apps/local/src/views/views.test.ts` 的工厂导入改为：

```ts
import { makeEntry, makeNode, makeReview, makeSettings } from '../test/factories';
```

视图导入增加：

```ts
import { nodeDrawerHtml, nodeFormHtml, pathOf, treePageHtml } from './tree';
```

文件末尾加：

```ts
describe('treePageHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术', sortOrder: 0 }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech', sortOrder: 0 }),
    makeNode({ id: 'control', name: '控制', parentId: 'robot', sortOrder: 0 }),
    makeNode({ id: 'reading', name: '阅读', sortOrder: 1 }),
  ];

  it('renders branches, children, counts and the unclassified entry', () => {
    const html = treePageHtml({
      listing: {
        nodes,
        entryCounts: new Map([
          ['tech', 2],
          ['robot', 3],
          ['control', 1],
        ]),
        unclassifiedCount: 4,
        pendingCount: 2,
      },
    });

    expect(html).toContain('data-action="open-node" data-id="tech"');
    expect(html).toContain('data-action="open-node" data-id="robot"');
    expect(html).toContain('data-action="open-node" data-id="control"');
    expect(html).toContain('data-action="open-unclassified"');
    expect(html).toContain('4 条还没找到位置');
    expect(html).toContain('2 条档案等待确认位置');
    expect(html).toContain('data-action="tree-mode" data-mode="all"');
    expect(html).toContain('data-action="new-root-node"');
    expect(html).toContain('技术');
    expect(html).toContain('机器人');
  });

  it('builds paths and escapes node names', () => {
    expect(pathOf(nodes, 'control')).toEqual(['技术', '机器人', '控制']);
    const html = treePageHtml({
      listing: {
        nodes: [makeNode({ id: 'x', name: '<script>alert(1)</script>' })],
        entryCounts: new Map(),
        unclassifiedCount: 0,
        pendingCount: 0,
      },
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('nodeDrawerHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术' }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
  ];

  it('lists child nodes and entries with a close action', () => {
    const html = nodeDrawerHtml({
      nodes,
      entries: [
        makeEntry({
          id: 'e1',
          title: '焊接机器人',
          status: 'archived',
          nodeId: 'robot',
          aiNodeSuggestion: { path: ['技术', '机器人'], confidence: 0.82, reason: '同主题' },
        }),
      ],
      nodeId: 'robot',
      path: ['技术', '机器人'],
    });

    expect(html).toContain('技术 / 机器人');
    expect(html).toContain('data-action="open-detail" data-id="e1"');
    expect(html).toContain('data-action="new-node" data-id="robot"');
    expect(html).toContain('data-action="edit-node" data-id="robot"');
    expect(html).toContain('data-action="move-node" data-id="robot"');
    expect(html).toContain('data-action="delete-node" data-id="robot"');
    expect(html).toContain('data-action="close-sheet"');
  });

  it('shows unclassified entries without node edit actions', () => {
    const html = nodeDrawerHtml({
      nodes,
      entries: [
        makeEntry({
          id: 'e2',
          title: '待归类',
          status: 'archived',
          nodeId: null,
          aiNodeSuggestion: { path: ['技术'], confidence: 0.6, reason: '同主题' },
        }),
      ],
      nodeId: null,
      path: ['未归类'],
    });

    expect(html).toContain('未归类');
    expect(html).toContain('AI 建议：技术 · 60%');
    expect(html).toContain('data-action="tree-mode" data-mode="all"');
    expect(html).not.toContain('data-action="new-node"');
  });
});

describe('nodeFormHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术' }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
    makeNode({ id: 'reading', name: '阅读' }),
  ];

  it('creates a child under a fixed parent', () => {
    const html = nodeFormHtml({
      mode: 'create',
      node: null,
      nodes,
      parentId: 'robot',
      moveTargets: [],
    });
    expect(html).toContain('data-form="node"');
    expect(html).toContain('name="mode" value="create"');
    expect(html).toContain('name="parentId" value="robot"');
    expect(html).toContain('技术 / 机器人');
    expect(html).toContain('name="name"');
  });

  it('only offers move targets that are not descendants', () => {
    const html = nodeFormHtml({
      mode: 'move',
      node: nodes[0] ?? null,
      nodes,
      parentId: null,
      moveTargets: [nodes[2] ?? makeNode({ id: 'reading', name: '阅读' })],
    });
    expect(html).toContain('name="mode" value="move"');
    expect(html).toContain('<option value="reading"');
    expect(html).not.toContain('<option value="robot"');
  });
});
```

Run: `pnpm --dir apps/local test -- src/views/views.test.ts`
Expected: FAIL，`./tree` 不存在。

- [ ] **Step 2: 实现树视图**

创建 `apps/local/src/views/tree.ts`：

```ts
import type { Entry, Node } from '../core/types';
import type { TreeListing } from '../core/tree';
import { emptyState, escapeHtml, formatDateTime } from '../ui/format';
import { excerpt } from '../ui/entry-text';

export interface TreePageInput {
  listing: TreeListing;
  activeNodeId?: string | null;
}

export interface NodeDrawerInput {
  nodes: Node[];
  entries: Entry[];
  nodeId: string | null;
  path: string[];
}

export interface NodeFormInput {
  mode: 'create' | 'rename' | 'move';
  node: Node | null;
  nodes: Node[];
  parentId: string | null;
  moveTargets: Node[];
}

export function pathOf(nodes: Node[], nodeId: string): string[] {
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

function childrenOf(nodes: Node[], parentId: string | null): Node[] {
  return nodes
    .filter((node) => node.parentId === parentId)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'zh-CN'));
}

function nodeButton(node: Node, count: number, kind: 'branch' | 'child' | 'leaf', active: boolean): string {
  return `<button class="tree-node tree-node--${kind}${active ? ' is-active' : ''}" type="button" data-action="open-node" data-id="${escapeHtml(node.id)}">
    <span class="tree-node__name">${escapeHtml(node.name)}</span>
    <span class="tree-node__count">${count}</span>
  </button>`;
}

export function treePageHtml(input: TreePageInput): string {
  const { listing } = input;
  const roots = childrenOf(listing.nodes, null);
  const total = [...listing.entryCounts.values()].reduce((sum, count) => sum + count, 0);
  const active = input.activeNodeId ?? null;

  const branches = roots
    .map((root) => {
      const children = childrenOf(listing.nodes, root.id);
      const childHtml = children
        .map((child) => {
          const grandchildren = childrenOf(listing.nodes, child.id);
          return `<div class="tree-child">
            ${nodeButton(child, listing.entryCounts.get(child.id) ?? 0, 'child', active === child.id)}
            ${grandchildren.length
              ? `<div class="tree-grandchildren">${grandchildren
                  .map((grandchild) =>
                    nodeButton(grandchild, listing.entryCounts.get(grandchild.id) ?? 0, 'leaf', active === grandchild.id),
                  )
                  .join('')}</div>`
              : ''}
          </div>`;
        })
        .join('');
      return `<div class="tree-branch">
        ${nodeButton(root, listing.entryCounts.get(root.id) ?? 0, 'branch', active === root.id)}
        ${children.length ? `<div class="tree-branch__children">${childHtml}</div>` : ''}
      </div>`;
    })
    .join('');

  const canvas = roots.length
    ? `<div class="tree-canvas">
        <button class="tree-root" type="button" data-action="tree-mode" data-mode="all">我的知识树 · ${total}</button>
        <span class="tree-trunk" aria-hidden="true"></span>
        <div class="tree-branches">${branches}</div>
      </div>`
    : emptyState('还没有枝干', '先建一个领域，再把归档内容放进去。');

  const suggestionCard = listing.pendingCount
    ? `<button class="tree-card" type="button" data-action="open-unclassified">
        <span><strong>AI 整理建议</strong><small>${listing.pendingCount} 条档案等待确认位置</small></span>
        <span class="tree-card__badge">去确认</span>
      </button>`
    : '';

  return `<section class="view view--tree">
    <header class="page-head">
      <div>
        <p class="eyebrow">知识树</p>
        <h1>${roots.length ? `${total} 条已归档，${roots.length} 个领域` : '从第一条开始长成一棵树'}</h1>
        <p class="sub">点一个枝干，查看它下面的条目。</p>
      </div>
    </header>
    <div class="tree-seg" role="tablist" aria-label="知识树视图">
      <button class="tree-seg__option is-active" type="button" role="tab" aria-selected="true" data-action="tree-mode" data-mode="tree">树</button>
      <button class="tree-seg__option" type="button" role="tab" aria-selected="false" data-action="tree-mode" data-mode="all">全部</button>
    </div>
    ${canvas}
    <div class="tree-cards">
      <button class="tree-card" type="button" data-action="open-unclassified">
        <span><strong>未归类</strong><small>${listing.unclassifiedCount} 条还没找到位置</small></span>
        <span class="tree-card__badge">去看看</span>
      </button>
      ${suggestionCard}
    </div>
    <button class="btn btn-ghost tree-new-root" type="button" data-action="new-root-node">新建一级节点</button>
  </section>`;
}

function entryRow(entry: Entry): string {
  const suggestion = entry.aiNodeSuggestion
    ? `<span class="node-entry__suggest">AI 建议：${escapeHtml(entry.aiNodeSuggestion.path.join(' / '))} · ${Math.round(entry.aiNodeSuggestion.confidence * 100)}%</span>`
    : '';
  return `<button class="node-entry" type="button" data-action="open-detail" data-id="${escapeHtml(entry.id)}">
    <span class="node-entry__title">${escapeHtml(entry.title)}</span>
    <span class="node-entry__meta">${formatDateTime(entry.archivedAt ?? entry.savedAt)} · ${escapeHtml(excerpt(entry, 60))}</span>
    ${suggestion}
  </button>`;
}

export function nodeDrawerHtml(input: NodeDrawerInput): string {
  const node = input.nodeId ? input.nodes.find((item) => item.id === input.nodeId) ?? null : null;
  const children = node ? childrenOf(input.nodes, node.id) : [];
  const path = input.path.length ? input.path.join(' / ') : '未归类';
  const actions = node
    ? `<button class="btn btn-primary" type="button" data-action="new-node" data-id="${escapeHtml(node.id)}">新建子节点</button>
      <button class="btn btn-ghost" type="button" data-action="edit-node" data-id="${escapeHtml(node.id)}">重命名</button>
      <button class="btn btn-ghost" type="button" data-action="move-node" data-id="${escapeHtml(node.id)}">移动</button>
      <button class="btn btn-danger" type="button" data-action="delete-node" data-id="${escapeHtml(node.id)}">删除节点</button>`
    : `<button class="btn btn-ghost" type="button" data-action="tree-mode" data-mode="all">去全部里整理</button>`;

  return `<section class="node-drawer">
    <header class="node-drawer__head">
      <div>
        <p class="eyebrow">知识树</p>
        <h2>${escapeHtml(path)}</h2>
        <p class="sub">${input.entries.length} 条 · ${children.length} 个子节点</p>
      </div>
      <button class="icon-btn" type="button" data-action="close-sheet" aria-label="关闭节点">×</button>
    </header>
    ${children.length
      ? `<p class="node-drawer__label">子节点</p>
        <div class="node-drawer__chips">${children
          .map(
            (child) =>
              `<button class="tree-node tree-node--chip" type="button" data-action="open-node" data-id="${escapeHtml(child.id)}">
                <span class="tree-node__name">${escapeHtml(child.name)}</span>
                <span class="tree-node__count">${childCount(input.nodes, child.id)}</span>
              </button>`,
          )
          .join('')}</div>`
      : ''}
    <p class="node-drawer__label">条目</p>
    <div class="node-drawer__entries">
      ${input.entries.length
        ? input.entries.map(entryRow).join('')
        : '<p class="node-drawer__empty">这个节点还没有条目。归档时把它放进来，或从“全部”里逐条归类。</p>'}
    </div>
    <div class="node-drawer__actions">${actions}</div>
  </section>`;
}

function childCount(nodes: Node[], nodeId: string): number {
  return nodes.filter((node) => node.parentId === nodeId).length;
}

export function nodeFormHtml(input: NodeFormInput): string {
  const isCreate = input.mode === 'create';
  const title = isCreate
    ? input.parentId
      ? '新建子节点'
      : '新建一级节点'
    : input.mode === 'rename'
      ? '重命名节点'
      : '移动节点';
  const parentLabel = input.parentId ? pathOf(input.nodes, input.parentId).join(' / ') : '知识树根';

  const parentField = isCreate
    ? `<div class="settings-row">
        <span class="settings-row__label">上级</span>
        <span class="settings-row__value">${escapeHtml(parentLabel)}</span>
      </div>
      <input type="hidden" name="parentId" value="${escapeHtml(input.parentId ?? '')}">`
    : input.mode === 'move'
      ? `<label class="field">
          <span>移动到</span>
          <select name="parentId">
            <option value=""${input.parentId === null ? ' selected' : ''}>顶级</option>
            ${input.moveTargets
              .map((target) => {
                const label = pathOf(input.nodes, target.id).join(' / ');
                return `<option value="${escapeHtml(target.id)}"${input.parentId === target.id ? ' selected' : ''}>${escapeHtml(label)}</option>`;
              })
              .join('')}
          </select>
        </label>`
      : `<input type="hidden" name="parentId" value="${escapeHtml(input.node?.parentId ?? '')}">`;

  return `<form class="edit-form" data-form="node">
    <h2>${title}</h2>
    <input type="hidden" name="mode" value="${input.mode}">
    <input type="hidden" name="id" value="${escapeHtml(input.node?.id ?? '')}">
    ${parentField}
    <label class="field">
      <span>节点名称</span>
      <input name="name" type="text" maxlength="20" required value="${escapeHtml(input.node?.name ?? '')}" placeholder="例如：机器人">
    </label>
    <p class="settings-group__hint">最多 3 级；同一级不能重名。AI 建议节点也遵守这个规则。</p>
    <div class="form-actions">
      <button class="btn btn-ghost" type="button" data-action="close-sheet">取消</button>
      <button class="btn btn-primary" type="submit">保存</button>
    </div>
  </form>`;
}
```

Run: `pnpm --dir apps/local test -- src/views/views.test.ts`
Expected: PASS。

- [ ] **Step 3: 让档案视图支持“全部”标题**

`apps/local/src/views/archive.ts` 的 `ArchiveViewInput` 加：

```ts
  mode?: 'archive' | 'all';
```

`archiveView` 中加：

```ts
  const eyebrow = input.mode === 'all' ? '全部' : '档案';
```

并把 `<p class="eyebrow">档案</p>` 改为：

```ts
        <p class="eyebrow">${eyebrow}</p>
```

`archiveDetailHtml` 的 `${summary}` 后加：

```ts
  const nodeSuggestion = entry.aiNodeSuggestion
    ? `<section class="detail__ai">
        <h3>建议节点</h3>
        <p class="detail__summary">${escapeHtml(entry.aiNodeSuggestion.path.join(' / '))} · ${formatPercent(entry.aiNodeSuggestion.confidence)}</p>
        ${entry.aiNodeSuggestion.reason ? `<p class="detail__reason">${escapeHtml(entry.aiNodeSuggestion.reason)}</p>` : ''}
        <p class="detail__ai-meta">只是建议，归档确认或手动归类后才会落树。</p>
      </section>`
    : '';
```

返回模板中 `${summary}` 后加：

```ts
    ${nodeSuggestion}
```

- [ ] **Step 4: 接线树页、路由与抽屉**

`apps/local/src/main.ts` 导入区加：

```ts
import { TreeService } from './core/tree';
import type { Node } from './core/types';
import { nodeDrawerHtml, nodeFormHtml, treePageHtml } from './views/tree';
```

`archiveView` 继续保留，用于“全部”视图；不要删除这个导入。

类型与状态改为：

```ts
type Route = 'inbox' | 'tree' | 'review' | 'settings';
type SheetMode = 'detail' | 'edit' | 'capture' | 'node' | 'node-form';
```

状态区加：

```ts
let tree: TreeService | null = null;
let treeMode: 'tree' | 'all' = 'tree';
let activeNodeId: string | null = null;
```

辅助函数加：

```ts
function treeSvc(): TreeService {
  if (!tree) throw new Error('知识树还没有准备好');
  return tree;
}
```

`escapeRoute` 改为：

```ts
function escapeRoute(value: string): Route | null {
  return value === 'inbox' || value === 'tree' || value === 'review' || value === 'settings'
    ? value
    : null;
}
```

`go` 开头加一行，确保点底部“树”Tab 时从“全部”回到树视图：

```ts
  if (next === 'tree') treeMode = 'tree';
```

`shell()` 的第三个 Tab 改为：

```html
        <button class="tab" data-route="tree" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v5M12 9H6v4M12 9h6v4M6 13v3M18 13v3"/><circle cx="12" cy="4" r="1.5"/><circle cx="6" cy="18" r="1.5"/><circle cx="18" cy="18" r="1.5"/></svg>
          <span>树</span>
        </button>
```

`render()` 的 `archive` 分支替换为：

```ts
  } else if (route === 'tree') {
    if (treeMode === 'all') {
      view.innerHTML = archiveView({
        query: searchQuery,
        entries: await svc().searchArchive(searchQuery),
        mode: 'all',
      });
    } else {
      view.innerHTML = treePageHtml({
        listing: await treeSvc().list(),
        activeNodeId,
      });
    }
```

`closeSheet` 中在 `detailId = null;` 后加：

```ts
  activeNodeId = null;
```

`openDetail` 后加：

```ts
async function openNode(nodeId: string | null): Promise<void> {
  const request = ++sheetRequest;
  const [listing, entries, path] = await Promise.all([
    treeSvc().list(),
    treeSvc().listEntries(nodeId),
    nodeId ? treeSvc().pathOf(nodeId) : Promise.resolve(['未归类']),
  ]);
  if (request !== sheetRequest) return;
  activeNodeId = nodeId;
  openSheet(
    nodeDrawerHtml({ nodes: listing.nodes, entries, nodeId, path }),
    'node',
  );
}

async function openNodeForm(input: {
  mode: 'create' | 'rename' | 'move';
  node: Node | null;
  parentId: string | null;
}): Promise<void> {
  const nodes = await treeSvc().listNodes();
  const moveTargets =
    input.mode === 'move' && input.node
      ? await treeSvc().moveTargets(input.node.id)
      : nodes;
  openSheet(
    nodeFormHtml({
      mode: input.mode,
      node: input.node,
      nodes,
      parentId: input.parentId,
      moveTargets,
    }),
    'node-form',
  );
}
```

`runAi` 的 `enrichEntry` 调用加：

```ts
        tree: await treeSvc().listPaths(),
```

`refreshArchiveResults` 开头改为：

```ts
  if (route !== 'tree' || treeMode !== 'all') return;
```

`handleAction` 在 `open-detail` 前加：

```ts
    case 'tree-mode': {
      const mode = element?.dataset.mode;
      if (mode === 'tree' || mode === 'all') {
        treeMode = mode;
        await render().catch(showFatal);
      }
      return;
    }
    case 'open-node':
      if (id) await openNode(id);
      return;
    case 'open-unclassified':
      await openNode(null);
      return;
    case 'new-root-node':
      await openNodeForm({ mode: 'create', node: null, parentId: null });
      return;
    case 'new-node':
      if (id) await openNodeForm({ mode: 'create', node: null, parentId: id });
      return;
    case 'edit-node': {
      if (!id) return;
      const nodes = await treeSvc().listNodes();
      const node = nodes.find((item) => item.id === id);
      if (node) await openNodeForm({ mode: 'rename', node, parentId: node.parentId });
      return;
    }
    case 'move-node': {
      if (!id) return;
      const nodes = await treeSvc().listNodes();
      const node = nodes.find((item) => item.id === id);
      if (node) await openNodeForm({ mode: 'move', node, parentId: node.parentId });
      return;
    }
    case 'delete-node': {
      if (!id) return;
      const nodes = await treeSvc().listNodes();
      const node = nodes.find((item) => item.id === id);
      if (!node) return;
      const listing = await treeSvc().list();
      const count = listing.entryCounts.get(id) ?? 0;
      const confirmed = window.confirm(
        `删除节点「${node.name}」？${count ? `\n\n${count} 条条目会回到未归类，不会删除条目。` : ''}`,
      );
      if (!confirmed) return;
      const parentId = node.parentId;
      await treeSvc().remove(id);
      closeSheet();
      await render().catch(showFatal);
      toast('节点已删除');
      if (parentId) await openNode(parentId);
      return;
    }
```

`submit` 监听器在 `archive-search` 前加：

```ts
  if (form.dataset.form === 'node') {
    const data = new FormData(form);
    const id = String(data.get('id') ?? '');
    const mode = String(data.get('mode') ?? 'create');
    const name = String(data.get('name') ?? '').trim();
    const parentIdRaw = String(data.get('parentId') ?? '');
    const parentId = parentIdRaw || null;

    void (async () => {
      try {
        let nodeId = id;
        if (mode === 'create') {
          nodeId = (await treeSvc().create({ name, parentId })).id;
        } else if (mode === 'rename' && id) {
          await treeSvc().rename(id, name);
        } else if (mode === 'move' && id) {
          await treeSvc().move(id, parentId);
        } else {
          return;
        }
        closeSheet();
        toast('知识树已更新');
        await render().catch(showFatal);
        if (nodeId) await openNode(nodeId);
      } catch (error) {
        toast(errorMessage(error, '保存节点失败'));
      }
    })();
    return;
  }
```

`bootstrap()` 创建服务改为：

```ts
  let repository;
  if (isDesktopShell()) {
    desktopStorage = await openDesktopStorage();
    repository = desktopStorage.repository;
  } else {
    repository = new IndexedDbRepository();
  }
  service = new KnowTreeService(repository);
  tree = new TreeService(repository);
```

- [ ] **Step 5: 加树样式**

`apps/local/src/style.css` 末尾追加：

```css
/* ---------- 知识树 ---------- */

.view--tree {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.tree-seg {
  display: inline-flex;
  align-self: flex-start;
  gap: 2px;
  padding: 3px;
  border: 1px solid rgba(237, 211, 154, 0.18);
  border-radius: 999px;
  background: rgba(12, 16, 11, 0.68);
}

.tree-seg__option {
  min-height: 34px;
  padding: 0 18px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.tree-seg__option.is-active {
  background: var(--gold);
  color: #17180f;
}

.tree-canvas {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 22px 14px 20px;
  border: 1px solid rgba(237, 211, 154, 0.13);
  border-radius: 22px;
  background:
    radial-gradient(70% 50% at 50% 18%, rgba(237, 211, 154, 0.08), transparent 70%),
    linear-gradient(160deg, rgba(23, 29, 20, 0.9), rgba(9, 13, 8, 0.94));
  overflow-x: auto;
}

.tree-root {
  padding: 8px 20px;
  border: 1px solid rgba(198, 161, 91, 0.7);
  border-radius: 999px;
  background: rgba(17, 21, 14, 0.92);
  color: var(--gold-soft);
  font-family: var(--font-display);
  font-size: 14px;
  cursor: pointer;
}

.tree-trunk {
  width: 1px;
  height: 18px;
  background: rgba(198, 161, 91, 0.35);
}

.tree-branches {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 16px;
  width: 100%;
}

.tree-branch {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  min-width: 150px;
}

.tree-node {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 220px;
  padding: 8px 13px;
  border: 1px solid rgba(237, 211, 154, 0.18);
  border-radius: 12px;
  background: rgba(20, 25, 17, 0.9);
  color: var(--text);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: border-color var(--motion-fast) ease, background var(--motion-fast) ease;
}

.tree-node:hover,
.tree-node.is-active {
  border-color: rgba(198, 161, 91, 0.7);
  background: rgba(198, 161, 91, 0.1);
}

.tree-node__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-node__count {
  flex: none;
  color: var(--text-muted);
  font-size: 11px;
}

.tree-node--branch {
  padding: 9px 16px;
  border-color: rgba(198, 161, 91, 0.42);
  font-family: var(--font-display);
  font-size: 14px;
}

.tree-node--child {
  border-radius: 999px;
}

.tree-node--leaf {
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 12px;
}

.tree-branch__children {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.tree-child {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.tree-grandchildren {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 5px;
}

.tree-cards {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tree-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  width: 100%;
  padding: 14px 18px;
  border: 1px solid rgba(237, 211, 154, 0.13);
  border-radius: 16px;
  background: linear-gradient(150deg, rgba(25, 31, 22, 0.8), rgba(9, 13, 8, 0.9));
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.tree-card span {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.tree-card strong {
  font-size: 14px;
  font-weight: 600;
}

.tree-card small {
  color: var(--text-muted);
  font-size: 12px;
}

.tree-card__badge {
  flex: none;
  padding: 4px 12px;
  border: 1px solid rgba(198, 161, 91, 0.42);
  border-radius: 999px;
  color: var(--gold-soft);
  font-size: 12px;
}

.tree-new-root {
  align-self: flex-start;
}

.node-drawer {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 4px 2px 8px;
}

.node-drawer__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.node-drawer__head h2 {
  margin: 2px 0 4px;
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 600;
}

.node-drawer__label {
  margin: 4px 0 -4px;
  color: var(--text-muted);
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.node-drawer__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.tree-node--chip {
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 12px;
}

.node-drawer__entries {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.node-entry {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  width: 100%;
  padding: 11px 13px;
  border: 1px solid rgba(237, 211, 154, 0.11);
  border-radius: 12px;
  background: rgba(20, 25, 17, 0.72);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.node-entry:hover {
  border-color: rgba(198, 161, 91, 0.45);
}

.node-entry__title {
  font-size: 13.5px;
}

.node-entry__meta {
  color: var(--text-muted);
  font-size: 11.5px;
}

.node-entry__suggest {
  color: rgba(198, 161, 91, 0.86);
  font-size: 11.5px;
}

.node-drawer__empty {
  margin: 0;
  padding: 16px;
  border: 1px dashed rgba(237, 211, 154, 0.16);
  border-radius: 12px;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.7;
}

.node-drawer__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

@media (max-width: 640px) {
  .tree-branches {
    flex-direction: column;
    align-items: stretch;
  }

  .tree-branch {
    align-items: stretch;
    min-width: 0;
  }

  .tree-node {
    max-width: none;
    justify-content: space-between;
  }

  .tree-branch__children,
  .tree-child,
  .tree-grandchildren {
    align-items: stretch;
  }
}
```

- [ ] **Step 6: 运行测试与类型检查**

Run: `pnpm --dir apps/local test -- src/views/views.test.ts`
Expected: PASS。

Run: `pnpm --dir apps/local test`
Expected: PASS，全部前端测试通过。

Run: `pnpm --dir apps/local exec tsc --noEmit`
Expected: PASS。

- [ ] **Step 7: 提交**

```powershell
git add apps/local/src/views/tree.ts apps/local/src/views/archive.ts apps/local/src/views/views.test.ts apps/local/src/test/factories.ts apps/local/src/main.ts apps/local/src/style.css
git diff --cached --check
git commit -m @'
feat(local): 增加可视化知识树页面

变更：底部导航改为收件箱、树、回顾、设置；树页支持树/全部切换、节点抽屉、节点新建重命名移动删除；归档详情显示 AI 建议节点。
原因：文档需要被整理成可见的树节点，同时保留原有全部档案的检索入口。
验证：pnpm --dir apps/local test；pnpm --dir apps/local exec tsc --noEmit。
风险：旧“档案”路由改名为“树”，无持久化路由状态，不影响数据；AI 建议仍不自动落树。
'@
```

---

## Task 9: 归档确认与删除节点去向

**Files:**
- Modify: `apps/local/src/views/archive.ts:1-15`
- Modify: `apps/local/src/views/archive.ts:83-128`
- Modify: `apps/local/src/views/archive.ts:130-180`
- Modify: `apps/local/src/views/tree.ts:1-20`
- Modify: `apps/local/src/views/tree.ts:230-290`
- Modify: `apps/local/src/views/views.test.ts:1-9`
- Modify: `apps/local/src/views/views.test.ts`（文件末尾追加）
- Modify: `apps/local/src/core/service.ts:200-211`
- Modify: `apps/local/src/core/service.ts:1-40`
- Modify: `apps/local/src/core/service.test.ts:1-5`
- Modify: `apps/local/src/core/service.test.ts:82-100`
- Modify: `apps/local/src/main.ts:1-57`
- Modify: `apps/local/src/main.ts:335-345`
- Modify: `apps/local/src/main.ts:573-581`
- Modify: `apps/local/src/main.ts:739-811`
- Modify: `apps/local/src/main.ts:788-800`
- Modify: `apps/local/src/style.css`（文件末尾追加）
- Test: `apps/local/src/views/views.test.ts`
- Test: `apps/local/src/core/service.test.ts`

- [ ] **Step 1: 写归档确认与删除节点的测试**

`apps/local/src/views/views.test.ts` 的档案视图导入改为：

```ts
import { archiveDecisionHtml, archiveDetailHtml, archiveView, editEntryFormHtml } from './archive';
```

树视图导入改为：

```ts
import { deleteNodeFormHtml, nodeDrawerHtml, nodeFormHtml, pathOf, treePageHtml } from './tree';
```

文件末尾追加：

```ts
describe('archiveDecisionHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术' }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
  ];

  it('offers the AI suggestion, an existing node and unclassified', () => {
    const html = archiveDecisionHtml(
      makeEntry({
        id: 'e1',
        status: 'inbox',
        aiNodeSuggestion: { path: ['技术', '机器人'], confidence: 0.82, reason: '同主题' },
      }),
      nodes,
    );

    expect(html).toContain('data-form="archive"');
    expect(html).toContain('AI 建议：技术 / 机器人');
    expect(html).toContain('82% 把握');
    expect(html).toContain('同主题');
    expect(html).toContain('<option value="tech">技术</option>');
    expect(html).toContain('<option value="robot">技术 / 机器人</option>');
    expect(html).toContain('value="unclassified"');
    expect(html).toContain('data-action="new-node-for-entry" data-id="e1"');
  });

  it('marks a missing suggestion path as new and keeps the suggestion selected', () => {
    const html = archiveDecisionHtml(
      makeEntry({
        id: 'e2',
        status: 'inbox',
        aiNodeSuggestion: { path: ['新领域'], confidence: 0.5, reason: '新方向' },
      }),
      nodes,
    );

    expect(html).toContain('将新建节点');
    expect(html).toContain('value="suggest" selected');
  });
});

describe('deleteNodeFormHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术' }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
  ];

  it('asks where entries go when the node has entries', () => {
    const html = deleteNodeFormHtml({
      node: nodes[1] ?? makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
      nodes,
      entryCount: 3,
    });

    expect(html).toContain('data-form="delete-node"');
    expect(html).toContain('3 条条目不会删除');
    expect(html).toContain('value="parent" checked');
    expect(html).toContain('value="unclassified"');
    expect(html).toContain('移到未归类');
  });

  it('keeps the delete simple when the node is empty', () => {
    const html = deleteNodeFormHtml({
      node: nodes[0] ?? makeNode({ id: 'tech', name: '技术' }),
      nodes,
      entryCount: 0,
    });
    expect(html).toContain('这个节点下没有条目');
    expect(html).toContain('name="moveEntriesTo" value="unclassified"');
  });
});

describe('nodeFormHtml with entry', () => {
  it('carries the entry id through a create-then-archive flow', () => {
    const html = nodeFormHtml({
      mode: 'create',
      node: null,
      nodes: [],
      parentId: null,
      moveTargets: [],
      entryId: 'e9',
    });
    expect(html).toContain('name="entryId" value="e9"');
    expect(html).toContain('新建节点后归档');
  });
});
```

`apps/local/src/core/service.test.ts` 的工厂导入改为：

```ts
import { makeEntry, makeNode } from '../test/factories';
```

在 `describe('archive lifecycle')` 内加：

```ts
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
```

Run: `pnpm --dir apps/local test -- src/views/views.test.ts src/core/service.test.ts`
Expected: FAIL，`archiveDecisionHtml` / `deleteNodeFormHtml` / `listForOrganize` 不存在。

- [ ] **Step 2: 实现归档决策表单**

`apps/local/src/views/archive.ts` 顶部导入改为：

```ts
import type { Entry, Node } from '../core/types';
import { escapeHtml, emptyState, formatDateTime, formatPercent } from '../ui/format';
import {
  aiStatusLabel,
  excerpt,
  fetchLabel,
  sourceLabel,
  suggestionLabel,
} from '../ui/entry-text';
import { entryPreviewFrame } from '../ui/entry-preview';
import { pathOf } from './tree';
```

`detailAction` 的收件箱分支改为：

```ts
  const statusAction =
    entry.status === 'inbox'
      ? `<button class="btn btn-primary" data-action="archive" data-id="${escapeHtml(entry.id)}" type="button">存档并放入知识树</button>`
      : entry.status === 'discarded'
        ? `<button class="btn btn-ghost" data-action="restore" data-id="${escapeHtml(entry.id)}" type="button">撤销丢弃</button>`
        : '';
```

`archiveDetailHtml` 签名改为：

```ts
export function archiveDetailHtml(entry: Entry, nodes: Node[] = []): string {
```

在 `archiveDetailHtml` 的 `summary` 定义后加：

```ts
  const archiveDecision =
    entry.status === 'inbox'
      ? `<section class="detail__ai">
          <h3>归档去向</h3>
          <p class="detail__summary">${
            entry.aiNodeSuggestion
              ? `AI 建议放入「${escapeHtml(entry.aiNodeSuggestion.path.join(' / '))}」`
              : '还没有 AI 建议；可以先手动选择一个节点。'
          }</p>
          <p class="detail__ai-meta">存档时再确认，建议不会自动落树。</p>
        </section>`
      : '';
```

返回模板中 `${summary}` 后加：

```ts
    ${archiveDecision}
```

在 `editEntryFormHtml` 前加：

```ts
export function archiveDecisionHtml(entry: Entry, nodes: Node[]): string {
  const suggestion = entry.aiNodeSuggestion;
  const suggestionPath = suggestion?.path.join(' / ') ?? '';
  const suggestionExists = suggestion
    ? nodes.some((node) => pathOf(nodes, node.id).join(' / ') === suggestionPath)
    : false;
  const suggestionOption = suggestion
    ? `<option value="suggest" selected>AI 建议：${escapeHtml(suggestionPath)}（${formatPercent(suggestion.confidence)} 把握${
        suggestionExists ? '' : ' · 将新建节点'
      }${suggestion.reason ? ` · ${escapeHtml(suggestion.reason)}` : ''}）</option>`
    : '';
  const nodeOptions = [...nodes]
    .sort((left, right) =>
      pathOf(nodes, left.id).join(' / ').localeCompare(pathOf(nodes, right.id).join(' / '), 'zh-CN'),
    )
    .map((node) => {
      const label = pathOf(nodes, node.id).join(' / ');
      return `<option value="${escapeHtml(node.id)}">${escapeHtml(label)}</option>`;
    })
    .join('');

  return `<form class="edit-form archive-decision" data-form="archive">
    <h2>存档并放入知识树</h2>
    <input type="hidden" name="id" value="${escapeHtml(entry.id)}">
    ${suggestion
      ? `<p class="settings-group__hint">AI 建议「${escapeHtml(suggestionPath)}」，默认选中；也可以改选其他节点或暂不归类。</p>`
      : '<p class="settings-group__hint">还没有 AI 建议；可以手动选择一个节点，或先放入未归类。</p>'}
    <label class="field">
      <span>归档去向</span>
      <select name="nodeChoice">
        ${suggestionOption}
        ${nodeOptions}
        <option value="unclassified"${suggestion ? '' : ' selected'}>暂不归类（之后还能整理）</option>
      </select>
    </label>
    <p class="settings-group__hint">AI 建议不会自动落树；点“存档”后才会写入。</p>
    <div class="form-actions">
      <button class="btn btn-ghost" type="button" data-action="close-sheet">取消</button>
      <button class="btn btn-primary" type="submit">存档</button>
    </div>
    <button class="btn btn-quiet" type="button" data-action="new-node-for-entry" data-id="${escapeHtml(entry.id)}">新建节点后归档</button>
  </form>`;
}
```

- [ ] **Step 3: 实现删除节点去向表单与 entryId**

`apps/local/src/views/tree.ts` 的 `NodeFormInput` 加：

```ts
  entryId?: string | null;
```

`nodeFormHtml` 在 `node` 隐藏字段后加：

```ts
    <input type="hidden" name="entryId" value="${escapeHtml(input.entryId ?? '')}">
```

`nodeFormHtml` 的标题改为：

```ts
  const title = isCreate
    ? input.entryId
      ? '新建节点后归档'
      : input.parentId
        ? '新建子节点'
        : '新建一级节点'
    : input.mode === 'rename'
      ? '重命名节点'
      : '移动节点';
```

提交按钮文案改为：

```ts
      <button class="btn btn-primary" type="submit">${isCreate && input.entryId ? '新建并归档' : '保存'}</button>
```

文件末尾加：

```ts
export function deleteNodeFormHtml(input: {
  node: Node;
  nodes: Node[];
  entryCount: number;
}): string {
  const parent = input.node.parentId
    ? input.nodes.find((node) => node.id === input.node.parentId) ?? null
    : null;
  const moveChoices = input.entryCount
    ? `<p class="settings-group__hint">${input.entryCount} 条条目不会删除，选择它们的新位置：</p>
      ${
        parent
          ? `<label class="archive-choice">
              <input type="radio" name="moveEntriesTo" value="parent" checked>
              <span class="archive-choice__body">
                <strong>移到「${escapeHtml(parent.name)}」</strong>
                <small>放进上一级节点</small>
              </span>
            </label>`
          : ''
      }
      <label class="archive-choice">
        <input type="radio" name="moveEntriesTo" value="unclassified"${parent ? '' : ' checked'}>
        <span class="archive-choice__body">
          <strong>移到未归类</strong>
          <small>条目保留，之后再整理</small>
        </span>
      </label>`
    : `<p class="settings-group__hint">这个节点下没有条目，删除后不可恢复。</p>
      <input type="hidden" name="moveEntriesTo" value="unclassified">`;

  return `<form class="edit-form" data-form="delete-node">
    <h2>删除节点「${escapeHtml(input.node.name)}」</h2>
    <input type="hidden" name="id" value="${escapeHtml(input.node.id)}">
    ${moveChoices}
    <div class="form-actions">
      <button class="btn btn-ghost" type="button" data-action="close-sheet">取消</button>
      <button class="btn btn-danger" type="submit">删除节点</button>
    </div>
  </form>`;
}
```

- [ ] **Step 4: 扩展本地服务**

`apps/local/src/core/service.ts` 顶部导出类型区加：

```ts
export type OrganizeScope = 'all' | 'recent' | 'unclassified';
```

`archiveEntry` 改为：

```ts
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
```

`searchArchive` 后加：

```ts
  async listForOrganize(scope: OrganizeScope = 'all'): Promise<Entry[]> {
    const entries = await this.repo.listEntries({ statuses: ['archived'] });
    const sorted = [...entries].sort((left, right) => right.savedAt.localeCompare(left.savedAt));
    if (scope === 'recent') return sorted.slice(0, 50);
    if (scope === 'unclassified') return sorted.filter((entry) => entry.nodeId === null);
    return sorted;
  }
```

- [ ] **Step 5: 接线归档确认与删除表单**

`apps/local/src/main.ts` 的档案视图导入改为：

```ts
import {
  archiveDecisionHtml,
  archiveDetailHtml,
  archiveView,
  editEntryFormHtml,
} from './views/archive';
```

树视图导入改为：

```ts
import {
  deleteNodeFormHtml,
  nodeDrawerHtml,
  nodeFormHtml,
  treePageHtml,
} from './views/tree';
```

`SheetMode` 加 `'archive'`：

```ts
type SheetMode = 'detail' | 'edit' | 'capture' | 'archive' | 'node' | 'node-form';
```

`openDetail` 改为：

```ts
async function openDetail(id: string): Promise<void> {
  const request = ++sheetRequest;
  const [entry, nodes] = await Promise.all([svc().getEntry(id), treeSvc().listNodes()]);
  if (request !== sheetRequest) return;
  if (!entry) {
    toast('这条内容已经不在了');
    return;
  }
  detailId = id;
  openSheet(archiveDetailHtml(entry, nodes), 'detail');
}
```

`archive` 动作改为：

```ts
    case 'archive': {
      if (!id) return;
      const [entry, nodes] = await Promise.all([svc().getEntry(id), treeSvc().listNodes()]);
      if (!entry) return;
      openSheet(archiveDecisionHtml(entry, nodes), 'archive');
      return;
    }
```

`delete-node` 动作改为：

```ts
    case 'delete-node': {
      if (!id) return;
      const nodes = await treeSvc().listNodes();
      const node = nodes.find((item) => item.id === id);
      if (!node) return;
      if (nodes.some((item) => item.parentId === id)) {
        toast('先处理子节点，再删除这个节点');
        return;
      }
      const listing = await treeSvc().list();
      openSheet(
        deleteNodeFormHtml({
          node,
          nodes,
          entryCount: listing.entryCounts.get(id) ?? 0,
        }),
        'node-form',
      );
      return;
    }
```

`new-node` 动作后加：

```ts
    case 'new-node-for-entry': {
      if (!id) return;
      await openNodeForm({ mode: 'create', node: null, parentId: null, entryId: id });
      return;
    }
```

`openNodeForm` 的输入类型加 `entryId?: string | null`，并传给视图：

```ts
async function openNodeForm(input: {
  mode: 'create' | 'rename' | 'move';
  node: Node | null;
  parentId: string | null;
  entryId?: string | null;
}): Promise<void> {
```

```ts
      parentId: input.parentId,
      moveTargets,
      entryId: input.entryId ?? null,
```

`submit` 监听器在 `node` 表单分支前加：

```ts
  if (form.dataset.form === 'archive') {
    const data = new FormData(form);
    const id = String(data.get('id') ?? '');
    const choice = String(data.get('nodeChoice') ?? 'unclassified');
    if (!id) return;

    void (async () => {
      try {
        const entry = await svc().getEntry(id);
        if (!entry) throw new Error('条目不存在');
        let nodeId: string | null = choice === 'unclassified' ? null : choice;
        if (nodeId === 'suggest') {
          if (!entry.aiNodeSuggestion) throw new Error('没有可用的 AI 建议');
          nodeId = (await treeSvc().ensurePath(entry.aiNodeSuggestion.path)).id;
        }
        await svc().archiveEntry(id, nodeId);
        closeSheet();
        toast(nodeId ? '已存档并放入知识树' : '已存档，之后可在树里归类');
        treeMode = 'tree';
        await go('tree');
        if (nodeId) await openNode(nodeId);
        else await render().catch(showFatal);
        companion?.celebrate();
      } catch (error) {
        toast(errorMessage(error, '存档失败'));
      }
    })();
    return;
  }

  if (form.dataset.form === 'delete-node') {
    const data = new FormData(form);
    const id = String(data.get('id') ?? '');
    const moveEntriesTo = String(data.get('moveEntriesTo') ?? 'unclassified');
    if (!id) return;

    void (async () => {
      try {
        const nodes = await treeSvc().listNodes();
        const node = nodes.find((item) => item.id === id);
        if (!node) return;
        const parentId = node.parentId;
        await treeSvc().remove(id, {
          moveEntriesTo: moveEntriesTo === 'parent' ? parentId : null,
        });
        closeSheet();
        toast('节点已删除，条目已保留');
        await render().catch(showFatal);
        if (parentId) await openNode(parentId);
      } catch (error) {
        toast(errorMessage(error, '删除节点失败'));
      }
    })();
    return;
  }
```

`node` 表单分支的提交改为：

```ts
    void (async () => {
      try {
        let nodeId = id;
        if (mode === 'create') {
          nodeId = (await treeSvc().create({ name, parentId })).id;
        } else if (mode === 'rename' && id) {
          await treeSvc().rename(id, name);
        } else if (mode === 'move' && id) {
          await treeSvc().move(id, parentId);
        } else {
          return;
        }
        const entryId = String(data.get('entryId') ?? '');
        if (entryId) {
          await svc().archiveEntry(entryId, nodeId || null);
          closeSheet();
          toast('已新建节点并归档');
          treeMode = 'tree';
          await go('tree');
          if (nodeId) await openNode(nodeId);
          companion?.celebrate();
          return;
        }
        closeSheet();
        toast('知识树已更新');
        await render().catch(showFatal);
        if (nodeId) await openNode(nodeId);
      } catch (error) {
        toast(errorMessage(error, '保存节点失败'));
      }
    })();
```

- [ ] **Step 6: 加归档确认样式**

`apps/local/src/style.css` 末尾追加：

```css
.archive-choice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 13px;
  border: 1px solid rgba(237, 211, 154, 0.14);
  border-radius: 12px;
  background: rgba(20, 25, 17, 0.6);
  cursor: pointer;
}

.archive-choice:has(input:checked) {
  border-color: rgba(198, 161, 91, 0.62);
  background: rgba(198, 161, 91, 0.08);
}

.archive-choice input {
  margin-top: 3px;
  accent-color: var(--gold);
}

.archive-choice__body {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.archive-choice__body strong {
  font-size: 13px;
  font-weight: 600;
}

.archive-choice__body small {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
}

.archive-decision {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
```

- [ ] **Step 7: 运行测试与类型检查**

Run: `pnpm --dir apps/local test -- src/views/views.test.ts src/core/service.test.ts`
Expected: PASS。

Run: `pnpm --dir apps/local test`
Expected: PASS。

Run: `pnpm --dir apps/local exec tsc --noEmit`
Expected: PASS。

- [ ] **Step 8: 提交**

```powershell
git add apps/local/src/views/archive.ts apps/local/src/views/tree.ts apps/local/src/views/views.test.ts apps/local/src/core/service.ts apps/local/src/core/service.test.ts apps/local/src/main.ts apps/local/src/style.css
git diff --cached --check
git commit -m @'
feat(local): 增加归档确认与删除节点去向

变更：收件箱详情改为先选知识树去向再存档；支持接受 AI 建议、改选已有节点、新建节点后归档和暂不归类；删除有内容的节点时选择移到父节点或未归类。
原因：AI 建议不能自动落树，删除节点也不能丢条目，必须让用户在写入前确认。
验证：pnpm --dir apps/local test；pnpm --dir apps/local exec tsc --noEmit。
风险：archiveEntry 新增可选 nodeId，旧调用默认 null，行为不变；删除节点入口从确认框改为表单，数据迁移逻辑不变。
'@
```

---

## Task 10: 批量整理存量档案

**Files:**
- Create: `apps/local/src/views/organize.ts`
- Modify: `apps/local/src/views/tree.ts:60-125`
- Modify: `apps/local/src/views/settings.ts:151-186`
- Modify: `apps/local/src/views/views.test.ts:1-9`
- Modify: `apps/local/src/views/views.test.ts`（文件末尾追加）
- Modify: `apps/local/src/main.ts:1-57`
- Modify: `apps/local/src/main.ts:293-316`
- Modify: `apps/local/src/main.ts:524-581`
- Modify: `apps/local/src/main.ts:954-978`
- Modify: `apps/local/src/style.css`（文件末尾追加）
- Test: `apps/local/src/views/views.test.ts`

- [ ] **Step 1: 写批量整理视图测试**

`apps/local/src/views/views.test.ts` 的树视图导入增加 `treePageHtml` 已有；新增导入：

```ts
import { organizeCardHtml, organizeIntroHtml, organizeSummaryHtml } from './organize';
```

在 `treePageHtml` 的用例末尾加一条断言：

```ts
    expect(html).toContain('data-action="organize-open"');
```

文件末尾追加：

```ts
describe('organizeIntroHtml', () => {
  it('offers three scopes when AI is ready', () => {
    const html = organizeIntroHtml({
      counts: { all: 42, recent: 42, unclassified: 7, pending: 5 },
      aiReady: true,
    });

    expect(html).toContain('全部已归档');
    expect(html).toContain('最近 50 条');
    expect(html).toContain('仅未归类');
    expect(html).toContain('5 条已有建议');
    expect(html).toContain('data-action="organize-start" data-scope="all"');
    expect(html).toContain('data-action="organize-start" data-scope="unclassified"');
  });

  it('only offers existing suggestions when AI is unavailable', () => {
    const html = organizeIntroHtml({
      counts: { all: 7, recent: 7, unclassified: 7, pending: 2 },
      aiReady: false,
    });

    expect(html).toContain('AI 还没有配置或启用');
    expect(html).toContain('data-action="organize-start" data-scope="pending"');
    expect(html).toContain('继续确认 2 条已有建议');
    expect(html).not.toContain('data-action="organize-start" data-scope="all"');
    expect(html).toContain('data-action="organize-settings"');
  });
});

describe('organizeCardHtml', () => {
  const nodes = [makeNode({ id: 'tech', name: '技术' })];

  it('shows an actionable suggestion with existing path', () => {
    const html = organizeCardHtml({
      entry: makeEntry({
        id: 'e1',
        title: '<b>待整理</b>',
        status: 'archived',
        nodeId: null,
        aiNodeSuggestion: { path: ['技术'], confidence: 0.74, reason: '同主题' },
      }),
      nodes,
      paths: ['技术'],
      position: 1,
      total: 3,
      accepted: 0,
      skipped: 0,
      failed: 0,
      busy: false,
      error: null,
    });

    expect(html).toContain('第 1 / 3 条');
    expect(html).toContain('&lt;b&gt;待整理');
    expect(html).toContain('74% 把握');
    expect(html).toContain('同主题');
    expect(html).toContain('data-action="organize-accept">接受建议');
    expect(html).toContain('data-action="organize-skip"');
    expect(html).toContain('data-action="organize-choose"');
    expect(html).toContain('data-action="organize-pause"');
    expect(html).toContain('<option value="tech">技术</option>');
  });

  it('disables accept when the suggested path does not exist', () => {
    const html = organizeCardHtml({
      entry: makeEntry({
        id: 'e2',
        status: 'archived',
        nodeId: null,
        aiNodeSuggestion: { path: ['新领域'], confidence: 0.5, reason: '' },
      }),
      nodes,
      paths: ['技术'],
      position: 2,
      total: 3,
      accepted: 1,
      skipped: 0,
      failed: 0,
      busy: false,
      error: '先改选一个节点',
    });

    expect(html).toContain('路径还不存在');
    expect(html).toContain('data-action="organize-accept" disabled');
    expect(html).toContain('先改选一个节点');
  });

  it('shows the AI busy state', () => {
    const html = organizeCardHtml({
      entry: makeEntry({ id: 'e3', status: 'archived', nodeId: null }),
      nodes,
      paths: [],
      position: 1,
      total: 2,
      accepted: 0,
      skipped: 0,
      failed: 0,
      busy: true,
      error: null,
    });
    expect(html).toContain('AI 正在整理这一条');
    expect(html).toContain('data-action="organize-pause"');
  });
});

describe('organizeSummaryHtml', () => {
  it('lists failures escaped and offers a retry', () => {
    const html = organizeSummaryHtml({
      total: 10,
      accepted: 6,
      skipped: 2,
      failures: [{ title: '<img src=x>', message: '<script>bad</script>' }],
    });

    expect(html).toContain('已归类 6');
    expect(html).toContain('失败 1');
    expect(html).not.toContain('<script>bad</script>');
    expect(html).toContain('&lt;script&gt;bad');
    expect(html).toContain('data-action="organize-retry"');
    expect(html).toContain('data-action="organize-close"');
  });
});
```

Run: `pnpm --dir apps/local test -- src/views/views.test.ts`
Expected: FAIL，`./organize` 不存在。

- [ ] **Step 2: 实现批量整理视图**

创建 `apps/local/src/views/organize.ts`：

```ts
import type { Entry, Node } from '../core/types';
import { escapeHtml, formatPercent } from '../ui/format';
import { excerpt } from '../ui/entry-text';
import { pathOf } from './tree';

export interface OrganizeCounts {
  all: number;
  recent: number;
  unclassified: number;
  pending: number;
}

export interface OrganizeIntroInput {
  counts: OrganizeCounts;
  aiReady: boolean;
}

export interface OrganizeCardInput {
  entry: Entry;
  nodes: Node[];
  paths: string[];
  position: number;
  total: number;
  accepted: number;
  skipped: number;
  failed: number;
  busy: boolean;
  error: string | null;
}

export interface OrganizeSummaryInput {
  total: number;
  accepted: number;
  skipped: number;
  failures: Array<{ title: string; message: string }>;
}

function scopeButton(
  scope: 'all' | 'recent' | 'unclassified' | 'pending',
  label: string,
  count: number,
): string {
  return `<button class="organize-scope" type="button" data-action="organize-start" data-scope="${scope}">
    <span class="organize-scope__body">
      <strong>${label}</strong>
      <small>${count} 条</small>
    </span>
    <span class="settings-row__chevron" aria-hidden="true">›</span>
  </button>`;
}

export function organizeIntroHtml(input: OrganizeIntroInput): string {
  const scopes = input.aiReady
    ? `${scopeButton('all', '全部已归档', input.counts.all)}
      ${scopeButton('recent', '最近 50 条', input.counts.recent)}
      ${scopeButton('unclassified', '仅未归类', input.counts.unclassified)}`
    : input.counts.pending
      ? scopeButton('pending', `继续确认 ${input.counts.pending} 条已有建议`, input.counts.pending)
      : '';

  return `<section class="organize">
    <p class="eyebrow">整理档案</p>
    <h2>逐条确认，不会自动归档</h2>
    <p class="sub">${
      input.counts.pending
        ? `${input.counts.pending} 条未归类档案已有 AI 建议，可以直接继续确认。`
        : 'AI 会先给出建议节点，由你决定是否放入。'
    }</p>
    ${
      input.aiReady
        ? ''
        : `<p class="settings-error">AI 还没有配置或启用。已有建议不受影响；要生成新建议，请先去设置。</p>`
    }
    <div class="organize-scopes">${scopes}</div>
    <p class="settings-group__hint">批量整理不自动归档、不自动建节点、不自动丢弃。随时可以暂停，已生成的建议保存在本机。</p>
    <div class="form-actions">
      ${
        input.aiReady
          ? ''
          : '<button class="btn btn-ghost" type="button" data-action="organize-settings">去设置 AI</button>'
      }
      <button class="btn btn-ghost" type="button" data-action="close-sheet">取消</button>
    </div>
  </section>`;
}

function nodeOptions(nodes: Node[]): string {
  return [...nodes]
    .sort((left, right) =>
      pathOf(nodes, left.id).join(' / ').localeCompare(pathOf(nodes, right.id).join(' / '), 'zh-CN'),
    )
    .map((node) => {
      const label = pathOf(nodes, node.id).join(' / ');
      return `<option value="${escapeHtml(node.id)}">${escapeHtml(label)}</option>`;
    })
    .join('');
}

export function organizeCardHtml(input: OrganizeCardInput): string {
  const entry = input.entry;
  const suggestion = entry.aiNodeSuggestion;
  const suggestionPath = suggestion?.path.join(' / ') ?? '';
  const exists = Boolean(suggestion && input.paths.includes(suggestionPath));
  const acceptDisabled = input.busy || !suggestion || !exists;
  const progress = input.total
    ? Math.round(((input.position - 1) / input.total) * 100)
    : 0;

  const suggestionBlock = suggestion
    ? `<div class="organize-suggestion">
        <span class="eyebrow">AI 建议 · ${formatPercent(suggestion.confidence)} 把握</span>
        <p class="organize-suggestion__path">${escapeHtml(suggestionPath)}</p>
        ${suggestion.reason ? `<p class="organize-suggestion__why">${escapeHtml(suggestion.reason)}</p>` : ''}
        ${
          exists
            ? ''
            : '<p class="organize-suggestion__why">这个路径还不存在。批量整理不会自动建节点，请改选已有节点，或先到树里建好。</p>'
        }
      </div>`
    : input.busy
      ? '<p class="organize-busy">AI 正在整理这一条…</p>'
      : '<p class="organize-busy">AI 没有给出有把握的节点，可以改选或跳过。</p>';

  return `<section class="organize">
    <header class="organize__head">
      <div>
        <p class="eyebrow">整理档案</p>
        <h2>第 ${input.position} / ${input.total} 条</h2>
      </div>
      <span class="organize__counts">已归类 ${input.accepted} · 跳过 ${input.skipped}${
        input.failed ? ` · 失败 ${input.failed}` : ''
      }</span>
    </header>
    <div class="organize-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}">
      <i style="width: ${progress}%"></i>
    </div>
    <div class="organize-entry">
      <strong>${escapeHtml(entry.title)}</strong>
      <small>${escapeHtml(excerpt(entry, 120))}</small>
    </div>
    ${suggestionBlock}
    ${input.error ? `<p class="settings-error">${escapeHtml(input.error)}</p>` : ''}
    <div class="form-actions">
      <button class="btn btn-primary" type="button" data-action="organize-accept"${acceptDisabled ? ' disabled' : ''}>接受建议</button>
      <button class="btn btn-ghost" type="button" data-action="organize-skip"${input.busy ? ' disabled' : ''}>跳过</button>
    </div>
    <label class="field">
      <span>改选已有节点</span>
      <select name="organizeNodeId"${input.busy || input.nodes.length === 0 ? ' disabled' : ''}>
        <option value="">选择一个节点</option>
        ${nodeOptions(input.nodes)}
      </select>
    </label>
    <div class="form-actions">
      <button class="btn btn-ghost" type="button" data-action="organize-choose"${
        input.busy || input.nodes.length === 0 ? ' disabled' : ''
      }>放入所选节点</button>
      <button class="btn btn-quiet" type="button" data-action="organize-pause">暂停并保存进度</button>
    </div>
    <p class="settings-group__hint">接受建议不会修改条目标题、摘要或状态，只写入节点归属。</p>
  </section>`;
}

export function organizeSummaryHtml(input: OrganizeSummaryInput): string {
  return `<section class="organize">
    <p class="eyebrow">整理档案</p>
    <h2>${input.failures.length ? '这一轮结束了，还有几条失败' : '这一轮整理完了'}</h2>
    <p class="sub">本轮 ${input.total} 条 · 已归类 ${input.accepted} · 跳过 ${input.skipped} · 失败 ${input.failures.length}</p>
    ${
      input.failures.length
        ? `<ul class="organize-failures">${input.failures
            .map(
              (failure) =>
                `<li><strong>${escapeHtml(failure.title)}</strong><small>${escapeHtml(failure.message)}</small></li>`,
            )
            .join('')}</ul>`
        : ''
    }
    <p class="settings-group__hint">已生成的建议都保存在本机；没有确认的条目仍在未归类。</p>
    <div class="form-actions">
      ${
        input.failures.length
          ? '<button class="btn btn-primary" type="button" data-action="organize-retry">重试失败条目</button>'
          : ''
      }
      <button class="btn btn-ghost" type="button" data-action="organize-close">回到知识树</button>
    </div>
  </section>`;
}
```

- [ ] **Step 3: 树页与设置页加整理入口**

`apps/local/src/views/tree.ts` 的“AI 整理建议”卡片动作改为：

```ts
  const suggestionCard = listing.pendingCount
    ? `<button class="tree-card" type="button" data-action="organize-open">
        <span><strong>AI 整理建议</strong><small>${listing.pendingCount} 条档案等待确认位置</small></span>
        <span class="tree-card__badge">开始整理</span>
      </button>`
    : '';
```

树页空画布时，在“新建一级节点”按钮前加：

```ts
    ${
      roots.length
        ? ''
        : '<button class="btn btn-primary tree-new-root" type="button" data-action="organize-open">让 AI 整理档案</button>'
    }
```

`apps/local/src/views/settings.ts` 的 `aiPage` 中，在“重新检查配置”按钮后加：

```ts
        <button class="settings-row" type="button" data-action="organize-open">
          <span class="settings-row__label">整理已有档案</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
```

- [ ] **Step 4: 接线批量整理状态机**

`apps/local/src/main.ts` 导入区加：

```ts
import type { OrganizeScope } from './core/service';
import { organizeCardHtml, organizeIntroHtml, organizeSummaryHtml } from './views/organize';
```

`SheetMode` 加 `'organize'`：

```ts
type SheetMode = 'detail' | 'edit' | 'capture' | 'archive' | 'node' | 'node-form' | 'organize';
```

状态区加：

```ts
interface OrganizeFailure {
  entry: Entry;
  message: string;
}

interface OrganizeState {
  queue: Entry[];
  total: number;
  index: number;
  accepted: number;
  skipped: number;
  failures: OrganizeFailure[];
  attempted: Set<string>;
  busy: boolean;
  error: string | null;
}

let organize: OrganizeState | null = null;
```

若 `Entry` 类型尚未导入，在类型导入中加入。

`closeSheet` 中加：

```ts
  organize = null;
```

`openNodeForm` 后加：

```ts
function organizeText(entry: Entry): string {
  const summary = entry.aiSummary?.trim();
  return summary ? summary : entry.content.slice(0, 6000);
}

async function openOrganize(): Promise<void> {
  const [all, unclassified, settings] = await Promise.all([
    svc().listForOrganize('all'),
    svc().listForOrganize('unclassified'),
    svc().getSettings(),
  ]);
  if (!aiStatus) await loadAiStatus();
  openSheet(
    organizeIntroHtml({
      counts: {
        all: all.length,
        recent: Math.min(50, all.length),
        unclassified: unclassified.length,
        pending: unclassified.filter((entry) => entry.aiNodeSuggestion !== null).length,
      },
      aiReady: aiStatus?.configured === true && settings.aiEnabled,
    }),
    'organize',
  );
}

async function startOrganize(scope: OrganizeScope | 'pending'): Promise<void> {
  const raw = await svc().listForOrganize(scope === 'pending' ? 'all' : scope);
  const selected = scope === 'pending'
    ? raw.filter((entry) => entry.aiNodeSuggestion !== null)
    : raw;
  const queue = selected.filter((entry) => entry.nodeId === null);
  const needsAi = queue.some((entry) => entry.aiNodeSuggestion === null);

  if (needsAi) {
    const settings = await svc().getSettings();
    if (!settings.aiEnabled) {
      toast('先在设置里启用 AI 整理');
      return;
    }
    if (!(await ensureAiConsent())) return;
  }

  organize = {
    queue,
    total: queue.length,
    index: 0,
    accepted: 0,
    skipped: selected.length - queue.length,
    failures: [],
    attempted: new Set(),
    busy: false,
    error: null,
  };
  openSheet('<p class="settings-group__hint">正在准备整理…</p>', 'organize');
  await showOrganizeStep();
}

async function renderOrganizeSheet(): Promise<void> {
  const state = organize;
  if (!state) return;
  const entry = state.queue[state.index];
  if (!entry) {
    renderOrganizeSummary();
    return;
  }
  const [nodes, paths] = await Promise.all([treeSvc().listNodes(), treeSvc().listPaths()]);
  if (state !== organize) return;
  const panel = sheetPanel();
  if (!panel) return;
  panel.innerHTML = organizeCardHtml({
    entry,
    nodes,
    paths,
    position: state.index + 1,
    total: state.total,
    accepted: state.accepted,
    skipped: state.skipped,
    failed: state.failures.length,
    busy: state.busy,
    error: state.error,
  });
}

function renderOrganizeSummary(): void {
  const state = organize;
  if (!state) return;
  const panel = sheetPanel();
  if (!panel) return;
  panel.innerHTML = organizeSummaryHtml({
    total: state.total,
    accepted: state.accepted,
    skipped: state.skipped,
    failures: state.failures.map((failure) => ({
      title: failure.entry.title,
      message: failure.message,
    })),
  });
}

async function showOrganizeStep(): Promise<void> {
  const state = organize;
  if (!state) return;

  while (state.index < state.queue.length) {
    const queued = state.queue[state.index];
    if (!queued) {
      state.index += 1;
      continue;
    }
    const fresh = await svc().getEntry(queued.id);
    if (!fresh) {
      state.index += 1;
      continue;
    }
    if (fresh.nodeId !== null) {
      state.skipped += 1;
      state.index += 1;
      continue;
    }
    state.queue[state.index] = fresh;

    if (!fresh.aiNodeSuggestion && !state.attempted.has(fresh.id)) {
      state.attempted.add(fresh.id);
      state.busy = true;
      state.error = null;
      await renderOrganizeSheet();
      try {
        const result = await enrichEntry({
          title: fresh.title,
          text: organizeText(fresh),
          sourceType: fresh.sourceType,
          tree: await treeSvc().listPaths(),
        });
        const updated = await svc().applyAiResult(
          fresh.id,
          result.enrichment,
          result.model,
          result.mode,
        );
        state.queue[state.index] = updated;
      } catch (error) {
        const message = errorMessage(error, 'AI 整理失败');
        state.failures.push({ entry: fresh, message });
        try {
          await svc().markAiError(fresh.id, message);
        } catch {
          // 条目可能在整理期间被删除。
        }
        state.index += 1;
      } finally {
        state.busy = false;
      }
      if (state.index >= state.queue.length) break;
      if (!state.queue[state.index]?.aiNodeSuggestion) continue;
    }

    if (state.index < state.queue.length) {
      await renderOrganizeSheet();
      return;
    }
  }

  state.busy = false;
  renderOrganizeSummary();
}
```

`handleAction` 在 `run-ai` 后加：

```ts
    case 'organize-open':
      await openOrganize();
      return;
    case 'organize-start': {
      const scope = element?.dataset.scope;
      if (
        scope === 'all'
        || scope === 'recent'
        || scope === 'unclassified'
        || scope === 'pending'
      ) {
        await startOrganize(scope);
      }
      return;
    }
    case 'organize-accept': {
      const state = organize;
      const entry = state?.queue[state.index];
      if (!state || !entry) return;
      const suggestion = entry.aiNodeSuggestion;
      if (!suggestion) {
        state.error = '这一条没有 AI 建议，请改选节点或跳过';
        await renderOrganizeSheet();
        return;
      }
      const fresh = await svc().getEntry(entry.id);
      if (!fresh) {
        state.index += 1;
        await showOrganizeStep();
        return;
      }
      if (fresh.nodeId !== null) {
        state.skipped += 1;
        state.index += 1;
        await showOrganizeStep();
        return;
      }
      const paths = await treeSvc().listPaths();
      if (!paths.includes(suggestion.path.join(' / '))) {
        state.error = '建议路径还不存在，请先改选已有节点';
        await renderOrganizeSheet();
        return;
      }
      try {
        const node = await treeSvc().ensurePath(suggestion.path);
        await treeSvc().assignEntry(entry.id, node.id);
        state.accepted += 1;
        state.index += 1;
        state.error = null;
        await showOrganizeStep();
      } catch (error) {
        state.error = errorMessage(error, '放入节点失败');
        await renderOrganizeSheet();
      }
      return;
    }
    case 'organize-choose': {
      const state = organize;
      const entry = state?.queue[state.index];
      if (!state || !entry) return;
      const select = sheetPanel()?.querySelector<HTMLSelectElement>('select[name="organizeNodeId"]');
      const nodeId = select?.value ?? '';
      if (!nodeId) {
        state.error = '先选择一个节点';
        await renderOrganizeSheet();
        return;
      }
      try {
        const fresh = await svc().getEntry(entry.id);
        if (!fresh) {
          state.index += 1;
          await showOrganizeStep();
          return;
        }
        if (fresh.nodeId !== null) {
          state.skipped += 1;
          state.index += 1;
          await showOrganizeStep();
          return;
        }
        await treeSvc().assignEntry(entry.id, nodeId);
        state.accepted += 1;
        state.index += 1;
        state.error = null;
        await showOrganizeStep();
      } catch (error) {
        state.error = errorMessage(error, '放入节点失败');
        await renderOrganizeSheet();
      }
      return;
    }
    case 'organize-skip': {
      const state = organize;
      if (!state) return;
      state.index += 1;
      state.error = null;
      await showOrganizeStep();
      return;
    }
    case 'organize-pause': {
      const state = organize;
      if (!state) return;
      organize = null;
      closeSheet();
      toast('已暂停整理，AI 建议已保留');
      treeMode = 'tree';
      await render().catch(showFatal);
      return;
    }
    case 'organize-retry': {
      const state = organize;
      if (!state || state.failures.length === 0) return;
      const failures = state.failures;
      state.queue = failures.map((failure) => failure.entry);
      state.total = state.queue.length;
      state.index = 0;
      state.failures = [];
      state.error = null;
      for (const failure of failures) state.attempted.delete(failure.entry.id);
      await showOrganizeStep();
      return;
    }
    case 'organize-close': {
      organize = null;
      closeSheet();
      treeMode = 'tree';
      await go('tree');
      return;
    }
    case 'organize-settings':
      organize = null;
      closeSheet();
      await go('settings');
      settingsPage = 'ai';
      await render().catch(showFatal);
      return;
```

`bootstrap` 的 dialog `close` 监听器中，在 `detailId = null;` 后加：

```ts
    organize = null;
```

- [ ] **Step 5: 加批量整理样式**

`apps/local/src/style.css` 末尾追加：

```css
.organize {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.organize__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.organize__head h2 {
  margin: 2px 0 0;
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 600;
}

.organize__counts {
  color: var(--text-muted);
  font-size: 11.5px;
  white-space: nowrap;
}

.organize-progress {
  height: 5px;
  border-radius: 999px;
  background: rgba(237, 211, 154, 0.12);
  overflow: hidden;
}

.organize-progress i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--gold);
  transition: width var(--motion-fast) ease;
}

.organize-scopes {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.organize-scope {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 13px 15px;
  border: 1px solid rgba(237, 211, 154, 0.14);
  border-radius: 14px;
  background: rgba(20, 25, 17, 0.65);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.organize-scope:hover {
  border-color: rgba(198, 161, 91, 0.5);
}

.organize-scope__body {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.organize-scope__body strong {
  font-size: 13.5px;
  font-weight: 600;
}

.organize-scope__body small {
  color: var(--text-muted);
  font-size: 11.5px;
}

.organize-entry {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 13px 15px;
  border: 1px solid rgba(237, 211, 154, 0.12);
  border-radius: 14px;
  background: rgba(20, 25, 17, 0.72);
}

.organize-entry strong {
  font-size: 14px;
  font-weight: 600;
}

.organize-entry small {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.organize-suggestion {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 13px 15px;
  border: 1px solid rgba(198, 161, 91, 0.5);
  border-radius: 14px;
  background: rgba(198, 161, 91, 0.07);
}

.organize-suggestion__path {
  margin: 2px 0;
  color: var(--gold-soft);
  font-family: var(--font-display);
  font-size: 17px;
}

.organize-suggestion__why {
  margin: 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.6;
}

.organize-busy {
  margin: 0;
  padding: 14px 15px;
  border: 1px dashed rgba(237, 211, 154, 0.2);
  border-radius: 14px;
  color: var(--text-muted);
  font-size: 12px;
}

.organize-failures {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.organize-failures li {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 12px;
  border: 1px solid rgba(198, 111, 91, 0.3);
  border-radius: 12px;
  background: rgba(198, 111, 91, 0.06);
}

.organize-failures strong {
  font-size: 12.5px;
  font-weight: 600;
}

.organize-failures small {
  color: var(--text-muted);
  font-size: 11.5px;
}
```

- [ ] **Step 6: 运行测试与类型检查**

Run: `pnpm --dir apps/local test -- src/views/views.test.ts`
Expected: PASS。

Run: `pnpm --dir apps/local test`
Expected: PASS。

Run: `pnpm --dir apps/local exec tsc --noEmit`
Expected: PASS。

- [ ] **Step 7: 提交**

```powershell
git add apps/local/src/views/organize.ts apps/local/src/views/tree.ts apps/local/src/views/settings.ts apps/local/src/views/views.test.ts apps/local/src/main.ts apps/local/src/style.css
git diff --cached --check
git commit -m @'
feat(local): 增加存量档案批量整理

变更：树页、设置页和未归类入口可启动批量整理；支持全部、最近 50 条、仅未归类三种范围，逐条接受/改选/跳过/暂停/重试失败，已有建议直接续做。
原因：旧档案需要批量进入知识树，同时必须逐条确认，不能自动归档或自动建节点。
验证：pnpm --dir apps/local test；pnpm --dir apps/local exec tsc --noEmit。
风险：批量只写 nodeId，不改状态和内容；建议为空或路径不存在时不能直接接受；AI 调用沿用现有授权与错误记录。
'@
```

---

## Task 11: 导出导入带知识树

**Files:**
- Modify: `apps/local/src/core/types.ts:83-87`
- Modify: `apps/local/src/core/import.ts:1-10`
- Modify: `apps/local/src/core/import.ts:84-207`
- Modify: `apps/local/src/core/service.ts:18-27`
- Modify: `apps/local/src/core/service.ts:60-100`
- Modify: `apps/local/src/core/service.ts:520-569`
- Modify: `apps/local/src/core/service.test.ts:283-316`
- Modify: `apps/local/src/core/service.test.ts:338-349`
- Modify: `apps/local/src/main.ts:884-887`
- Test: `apps/local/src/core/service.test.ts`

- [ ] **Step 1: 写导出导入测试**

`apps/local/src/core/service.test.ts` 的导出用例改为：

```ts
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
```

Markdown 用例改为：

```ts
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
```

Run: `pnpm --dir apps/local test -- src/core/service.test.ts`
Expected: FAIL，导出仍是 v2 且没有 nodes。

- [ ] **Step 2: 扩展导入结果类型**

`apps/local/src/core/types.ts` 的 `ImportResult` 改为：

```ts
export interface ImportResult {
  imported: number;
  skipped: number;
  total: number;
  nodesImported: number;
  nodesSkipped: number;
}
```

- [ ] **Step 3: 导入节点**

`apps/local/src/core/import.ts` 的类型导入加入 `Node`：

```ts
import type {
  AiStatus,
  AiSuggestion,
  CaptureType,
  Entry,
  EntrySourceType,
  EntryStatus,
  FetchStatus,
  Node,
} from './types';
```

在 `normalizeLegacyEntry` 后加：

```ts
/** 导入节点：名称、层级和来源做最小校验，非法记录返回 null。 */
export function normalizeImportedNode(
  raw: unknown,
  now: Date,
  idFactory: () => string,
): Node | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const name = asString(record.name).slice(0, 20);
  if (!name) return null;
  const createdAt = parseIsoOrNull(record.created_at) ?? now.toISOString();
  return {
    id: asString(record.id) || idFactory(),
    parentId: asString(record.parent_id) || asString(record.parentId) || null,
    name,
    sortOrder: Math.max(0, Math.floor(asNumber(record.sort_order ?? record.sortOrder, 0))),
    origin: oneOf(record.origin, ['manual', 'ai'] as const) ?? 'manual',
    createdAt,
    updatedAt: parseIsoOrNull(record.updated_at) ?? createdAt,
  };
}

function depthWithin(node: Node, byId: Map<string, Node>): number {
  let depth = 1;
  let cursor = node;
  const seen = new Set<string>([node.id]);
  while (cursor.parentId) {
    const parent = byId.get(cursor.parentId);
    // 缺失父节点按一级处理；循环引用直接判为超深并丢弃。
    if (!parent) return depth;
    if (seen.has(parent.id)) return Number.POSITIVE_INFINITY;
    seen.add(parent.id);
    depth += 1;
    cursor = parent;
  }
  return depth;
}
```

`importLegacyExport` 的签名和返回改为：

```ts
export interface ImportedExport {
  entries: Entry[];
  nodes: Node[];
  total: number;
  skipped: number;
  nodesSkipped: number;
}

export function importLegacyExport(
  text: string,
  now: Date = new Date(),
  idFactory: () => string = () => crypto.randomUUID(),
): ImportedExport {
```

版本上限改为：

```ts
  if (Number.isFinite(version) && version > 3) {
    throw new Error('导出文件版本过新，请升级知树后再导入');
  }
```

在 `const rawEntries = ...` 后加节点解析：

```ts
  const rawNodes =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    && Array.isArray((parsed as { nodes?: unknown }).nodes)
      ? ((parsed as { nodes: unknown[] }).nodes)
      : [];
  const parsedNodes: Node[] = [];
  const nodeIds = new Set<string>();
  let nodesSkipped = 0;
  for (const raw of rawNodes) {
    const node = normalizeImportedNode(raw, now, idFactory);
    if (!node || nodeIds.has(node.id)) {
      nodesSkipped += 1;
      continue;
    }
    nodeIds.add(node.id);
    parsedNodes.push(node);
  }
  const nodeById = new Map(parsedNodes.map((node) => [node.id, node]));
  const nodes = parsedNodes
    .filter((node) => depthWithin(node, nodeById) <= 3)
    .map((node) =>
      node.parentId && nodeById.has(node.parentId) ? node : { ...node, parentId: null },
    )
    .sort((left, right) => depthWithin(left, nodeById) - depthWithin(right, nodeById));
  nodesSkipped += parsedNodes.length - nodes.length;
```

返回改为：

```ts
  return { entries, nodes, total: rawEntries.length, skipped, nodesSkipped };
```

- [ ] **Step 4: 导出节点并清洗导入归属**

`apps/local/src/core/service.ts` 的类型导入加入 `Node`：

```ts
import type {
  CaptureInput,
  Entry,
  ImportResult,
  Node,
  Review,
  ReviewStatus,
  ReviewView,
  Settings,
  Stats,
} from './types';
```

`exportRecord` 在 `archived_at` 后加：

```ts
    node_id: entry.nodeId,
    ai_node_json: entry.aiNodeSuggestion,
```

`exportRecord` 后加：

```ts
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
```

`importLegacyJson` 改为：

```ts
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
```

`exportJson` 改为：

```ts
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
```

`exportMarkdown` 改为：

```ts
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
```

- [ ] **Step 5: 导入完成提示带节点数**

`apps/local/src/main.ts` 的导入回调改为：

```ts
      .then(async (result) => {
        const nodeNote = result.nodesImported ? `，节点 ${result.nodesImported} 个` : '';
        toast(`导入 ${result.imported} 条${nodeNote}，跳过 ${result.skipped} 条`);
        await render().catch(showFatal);
      })
```

- [ ] **Step 6: 运行测试与类型检查**

Run: `pnpm --dir apps/local test -- src/core/service.test.ts`
Expected: PASS。

Run: `pnpm --dir apps/local test`
Expected: PASS。

Run: `pnpm --dir apps/local exec tsc --noEmit`
Expected: PASS。

- [ ] **Step 7: 提交**

```powershell
git add apps/local/src/core/types.ts apps/local/src/core/import.ts apps/local/src/core/service.ts apps/local/src/core/service.test.ts apps/local/src/main.ts
git diff --cached --check
git commit -m @'
feat(local): 导出导入包含知识树

变更：JSON 备份升级为 v3，加入 nodes 与条目的 node_id、ai_node_json；导入时恢复节点层级，孤立或超深节点降级处理；Markdown 导出增加节点路径。
原因：知识树成为核心数据后，备份与迁移必须保留树结构，旧备份仍要能导入。
验证：pnpm --dir apps/local test；pnpm --dir apps/local exec tsc --noEmit。
风险：导出版本从 2 升到 3，旧版客户端无法导入新文件；旧 v2 文件仍可导入，缺节点字段按未归类处理。
'@
```

---

## Task 12: 服务端三级分类与 AI 整理接口

**Files:**
- Modify: `apps/api/src/services/categories.ts`
- Modify: `apps/api/src/lib/errors.ts`
- Create: `apps/api/src/contract/mapping.ts`
- Modify: `apps/api/src/routes/index.ts`
- Modify: `apps/web/categories.html`
- Modify: `docs/api/后端接口契约.md`
- Modify: `docs/ops/deployment.md`
- Test: `apps/api/test/categories-depth.test.ts`
- Test: `apps/api/test/contract-mapping.test.ts`

- [ ] **Step 1: 写失败测试**

创建 `apps/api/test/categories-depth.test.ts`：

```ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { CATEGORY_MAX_DEPTH, parentChainProblem } from '../src/services/categories.js';

test('三级分类允许，第四级拒绝', () => {
  assert.equal(CATEGORY_MAX_DEPTH, 3);
  assert.equal(parentChainProblem(0, false), 'missing');
  assert.equal(parentChainProblem(1, false), null);
  assert.equal(parentChainProblem(2, false), null);
  assert.equal(parentChainProblem(3, false), 'depth');
  assert.equal(parentChainProblem(4, false), 'depth');
});

test('父链包含自身时优先返回循环错误', () => {
  assert.equal(parentChainProblem(2, true), 'cycle');
  assert.equal(parentChainProblem(0, true), 'missing');
});
```

创建 `apps/api/test/contract-mapping.test.ts`：

```ts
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
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm --dir apps/api test`
Expected: FAIL，报错 `Cannot find module '../src/services/categories.js'` 的 `parentChainProblem` 导出，以及 `Cannot find module '../src/contract/mapping.js'`。

- [ ] **Step 3: 实现契约映射函数**

创建 `apps/api/src/contract/mapping.ts`：

```ts
import type { AiEnrichmentDTO, AiNodeSuggestionDTO } from '@knowtree/contract';
import { AppError } from '../lib/errors.js';
import type { EnrichmentResult } from '../services/ai.js';

const NODE_NAME_MAX = 20;
const TAG_MAX = 5;
const TREE_MAX = 200;
const TREE_PATH_MAX = 80;

export interface ContractAiInput {
  title: string;
  text: string;
  sourceType: 'text' | 'link' | 'file';
  tree: string[];
}

function clip(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('') : value;
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function sanitizeKeywords(keywords: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const keyword of keywords) {
    const tag = clip(normalize(keyword).replace(/^#+/, ''), NODE_NAME_MAX);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= TAG_MAX) break;
  }
  return tags;
}

function pathSegments(path: string): string[] {
  return path
    .split('/')
    .map((segment) => clip(normalize(segment), NODE_NAME_MAX))
    .filter(Boolean)
    .slice(0, 3);
}

function nodeFor(
  category: string | null,
  confidence: number,
  tree: string[],
): AiNodeSuggestionDTO | null {
  if (!category) return null;
  const name = pathSegments(category).at(-1) ?? '';
  if (!name) return null;
  const match = tree
    .map(pathSegments)
    .find((segments) => segments.at(-1)?.toLocaleLowerCase() === name.toLocaleLowerCase());
  const path = match && match.length > 0 ? match : [name];
  return {
    path,
    confidence: Math.min(1, Math.max(0, confidence)),
    reason: match
      ? `与现有节点「${path.join(' / ')}」同名或同主题`
      : `现有树中没有「${path[0]}」，建议新建`,
  };
}

/** 把服务端 AI 整理结果收敛成共享契约；不写数据库，也不自动挂节点。 */
export function toContractAiEnrichment(
  result: EnrichmentResult,
  input: ContractAiInput,
): AiEnrichmentDTO {
  const category = result.category?.trim() || null;
  const confidence = Math.min(1, Math.max(0, result.confidence));
  const suggestedAction: AiEnrichmentDTO['suggestedAction'] = !category
    ? 'unsure'
    : confidence >= 0.75
      ? 'archive'
      : 'review';
  const fallback = clip(input.text.replace(/\s+/g, ' ').trim(), 120);
  return {
    summary: clip(result.summary?.trim() || fallback || '暂无摘要', 300),
    tags: sanitizeKeywords(result.keywords),
    valueScore: confidence,
    suggestedAction,
    reason: category
      ? `AI 建议归入「${clip(category, 40)}」（把握度 ${Math.round(confidence * 100)}%）`
      : 'AI 没有给出明确分类，建议人工确认',
    duplicateHint: null,
    node: nodeFor(category, confidence, input.tree),
  };
}

/** 校验并清洗 HTTP 请求体；正文为空时直接返回稳定的 VALIDATION_FAILED。 */
export function parseContractAiInput(body: unknown): ContractAiInput {
  const record = typeof body === 'object' && body !== null
    ? body as Record<string, unknown>
    : {};
  const title = typeof record.title === 'string' ? clip(normalize(record.title), 200) : '';
  const text = typeof record.text === 'string' ? record.text.trim() : '';
  if (!text) {
    throw new AppError('VALIDATION_FAILED', 400, '整理内容不能为空', {
      fields: { text: '请先提供要整理的正文' },
    });
  }
  const sourceType = record.sourceType === 'link' || record.sourceType === 'file'
    ? record.sourceType
    : 'text';
  const tree = Array.isArray(record.tree)
    ? record.tree
      .filter((item): item is string => typeof item === 'string')
      .map((item) => clip(normalize(item), TREE_PATH_MAX))
      .filter(Boolean)
      .slice(0, TREE_MAX)
    : [];
  return { title, text: clip(text, 12000), sourceType, tree };
}
```

- [ ] **Step 4: 把服务端分类深度改为三级**

在 `apps/api/src/services/categories.ts` 的 `CATEGORY_SELECT` 后面加入：

```ts
export const CATEGORY_MAX_DEPTH = 3;

export type ParentChainProblem = 'missing' | 'cycle' | 'depth';

/**
 * 父链从父分类向上数：1 = 父分类是根，2 = 二级，3 = 三级。
 * 父链达到 3 时，再加一级就是第 4 级，必须拒绝。
 */
export function parentChainProblem(
  chainLength: number,
  containsMoving: boolean,
): ParentChainProblem | null {
  if (chainLength === 0) return 'missing';
  if (containsMoving) return 'cycle';
  if (chainLength >= CATEGORY_MAX_DEPTH) return 'depth';
  return null;
}
```

把文件末尾的 `assertValidParent` 整个替换为：

```ts
async function categoryChain(userId: string, id: string): Promise<Category[]> {
  const chain: Category[] = [];
  const seen = new Set<string>();
  let current = await getCategory(userId, id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    if (chain.length > CATEGORY_MAX_DEPTH) break;
    current = current.parent_id ? await getCategory(userId, current.parent_id) : null;
  }
  return chain;
}

async function assertValidParent(
  userId: string,
  parentId: string | null,
  movingId?: string,
): Promise<void> {
  if (!parentId) return;
  const chain = await categoryChain(userId, parentId);
  const problem = parentChainProblem(
    chain.length,
    Boolean(movingId && chain.some((category) => category.id === movingId)),
  );
  if (problem === 'missing') {
    throw new AppError('VALIDATION_FAILED', 400, '父分类不存在', {
      fields: { parent_id: '请选择有效的父分类' },
    });
  }
  if (problem === 'cycle') {
    throw new AppError('VALIDATION_FAILED', 400, '分类不能移动到自己的子分类下', {
      fields: { parent_id: '不能选择自身或子分类作为父级' },
    });
  }
  if (problem === 'depth') {
    throw new AppError('VALIDATION_FAILED', 400, '分类最多三级，不能在三级分类下继续创建', {
      fields: { parent_id: '三级分类下不能再创建子分类' },
    });
  }
}
```

在 `updateCategory` 中把这一行：

```ts
    await assertValidParent(userId, nextParent);
```

替换为：

```ts
    await assertValidParent(userId, nextParent, id);
```

- [ ] **Step 5: 增加 AI 细分错误码**

在 `apps/api/src/lib/errors.ts` 的 `ErrorCode` 联合类型中，`AI_UNAVAILABLE` 后面加入：

```ts
  | 'AI_TIMEOUT'
  | 'AI_INVALID_RESPONSE'
  | 'AI_REQUEST_FAILED'
```

- [ ] **Step 6: 增加无状态 AI 整理路由**

`apps/api/src/routes/index.ts` 第 21 行的 AI 导入改为：

```ts
import { EMBEDDING_DIM, enrichContent, isAiConfigured, testAiConnection } from '../services/ai.js';
```

在 `AppError` 导入后面加入：

```ts
import { parseContractAiInput, toContractAiEnrichment } from '../contract/mapping.js';
```

在 `r.post('/ai/test', ...)` 后面加入：

```ts
r.post('/ai/enrich', h(async (req, res) => {
  const input = parseContractAiInput(req.body);
  const categories = Array.from(
    new Map(input.tree.map((path) => {
      const segments = path.split('/').map((part) => part.trim()).filter(Boolean);
      const name = segments.at(-1) ?? path;
      return [name, { id: `tree-${name}`, name, description: path }] as const;
    })).values(),
  );
  const result = await enrichContent({
    title: input.title,
    content: input.text,
    categories,
    allowTitle: false,
    allowSummary: true,
    allowClassification: true,
  });
  if (result.error) {
    const code = result.error.code;
    const status = code === 'AI_TIMEOUT' ? 504 : 502;
    const message = code === 'AI_TIMEOUT'
      ? 'AI 响应超时，请稍后重试'
      : code === 'AI_INVALID_RESPONSE'
        ? 'AI 返回格式无效，请重试'
        : 'AI 服务暂时不可用，请稍后重试';
    throw new AppError(code, status, message, { retryable: true });
  }
  res.json(toContractAiEnrichment(result, input));
}));
```

- [ ] **Step 7: Web 分类页支持三级显示**

`apps/web/categories.html` 的说明文字改为：

```html
    <p class="manage-intro">分类最多三级，支持主分类、二级分类和三级分类。分类下还有知识或子分类时不能删除，也不会连带移动或删除知识。</p>
```

把从 `function categoryNode(category, child) {` 到 `function optionsMarkup(...) { ... }` 的整段（保留 `topLevel`、`childrenOf`、`reload` 不变）替换为：

```js
    function categoryNode(category, depth) {
      var child = depth > 0;
      return (
        '<div class="category-node' + (child ? ' category-node--child' : '') + '" data-category-id="' + esc(category.id) + '">' +
          '<span class="category-glyph" aria-hidden="true">' + (child ? '└' : '🌿') + '</span>' +
          '<div class="category-node__copy">' +
            '<h3>' + esc(category.name) + '</h3>' +
            '<p>' + esc(category.description || (child ? '子分类' : '主分类')) + '</p>' +
          '</div>' +
          '<div class="category-actions">' +
            (depth < 2 ? '<button class="mini-btn" type="button" data-category-action="add-child" data-id="' + esc(category.id) + '">加子类</button>' : '') +
            '<button class="mini-btn" type="button" data-category-action="edit" data-id="' + esc(category.id) + '">编辑</button>' +
            '<button class="mini-btn category-delete" type="button" data-category-action="delete" data-id="' + esc(category.id) + '">删除</button>' +
          '</div>' +
        '</div>'
      );
    }

    function depthOf(category) {
      var byId = {};
      categories.forEach(function (item) { byId[item.id] = item; });
      var depth = 0;
      var current = category;
      var guard = 0;
      while (current && current.parent_id && guard < 6) {
        current = byId[current.parent_id];
        depth += 1;
        guard += 1;
      }
      return depth;
    }

    function descendantsOf(id) {
      var result = [];
      var queue = [id];
      var seen = {};
      seen[id] = true;
      while (queue.length) {
        var parentId = queue.shift();
        childrenOf(parentId).forEach(function (child) {
          if (seen[child.id]) return;
          seen[child.id] = true;
          result.push(child.id);
          queue.push(child.id);
        });
      }
      return result;
    }

    function branch(category, depth) {
      var children = childrenOf(category.id);
      return categoryNode(category, depth) +
        (children.length
          ? '<div class="category-children">' + children.map(function (child) {
              return branch(child, depth + 1);
            }).join('') + '</div>'
          : '');
    }

    function render() {
      var roots = topLevel();
      board.innerHTML = roots.map(function (root) {
        return '<article class="category-group">' + branch(root, 0) + '</article>';
      }).join('');
      empty.hidden = roots.length > 0;
    }

    function orderedCategories() {
      var ordered = [];
      function walk(parentId) {
        childrenOf(parentId).forEach(function (category) {
          ordered.push(category);
          walk(category.id);
        });
      }
      walk(null);
      return ordered;
    }

    function optionsMarkup(selectedParent, excludedId) {
      var blocked = excludedId ? descendantsOf(excludedId) : [];
      var options = orderedCategories().filter(function (category) {
        return category.id !== excludedId
          && blocked.indexOf(category.id) === -1
          && depthOf(category) < 2;
      }).map(function (category) {
        return '<option value="' + esc(category.id) + '"' +
          (selectedParent === category.id ? ' selected' : '') + '>' +
          (depthOf(category) ? '└ ' : '') + esc(category.name) + '</option>';
      }).join('');
      return '<option value="">主分类</option>' + options;
    }
```

- [ ] **Step 8: 同步 API 文档**

`docs/api/后端接口契约.md`：

1. 第 11 行的“两级分类”改为“三级分类”。
2. 第 166 行改为：

```markdown
> 分类最多三级；父分类必须属于同一用户，且不能选择自身或后代作为父级。分类下有知识、子分类、名称冲突或层级非法时返回稳定 `CONFLICT/VALIDATION_FAILED`，不会自动解绑知识。
```

3. 在 `### 7.5 子资源：版本 / 互链 / 归类 / 合并` 后面加入：

```markdown
### 7.5b AI 状态与无状态整理
**`GET /api/v1/ai/status`** → 200 `{ configured, mode:"ai|fallback", chatModel, embeddingModel, embeddingDimension, features, lastError, lastErrorAt }`
**`POST /api/v1/ai/enrich`** — 不写数据库、不挂节点：
```jsonc
{ "title":"焊接机器人", "text":"正文", "sourceType":"text|link|file", "tree":["技术 / 机器人"] }
```
→ 200 契约 `AiEnrichmentDTO`：
```jsonc
{ "summary":"摘要","tags":["焊接"],"valueScore":0.82,
  "suggestedAction":"archive|review|discard|unsure","reason":"理由",
  "duplicateHint":null,
  "node":{ "path":["技术","机器人"],"confidence":0.82,"reason":"同主题" } }
```
> 未配置 AI 时走规则降级；已配置但上游超时、返回非法 JSON 或请求失败时返回 `AI_TIMEOUT / AI_INVALID_RESPONSE / AI_REQUEST_FAILED`，不回传上游响应正文。
```

`docs/ops/deployment.md` 第 97 行的“分类最多两级”改为“分类最多三级”。

- [ ] **Step 9: 运行测试与类型检查**

Run: `pnpm --dir apps/api test`
Expected: PASS，新增两个测试文件全部通过。

Run: `pnpm --dir apps/api lint`
Expected: PASS，无类型错误。

- [ ] **Step 10: 提交**

```powershell
git add apps/api/src/services/categories.ts apps/api/src/lib/errors.ts apps/api/src/contract/mapping.ts apps/api/src/routes/index.ts apps/api/test/categories-depth.test.ts apps/api/test/contract-mapping.test.ts apps/web/categories.html docs/api/后端接口契约.md docs/ops/deployment.md
git diff --cached --check
git commit -m @'
feat(api): 对齐知识树契约并增加 AI 整理接口

变更：分类深度放宽到三级并补循环检测；新增无状态 POST /ai/enrich、契约映射函数和对应测试；Web 分类页支持三级展示与父级选择。
原因：HTML 与本地客户端必须共用一套节点与 AI 契约，现有两级分类无法承载本地三级知识树。
验证：pnpm --dir apps/api test；pnpm --dir apps/api lint。
风险：分类深度放宽属于 P1 行为变更，旧数据不受影响；回滚恢复两级校验即可，已创建的三级分类会暂不显示。
'@
```

---

## Task 13: 统一 HTTP 契约客户端

**Files:**
- Create: `packages/contract/src/http.ts`
- Modify: `packages/contract/src/index.ts`
- Create: `apps/local/src/adapters/fake-http-api.ts`
- Test: `apps/local/src/adapters/http-api.test.ts`

- [ ] **Step 1: 写 HTTP 契约测试与内存假 API**

创建 `apps/local/src/adapters/fake-http-api.ts`：

```ts
import type { AiEnrichmentDTO } from '@knowtree/contract';

interface FakeCategory {
  id: string;
  name: string;
  parent_id: string | null;
  description: string | null;
  created_at: string;
  updated_at: string;
}

interface FakeEntry {
  id: string;
  category_id: string | null;
  title: string;
  summary: string | null;
  content: string;
  source_url: string | null;
  source_name: string | null;
  source_mime: string | null;
  capture_type: 'web' | 'manual' | 'clip' | 'image' | 'file';
  status: string;
  classification_status: string;
  classification_confidence: number | null;
  suggested_category_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface FakeApi {
  fetchImpl: typeof fetch;
  seedEntry(input: {
    title: string;
    status: 'inbox' | 'archived' | 'discarded';
    nodeId?: string | null;
  }): Promise<string>;
}

export function createFakeApi(): FakeApi {
  const categories: FakeCategory[] = [];
  const entries: FakeEntry[] = [];
  let tick = 0;
  let categorySeq = 0;
  let entrySeq = 0;

  const now = () =>
    new Date(Date.parse('2026-12-10T00:00:00.000Z') + tick++ * 1_000).toISOString();

  const json = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  const failure = (status: number, code: string, message: string) =>
    json({ error: { code, message, requestId: 'fake', retryable: false } }, status);

  const byId = (id: string) => categories.find((item) => item.id === id) ?? null;

  const depthOf = (category: FakeCategory): number => {
    let depth = 1;
    let current: FakeCategory | null = category;
    let guard = 0;
    while (current?.parent_id && guard < 6) {
      current = byId(current.parent_id);
      depth += 1;
      guard += 1;
    }
    return depth;
  };

  const contains = (candidateParentId: string, movingId: string): boolean => {
    let current: FakeCategory | null = byId(candidateParentId);
    let guard = 0;
    while (current && guard < 6) {
      if (current.id === movingId) return true;
      current = current.parent_id ? byId(current.parent_id) : null;
      guard += 1;
    }
    return false;
  };

  const siblingConflict = (name: string, parentId: string | null, excludeId?: string) =>
    categories.some((item) =>
      item.id !== excludeId
      && item.parent_id === parentId
      && item.name.toLocaleLowerCase() === name.toLocaleLowerCase());

  const validateParent = (parentId: string | null, movingId?: string): Response | null => {
    if (!parentId) return null;
    const parent = byId(parentId);
    if (!parent) return failure(400, 'VALIDATION_FAILED', '父分类不存在');
    if (movingId && contains(parentId, movingId)) {
      return failure(400, 'VALIDATION_FAILED', '分类不能移动到自己的子分类下');
    }
    if (depthOf(parent) >= 3) {
      return failure(400, 'VALIDATION_FAILED', '分类最多三级');
    }
    return null;
  };

  const visibleEntries = () => entries.filter((entry) => !entry.deleted_at);

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};

    if (method === 'GET' && path === '/categories') {
      return json([...categories].sort((left, right) => left.name.localeCompare(right.name, 'zh-CN')));
    }

    if (method === 'POST' && path === '/categories') {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) return failure(400, 'VALIDATION_FAILED', '分类名称不能为空');
      const parentId = typeof body.parent_id === 'string' && body.parent_id ? body.parent_id : null;
      const invalid = validateParent(parentId);
      if (invalid) return invalid;
      if (siblingConflict(name, parentId)) return failure(409, 'CONFLICT', '同一级下已存在同名分类');
      const timestamp = now();
      const category: FakeCategory = {
        id: `cat-${++categorySeq}`,
        name,
        parent_id: parentId,
        description: null,
        created_at: timestamp,
        updated_at: timestamp,
      };
      categories.push(category);
      return json(category, 201);
    }

    const categoryMatch = path.match(/^\/categories\/([^/]+)$/);
    if (categoryMatch && method === 'PATCH') {
      const category = byId(decodeURIComponent(categoryMatch[1]));
      if (!category) return failure(404, 'NOT_FOUND', '分类不存在');
      const nextName = typeof body.name === 'string' ? body.name.trim() : category.name;
      const nextParent = body.parent_id === undefined
        ? category.parent_id
        : (typeof body.parent_id === 'string' && body.parent_id ? body.parent_id : null);
      if (body.name !== undefined || body.parent_id !== undefined) {
        if (!nextName) return failure(400, 'VALIDATION_FAILED', '分类名称不能为空');
        const invalid = validateParent(nextParent, category.id);
        if (invalid) return invalid;
        if (siblingConflict(nextName, nextParent, category.id)) {
          return failure(409, 'CONFLICT', '同一级下已存在同名分类');
        }
      }
      if (typeof body.name === 'string') category.name = nextName;
      if (body.parent_id !== undefined) category.parent_id = nextParent;
      category.updated_at = now();
      return json(category);
    }

    if (categoryMatch && method === 'DELETE') {
      const id = decodeURIComponent(categoryMatch[1]);
      const category = byId(id);
      if (!category) return failure(404, 'NOT_FOUND', '分类不存在');
      if (categories.some((item) => item.parent_id === id)) {
        return failure(409, 'CONFLICT', '分类下还有子分类');
      }
      if (visibleEntries().some((entry) => entry.category_id === id)) {
        return failure(409, 'CONFLICT', '分类下还有条目');
      }
      categories.splice(categories.indexOf(category), 1);
      return json({ deleted: true });
    }

    if (method === 'GET' && path === '/entries') {
      const categoryId = url.searchParams.get('category_id');
      const query = url.searchParams.get('q');
      const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
      const size = Math.max(1, Math.min(100, Number(url.searchParams.get('size') ?? 20)));
      const filtered = visibleEntries()
        .filter((entry) => !categoryId || entry.category_id === categoryId)
        .filter((entry) => !query || entry.title.includes(query) || entry.content.includes(query))
        .sort((left, right) => right.created_at.localeCompare(left.created_at));
      return json(filtered.slice((page - 1) * size, page * size));
    }

    const entryMatch = path.match(/^\/entries\/([^/]+)$/);
    if (entryMatch && method === 'GET') {
      const entry = visibleEntries().find((item) => item.id === decodeURIComponent(entryMatch[1]));
      return entry ? json(entry) : failure(404, 'NOT_FOUND', '条目不存在');
    }

    if (entryMatch && method === 'PATCH') {
      const entry = visibleEntries().find((item) => item.id === decodeURIComponent(entryMatch[1]));
      if (!entry) return failure(404, 'NOT_FOUND', '条目不存在');
      if (body.category_id !== undefined) {
        if (body.category_id !== null) {
          if (typeof body.category_id !== 'string' || !byId(body.category_id)) {
            return failure(400, 'VALIDATION_FAILED', '分类不存在');
          }
          entry.category_id = body.category_id;
          entry.classification_status = 'auto';
          entry.classification_confidence = 1;
        } else {
          entry.category_id = null;
          entry.classification_status = 'uncategorized';
          entry.classification_confidence = null;
        }
      }
      entry.updated_at = now();
      return json(entry);
    }

    if (method === 'GET' && path === '/ai/status') {
      return json({
        configured: false,
        mode: 'fallback',
        chatModel: 'fake-model',
        embeddingModel: null,
        embeddingDimension: 1024,
      });
    }

    if (method === 'POST' && path === '/ai/enrich') {
      const result: AiEnrichmentDTO = {
        summary: '假 API 摘要',
        tags: ['测试'],
        valueScore: 0.5,
        suggestedAction: 'review',
        reason: '假 API 理由',
        duplicateHint: null,
        node: null,
      };
      return json(result);
    }

    return failure(404, 'NOT_FOUND', `未实现: ${method} ${path}`);
  }) as typeof fetch;

  return {
    fetchImpl,
    async seedEntry(input) {
      const timestamp = now();
      const id = `entry-${++entrySeq}`;
      const status = input.status === 'archived'
        ? 'classified'
        : input.status === 'discarded' ? 'failed' : 'pending';
      entries.push({
        id,
        category_id: input.nodeId ?? null,
        title: input.title,
        summary: null,
        content: `${input.title} 的正文`,
        source_url: null,
        source_name: null,
        source_mime: null,
        capture_type: 'manual',
        status,
        classification_status: input.status === 'archived' ? 'auto' : 'uncategorized',
        classification_confidence: input.status === 'archived' ? 1 : null,
        suggested_category_id: null,
        created_at: timestamp,
        updated_at: timestamp,
        deleted_at: input.status === 'discarded' ? timestamp : null,
      });
      return id;
    },
  };
}
```

创建 `apps/local/src/adapters/http-api.test.ts`：

```ts
import { describe, it } from 'vitest';
import { createHttpApi, runContractSuite } from '@knowtree/contract';
import { createFakeApi } from './fake-http-api';

describe('KnowTreeApi HTTP 适配器契约', () => {
  runContractSuite(async () => {
    const fake = createFakeApi();
    return {
      api: createHttpApi({
        baseUrl: 'https://api.test/api/v1',
        session: 'test-session',
        fetchImpl: fake.fetchImpl,
      }),
      seedEntry: fake.seedEntry,
    };
  }, (name, run) => {
    it(name, run);
  });
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm --dir apps/local test -- src/adapters/http-api.test.ts`
Expected: FAIL，报错 `createHttpApi` 未从 `@knowtree/contract` 导出。

- [ ] **Step 3: 实现 HTTP 适配器**

创建 `packages/contract/src/http.ts`：

```ts
import { parseAiEnrichment } from './ai.js';
import { KnowTreeError, type KnowTreeErrorCode } from './errors.js';
import type {
  AiEnrichInputDTO,
  AiEnrichmentDTO,
  AiStatusDTO,
  AiStatusValueDTO,
  CaptureTypeDTO,
  EntryDTO,
  EntryFilterDTO,
  EntrySourceTypeDTO,
  EntryStatusDTO,
  EntrySummaryDTO,
  NodeDTO,
  NodeListDTO,
} from './types.js';
import type { KnowTreeApi } from './api.js';
import { assertNodeName } from './validate.js';

export interface HttpApiOptions {
  /** 例如 https://example.com/api/v1，末尾斜杠会被去掉。 */
  baseUrl: string;
  /** Supabase access token，按现有约定放在 x-session 头。 */
  session: string;
  fetchImpl?: typeof fetch;
}

interface ApiCategory {
  id: string;
  name: string;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
}

interface ApiEntry {
  id: string;
  category_id: string | null;
  title: string;
  summary: string | null;
  content: string;
  source_url: string | null;
  source_name: string | null;
  source_mime: string | null;
  capture_type: string;
  status: string;
  classification_status: string;
  classification_confidence: number | null;
  suggested_category_id: string | null;
  created_at: string;
  updated_at: string;
}

interface ApiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    retryable?: boolean;
    fields?: Record<string, string>;
  };
}

const ARCHIVED_STATUSES = new Set(['classified', 'linked']);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function integer(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
}

function entryStatus(entry: ApiEntry): EntryStatusDTO {
  return ARCHIVED_STATUSES.has(entry.status) ? 'archived' : 'inbox';
}

function sourceType(entry: ApiEntry): EntrySourceTypeDTO {
  if (entry.capture_type === 'image' || entry.capture_type === 'file') return 'file';
  if (entry.capture_type === 'web' || entry.capture_type === 'clip') {
    return entry.source_url ? 'link' : 'text';
  }
  return 'text';
}

function captureType(entry: ApiEntry): CaptureTypeDTO {
  if (entry.capture_type === 'image') return 'image';
  if (entry.capture_type === 'file') {
    const mime = entry.source_mime ?? '';
    const name = entry.source_name ?? '';
    if (/pdf/i.test(mime) || /\.pdf$/i.test(name)) return 'pdf';
    if (/wordprocessingml|docx/i.test(mime) || /\.docx$/i.test(name)) return 'docx';
    return 'text';
  }
  if (entry.capture_type === 'web' || entry.capture_type === 'clip') return 'link';
  return 'text';
}

function aiStatus(entry: ApiEntry): AiStatusValueDTO {
  if (entry.status === 'failed') return 'error';
  if (entry.classification_status === 'auto') return 'done';
  if (entry.classification_status === 'pending_review') return 'pending';
  return 'none';
}

function toSummary(entry: ApiEntry): EntrySummaryDTO {
  return {
    id: entry.id,
    title: entry.title,
    summary: entry.summary,
    tags: [],
    status: entryStatus(entry),
    nodeId: entry.category_id,
    sourceUrl: entry.source_url,
    sourceType: sourceType(entry),
    savedAt: entry.created_at,
    updatedAt: entry.updated_at,
  };
}

function toEntry(entry: ApiEntry): EntryDTO {
  const archived = entryStatus(entry) === 'archived';
  return {
    ...toSummary(entry),
    content: entry.content,
    previewHtml: null,
    captureType: captureType(entry),
    aiStatus: aiStatus(entry),
    aiScore: entry.classification_confidence,
    aiSuggestion: null,
    aiReason: null,
    aiNodeSuggestion: null,
    archivedAt: archived ? entry.updated_at : null,
    reviewExcluded: false,
  };
}

function toNode(category: ApiCategory, entryCount: number, sortOrder: number): NodeDTO {
  return {
    id: category.id,
    parentId: category.parent_id,
    name: category.name,
    sortOrder,
    origin: 'manual',
    entryCount,
    createdAt: category.created_at,
    updatedAt: category.updated_at,
  };
}

function buildNodeList(categories: ApiCategory[], entries: ApiEntry[]): NodeListDTO {
  const archived = entries.filter((entry) => entryStatus(entry) === 'archived');
  const counts = new Map<string, number>();
  for (const entry of archived) {
    if (entry.category_id) {
      counts.set(entry.category_id, (counts.get(entry.category_id) ?? 0) + 1);
    }
  }
  const ids = new Set(categories.map((category) => category.id));
  const groups = new Map<string, ApiCategory[]>();
  for (const category of categories) {
    const parentKey = category.parent_id && ids.has(category.parent_id) ? category.parent_id : '';
    const group = groups.get(parentKey) ?? [];
    group.push(category);
    groups.set(parentKey, group);
  }
  for (const group of groups.values()) {
    group.sort((left, right) =>
      left.created_at.localeCompare(right.created_at) || left.name.localeCompare(right.name, 'zh-CN'));
  }
  const nodes: NodeDTO[] = [];
  const visit = (parentKey: string) => {
    const children = groups.get(parentKey) ?? [];
    children.forEach((category, index) => {
      nodes.push(toNode(category, counts.get(category.id) ?? 0, index));
      visit(category.id);
    });
  };
  visit('');
  return {
    nodes,
    unclassifiedCount: archived.filter((entry) => !entry.category_id).length,
  };
}

function mapErrorCode(code: unknown): KnowTreeErrorCode {
  switch (code) {
    case 'VALIDATION_FAILED':
    case 'NOT_FOUND':
    case 'CONFLICT':
    case 'AI_TIMEOUT':
    case 'AI_INVALID_RESPONSE':
    case 'AI_REQUEST_FAILED':
    case 'NETWORK_UNAVAILABLE':
    case 'SERVER_ERROR':
      return code;
    case 'AI_UNAVAILABLE':
      return 'AI_REQUEST_FAILED';
    default:
      return 'SERVER_ERROR';
  }
}

function toHttpError(body: unknown, status: number): KnowTreeError {
  const envelope = typeof body === 'object' && body !== null
    ? body as ApiErrorEnvelope
    : {};
  const error = envelope.error;
  const message = typeof error?.message === 'string' && error.message
    ? error.message
    : `请求失败（${status}）`;
  return new KnowTreeError(mapErrorCode(error?.code), message, {
    status,
    retryable: error?.retryable,
    fields: error?.fields,
  });
}

/** 现有 /api/v1 的参考客户端：只做 HTTP + snake_case → camelCase 映射，不含业务规则。 */
export function createHttpApi(options: HttpApiOptions): KnowTreeApi {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const session = options.session.trim();
  if (!baseUrl) throw new KnowTreeError('VALIDATION_FAILED', '缺少 API 地址');
  if (!session) throw new KnowTreeError('VALIDATION_FAILED', '缺少登录会话');
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers: {
          'x-session': session,
          ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch {
      throw new KnowTreeError('NETWORK_UNAVAILABLE', '网络连接不可用，请检查网络后重试');
    }
    const raw = await response.text();
    let body: unknown = null;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        if (response.ok) {
          throw new KnowTreeError('SERVER_ERROR', '服务返回格式不正确', { retryable: true });
        }
      }
    }
    if (!response.ok) throw toHttpError(body, response.status);
    return body as T;
  }

  async function listCategories(): Promise<ApiCategory[]> {
    return request<ApiCategory[]>('/categories');
  }

  async function listAllEntries(options: { categoryId?: string; q?: string } = {}): Promise<ApiEntry[]> {
    const size = 100;
    const all: ApiEntry[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const search = new URLSearchParams({ page: String(page), size: String(size) });
      if (options.categoryId) search.set('category_id', options.categoryId);
      if (options.q) search.set('q', options.q);
      const batch = await request<ApiEntry[]>(`/entries?${search.toString()}`);
      all.push(...batch);
      if (batch.length < size) break;
    }
    return all;
  }

  async function listing(): Promise<NodeListDTO> {
    const [categories, entries] = await Promise.all([listCategories(), listAllEntries()]);
    return buildNodeList(categories, entries);
  }

  async function nodeOrThrow(id: string): Promise<ApiCategory> {
    const categories = await listCategories();
    const category = categories.find((item) => item.id === id);
    if (!category) throw new KnowTreeError('NOT_FOUND', '节点不存在');
    return category;
  }

  return {
    nodes: {
      async list() {
        return listing();
      },
      async create(input) {
        const name = assertNodeName(input.name);
        const created = await request<ApiCategory>('/categories', {
          method: 'POST',
          body: JSON.stringify({ name, parent_id: input.parentId }),
        });
        return (await listing()).nodes.find((node) => node.id === created.id)
          ?? toNode(created, 0, 0);
      },
      async rename(id, name) {
        const nextName = assertNodeName(name);
        const updated = await request<ApiCategory>(`/categories/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: nextName }),
        });
        return (await listing()).nodes.find((node) => node.id === updated.id)
          ?? toNode(updated, 0, 0);
      },
      async move(id, parentId) {
        const updated = await request<ApiCategory>(`/categories/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ parent_id: parentId }),
        });
        return (await listing()).nodes.find((node) => node.id === updated.id)
          ?? toNode(updated, 0, 0);
      },
      async remove(id, options = {}) {
        const categories = await listCategories();
        if (!categories.some((category) => category.id === id)) {
          throw new KnowTreeError('NOT_FOUND', '节点不存在');
        }
        if (categories.some((category) => category.parent_id === id)) {
          throw new KnowTreeError('CONFLICT', '请先处理子节点');
        }
        const target = options.moveEntriesTo ?? null;
        if (target === id) {
          throw new KnowTreeError('VALIDATION_FAILED', '条目不能移动到正在删除的节点');
        }
        if (target !== null && !categories.some((category) => category.id === target)) {
          throw new KnowTreeError('NOT_FOUND', '目标节点不存在');
        }
        const entries = await listAllEntries({ categoryId: id });
        for (const entry of entries) {
          await request<ApiEntry>(`/entries/${encodeURIComponent(entry.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ category_id: target }),
          });
        }
        await request<{ deleted?: boolean }>(`/categories/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
      },
    },
    entries: {
      async list(filter: EntryFilterDTO) {
        const limit = clamp(integer(filter.limit, 200), 0, 200);
        const offset = Math.max(0, integer(filter.offset, 0));
        const entries = await listAllEntries({ q: filter.query?.trim() || undefined });
        return entries
          .filter((entry) => !filter.status || entryStatus(entry) === filter.status)
          .filter((entry) => !Object.hasOwn(filter, 'nodeId') || entry.category_id === filter.nodeId)
          .sort((left, right) => right.created_at.localeCompare(left.created_at))
          .slice(offset, offset + limit)
          .map(toSummary);
      },
      async get(id) {
        return toEntry(await request<ApiEntry>(`/entries/${encodeURIComponent(id)}`));
      },
      async assignNode(id, nodeId) {
        const entry = await request<ApiEntry>(`/entries/${encodeURIComponent(id)}`);
        if (entryStatus(entry) !== 'archived') {
          throw new KnowTreeError('CONFLICT', '只有已归档的条目才能放入知识树');
        }
        if (nodeId !== null) await nodeOrThrow(nodeId);
        const updated = await request<ApiEntry>(`/entries/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ category_id: nodeId }),
        });
        return toEntry(updated);
      },
    },
    ai: {
      async status(): Promise<AiStatusDTO> {
        const body = await request<{ configured?: unknown; chatModel?: unknown }>('/ai/status');
        const configured = body.configured === true;
        return {
          configured,
          model: typeof body.chatModel === 'string' && body.chatModel.trim()
            ? body.chatModel.trim()
            : 'rules',
          baseUrl: '',
          mode: configured ? 'real' : 'mock',
        };
      },
      async enrich(input: AiEnrichInputDTO): Promise<AiEnrichmentDTO> {
        return parseAiEnrichment(await request('/ai/enrich', {
          method: 'POST',
          body: JSON.stringify(input),
        }));
      },
    },
  };
}
```

- [ ] **Step 4: 导出 HTTP 客户端**

`packages/contract/src/index.ts` 增加：

```ts
export * from './http.js';
```

- [ ] **Step 5: 运行契约测试**

Run: `pnpm --dir apps/local test -- src/adapters/http-api.test.ts`
Expected: PASS，6 个契约用例全部通过。

Run: `pnpm --dir apps/local build`
Expected: PASS，TypeScript 与 Vite 构建通过。

- [ ] **Step 6: 提交**

```powershell
git add packages/contract/src/http.ts packages/contract/src/index.ts apps/local/src/adapters/fake-http-api.ts apps/local/src/adapters/http-api.test.ts
git diff --cached --check
git commit -m @'
feat(repo): 增加统一 HTTP 契约客户端

变更：新增 createHttpApi，把现有 /api/v1 分类、条目和 AI 接口映射为 KnowTreeApi；增加内存假 API 并让 HTTP 适配器跑同一套契约测试。
原因：HTML 与本地客户端需要从同一份契约调用后端，避免各自维护 DTO 与错误码。
验证：pnpm --dir apps/local test -- src/adapters/http-api.test.ts；pnpm --dir apps/local build。
风险：仅新增客户端，不改现有页面调用；回滚为移除 http.ts、导出和测试。
'@
```

---

## Task 14: 统一契约文档、AGENTS.md 与全量验证

**Files:**
- Create: `docs/api/统一接口契约.md`
- Modify: `AGENTS.md`

- [ ] **Step 1: 写统一契约文档**

创建 `docs/api/统一接口契约.md`：

```markdown
# 统一接口契约（@knowtree/contract）

## 目的

HTML 页面、本地客户端和后续桌面/移动端共用一套节点、条目与 AI 接口。契约包只定义边界，不包含业务存储；本地适配器落 SQLite，HTTP 适配器调用现有 `/api/v1`。

## 包结构

| 文件 | 职责 |
| --- | --- |
| `src/types.ts` | `NodeDTO`、`EntryDTO`、`AiEnrichmentDTO` 等 DTO |
| `src/errors.ts` | `KnowTreeError` 与稳定错误码 |
| `src/validate.ts` | 节点名、AI 路径校验 |
| `src/ai.ts` | AI 响应解析与标签清洗 |
| `src/api.ts` | `KnowTreeApi` 方法签名 |
| `src/http.ts` | 参考 HTTP 客户端 |
| `src/suite.ts` | 与测试框架无关的契约用例 |

依赖方向固定为 `apps/* → @knowtree/contract`。HTTP 适配器不复制业务规则；本地适配器不复用 HTTP。

## 方法范围

本期只覆盖：

```ts
nodes.list / create / rename / move / remove
entries.list / get / assignNode
ai.status / enrich
```

认证、向量检索、回顾、垃圾箱、管理员接口暂不进入契约。收件箱与回顾仍可走各自的现有入口。

## HTTP 映射

`createHttpApi({ baseUrl, session, fetchImpl? })` 复用现有 `/api/v1`，会话放在 `x-session` 头。

### 节点 ↔ 分类

- `nodes.list` → `GET /categories`，并分页读取条目计算 `entryCount` 与 `unclassifiedCount`；只统计契约状态为 `archived` 的条目。
- `nodes.create` → `POST /categories`；`rename` / `move` → `PATCH /categories/:id`。
- `nodes.remove` → 先确认没有子分类，再把该分类下的条目逐条 `PATCH /entries/:id` 到目标节点或 `null`，最后 `DELETE /categories/:id`。任何一步失败都保留分类，重试不会丢条目。
- 分类最多三级；服务端拒绝自引用、后代引用和第四级。`nodes.list` 按 `created_at` 排列同级节点，返回扁平深度优先列表。

### 条目状态

| 契约 | 现有 `entries.status` | 说明 |
| --- | --- | --- |
| `archived` | `classified`、`linked` | 可挂节点、计入树 |
| `inbox` | `pending`、`parsing`、`parsed`、`failed` | 未归档，不可挂节点 |
| `discarded` | 无 | 现有 API 的软删除不进入列表 |

- `assignNode` 先校验条目为 `archived`；节点不存在返回 `NOT_FOUND`，未归档返回 `CONFLICT`。
- `tags` 现有 API 没有字段，映射为空数组；`previewHtml` 映射为 `null`，由页面自行渲染 Markdown。
- `entries.list` 的状态与 `nodeId` 过滤在客户端完成；关键字交给 `?q=`，最多返回 200 条。

### AI

- `ai.status` → `GET /ai/status`；`model` 为空时返回 `"rules"`，`mode` 为 `real | mock`。
- `ai.enrich` → `POST /ai/enrich`，该接口不写数据库、不挂节点，返回契约 `AiEnrichmentDTO`。
- AI 建议必须由用户确认后才写入 `nodeId`；HTTP 客户端不提供自动落树的方法。

## 错误码

`VALIDATION_FAILED / NOT_FOUND / CONFLICT / AI_NOT_CONFIGURED / AI_TIMEOUT / AI_INVALID_RESPONSE / AI_REQUEST_FAILED / NETWORK_UNAVAILABLE / SERVER_ERROR`。

HTTP 错误体沿用 `{ error: { code, message, requestId, retryable, fields? } }`；`AI_UNAVAILABLE` 映射为 `AI_REQUEST_FAILED`。错误信息不得包含密钥、内部路径或上游完整响应。

## 测试

```powershell
pnpm --dir apps/local test
pnpm --dir apps/api test
```

本地适配器与 HTTP 适配器分别运行 `runContractSuite`；HTTP 用例使用内存假 API 验证映射，真实 Supabase 集成另按部署环境冒烟。

## 已知边界

- HTTP 适配器的 AI 建议暂不返回 `aiNodeSuggestion` 历史值；现有 API 未保存该字段。
- `nodes.list` 为计算计数最多读取 1000 条条目；超过时计数可能截断，后续改为服务端聚合。
- Web 页面本期只更新分类页对三级的展示与父级选择，不重写为契约客户端。
```

- [ ] **Step 2: P1 确认门（必须先取得用户确认）**

修改 `AGENTS.md` 中的 AI Key 规则属于 P1。执行者必须先向用户说明：

- 变更内容：允许桌面端把 AI Key 存入 Windows 凭据管理器，由 Rust 原生层读取；WebView、SQLite、导出、日志和错误信息仍然禁止出现 Key。
- 影响范围：本地桌面端；现有 Web 服务端环境变量方式不变。
- 回滚：撤回 `AGENTS.md` 该条并移除 Rust 凭据读写即可，已有 Key 由用户在系统中清除。

未取得确认时，跳过 Step 3，并在最终报告明确写“AGENTS.md 未更新”。

- [ ] **Step 3: 更新 AGENTS.md**

目录职责表在 `apps/local/` 行后加入：

```markdown
| `packages/contract/` | 统一接口契约：DTO、错误、校验、契约测试与参考 HTTP 客户端；不放业务实现 |
```

“5. 验证与完成标准”的默认命令改为：

```powershell
pnpm test
pnpm --dir apps/local test
git diff --check
```

> 根 `pnpm test` 不包含本地客户端测试，因此本地改动必须显式运行第二条。

“7. AI 功能约束”的最后一条替换为：

```markdown
- AI Key 只能存在于服务端环境变量、本地代理环境变量，或桌面端 Windows 凭据管理器（由 Rust 原生层读取）。Key 不得进入 WebView、SQLite、导出、日志或错误信息。
```

- [ ] **Step 4: 全量验证**

逐条运行并记录实际结果：

```powershell
pnpm --dir apps/local test
pnpm --dir apps/api test
pnpm --dir apps/api lint
pnpm --dir apps/local build
pnpm --dir apps/api build
pnpm test
pnpm lint
pnpm build
git diff --check
```

Expected：

- 本地 Vitest 全部通过，包含 `local-api` 与 `http-api` 两套契约测试。
- API `node:test` 全部通过，包含 `categories-depth` 与 `contract-mapping`。
- 两个 build 通过；根 `pnpm build` 通过。
- `git diff --check` 无输出。

Rust 测试（GNU 工具链环境）：

```powershell
cargo test --manifest-path apps/local/src-tauri/Cargo.toml
```

Expected: PASS。若当前终端没有 GNU 工具链，记录失败原因，改用 `pnpm --dir apps/local desktop:build:gnu` 做打包级验证，不得写成“Rust 测试通过”。

- [ ] **Step 5: 手工冒烟**

按顺序确认：

1. 桌面开发模式设置 Key / Base URL / 模型，点“测试连接”成功；重启后配置仍在，UI 只显示掩码。
2. AI 整理一条收件箱条目，返回节点路径、把握度、理由，且条目的 `nodeId` 仍为空。
3. 接受建议并归档，树页出现对应路径与条目；未确认的建议不落树。
4. 批量整理 10 条以上，中途暂停、关闭再打开、继续，已生成建议仍在。
5. 删除有子节点/有条目的节点，验证先拦截、再选择“移到父节点/未归类”后删除，条目不丢。
6. 打包版重复第 1–3 步；确认 Key 不出现在 JSON/Markdown 导出、SQLite 和日志中。

- [ ] **Step 6: 提交**

```powershell
git add docs/api/统一接口契约.md AGENTS.md
git diff --cached --check
git commit -m @'
docs(repo): 补充统一契约与桌面 AI 密钥规则

变更：新增统一接口契约说明；AGENTS.md 增加 packages/ 职责、本地测试命令和桌面凭据管理器 Key 规则。
原因：HTML 与本地客户端已经共用契约，仓库规则需要明确边界与密钥存放位置。
验证：pnpm --dir apps/local test；pnpm --dir apps/api test；pnpm --dir apps/api lint；pnpm --dir apps/local build；pnpm --dir apps/api build；pnpm test；pnpm lint；pnpm build；git diff --check。
风险：AGENTS.md 的 AI Key 规则属于 P1，已在执行前取得用户确认；回滚撤回该条并移除 Rust 凭据读写。
'@
```
