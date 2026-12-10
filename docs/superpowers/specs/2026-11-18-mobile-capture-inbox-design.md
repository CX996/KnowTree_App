# 知树移动收件箱与离线档案设计

日期：2026-11-18
状态：草案，待用户评审
关系：重定义 `apps/local` 的产品主线；替代“手动收录 + 直接复习”的旧流程。Android 外壳采用 Capacitor，桌面 Tauri 继续作为本地测试壳。

## 1. 背景

当前本地版是一个“手动收录 + 每日复习”的工具：

- 用户必须先知道什么值得存，再手动收录；
- 收录后没有待确认阶段，垃圾和好内容一起进入回顾；
- 存档之后没有真正的“找回来”能力；
- 手机端没有系统分享入口、可靠离线存储和后台提醒，3D 牌阵与拖拽都是桌面交互。

它只对“已经有整理习惯、愿意每天看卡片”的人有用，对大多数手机用户不解决问题。产品要解决的不是“记不住”，而是：

> 收不过来、筛不出来、以后找不到。

## 2. 产品定义

### 2.1 一句话定位

> 知树是一个手机优先的“个人知识收件箱”：看到值得留下的内容，一次分享收进来；AI 先替你读、去重、摘要；你只决定留或不留；留下来的内容进入本地离线档案，之后能搜到、能回顾。

### 2.2 产品承诺

> 你负责遇到，知树负责记住。

### 2.3 主场景

通勤或排队时刷公众号、知乎、小红书、浏览器，看到长文、PDF 或截图，当时没空读。分享到知树，原文立刻离线存下；AI 在有空时给出摘要、标签和价值判断；晚上花两分钟批量确认；之后断网也能读，需要时能搜到。

辅助场景：

- 工作群或邮件收到 PDF、需求文档、聊天结论，分享进来，确认后成为项目资料。
- 学习资料、讲义、截图，OCR 后确认存档，进入轻回顾。

### 2.4 第一版不做

- 不做互联网按主题自动发现内容，不做资讯推荐流。
- 不后台扫描微信、相册或其他 App；Android 不允许，也不该做。
- 不自动归档、不自动丢弃；AI 只给建议和排序，最终由用户确认。
- 不做账号、云同步、多设备同步；第一版只有本机数据加导出/导入。
- 不做完整笔记编辑器、双向链接、团队协作。
- 不把 3D 牌阵当手机首页；它保留在“回顾”，桌面端用完整牌阵，手机端用简单单卡。

### 2.5 “自动检索”的边界

第一版的“自动”指：

1. 用户从 Android 分享面板把内容交给知树；
2. 条目立即写入本地，不等待网络；
3. 如果是链接，应用在本地代理允许时抓取正文、图片和净化快照；
4. 用户主动触发时，AI 做摘要、去重、标签和价值判断。

它不包含后台扫描其他应用、后台监听剪贴板或互联网内容发现。

## 3. 核心流程与状态

```text
分享 / 粘贴 / 选文件
  -> inbox（原文已落库）
  -> 规则整理：标题、来源、哈希、去重
  -> 可选 AI 初筛：摘要、标签、价值分、建议、理由
  -> 用户确认
       -> archived（进入档案与回顾池）
       -> discarded（软删除，可撤销）
       -> 继续留在 inbox（稍后处理）
  -> archived 之后
       -> 搜索 / 阅读 / 编辑 / 导出
       -> 每日回顾（可排除）
```

### 3.1 状态定义

| 状态 | 含义 | 是否进搜索 | 是否进回顾 |
|---|---|---|---|
| `inbox` | 已收下，等待用户确认 | 是（仅收件箱内） | 否 |
| `archived` | 用户确认存档 | 是 | 默认是，可排除 |
| `discarded` | 用户丢弃，软删除 | 否 | 否 |

### 3.2 不变量

- 捕获先落库，解析和 AI 都是后置步骤。
- AI 不改变条目状态，只写建议字段。
- 只有 `archived` 且未排除回顾的条目可以进入每日回顾。
- 丢弃是软删除，必须可撤销；永久删除必须二次确认。
- 任何网络失败都不能导致条目丢失。
- 重复内容不自动合并，必须由用户选择保留、合并或丢弃。

## 4. 功能需求

### 4.1 捕获

支持四种内容：

| 类型 | 第一版处理 | 离线保存 |
|---|---|---|
| 文本 | 直接保存原文，提取标题/摘要 | 原文 |
| 链接 | 保存 URL 和用户分享文本；抓取正文和快照 | 正文、净化快照；图片第二阶段 |
| 图片 | 保存原图；OCR 第二阶段接入 | 原图 |
| PDF/DOCX | 保存原文件；提取文字 | 原文件、提取文本 |

上表是产品目标；本地实现按第 5 节分两轮，第一轮只做文本和链接，第二轮再做图片和 PDF/DOCX。

捕获规则：

- 本地测试用“收一条”面板模拟 Android 分享；Android 阶段接系统分享面板。
- 提交后立即写入本地，状态为 `inbox`。
- 原始输入（URL、文本、文件）永远保留，解析结果另存。
- 链接抓取失败时保留 URL，`fetchStatus = error`，提供重试。
- 文件解析失败时保留原文件，显示错误，不删除条目。
- 一次只处理一个分享；批量导入后续再加。
- 单文件上限沿用现有 10 MB；PDF 最多 200 页；提取正文最多 500,000 字符。
- 链接 HTML 上限 2 MB；单条最多下载 20 张图片，单张 5 MB，总计 30 MB；超限跳过并保留占位。

### 4.2 收件箱

- 默认排序：AI 价值分从高到低，再按收下时间；没有 AI 时按时间倒序。
- 卡片显示：来源 App、类型、标题、摘要、标签、疑似重复、AI 状态、抓取状态。
- 操作：存档、丢弃、编辑、AI 整理、重试抓取。
- 支持多选批量存档/丢弃。
- 丢弃后可撤销；撤销恢复原状态。
- 疑似重复显示对比入口；用户选择保留一条、两条都留或丢弃新的。
- 空状态说明“从手机分享进来，或点右下角收一条”。

### 4.3 AI 初筛

- 公开版默认关闭；内部本地测试版可在设置中开启，但首次真实调用仍需用户确认。
- 第一版只支持手动触发“AI 整理”；不做收到即自动上传。
- 输出字段：
  - `summary`：20–80 字中文摘要；
  - `tags`：2–5 个短标签；
  - `valueScore`：0–1，仅用于排序；
  - `suggestedAction`：`archive`、`review`、`discard`、`unsure`；
  - `reason`：一句话理由；
  - `duplicateHint`：可选，指出可能重复的条目或主题。
- AI 结果只写入 `ai*` 字段，不改变 `status`。
- AI 失败、超时、未配置时：保留条目，`aiStatus = error`，仍可手动确认存档。
- 本地测试提供确定性的 mock AI；mock 结果必须标注“模拟 AI”，不能伪装成真实模型。
- AI 输入最多 6000 字符；超长内容截断并在界面提示。
- 第一版不做 embedding、语义搜索和自动分类树。

### 4.4 档案与搜索

- 只有 `archived` 条目进入档案。
- 搜索标题、正文、摘要、标签、来源和来源 URL。
- 中文支持子串搜索；SQLite 使用 FTS5 trigram，短查询回退 `LIKE`；IndexedDB 本地测试用内存过滤。
- 详情展示：正文、净化快照、附件、来源、收下时间、存档时间、AI 建议和理由。
- 可编辑标题、摘要、标签；编辑后标记为手动，AI 不覆盖。
- 可移出回顾、恢复回顾、丢弃、永久删除。
- 永久删除需二次确认，同时删除附件和关联回顾。
- 导出 JSON、Markdown 和原文件包；导出由用户主动触发。
- 1 万条以内，本地搜索目标响应小于 300ms。

### 4.5 回顾

- 只从 `archived` 且 `reviewExcluded = false` 的条目中抽取。
- 每日 1–3 条，沿用现有 `selectDailyEntries` 逻辑。
- 手机端使用简单单卡；桌面端保留完整 3D 牌阵。
- 操作：记住了、先跳过、打开细读。
- 收件箱和已丢弃内容不进入回顾。
- 回顾记录仍使用现有 `Review` 模型。

### 4.6 设置

- AI：开关、同意状态、连接测试、当前模式（真实 AI / 模拟 AI / 未配置）、最近错误。
- 回顾：每日 1–3 条、提醒时间、通知开关。
- 存储：本地占用、附件数量、导出/导入。
- 隐私：哪些操作会联网、AI 发送了什么、清除 AI 同意。
- 数据目录：桌面版保留现有能力；Android 阶段使用应用私有目录。

### 4.7 灵狐同伴

- 保留现有灵狐，但降级为辅助角色。
- 不参与归档、丢弃、AI 判断，不遮挡收件箱主操作。
- 收件箱和档案页默认缩小或收起；可在设置中关闭。
- 支持减少动态效果。

## 5. 本地测试版范围

先做“本地可运行版”，不先碰 Android 打包和系统分享。

### 5.1 第一轮：文本 + 链接

必须完成：

- 模拟分享面板：文本、链接；
- 条目落库、收件箱、手动存档/丢弃/撤销；
- 链接抓取正文和净化快照；
- AI mock + 可选真实 AI 代理；
- 档案搜索、详情、编辑、永久删除；
- 回顾只取已存档内容；
- 离线重载、重启恢复；
- 390px 手机尺寸和桌面尺寸可用。

### 5.2 第二轮：图片 + PDF/DOCX

必须完成：

- 原图、PDF、DOCX 保存；
- PDF/DOCX 文本提取；
- 图片 OCR 接口和 mock；Android 阶段接 ML Kit；
- 链接图片下载和离线快照；
- 附件删除、导出和空间统计。

### 5.3 第三轮：Android 外壳

- Capacitor Android 工程；
- Android 分享面板接管文本、图片、PDF；
- SQLite/SQLCipher 存储；
- 本地通知；
- 真实 OCR；
- 关闭 Android 自动备份，避免系统把本地档案传到云端；
- 通过本地测试验收后再做。

## 6. 技术架构

### 6.1 本地测试栈

```text
Vite + TypeScript Web UI
  -> core/service（纯业务逻辑）
  -> Repository
       -> IndexedDB（本地第一轮）
       -> SQLite（桌面与 Android，必须保持同一套 SQL 语义）
  -> /api/fetch（本地开发代理）
  -> /api/ai/enrich（本地开发代理，服务端持有 Key）
```

- 第一轮本地测试在 Vite Web + IndexedDB 跑通交互。
- 同一套 `core/` 必须同时通过 Memory、IndexedDB、SQLite 三套仓储测试；Android 前以 SQLite 验收为准。
- `apps/local` 继续作为共享前端；后续加 Capacitor Android，不在第一轮引入。
- 桌面 Tauri 保留为本地测试壳；移动端是主目标。

### 6.2 模块边界

新增或拆分：

```text
core/
  items.ts       条目状态、存档/丢弃/恢复规则
  ai.ts          AI 输入输出类型、提示词、响应校验
  dedupe.ts      URL 规范化、内容哈希、相似重复判断
  search.ts      查询解析与匹配规则
  capture.ts     捕获输入归一化
storage/
  idb.ts         扩展条目、附件、任务存储
  sqlite.ts      扩展表、迁移、FTS5
  memory.ts      测试实现
platform/
  ai-client.ts   调用本地 AI 代理
  content-client.ts 调用本地抓取代理
views/
  inbox.ts       收件箱
  archive.ts     档案与搜索
  review.ts      回顾（复用现有牌阵）
  settings.ts    设置
  capture.ts     收一条面板
```

`main.ts` 目前超过 1200 行，继续堆功能会让路由、渲染和状态互相纠缠。本次把新视图拆到 `views/`，只把共享状态和路由留在 `main.ts`；不为了拆分而重写无关页面。

### 6.3 AI 本地代理

第一版内部 AI 只在本地开发代理里运行：

- 前端调用 `POST /api/ai/enrich`，请求体只含 `title`、`text`、`sourceType`，不含 Key、Base URL 或模型名。
- 代理从 `DEEPSEEK_API_KEY` 读取密钥；默认 Base URL 为 `https://api.deepseek.com`，可用 `DEEPSEEK_BASE_URL` 覆盖。
- 模型名在代理里锁死为 `deepseek-flash`；前端不能传模型，代理也不接受其他模型。
- 请求参数：`temperature: 0.2`、`thinking: { type: 'disabled' }`、`response_format: { type: 'json_object' }`。
- 超时 30 秒；最多重试一次；失败返回稳定错误码。
- 代理日志不记录 Key、完整正文或 Authorization 头。
- Key 缺失时返回 `AI_NOT_CONFIGURED`，前端进入模拟 AI 模式；不得静默改用其他模型或其他服务商。
- 内部 Key 只用于本机开发测试；不得写入 Vite 客户端、Android APK、导出文件或 Git。
- Android 阶段若仍要内置 AI，使用 BYOK 或受控托管代理；不把内部 Key 打进安装包。

错误码：

- `AI_NOT_CONFIGURED`
- `AI_TIMEOUT`
- `AI_INVALID_RESPONSE`
- `AI_REQUEST_FAILED`

### 6.4 链接抓取

- 本地代理只接受 `http` 和 `https`。
- 复用或移植 `apps/api/src/lib/safe-fetch.ts` 的 SSRF 规则：解析 DNS、拒绝回环/私网/链路本地地址、每次重定向重新校验、最多 5 次重定向。
- 超时 15 秒，HTML 上限 2 MB，只接受 `text/html`、`text/plain`。
- 使用浏览器 User-Agent；抓取失败保留原始 URL 和用户分享文本。
- 正文提取优先 Readability；快照在服务端清洗后保存，禁止脚本、表单、事件属性和外链资源执行。
- 图片来源第二阶段：下载后重写为本地附件 URL；失败保留占位。
- 微信公众号等反爬页面允许失败；界面提供“只存链接”和“粘贴正文”两个降级动作。

### 6.5 数据模型

在现有 `Entry` 上扩展，不另起一套“知识条目”表：

```ts
type EntryStatus = 'inbox' | 'archived' | 'discarded';
type CaptureType = 'text' | 'link' | 'image' | 'pdf' | 'docx';
type AiStatus = 'none' | 'mock' | 'pending' | 'done' | 'error';
type AiSuggestion = 'archive' | 'review' | 'discard' | 'unsure';

interface Entry {
  // 现有字段保持不变
  id: string;
  title: string;
  content: string;
  previewHtml: string | null;
  sourceUrl: string | null;
  sourceType: 'text' | 'link' | 'file';
  createdAt: string;
  updatedAt: string;
  lastServedAt: string | null;
  lastCompletedAt: string | null;
  reviewCount: number;
  weight: number;
  archivedAt: string | null;

  // 新增
  status: EntryStatus;
  captureType: CaptureType;
  savedAt: string | null;
  discardedAt: string | null;
  reviewExcluded: boolean;
  sourceApp: string | null;
  rawContent: string | null;
  fileName: string | null;
  mimeType: string | null;
  contentHash: string | null;
  canonicalUrl: string | null;
  duplicateOf: string | null;
  fetchStatus: 'none' | 'pending' | 'done' | 'error';
  fetchError: string | null;
  aiStatus: AiStatus;
  aiSummary: string | null;
  aiTags: string[];
  aiScore: number | null;
  aiSuggestion: AiSuggestion | null;
  aiReason: string | null;
  aiModel: string | null;
  aiUpdatedAt: string | null;
}
```

新增附件表：

```text
attachments
  id text primary key
  entry_id text not null
  kind text not null          -- image | pdf | docx | other
  file_name text
  mime_type text
  byte_size integer
  local_path text             -- Capacitor/桌面文件路径；IndexedDB 存 Blob
  width integer
  height integer
  created_at text not null
```

新增任务表：

```text
jobs
  id text primary key
  entry_id text not null
  kind text not null          -- fetch | ai | ocr
  status text not null        -- pending | running | done | error
  attempts integer not null default 0
  last_error text
  created_at text not null
  updated_at text not null
```

迁移规则：

- 现有条目一律 `status = 'archived'`。
- 现有 `archivedAt != null` 的条目保留 `reviewExcluded = true`，避免旧数据突然进入回顾。
- 现有 `archivedAt == null` 的条目 `reviewExcluded = false`，保持原有回顾行为。
- 新捕获条目 `status = 'inbox'`、`reviewExcluded = false`。
- SQLite 只加列和表，不重建旧表；索引加在 `status`、`savedAt`、`sourceUrl`、`contentHash`。
- IndexedDB 升级版本并补齐默认字段；旧数据读取时再做一次兜底归一化。

### 6.6 搜索

- SQLite：`entries_fts` 使用 FTS5，优先 `trigram` 分词；少于 3 个字符的查询回退 `LIKE`。
- IndexedDB：本地测试在内存中做大小写不敏感的子串匹配；结果上限 100 条。
- 匹配字段：标题、正文、摘要、标签、来源名、来源 URL。
- 搜索不包含 `discarded` 条目；收件箱和档案分开查询。

### 6.7 存储与平台

- Web：IndexedDB；附件用 Blob；导出时打包为 Zip 或逐文件下载。
- 桌面：SQLite + 应用数据目录；附件放同级 `attachments/`。
- Android：Capacitor SQLite（SQLCipher 可选）；附件放应用私有目录；关闭 Android 自动备份。
- 平台差异通过 `Repository` 和 `AttachmentStore` 接口隔离，业务逻辑不直接依赖 Capacitor 或 Tauri。

## 7. 界面

### 7.1 导航

底部四个 Tab：

1. **收件箱**：待确认条目，带数量徽标。
2. **档案**：搜索、筛选、阅读。
3. **回顾**：每日 1–3 条。
4. **设置**：AI、通知、存储、隐私、导出。

捕获入口：

- Android：系统分享面板是主入口。
- 本地测试和桌面：右下角“＋”打开“收一条”面板。
- 收件箱空状态提供“模拟分享”入口。

### 7.2 收件箱

- 顶部：待确认数量、疑似重复数量、AI 未处理数量。
- 筛选：全部、待整理、疑似重复、AI 失败。
- 卡片：来源、类型、标题、AI 摘要、标签、价值分、状态徽标。
- 主操作：存档、丢弃；次操作：AI 整理、编辑、重试抓取。
- 长按或多选进入批量模式；底部批量操作条避开安全区。
- 丢弃后底部出现“撤销”，至少保留 5 秒。

### 7.3 档案

- 顶部搜索框和筛选：类型、来源、标签、时间。
- 列表行显示标题、摘要、来源、存档时间、是否排除回顾。
- 详情用原生 `<dialog>` 或全屏层；保留现有细读体验。
- HTML 快照在沙箱 iframe 中展示；脚本、表单和外部资源被禁用。

### 7.4 回顾

- 桌面：复用现有 3D 牌阵，只换数据源为已存档内容。
- 手机：单卡布局，保证标题、摘要、操作按钮在 390×844 内可见。
- 保留“记住了 / 先跳过”；不再显示未确认的收件箱内容。
- `prefers-reduced-motion` 下关闭旋转和浮动动画。

### 7.5 视觉

- 沿用深色苔绿与古金 token，不另起一套主题。
- 收件箱是信息密度更高的列表，不使用大面积 3D 透视和持续动画。
- AI 建议用“建议”标签和理由呈现，不伪装成确定结论。
- 所有触控目标至少 44×44px；不依赖 hover；支持安全区。

## 8. 错误、离线与恢复

| 场景 | 行为 |
|---|---|
| 断网捕获 | 条目成功落库；抓取和 AI 标记为待处理 |
| 链接抓取失败 | 保留 URL 和原文；显示重试；可手动粘贴正文 |
| AI 未配置 | 收件箱正常可用；显示“AI 未配置” |
| AI 超时/失败 | `aiStatus = error`；可重试；不阻塞存档 |
| 图片/PDF 过大 | 保留原文件或拒绝该文件；给出明确原因，不丢其他字段 |
| 重复内容 | 显示疑似重复；用户决定合并或保留 |
| 应用重启 | 所有已落库条目、附件、任务状态恢复 |
| 存储空间不足 | 捕获前预检；失败时保留输入并提示清理 |

- 所有异步任务先写本地任务状态，再发网络请求。
- 失败任务不自动删除；用户可重试或忽略。
- 网络恢复后不自动重放 AI 请求，除非用户明确开启“Wi-Fi 下自动整理”。

## 9. 安全与隐私

- 默认零上传：捕获、存储、搜索、回顾都在本机。
- 链接抓取会访问来源站点；AI 会把当前条目发送给 DeepSeek；两者都必须在使用前说明。
- AI 首次使用显示同意对话框，说明发送范围、服务商和模型；同意状态写入设置，可撤销。
- 第一版 AI 只手动触发，不做收到即上传。
- 内部 Key 只存在本地代理环境变量；不进入前端 bundle、APK、日志、导出或 Git。
- 代理不记录正文和 Authorization；错误信息不返回原始请求头。
- 链接抓取必须做 SSRF 防护；HTML 快照必须清洗；禁止脚本、表单、事件属性和外部资源执行。
- Android 阶段关闭自动备份；数据库可选 SQLCipher；Key 使用 Android Keystore。
- 不引入分析、埋点或第三方统计。
- 导出由用户主动触发，默认包含正文、标签、来源和附件清单。

## 10. 测试与验收

### 10.1 自动化

- 状态迁移：inbox → archived → discarded → 恢复；非法迁移被拒绝。
- 捕获：文本、链接、文件；解析失败仍保留条目。
- 存档/丢弃/撤销/永久删除，关联回顾和附件一起处理。
- 回顾只取 archived 且未排除的条目。
- 去重：URL 规范化、内容哈希、疑似重复不自动合并。
- AI 响应校验：合法 JSON、缺字段、非法分数、超时、错误码。
- AI 模型锁定：请求里出现其他模型时，代理拒绝或忽略。
- 搜索：中文子串、标签、来源、大小写、排除 discarded。
- 仓储一致性：Memory、IndexedDB、SQLite 对同一组操作结果一致。
- 迁移：旧条目状态、reviewExcluded 和默认字段正确。
- 链接抓取：私网/回环/重定向到私网被拒绝；超时和超限降级。
- XSS：净化快照不能执行脚本或事件属性。

### 10.2 本地手动验收

- 断网分享文本，条目仍出现在收件箱。
- 分享链接，抓取成功后能看到正文和快照；抓取失败保留 URL。
- AI 未配置时用 mock 跑通“AI 整理 → 存档 → 搜索 → 回顾”。
- 配置真实 `deepseek-flash` 后，AI 返回摘要、标签、分数和理由；失败不阻塞存档。
- 丢弃后可撤销；永久删除需二次确认。
- 已存档内容断网可读；未存档内容不出现在回顾。
- 重启应用后数据、设置、任务状态仍在。
- 390×844 和桌面尺寸都能完成全流程；无控制台错误。

### 10.3 第一轮完成定义

- 文本和链接两条链路可用。
- mock AI 和真实 AI 都能切换，且真实 AI 只用 `deepseek-flash`。
- 本地测试数据可重置；导出/导入不丢字段。
- 通过上述自动化测试和本地手动验收。

## 11. 实施阶段

1. **v0.1 本地闭环**：数据模型、仓储迁移、模拟捕获、收件箱、AI mock/代理、档案搜索、回顾过滤、设置。
2. **v0.2 附件**：图片/PDF/DOCX、OCR 接口、链接图片、附件导出。
3. **v0.3 Android**：Capacitor 工程、分享入口、SQLite/SQLCipher、通知、ML Kit、自动备份关闭。
4. **后续**：BYOK/托管 AI、可选端到端加密同步、互联网内容发现（非第一版）。

每一阶段都必须先通过上一阶段的本地验收，再进入下一阶段。

## 12. 待确认事项

1. **DeepSeek Key 位置**：当前 `.env.local` 只有 Supabase，没有可用 Key；`.vercel/.env.preview.local` 未读取。Key 应放入本地 `.env.local` 的 `DEEPSEEK_API_KEY`，或由用户明确授权从 Vercel 拉取。不要把 Key 发在聊天或提交到 Git。
2. **Android 包名与签名**：v0.3 前确定；不影响本地测试。
3. **图片快照上限**：当前定为单条 20 张、单张 5 MB、总计 30 MB；如果实际使用中过大，可在 v0.2 调整。
4. **桌面端定位**：第一版桌面 Tauri 只作为本地测试壳；是否作为正式桌面产品继续维护，等移动端闭环验证后再定。
