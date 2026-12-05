import { defineConfig } from '@playwright/test';

const external = process.env.TINYBOS_URL;
const replay = process.env.TINYBOS_REPLAY === '1';
const local = replay ? 'http://localhost:4174' : 'http://localhost:4173';
export default defineConfig({
  testDir: './tests',
  testMatch: replay ? '**/*replay.spec.ts' : '**/*.spec.ts',
  testIgnore: replay ? [] : '**/*replay.spec.ts',
  workers: 1,
  timeout: 120_000,
  use: {
    baseURL: external ?? local,
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
    },
  },
  webServer: external ? undefined : replay ? [
    { command: 'AIRCRAFT_PROVIDER=fixture TRANSIT_PROVIDER=fixture pnpm api', url: 'http://127.0.0.1:8787/api/v1/health' },
    { command: 'TINYBOS_API_PROXY=http://127.0.0.1:8787 pnpm preview --outDir dist-replay --port 4174 --strictPort', url: local },
  ] : {
    command: 'pnpm preview --port 4173 --strictPort', url: local, reuseExistingServer: !process.env.CI,
  },
});
