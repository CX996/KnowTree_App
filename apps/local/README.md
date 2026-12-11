# 知树 · 知识收件箱（本地版 v0.1）

手机优先的个人知识收件箱：看到值得留下的内容，先收进来；AI 给出摘要、标签和建议；你只决定存档还是丢弃；留下来的内容进入本地离线档案，之后能搜到、能回顾。

它解决三个具体问题：

- **收不进来**：碎片阅读发生在手机上的公众号、知乎、小红书和浏览器里，读完就散。
- **筛不出来**：收藏夹只进不出，没有判断，也没有时间处理。
- **以后找不到**：内容散落在多个 App，无法用自己的话和关键词重新找回。

知树不替你做决定。AI 只写建议字段，不会自动存档、自动丢弃，也不会上传整份档案。

## v0.1 能做什么

- 收纯文本、文档，或粘贴一个链接。
- 把 Markdown、TXT、HTML、DOCX 或文本型 PDF（≤10 MB）拖进窗口，或在采集面板选择文件；解析在本机完成，不上传。
- 链接在本地代理可用时抓取正文、生成净化快照；抓取失败保留原链接，仍然可以手动存档。
- AI 整理：摘要、标签、价值分、建议动作和理由；必须由用户点击触发。
- 收件箱筛选：全部、待整理、疑似重复、AI 失败。
- 用户确认后存档或丢弃；丢弃可以撤销；也可以彻底删除。
- 档案：全文搜索、详情、编辑标题/摘要/标签、加入或排除回顾。
- 回顾：只抽取已存档且未排除的条目；手机单卡，桌面保留 3D 牌阵。
- 设置：AI 开关与同意状态、提醒、导出 JSON / Markdown、导入旧版 JSON、桌面数据目录。
- 数据只存在本机：网页版 IndexedDB，桌面版 SQLite。

### v0.1 暂不支持

- 图片、截图、扫描件 OCR 和附件。
- Android 系统分享入口、后台扫描、Capacitor 安装包。
- 账号、云同步、端到端加密。
- 自动存档、自动丢弃、批量多选。
- 链接内图片下载、语义搜索。
- 打包后的桌面版内置链接抓取服务。

图片、扫描件 OCR 和附件在后续版本；Android 分享与离线存储在 v0.3。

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

在本地开发或预览代理运行时，不配置 Key 也能用：AI 整理使用明确标注的“模拟 AI”，只在本机生成确定性结果，不联网。打包后的桌面版在“设置 → AI”里填写 Base URL、Key 和模型后，由原生通道直连上游，不需要本地代理。

需要真实 AI 时：

- 本地开发 / 预览代理：按下面的 `.env.local` 配置。
- 打包后的桌面版：打开“设置 → AI”，填 Base URL、Key 和模型。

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
- 真实 AI 在本地开发、预览代理和打包后的桌面版都可用。桌面版走原生通道，Key 存 Windows 凭据管理器，不进入前端 bundle 或导出文件。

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

桌面版沿用现有 Tauri 2 壳，是内网交付的主要形态，使用 SQLite 存储。

本机工具链全部位于 E 盘，不需要管理员权限：

- Rust：`E:\DevTools\rustup`、`E:\DevTools\cargo`
- MinGW-w64（MSYS2）：`E:\DevTools\msys64`
- Cargo 构建缓存：`E:\DevTools\cargo-target`（由 `E:\DevTools\cargo\config.toml` 指定）

```powershell
corepack pnpm --dir apps/local desktop:dev:gnu     # 桌面窗口开发模式
corepack pnpm --dir apps/local desktop:build:gnu   # 构建 exe（不生成安装包）
powershell -ExecutionPolicy Bypass -File apps/local/scripts/package.ps1  # 构建并打包免安装 ZIP
```

产物：`E:\DevTools\cargo-target\release\knowtree-local.exe`。运行时目录里必须有 `WebView2Loader.dll`，构建脚本会自动复制。打包脚本输出到根目录 `artifacts/`（已忽略，不进 Git）。

注意：

- 打包后的桌面版没有 Node 代理：链接抓正文不可用，条目和手写内容不受影响；AI 配置由桌面版原生通道直连上游，不需要本地代理。
- “设置 → 关于”可填写内网升级清单地址并检查更新；只提示版本和打开下载页，不自动安装。部署、清单格式与回滚见 [docs/ops/内网部署与升级.md](../../docs/ops/内网部署与升级.md)。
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
