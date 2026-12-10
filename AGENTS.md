# 知树项目开发规则

本文件适用于整个仓库。若子目录存在更具体的 `AGENTS.md`，子目录规则优先，但不得放宽本文件中的数据安全、验证和分支约束。

## 1. 项目结构

知树采用 pnpm monorepo。新增代码必须放入已有职责边界，不得恢复旧的数字前缀目录或复制第二份源码。

| 路径 | 职责 |
| --- | --- |
| `apps/api/` | 后端业务、路由、服务、数据库访问和 API 测试 |
| `apps/web/` | Web 前端页面、浏览器资源和前端测试 |
| `apps/local/` | 本地客户端；Tauri/Rust 原生层放在 `src-tauri/` |
| `docs/api/` | API 契约 |
| `docs/design/` | 设计契约和视觉资产 |
| `docs/ops/` | 环境、部署和运维文档 |
| `docs/product/` | 产品方案 |
| `docs/superpowers/specs/` | 已确认的设计稿 |
| `docs/superpowers/plans/` | 可执行实施计划 |
| `scripts/` | 构建、验证和仓库自动化脚本 |
| `supabase/migrations/` | 数据库迁移，只追加，不修改已发布的旧迁移 |
| `tools/` | 开发辅助工具，不承载生产业务 |
| `api/index.js` | Vercel 入口，不放业务逻辑 |

通用目录约定：

- `src/` 放实现，`test/` 或 `tests/` 放测试，`public/` 放需要直接发布的静态资源。
- `dist/`、`build/`、`debug/`、日志和本地数据库属于生成物，必须被 `.gitignore` 忽略。
- `lib/` 只放稳定运行库；第三方源码必须说明来源、版本和许可证。
- `include/`、`public/include/`、`public/lib/` 只用于真正的原生 C/C++ 模块，不为 TypeScript 工程创建空壳目录。
- 文档统一使用 `docs/`，不创建并行的 `doc/` 目录。
- 新文件优先使用小写英文和连字符；测试文件使用 `*.test.ts` 或 `*.test.mjs`。

## 2. 分支模型

Git 不能同时存在 `test` 和 `test/<scope>` 引用，因此测试使用命名空间，不建立单独的 `test` 分支。

只允许以下长期分支：

- `main`：生产分支，只接收已通过测试和评审的 `develop`。
- `develop`：日常集成分支，功能、修复和文档按小提交进入。

需要并行测试时，从 `develop` 创建以下格式的临时分支：

```text
test/<功能范围>
```

示例：

```text
test/mobile-capture-inbox
test/api-safe-fetch
test/local-desktop-capture
```

`test/<scope>` 数量不设上限，测试完成后删除。禁止单独创建 `test` 分支，也禁止使用：

- `feature/*`、`fix/*`、`hotfix/*` 或个人姓名分支。
- 中文、空格、下划线或含义不清的测试分支名。
- 长期保留已经完成的 `test/*` 分支。

## 3. 每日 Git 流程

每天开始：

```powershell
git fetch origin --prune
git status -sb
git switch develop
git pull --ff-only origin develop
```

开发过程中：

- 每个可独立说明、独立验证的改动形成一个小提交。
- 不使用 `git add -A` 一次吞掉所有无关修改；显式列出文件或目录。
- 提交前先看 `git diff` 和 `git diff --check`。
- 不允许把真实密钥、`.env.local`、日志、数据库导出、用户数据或构建产物加入 Git。

每天结束：

1. 同步文档和接口契约。
2. 运行与改动范围匹配的测试。
3. 检查 `git status`，确认没有意外文件。
4. 提交并推送 `develop` 或当前 `test/*` 分支。
5. 未完成的测试必须在 PR 或任务记录中明确写出，不得用“基本完成”代替。

## 4. 中文提交规范

首次克隆后执行：

```powershell
git config --local commit.template .gitmessage
git config --local core.hooksPath .githooks
```

标题格式：

```text
type(scope): 中文摘要
```

允许的 `type`：

- `feat`：新增能力
- `fix`：修复缺陷
- `refactor`：不改变行为的重构
- `test`：测试
- `docs`：文档
- `chore`：工程配置或维护
- `perf`：性能优化

推荐 `scope`：

- `api`、`web`、`local`、`db`、`docs`、`repo`

示例：

```text
feat(api): 增加安全链接抓取
fix(web): 修复移动端导航遮挡
test(local): 验证桌面端离线采集
docs(repo): 补充分支与目录规范
```

非微小改动使用以下正文：

```text
变更：说明做了什么。
原因：说明为何需要修改。
验证：列出实际运行的命令和结果。
风险：说明兼容性、数据、部署影响及回滚方式。
```

不得使用 `update`、`changes`、`修复一下`、`提交代码` 等无信息标题。

## 5. 验证与完成标准

默认验证命令：

```powershell
pnpm test
git diff --check
```

根据改动范围追加：

```powershell
pnpm lint
pnpm build
pnpm preflight
```

- 只有实际执行并成功后才能写“测试通过”。
- 无法执行的测试必须说明原因、受影响范围和替代验证。
- API 契约、环境变量、部署方式或目录结构变化必须同步更新文档。
- 数据库迁移必须考虑重复执行、权限、数据兼容和回滚。

## 6. 风险与数据安全

风险分级：

- P0：生产不可用、数据丢失、密钥泄露或严重安全问题。
- P1：认证、权限、数据库迁移、部署、对外接口或不可逆数据操作。
- P2：普通功能、修复和测试。
- P3：文档、注释和无行为变化的整理。

P0/P1 改动必须写明影响范围、数据流、失败路径、验证方式和回滚路径，并在执行生产操作前取得用户明确确认。

永久禁止提交：

- Supabase、OpenAI、DeepSeek、Cron 等真实密钥。
- `.env.local`、私密配置、访问令牌和个人信息。
- `node_modules/`、`dist/`、`debug/`、日志、截图中的密钥和数据库导出。

## 7. AI 功能约束

- AI 建议必须可查看、可修改，用户可以撤销或拒绝。
- AI 不得静默替用户做不可逆决定。
- AI 使用的关键上下文和不确定性必须可解释。
- 错误信息不得暴露服务端密钥、内部路径或完整第三方响应。
- AI Key 只能存在于服务端或本地代理环境变量中。
