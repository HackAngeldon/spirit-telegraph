import { defineConfig } from 'vitest/config';

// Engine, input and predict logic are pure, so tests run in Node with no DOM.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'api/**/*.test.ts'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
    environment: 'node',
  },
});
