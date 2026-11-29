import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'node', include: ['scripts/tests/obs-lifecycle/*.test.ts'], maxWorkers: 2 } });
