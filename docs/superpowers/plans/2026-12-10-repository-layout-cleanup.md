# 仓库根目录整理实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 清理仓库根目录的重复视觉资料，并让编辑器默认隐藏依赖、构建和本地缓存目录。

**Architecture:** 保留现有 pnpm monorepo、Tauri 工程和 Vercel 部署入口，只把根 `design/references` 合并进 `docs/design/references`，再通过受版本控制的 VS Code 配置隐藏生成目录。

**Tech Stack:** pnpm 11、Node.js 24、TypeScript、Vite、Tauri、Node test runner、GitHub Actions。

**Spec:** `docs/superpowers/specs/2026-12-10-repository-layout-cleanup-design.md`

## Global Constraints

- 只允许长期分支 `main`、`develop`；测试使用 `test/<scope>`。
- 不移动 `api/index.js`，不改变 Vercel 的 `outputDirectory: apps/web`。
- 不创建根级 C/C++ 风格的 `include/lib/debug` 空目录。
- 使用 `git mv` 移动已跟踪资料，保留文件历史。
- 不提交 `.env.local`、`.vercel`、日志、数据库导出或真实密钥。
- 提交标题必须符合 `type(scope): 中文摘要`。
- 根项目测试、API 测试、本地客户端测试与两端构建必须通过。

---

### Task 1: 固化目标布局并迁移视觉资料

**Files:**
- Modify: `scripts/tests/repository-layout.test.mjs`
- Move: `design/references/` → `docs/design/references/`
- Create: `.vscode/settings.json`
- Delete from root: 空的 `design/`

**Interfaces:**
- Consumes: existing repository layout test helper `root`.
- Produces: layout tests assert `docs/design/references`, no root `design`, and the tracked editor exclusions.

- [x] **Step 1: Update the layout test so the new structure is required**

Replace `scripts/tests/repository-layout.test.mjs` with:

```javascript
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const required = [
  'apps/web/index.html',
  'apps/api/src/app.ts',
  'docs/product/v0.4-产品方案.html',
  'docs/api/后端接口契约.md',
  'docs/design/DESIGN-设计契约.md',
  'docs/design/references',
  '.vscode/settings.json',
  'scripts/mock/server.js',
  'supabase/migrations/20261102055337_init_knowtree.sql',
  'api/index.js',
];
const legacy = [
  'client',
  'server',
  '01-Docs',
  '02-Design',
  '03-Code',
  '04-Archive',
  'design',
];
const referenceFiles = [
  '方向A-暖绿-01.jpg',
  '方向A-暖绿-02.jpg',
  '方向A-暖绿-03.jpg',
  '方向B-暗金-01.jpg',
  '方向B-暗金-02.jpg',
  '方向B-暗金-03.jpg',
  '概念-01.jpg',
  '概念-02.jpg',
  '概念-03.jpg',
];
const hiddenPaths = [
  '**/.git',
  '**/node_modules',
  '**/dist',
  '**/target',
  '.claude',
  '.superpowers',
  '.vercel',
  'artifacts',
  'apps/local/src-tauri/gen',
  'supabase/.temp',
];

test('repository uses the standard monorepo layout', () => {
  for (const relative of required) {
    assert.equal(existsSync(path.join(root, relative)), true, `missing ${relative}`);
  }
});

test('legacy numbered and duplicate source directories are removed', () => {
  for (const relative of legacy) {
    assert.equal(existsSync(path.join(root, relative)), false, `legacy path remains: ${relative}`);
  }
});

test('visual references live under docs/design', () => {
  const referenceDirectory = path.join(root, 'docs/design/references');
  const actual = readdirSync(referenceDirectory).filter((name) => name.endsWith('.jpg')).sort();
  assert.deepEqual(actual, referenceFiles.sort());
});

test('editor hides generated and local-only directories', () => {
  const settings = JSON.parse(readFileSync(path.join(root, '.vscode/settings.json'), 'utf8'));
  for (const relative of hiddenPaths) {
    assert.equal(settings['files.exclude'][relative], true, `not hidden: ${relative}`);
  }
});
```

- [x] **Step 2: Run the layout test and verify it fails**

Run:

```powershell
node --test scripts/tests/repository-layout.test.mjs
```

Expected: FAIL because `docs/design/references`, `.vscode/settings.json` are missing and root `design` still exists.

- [x] **Step 3: Move the tracked visual references**

Run:

```powershell
git mv design/references docs/design/references
```

Expected: all 9 reference JPG files move under `docs/design/references`; the now-empty root `design` directory disappears.

- [x] **Step 4: Add editor exclusions**

Create `.vscode/settings.json`:

```json
{
  "files.exclude": {
    "**/.git": true,
    "**/node_modules": true,
    "**/dist": true,
    "**/target": true,
    ".claude": true,
    ".superpowers": true,
    ".vercel": true,
    "artifacts": true,
    "apps/local/src-tauri/gen": true,
    "supabase/.temp": true
  }
}
```

- [x] **Step 5: Run the layout test and verify it passes**

Run:

```powershell
node --test scripts/tests/repository-layout.test.mjs
```

Expected: 4 layout tests pass.

- [x] **Step 6: Commit the structural change**

Run:

```powershell
git add scripts/tests/repository-layout.test.mjs .vscode/settings.json docs/design/references
git commit -m "chore(repo): 整理视觉资料并隐藏生成目录"
```

Expected: one commit containing only the test, moved reference assets, and editor settings.

---

### Task 2: Synchronize documentation paths

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/specs/2026-11-02-monorepo-deployment-design.md`
- Modify: `docs/superpowers/plans/2026-11-02-monorepo-deployment.md`
- Modify: `docs/design/character/knowtree-spirit-fox-production-brief.md`

**Interfaces:**
- Consumes: new directory `docs/design/references`.
- Produces: all non-migration documentation references the new location.

- [x] **Step 1: Replace stale visual reference paths**

Apply these exact path replacements:

```text
README.md:
  design/references/ -> docs/design/references/

docs/superpowers/specs/2026-11-02-monorepo-deployment-design.md:
  design/references/ -> docs/design/references/
  ├─ design/references/ -> │  ├─ references/

docs/superpowers/plans/2026-11-02-monorepo-deployment.md:
  02-Design/references/ -> docs/design/references/
  design/references -> docs/design/references

docs/design/character/knowtree-spirit-fox-production-brief.md:
  design/references/概念-03.jpg -> docs/design/references/概念-03.jpg
```

- [x] **Step 2: Confirm only the migration design mentions the old path**

Run:

```powershell
rg -n -F "design/references" README.md docs AGENTS.md CONTRIBUTING.md scripts apps -g "!node_modules/**" -g "!dist/**"
```

Expected: old-path matches remain only in the migration design and migration plan as historical context; all operational paths use `docs/design/references`.

- [x] **Step 3: Run layout and documentation checks**

Run:

```powershell
node --test scripts/tests/repository-layout.test.mjs
git diff --check
```

Expected: all layout tests pass and no whitespace errors.

- [x] **Step 4: Commit documentation synchronization**

Run:

```powershell
git add README.md docs/superpowers/specs/2026-11-02-monorepo-deployment-design.md docs/superpowers/plans/2026-11-02-monorepo-deployment.md docs/design/character/knowtree-spirit-fox-production-brief.md
git commit -m "docs(repo): 同步视觉资料新路径"
```

Expected: documentation-only commit with Chinese message.

---

### Task 3: Full verification and completion record

**Files:**
- Modify: `docs/superpowers/specs/2026-12-10-repository-layout-cleanup-design.md`
- Modify: `docs/superpowers/plans/2026-12-10-repository-layout-cleanup.md`

**Interfaces:**
- Consumes: completed structural and documentation changes.
- Produces: verified layout and recorded completion status.

- [x] **Step 1: Run the full application verification**

Run:

```powershell
pnpm test
pnpm lint
pnpm build
pnpm --dir apps/local test
pnpm --dir apps/local build
git diff --check
```

Expected: root/API tests, local client tests, lint, and both builds pass.

- [x] **Step 2: Verify the deployed entrypoint was not changed**

Run:

```powershell
Test-Path api/index.js
Test-Path apps/web/index.html
Get-Content vercel.json -Raw
```

Expected: both paths exist and `vercel.json` still uses `api/index.js` and `apps/web`.

- [x] **Step 3: Mark the design as implemented**

Change the design status from `待用户审核` to `已实施`. Do not rewrite the historical context section.

- [x] **Step 4: Mark completed plan checkboxes**

Change every executed `- [x]` item in this plan to `- [x]` after the associated command has passed.

- [x] **Step 5: Commit verification and completion status**

Run:

```powershell
git add docs/superpowers/specs/2026-12-10-repository-layout-cleanup-design.md docs/superpowers/plans/2026-12-10-repository-layout-cleanup.md
git commit -m "docs(repo): 完成仓库目录整理"
```

Expected: completion commit follows the verified implementation.

### Task 3 Verification Record

Executed on 2026-12-10:

- Repository layout: 4 tests passed.
- Root project: 67 tests passed.
- API: 114 tests passed.
- Local client: 26 files and 315 tests passed.
- `pnpm lint`: passed.
- Root `pnpm build`: passed.
- Local `pnpm build`: passed.
- `api/index.js` exists and remains configured as the Vercel function.
- `vercel.json` still uses `apps/web` and `/api/index?path=$1`.
- `git diff --check`: passed.

---

### Task 4: Integrate through the required branch flow

**Files:**
- No source changes.

**Interfaces:**
- Consumes: verified commits on `test/repository-layout-cleanup`.
- Produces: updated `develop` and a protected `main`.

- [x] **Step 1: Fast-forward develop**

Run:

```powershell
git switch develop
git merge --ff-only test/repository-layout-cleanup
```

Expected: fast-forward without merge commit.

- [x] **Step 2: Push develop**

Run:

```powershell
git push origin develop
```

Expected: develop accepts the commits and both policy workflows run.

- [x] **Step 3: Open develop to main PR**

Create a PR titled:

```text
chore(repo): 整理仓库根目录
```

Expected: branch policy and commit message checks pass.

- [x] **Step 4: Merge only after checks pass**

After both required checks are successful, merge `develop` into `main` without bypassing protection.

Expected: GitHub `main`, local `main`, and `origin/main` point to the same verified commit.

### Task 4 Integration Record

- `test/repository-layout-cleanup` was pushed and used for the implementation.
- Pull request #2 passed branch naming and Chinese commit checks.
- Pull request #2 was merged as `acdc4c0a201898079812a744cabf7f26196d1737`.
- `main` and `develop` were synchronized to the merged commit.
- Completed temporary test branches were deleted locally and remotely.

---

### Task 5: Final evidence

**Files:**
- No source changes.

- [x] **Step 1: Verify local state**

Run:

```powershell
git status -sb
git branch -vv
git ls-tree --name-only HEAD
```

Expected: clean worktree, only approved branch names, and no root `design` directory.

- [x] **Step 2: Verify remote state**

Run:

```powershell
git ls-remote --heads origin
```

Expected: only `main` and `develop` remain after completed test branches are removed; active `test/*` branches may exist only while QA is in progress.

### Task 5 Verification Record

- Local and remote `main` and `develop` both pointed to `acdc4c0a201898079812a744cabf7f26196d1737` before this completion record.
- Root `design/` no longer exists.
- `docs/design/references/` contains all 9 reference JPG files.
- `.vscode/settings.json` is tracked and the repository layout test verifies its exclusions.
- Completed test branches were deleted locally and remotely.
