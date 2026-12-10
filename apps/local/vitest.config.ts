import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// 测试专用配置：不带 localApiPlugin。
// vite 的配置打包器会把工作区包 @knowtree/contract 外部化后交给原生 ESM 加载，
// 而该包的 .ts 源码（内部用 .js 后缀引用）无法被 Node 直接解析。
// Node 环境的测试不经过 HTTP 中间件，plugin.test.ts 直接测试中间件函数。
const packageJson = JSON.parse(
  readFileSync(new URL('package.json', import.meta.url), 'utf8'),
) as { version?: string };

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version ?? '0.0.0'),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
