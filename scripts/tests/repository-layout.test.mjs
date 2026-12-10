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
  'tools',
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
  '.github',
  '.githooks',
  '.vscode',
  '.env.example',
  '.env.local',
  '.gitignore',
  '.gitmessage',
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
  assert.equal(settings['explorer.fileNesting.enabled'], true);
  assert.equal(
    settings['explorer.fileNesting.patterns']['README.md'],
    'AGENTS.md,CONTRIBUTING.md',
  );
  assert.equal(
    settings['explorer.fileNesting.patterns']['package.json'],
    'pnpm-lock.yaml,pnpm-workspace.yaml,tsconfig.json,vercel.json',
  );
});
