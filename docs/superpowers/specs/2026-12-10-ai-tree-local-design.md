# 知树本地版 AI 配置与知识树设计

日期：2026-12-10
状态：设计已确认，规格待评审
关系：在 `2026-11-18-mobile-capture-inbox-design.md` 的本地收件箱基础上，新增 AI 配置、AI 归类与知识树；不改变 Web 版。

## 1. 背景与目标

本地桌面版（`apps/local`）目前是一个离线收件箱：

- 收件箱、回顾、档案是扁平结构，没有知识树；
- AI 整理只在 Vite 开发代理里可用，打包后的桌面壳没有 AI；
- AI 配置只能改 `.env.local`，界面上看不到、改不了；
- AI 只输出摘要、标签、价值分和建议，不会给出节点位置。

本设计要解决三件事：

1. **AI 配置进界面**：用户可在设置页填写 API Key、接口地址和模型，打包后的桌面版也能使用真实 AI。
2. **AI 归类**：AI 在整理时给出“建议节点路径”，用户确认后才把文档放进知识树；AI 不自动落树。
3. **知识树 UI**：新增可视化知识树页，支持 3 级节点、条目归属、未归类、树/全部视图和批量整理存量档案。

## 2. 范围

**本期做**

- 统一契约包 `@knowtree/contract`（节点、条目归属、AI 状态与整理）。
- 本地 SQLite `nodes` 表与 `entries` 新列，旧库增量迁移。
- Rust 原生 AI 通道：配置保存、连接测试、AI 整理。
- 设置页 AI 配置表单与连接测试。
- 知识树页、节点抽屉、归档确认、批量整理。
- 本地适配器与 HTTP 适配器两端的契约测试；服务端按契约补映射。

**本期不做**

- Web 页面重写；Web 端只补适配器兼容与契约测试。
- 账号、云同步、多设备；本地版仍然“仅存本机”。
- 打包版链接抓取（仍保持现状）。
- 节点拖拽排序、图标、颜色、模板。
- HTML 预览缺陷修复、后续版本路线文档（另行处理）。

## 3. 决策记录

| 决策 | 选择 | 理由 |
| --- | --- | --- |
| 目标客户端 | 仅本地桌面版 | Web 版已有分类树与 AI 分类任务，先不动，避免跨端一致性成本 |
| AI 配置范围 | Key + Base URL + 模型（OpenAI 兼容） | 兼容 DeepSeek / OpenAI / 硅基流动等；需要放宽“模型锁死 deepseek-flash”的旧约束 |
| AI 权限 | 建议 + 用户确认 | 符合 `AGENTS.md`：AI 建议可查看、可修改、可撤销 |
| 归类时机 | 与 AI 整理合并 | 一次调用同时返回摘要与节点建议，减少调用次数 |
| 知识树 UI | 可视化树 + 节点抽屉 | 品牌感强；抽屉承担条目浏览，避免节点多时画布过载 |
| 树与档案 | 合并：树页内含「树 / 全部」视图 | 底部保持 4 个 Tab，档案能力（搜索、列表）不丢 |
| 存量迁移 | 首次批量整理 + 之后按需 | 旧档案进入树，避免树长期为空 |
| AI 通道 | Rust 原生通道 | 打包可用、Key 不下发 WebView、不需要额外运行时 |
| 接口架构 | 一套契约，双实现 | HTML 与 App 用同一套接口；本地保留离线与“仅存本机” |
| 树深度 | 最多 3 级 | 控制 AI 归类与画布复杂度；条目可挂任意层级 |

## 4. 总体架构

```
              @knowtree/contract
 （接口 + DTO + 错误码 + 校验 + 契约测试 + 参考 HTTP 客户端）
              ▲                ▲
              │                │
     HTTP 客户端（契约内）   apps/local 本地适配器
              │                │
   apps/api /api/v1      SQLite + Rust AI
```

- **契约包**只放边界定义与参考 HTTP 客户端，不放业务实现；依赖方向 `apps/* → @knowtree/contract`。
- **本地适配器**在渲染进程内实现 `KnowTreeApi`，底层调用 `KnowTreeService`、树服务和 AI 平台客户端。
- **HTTP 客户端**复用现有 `/api/v1`，在客户端内完成 snake_case → camelCase 映射；Web 页面本期不改，后续可直接接入。
- **Rust 原生层**负责 AI 配置与上游请求；不直接操作 SQLite，数据写入仍走 TS 服务层。
- **兜底**：浏览器里跑 `pnpm dev`（非 Tauri）时 AI 仍走 Vite 代理；桌面态一律走 Rust。

## 5. 统一契约

### 5.1 包与工程

- 新增 `packages/contract`，包名 `@knowtree/contract`。
- `pnpm-workspace.yaml` 增加 `packages/*`。
- 契约包编译为 ESM + `d.ts`；`apps/api` 的 esbuild 将其视为 external，`apps/local` 的 Vite 直接消费。
- `AGENTS.md` 目录职责表补充 `packages/`；`docs/api/` 增加契约说明。

### 5.2 接口范围

本期只覆盖节点、条目归属和 AI：

```ts
interface KnowTreeApi {
  nodes: {
    list(): Promise<{ nodes: NodeDTO[]; unclassifiedCount: number }>;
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

interface EntryFilterDTO {
  status?: 'inbox' | 'archived' | 'discarded';
  nodeId?: string | null; // 省略 = 全部；null = 未归类
  query?: string;
  limit?: number;
  offset?: number;
}
```

- `nodes.remove` 的 `moveEntriesTo` 省略或为 `null` 时，节点下条目移到未归类；指定节点时移到该节点。有子节点一律拒绝。
- 认证、向量检索、回顾、垃圾箱、管理员接口不进入本期契约，后续按同一方式扩展；`entries.list` 只做基础关键字过滤。
- AI 配置的保存/测试/清除不进入共享契约：云端由环境变量管理，本地由 `AiConfigPort`（Tauri 命令）管理。
- 现有收件箱、回顾流程仍可直接调用 `KnowTreeService`；本期新增的树页与 AI 流程统一走 `KnowTreeApi`，避免一次性大重构。

### 5.3 DTO

```ts
interface NodeDTO {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  origin: 'manual' | 'ai';
  entryCount: number;
  createdAt: string;
  updatedAt: string;
}

interface AiNodeSuggestion {
  path: string[];      // 1–3 段
  confidence: number;  // 0–1
  reason: string;
}

interface EntrySummaryDTO {
  id: string;
  title: string;
  summary: string | null;
  tags: string[];
  status: 'inbox' | 'archived' | 'discarded';
  nodeId: string | null;
  sourceUrl: string | null;
  sourceType: 'text' | 'link' | 'file';
  savedAt: string;
  updatedAt: string;
}

interface EntryDTO extends EntrySummaryDTO {
  content: string;
  previewHtml: string | null;
  captureType: 'text' | 'link' | 'image' | 'pdf' | 'docx';
  aiStatus: 'none' | 'pending' | 'done' | 'error' | 'mock';
  aiScore: number | null;
  aiSuggestion: 'archive' | 'review' | 'discard' | 'unsure' | null;
  aiReason: string | null;
  aiNodeSuggestion: AiNodeSuggestion | null;
  archivedAt: string | null;
  reviewExcluded: boolean;
}

interface AiStatusDTO {
  configured: boolean;
  model: string;
  baseUrl: string;
  mode: 'real' | 'mock';
}

interface AiEnrichInputDTO {
  title: string;
  text: string;
  sourceType: 'text' | 'link' | 'file';
  tree: string[]; // 现有节点路径，如 "技术/机器人"
}

interface AiEnrichmentDTO {
  summary: string;
  tags: string[];
  valueScore: number;
  suggestedAction: 'archive' | 'review' | 'discard' | 'unsure';
  reason: string;
  duplicateHint: string | null;
  node: AiNodeSuggestion | null;
}
```

### 5.4 错误模型

```ts
type KnowTreeErrorCode =
  | 'VALIDATION_FAILED' | 'NOT_FOUND' | 'CONFLICT'
  | 'AI_NOT_CONFIGURED' | 'AI_TIMEOUT' | 'AI_INVALID_RESPONSE' | 'AI_REQUEST_FAILED'
  | 'NETWORK_UNAVAILABLE' | 'SERVER_ERROR';

class KnowTreeError extends Error {
  code: KnowTreeErrorCode;
  status: number;
  fields?: Record<string, string>;
  retryable?: boolean;
}
```

两端都抛 `KnowTreeError`；UI 只认 `code`、`message`、`fields`。

### 5.5 契约测试

- `packages/contract/src/suite.ts` 导出 `runContractSuite(createApi)`。
- 用例覆盖：节点 CRUD、同层重名、3 级限制、删除约束、条目归属幂等、`null` 归未归类、AI 建议结构、非法响应拒绝、错误码映射。
- 在 `apps/local` 用内存仓库 + 假 AI 跑一遍；在 `apps/api` 用 Express + stub 服务跑一遍。两端通过才算契约成立。

## 6. 数据模型与迁移

### 6.1 nodes 表

```sql
CREATE TABLE IF NOT EXISTS nodes (
  id          TEXT PRIMARY KEY,
  parent_id   TEXT REFERENCES nodes(id) ON DELETE RESTRICT,
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  origin      TEXT NOT NULL DEFAULT 'manual',  -- manual | ai
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS nodes_sibling_name
  ON nodes (IFNULL(parent_id, ''), name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS nodes_by_parent ON nodes (parent_id, sort_order);
```

- 同层重名由数据库唯一索引兜底，服务层同时给出中文错误。
- 节点名去首尾空白后 1–20 字，不含 `/`；同层比较时大小写不敏感。
- 最多 3 级由服务层校验：`parent` 深度 + 1 ≤ 3。
- 新节点追加到同层末尾；本期不做拖拽排序。

### 6.2 entries 新增列

| 列 | 类型 | 含义 |
| --- | --- | --- |
| `node_id` | `TEXT` | 已确认归属；旧数据为 `NULL` |
| `ai_node_json` | `TEXT` | AI 最后一次节点建议（JSON）；`NULL` 表示无建议 |

- 沿用现有 `ENTRY_MIGRATIONS` 加列方式，无破坏性迁移。
- `ai_node_json` 解析失败时视为无建议，不阻塞条目读取。

### 6.3 建议生命周期

1. AI 整理返回节点建议 → 只写 `ai_node_json`，`node_id` 保持 `NULL`。
2. 用户确认 → 写 `node_id`；`ai_node_json` 保留用于回溯。
3. 用户改选/新建 → 写 `node_id`；`ai_node_json` 保留。
4. 用户跳过或“暂不归类” → `node_id` 保持 `NULL`，条目进入未归类。
5. 批量整理续做 = 查询 `ai_node_json IS NOT NULL AND node_id IS NULL` 的条目，不引入独立任务表。

### 6.4 Repository 扩展

```ts
listNodes(): Promise<Node[]>
getNode(id: string): Promise<Node | null>
putNode(node: Node): Promise<void>
deleteNode(id: string): Promise<void>
countEntriesByNode(): Promise<Map<string, number>>
listEntriesByNode(nodeId: string | null): Promise<Entry[]>
```

SQLite、IndexedDB、memory 三套实现同步更新；沿用 `storage/contract.test.ts` 的契约测试模式。

### 6.5 导入/导出

- JSON 备份加入 `nodes` 与条目的 `node_id`、`ai_node_json`。
- 旧备份导入时两个字段按 `NULL` 处理。
- Markdown 导出在标题下增加一行节点路径；未归类条目不输出路径。

### 6.6 迁移与回滚

- 只新增表/列，旧版本忽略新列即可回滚。
- 迁移前建议导出 JSON 备份。
- 更改数据目录时树随 SQLite 一起迁移；AI 配置留在应用配置目录，不跟数据搬家。

## 7. AI 配置与调用

### 7.1 配置存放

| 内容 | 位置 | 是否下发 WebView |
| --- | --- | --- |
| API Key | Windows 凭据管理器（`knowtree.local/ai`） | 否，只回传掩码 `sk-****abcd` |
| Base URL / 模型 / 最近测试时间 | 应用配置目录 `ai-config.json` | 是 |
| 授权状态、启用开关 | SQLite `settings` | 是 |

### 7.2 Tauri 命令

```ts
ai_config_get()   // { configured, baseUrl, model, maskedKey, lastTestedAt }
ai_config_save({ baseUrl, model, apiKey? })  // apiKey 省略 = 保留原 Key
ai_config_clear() // 清除 Key
ai_test()         // 校验 Key、模型与连通性
ai_enrich({ title, text, sourceType, tree })
```

- Base URL 只接受 `https://`；`http://localhost` 与 `http://127.0.0.1` 允许，其他 `http://` 拒绝。
- 模型默认 `deepseek-flash`；用户可改。
- `ai_test`：先请求 `GET {baseUrl}/models`；401/403 → Key 无效；404/405 → 用 `max_tokens: 1` 的最小对话请求兜底；网络错误 → 不可达。10 秒超时。
- `ai_enrich`：30 秒超时；5xx 重试一次；4xx 不重试、不换模型；返回值严格校验。
- 错误只回中文摘要，不带上游原文、不包含 Key。

### 7.3 提示词契约

```json
// 请求附加字段
{ "tree": ["技术", "技术/机器人", "阅读/产品"] }

// 响应新增字段
{ "node": { "path": ["技术", "机器人"], "confidence": 0.82, "reason": "与现有方案文档同属机器人主题" } }
```

规则：

- 优先复用 `tree` 中已有路径；没有合适的才建议新路径。
- 路径 1–3 段、每段 ≤ 20 字，不含 `/`。
- 没把握时 `node: null`，条目进入未归类。
- `tree` 最多发送 200 条路径；超过时只发送 1–2 级路径，再按名称排序取前 200 条。
- AI 不接触节点 ID；路径匹配、节点创建由 TS 侧完成。

### 7.4 调用路由与授权

- 桌面态 `isDesktopShell()` → `invoke('ai_enrich')`；浏览器态 → 现有 `/api/ai/enrich`。
- 首次使用真实 AI 仍需 `aiConsentAt` 授权确认；设置页可撤销。
- 浏览器预览模式（非 Tauri）配置表单只读，提示用 `.env.local` 配置；桌面开发/打包版可编辑。

### 7.5 设置页「AI 整理」子页

- 状态：`真实 AI · deepseek-flash` / `未配置`；显示掩码 Key 与最近测试时间。
- 表单：API Key（密码框，留空表示不修改）、Base URL、模型。
- 操作：保存配置、测试连接、清除 Key。
- 启用开关关闭时，收件箱与树页的 AI 整理入口隐藏，并提示先在设置中启用；已保存的 Key 不清除。
- 说明：Key 只存本机 Windows 凭据管理器，不上传、不导出、不进入日志；请求由本机直连填写的接口。

### 7.6 对 AGENTS.md 的修改

- `§1` 目录职责表补充 `packages/contract`。
- `§7` 将“模型在代理里锁死为 deepseek-flash”改为“默认 `deepseek-flash`，可在本地设置中配置”；明确 Key 只能存在于服务端环境变量或本机凭据管理器，不进入 WebView、数据库、导出文件和日志。
- 该修改属于 P1 风险变更，实施前需在计划中单独列出影响与回滚，并取得用户明确确认。

## 8. 知识树 UI 与交互

### 8.1 导航

- 底部保持 4 个 Tab：收件箱 / 树 / 回顾 / 设置。
- 原「档案」不再单独存在，能力并入树页：
  - 树页顶部「树 / 全部」分段切换；
  - 「全部」视图复用现有档案列表与搜索；
  - 搜索范围仍为标题、正文、摘要、标签、来源。

### 8.2 树页

- 顶部：标题「知识树」、统计（叶子数、领域数）、「树 / 全部」切换。
- 树画布：单根“我的知识树”，展示 1–2 级枝干；点枝干打开节点抽屉。
- 未归类入口：始终可见，显示未归类条目数。
- AI 待确认入口：存在 `ai_node_json` 且 `node_id` 为空的条目时显示数量与「开始整理」。
- 空状态：无节点时提供「让 AI 整理档案」与「手动新建节点」；无条目时提示先收一条。

### 8.3 节点抽屉

- 点枝干打开底部抽屉；抽屉内先列子节点、再列条目。
- 条目点击进入现有详情弹层；详情返回后回到抽屉。
- 支持新建子节点、重命名、移动、删除。
- 最多 3 级；父节点选择器禁用自身与后代，以及会导致超深的节点。
- 删除规则：有子节点先拦截；有条目时让用户选择移到父节点或未归类，确认后删除。

### 8.4 归类确认

- 出现位置：收件箱详情、归档确认、批量整理。
- 展示：建议路径、把握度、理由；不存在路径时标注“将新建”。
- 操作：接受并归档 / 改选节点 / 新建节点后归档 / 暂不归类直接归档。
- 确认前 `node_id` 始终为 `NULL`。

### 8.5 响应式与可访问性

- 窗口最小宽度 380；树枝干自动换行，抽屉全宽。
- 节点为可聚焦按钮，带 `aria-label`；数量和状态不只靠颜色表达。
- 树画布不做缩放手势；节点过多时通过抽屉下钻。

## 9. 批量整理

- 入口：树页「AI 整理建议」卡片、未归类入口、设置页 AI 子页。
- 开始前显示条数与范围：「全部已归档 / 最近 50 条 / 仅未归类」。
- 逐条调用 AI 整理，携带现有树路径；已有摘要的条目发送摘要 + 标题（不再发全文），没有摘要的发正文前 6000 字。
- 每条展示建议并等待用户选择：接受 / 改选 / 跳过 / 暂停并保存进度。
- 失败条目单独列出，可重试；暂停后再次进入从“已有建议未确认”的条目继续。
- 并发规则：应用建议时若条目已有 `node_id`，跳过并计入“已处理”，不覆盖用户的选择。
- 批量整理不自动归档、不自动建节点、不自动丢弃。

## 10. 错误处理

| 场景 | 行为 |
| --- | --- |
| AI 未配置 | 整理入口提示“先在设置里配置 AI”；手动建树不受影响 |
| AI 超时/网络失败 | 条目保持原状；错误写入 `aiLastError`；可重试 |
| AI 返回非法 JSON/超长 | 整条建议丢弃，不部分采用；记录错误码 |
| 节点同层重名 | `CONFLICT`，提示改名 |
| 超过 3 级 | `VALIDATION_FAILED`，父节点选择器禁用非法项 |
| 删除有子节点 | 拦截并提示先处理子节点 |
| 删除有条目 | 选择移到父节点 / 未归类，确认后删除 |
| 批量期间条目被手动处理 | 以当前状态为准，跳过不覆盖 |
| 批量中途退出/崩溃 | 已生成建议保留，重启后继续确认 |
| 更改数据目录 | 树随 SQLite 迁移；AI 配置不迁移 |

## 11. 测试与验收

### 11.1 自动化

- 契约测试：`runContractSuite` 跑本地适配器与 HTTP 适配器。
- 本地服务：节点 CRUD、深度限制、同层重名、删除约束、归属幂等、旧库迁移、导入导出往返。
- AI：建议解析、非法响应拒绝、错误码映射、批量暂停/续做/失败重试。
- 视图：树页/抽屉/归档确认的 HTML 转义与空状态。
- Rust：配置保存与掩码、Key 不进日志、URL 校验、`ai_enrich` 对 mock HTTP 的解析与超时。
- 验证命令：`pnpm test`、`pnpm lint`、`pnpm build`；桌面构建 `corepack pnpm --dir apps/local desktop:build:gnu`；Rust 测试在 `apps/local/scripts/desktop.ps1` 的 GNU 工具链环境下运行 `cargo test --manifest-path apps/local/src-tauri/Cargo.toml`。

### 11.2 手工冒烟

1. 桌面开发模式配置 Key，测试连接成功。
2. AI 整理一条收件箱条目，确认建议节点未自动落树。
3. 接受建议并归档，树页出现对应路径与条目。
4. 批量整理 10 条以上，中途暂停、重启、继续。
5. 删除有子节点/有条目的节点，验证拦截与条目去向。
6. 打包版重复 1–3，确认 AI 可用、Key 不出现在导出与日志。

### 11.3 验收标准

1. 设置页可保存 Key / Base URL / 模型，重启生效；Key 不以明文出现在 UI、SQLite、导出和日志。
2. 测试连接对正确/错误 Key、不可达地址给出明确中文提示。
3. AI 整理返回路径、把握度、理由；确认前 `node_id` 始终为 `NULL`。
4. 树页支持 3 级节点、同层重名拦截、条目挂载、未归类、树/全部切换与搜索。
5. 批量整理可暂停、续做、跳过、失败重试；中途重启不丢已生成建议。
6. 删除节点不丢条目；非法操作有明确提示。
7. 契约测试在本地与 HTTP 两端全绿。
8. `pnpm test`、`pnpm lint`、`pnpm build` 通过；打包版 AI 通道可用。

## 12. 风险与回滚

- **数据库**：只新增表/列；旧版本忽略新列即可回滚。迁移前建议导出 JSON。
- **Rust 依赖**：新增 HTTP 客户端（rustls）与凭据管理器依赖，安装包略增；若 GNU 工具链下凭据管理器集成失败，回退为应用配置目录下的 DPAPI 加密文件，并记录风险。
- **契约漂移**：两端实现必须跑同一套契约测试；新增方法先改契约再改实现。
- **批量成本**：开始前显示条数并限制范围；已有摘要的条目减少正文发送。
- **隐私**：请求只含标题、正文/摘要、现有树路径；首次使用仍需授权确认。
- **Windows 限定**：本期 Key 存储依赖 Windows 凭据管理器；其他平台后续再补。

## 13. 实施阶段

1. 契约包与工程接线：`packages/contract`、workspace、AGENTS.md、构建脚本。
2. 数据层：`nodes` 表、`entries` 新列、三套 Repository、迁移与测试。
3. 本地服务与契约适配器：树服务、节点匹配、归属、批量编排、契约测试。
4. Rust AI 通道：配置、凭据、连接测试、`ai_enrich`、提示词与解析、测试。
5. 设置页 UI：AI 配置表单、状态、测试连接、浏览器模式只读。
6. 知识树 UI：树页、抽屉、归档确认、未归类、树/全部切换。
7. 批量整理 UI 与续做。
8. 服务端映射与契约测试；Web 页面不改。
9. 文档、AGENTS.md、全量验证与桌面冒烟。

## 附录 A：接口示意

见 5.2、5.3。实现时以 `packages/contract/src/api.ts` 为准。

## 附录 B：节点路径匹配规则

- 路径分段去除首尾空白、合并连续空白；比较时大小写不敏感。
- 已存在的前缀复用节点；缺失的分段在用户确认后按顺序创建，`origin = 'ai'`。
- 手动创建的节点 `origin = 'manual'`。
- 同一路径下已存在同名兄弟节点时复用，不重复创建。
