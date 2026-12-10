# 仓库根目录整理设计

状态：已实施

## 背景

当前根目录同时包含源码、部署入口、工程配置、本地工具缓存和构建产物。编辑器显示隐藏目录后，`node_modules/`、`artifacts/`、`.superpowers/`、`.vercel/`、`dist/` 等与源码混在一起，导致工程看起来混乱。

现有技术边界默认成立：

- `apps/api`、`apps/web`、`apps/local` 是应用源码。
- `docs`、`scripts`、`supabase` 是标准工程目录。
- 根 `api/index.js` 是 Vercel 和 `apps/api` 之间的部署入口。
- `.github`、`.githooks` 和根配置文档属于正常仓库控制面。
- 根 `design/references` 只有视觉参考图，与 `docs/design` 职责重复。

## 目标

1. 根目录不再出现重复的源码目录。
2. 编辑器默认隐藏依赖、构建、缓存和临时目录。
3. 保留现有 pnpm monorepo、Vercel 部署路径和 Tauri 工程边界。
4. 使用 Git 移动文件，保留历史。
5. 迁移后测试、构建和部署配置不回归。

## 非目标

- 不把 TypeScript/Tauri 工程改成 C/C++ 的根级 `src/include/lib` 布局。
- 不移动根 `api/index.js`，避免改变 Vercel Serverless 入口。
- 不删除本地 `.env.local`、`.vercel`、依赖或验证截图。
- 不重命名应用包，不拆分业务模块。
- 不重构 mock 服务行为，只把单文件服务迁移到 `scripts/mock/`。

## 选择方案

采用“务实型 monorepo 整理”：

- 将 `design/references/` 使用 `git mv` 移至 `docs/design/references/`。
- 更新当前 README 和仍用于执行的路径说明。
- 新增受版本控制的 `.vscode/settings.json`，隐藏生成物和本地工具目录。
- 保留 `api/`、`apps/`、`docs/`、`scripts/`、`supabase/`。

目标根结构：

```text
.
├─ .github/
├─ .githooks/
├─ .vscode/
├─ api/
├─ apps/
│  ├─ api/
│  ├─ local/
│  └─ web/
├─ docs/
│  ├─ api/
│  ├─ design/
│  │  └─ references/
│  ├─ ops/
│  ├─ product/
│  └─ superpowers/
├─ scripts/
├─ supabase/
├─ scripts/
│  └─ mock/
├─ AGENTS.md
├─ CONTRIBUTING.md
├─ README.md
├─ package.json
├─ pnpm-lock.yaml
├─ pnpm-workspace.yaml
└─ tsconfig.json
```

## 编辑器显示规则

`.vscode/settings.json` 的 `files.exclude` 默认隐藏：

- `**/.git`
- `**/node_modules`
- `**/dist`
- `**/target`
- `.claude`
- `.superpowers`
- `.vercel`
- `artifacts`
- `apps/local/src-tauri/gen`
- `supabase/.temp`

这些路径仍存在于磁盘；隐藏只影响资源管理器显示。

## 数据流与引用

此次移动不改变运行时数据流：

- Web 继续从 `apps/web` 输出。
- Vercel 继续调用 `api/index.js`。
- API 继续消费 `apps/api/dist/app.js`。
- 本地客户端继续使用 `apps/local/src-tauri`。

只有文档中的视觉参考路径需要同步：

- `design/references/` → `docs/design/references/`
- 历史设计稿可保留历史语境；当前 README 和可执行说明必须指向新路径。

## 验证

执行：

```powershell
rg -n "design/references" README.md docs
pnpm test
pnpm lint
pnpm build
pnpm --dir apps/local test
pnpm --dir apps/local build
git diff --check
```

验收：

- 根目录不存在 `design/`。
- 9 张参考图完整位于 `docs/design/references/`。
- 没有业务代码或测试引用旧路径。
- 根测试、API 测试、本地客户端测试全部通过。
- Web 与本地客户端构建通过。
- Vercel 的 `api/index.js` 和 `apps/web` 输出路径保持不变。
- GitHub 分支检查和中文提交检查通过。

## 风险与回滚

风险：

- 文档遗漏旧视觉参考路径，导致后续设计人员找不到素材。
- `.vscode/settings.json` 隐藏过度，影响开发定位生成文件。
- Git 大小写或中文路径在跨平台环境中表现不同。

回滚：

- 使用 Git 反向提交恢复 `design/references/` 和文档引用。
- 删除或调整 `.vscode/settings.json` 的 `files.exclude` 即可恢复显示。
- 不涉及数据库、运行时数据或部署结构，无生产数据回滚。
