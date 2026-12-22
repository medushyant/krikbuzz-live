import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 30000,
  use: { baseURL: 'http://127.0.0.1:3258' },
  webServer: {
    command: 'node src/server.js',
    env: { PORT: '3258', DB_FILE: ':memory:', HOST: '127.0.0.1', LLM_URL: '', ADMIN_PASSWORD: '' },
    url: 'http://127.0.0.1:3258/api/health',
  },
})
