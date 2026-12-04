import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 120_000,
  use: {
    baseURL: 'http://localhost:3000',
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
    },
  },
  webServer: { command: 'pnpm dev --port 3000 --strictPort', url: 'http://localhost:3000', reuseExistingServer: true },
});
