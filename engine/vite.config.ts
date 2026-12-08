import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 全量排行、逐干员遍历类用例较重，在慢机器或 CI 上会超过默认 5 秒
  test: { include: ['src/**/*.test.ts', 'tools/**/*.test.ts'], testTimeout: 60_000 },
});
