import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'node', include: ['release-candidates/live-whip-security/tests/*.test.ts'], maxWorkers: 2 } });
