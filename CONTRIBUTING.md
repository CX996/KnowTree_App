# 知树项目贡献规范

本项目只使用中文提交说明。`main`、`develop` 为长期分支，`test/` 为临时测试分支命名空间。

## 分支约定

| 分支 | 用途 | 规则 |
| --- | --- | --- |
| `main` | 生产 | 只合并已经验证的 `develop` |
| `develop` | 日常集成 | 功能、修复、文档和测试按小提交进入 |
| `test/<scope>` | 临时测试 | 可并行多个，测试完成后删除 |

测试分支 scope 使用小写英文和连字符：

```text
test/mobile-capture-inbox
test/safe-fetch
test/desktop-import
```

Git 不能同时存在 `test` 和 `test/<scope>` 引用，因此禁止创建单独的 `test` 分支。测试基线始终取最新的 `develop`。

## 每日流程

```powershell
git fetch origin --prune
git switch develop
git pull --ff-only origin develop
git status -sb
```

提交前：

```powershell
git diff
git diff --check
pnpm test
```

只暂存本次任务涉及的文件，提交并推送：

```powershell
git add <明确列出的文件或目录>
git commit
git push origin develop
```

如果使用测试分支：

```powershell
git push origin develop
git switch -c test/<scope> develop
```

测试完成后，将确认过的改动通过 PR 合并回 `develop`，并删除临时分支。

## 提交格式

首次克隆仓库后启用提交模板和校验：

```powershell
git config --local commit.template .gitmessage
git config --local core.hooksPath .githooks
```

```text
type(scope): 中文摘要
```

允许的 type：

```text
feat fix refactor test docs chore perf
```

允许的 scope：

```text
api web local db docs repo
```

标题示例：

```text
feat(local): 增加离线采集
fix(api): 修复任务恢复竞态
test(web): 补齐移动端回归
chore(repo): 新增分支命名检查
```

非微小提交应包含：

```text
变更：
原因：
验证：
风险：
```

## PR 规则

- PR 标题使用中文，并遵循提交标题格式。
- PR 必须说明行为变化、数据影响和验证结果。
- P0/P1 改动必须包含风险、回滚和人工确认记录。
- 不提交生成物、密钥、日志、数据库导出或真实用户数据。
- Squash 合并后的标题也必须保持中文格式。

## 目录规则

```text
apps/api/            后端 API 和测试
apps/web/            Web 前端和测试
apps/local/          本地客户端及 Tauri 原生层
docs/api/            API 契约
docs/design/         设计契约和资产
docs/ops/            环境和部署
docs/product/        产品方案
docs/superpowers/    设计稿与实施计划
scripts/             自动化脚本
supabase/migrations/ 只追加数据库迁移
```

本地 mock 服务位于 `scripts/mock/`，不单独占用根目录。

生成目录 `dist/`、`build/`、`debug/`、日志和本地数据库不得提交。未来原生模块使用 `native/<module>/`，其内部再区分 `src/`、`include/`、`public/include/`、`public/lib/`、`test/` 和 `docs/`。
