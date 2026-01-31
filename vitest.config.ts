import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import react from '@vitejs/plugin-react';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: './styles/index.css',
        replacement: path.join(rootDir, 'tests/styleMock.ts'),
      },
      {
        find: '@gravity-ui/uikit/styles/fonts.css',
        replacement: path.join(rootDir, 'tests/styleMock.ts'),
      },
      {
        find: '@gravity-ui/uikit/styles/styles.css',
        replacement: path.join(rootDir, 'tests/styleMock.ts'),
      },
      { find: /\.css$/i, replacement: path.join(rootDir, 'tests/styleMock.ts') },
      { find: /\.scss$/i, replacement: path.join(rootDir, 'tests/styleMock.ts') },
    ],
  },
  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'src/**/*.test.ts', 'src/**/*.test.tsx'],
    clearMocks: true,
    deps: {
      inline: ['@gravity-ui/uikit'],
    },
  },
});
