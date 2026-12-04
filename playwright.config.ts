import { defineConfig } from '@playwright/test';

const external = process.env.TINYBOS_URL;
const local = 'http://localhost:4173';
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 120_000,
  use: {
    baseURL: external ?? local,
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
    },
  },
  webServer: external ? undefined : {
    command: 'pnpm preview --port 4173 --strictPort', url: local, reuseExistingServer: !process.env.CI,
  },
});
