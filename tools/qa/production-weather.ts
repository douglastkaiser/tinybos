import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { noaaMetarTransport, normalizeMetar } from '../../apps/api/src/weather';
import { record } from '../../packages/contracts/aircraft';
import { isMetar, WEATHER_STALE_MS } from '../../packages/contracts/weather';

const origin = 'https://tinybos.com';
const weatherPath = '/api/v1/weather';

function request(path: string, method = 'GET') {
  return fetch(origin + path, { method, redirect: 'error', signal: AbortSignal.timeout(10_000) });
}

async function checkPages() {
  const [home, version] = await Promise.all([request('/'), request('/version.json')]);
  assert.ok(home.ok && home.headers.get('content-type')?.startsWith('text/html'), 'Pages home must serve HTML');
  await home.body?.cancel();
  assert.equal(version.status, 200);
  const build: unknown = await version.json();
  assert.ok(record(build) && typeof build.commit === 'string' && /^[a-f0-9]{64}$/.test(build.commit),
    'Pages must serve a SHA-256 build revision');
  console.log('Pages build', build.commit);

  await Promise.all([weatherPath + '?ci=route-scope', '/api/v1/state', '/api/v1/transit', '/api/v1/pilot/state'].map(async path => {
    const response = await request(path);
    assert.ok(response.status === 404 || (response.ok && response.headers.get('content-type')?.startsWith('text/html')),
      `${path} should stay on the Pages fallback`);
    await response.body?.cancel();
    console.log('Outside the weather route', path, response.status);
  }));
}

async function weather() {
  const response = await request(weatherPath);
  assert.equal(response.status, 200, 'The weather route must return 200');
  assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/, 'The weather route must serve JSON');
  const data: unknown = await response.json();
  assert.ok(record(data) && (data.observation === null || isMetar(data.observation)), 'Invalid weather contract');
  return { observation: data.observation, cache: response.headers.get('x-tinybos-weather-cache'),
    cacheControl: response.headers.get('cache-control') };
}

function isFresh(observedAtMs: number) {
  const age = Date.now() - observedAtMs;
  return age >= -120_000 && age < WEATHER_STALE_MS;
}

async function until<T>(seconds: number, probe: () => Promise<T | null>) {
  const deadline = Date.now() + seconds * 1000;
  let lastError: unknown;
  do {
    try {
      const result = await probe();
      if (result !== null) return result;
      lastError = undefined;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() < deadline) await sleep(Math.min(15_000, deadline - Date.now()));
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for production weather', { cause: lastError });
}

async function checkBackend(enabled: boolean, seconds: number) {
  if (enabled) {
    console.log('Waiting for a fresh KBOS observation. Initial Cloudflare Cron propagation can take up to 30 minutes including scheduling.');
    const ready = await until(seconds, async () => {
      const result = await weather();
      return result.observation && isFresh(result.observation.observedAtMs) ? result : null;
    });
    assert.ok(ready.observation);

    const signal = AbortSignal.timeout(10_000);
    const source = normalizeMetar(await noaaMetarTransport()(signal), Date.now());
    assert.ok(source && isFresh(source.observedAtMs), 'NOAA must have a current KBOS report');
    if (source.observedAtMs !== ready.observation.observedAtMs) {
      assert.ok(source.observedAtMs > ready.observation.observedAtMs, 'Worker timestamp is ahead of NOAA');
      console.log('NOAA published a newer report. Waiting for the next acquisition.');
    }

    const observation = await until(360, async () => {
      const result = await weather();
      if (!result.observation || result.observation.observedAtMs !== source.observedAtMs) return null;
      assert.deepEqual(result.observation, source, 'Worker report must match NOAA under the shared contract');
      assert.equal(result.cacheControl, 'no-cache', 'Browsers must revalidate valid reports');
      return result.cache === 'HIT' && isFresh(result.observation.observedAtMs) ? result.observation : null;
    });
    console.log('Fresh NOAA KBOS with regional cache HIT', new Date(observation.observedAtMs).toISOString(),
      'age minutes', Math.max(0, Math.floor((Date.now() - observation.observedAtMs) / 60_000)));
  } else {
    await until(seconds, async () => {
      const result = await weather();
      return result.observation === null && result.cacheControl === 'no-store' && !result.cache ? true : null;
    });
    console.log('Weather Worker returns an empty no-store response while disabled.');
  }

  const [head, write] = await Promise.all([request(weatherPath, 'HEAD'), request(weatherPath, 'POST')]);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(write.status, 405);
  assert.equal(write.headers.get('allow'), 'GET, HEAD');
  await write.body?.cancel();
  await checkPages();
}

async function checkSite() {
  await checkPages();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 720 }, reducedMotion: 'reduce' });
    const apiPaths = new Set<string>();
    page.on('request', event => {
      const path = new URL(event.url()).pathname;
      if (path.startsWith('/api/')) apiPaths.add(path);
    });
    const reading = page.waitForResponse(response => response.url() === origin + weatherPath && response.ok());
    await page.goto(origin + '/?quality=low', { waitUntil: 'domcontentloaded' });
    const data: unknown = await (await reading).json();
    assert.ok(record(data) && isMetar(data.observation) && isFresh(data.observation.observedAtMs));
    const summary = page.locator('.weather summary');
    await expect(summary).toContainText(/METAR · \d+ min old/);
    await expect(summary).not.toContainText('Stale');
    await expect(summary.locator('.weather-time')).toContainText(/\b(EST|EDT)\b/);
    await expect(summary).toHaveAttribute('data-phase', /^(Day|Twilight|Night)$/);
    await expect(page.locator('canvas[data-rendered]')).toBeVisible({ timeout: 30_000 });
    await summary.click();
    await expect(page.getByText('KBOS METAR', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'NOAA Aviation Weather Center' }))
      .toHaveAttribute('href', 'https://aviationweather.gov/data/api/');
    await expect(page.getByText('Demo traffic', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Boston radio Unavailable' }).click();
    await expect(page.getByRole('link', { name: /LiveATC Boston directory/ }))
      .toHaveAttribute('href', 'https://www.liveatc.net/search/?icao=KBOS');
    assert.equal(await page.locator('audio[src]').count(), 0);

    await page.goto(origin + '/?ambient=1&quality=low', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Exit ambient view' })).toBeVisible();
    await expect(page.locator('canvas[data-rendered]')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Demo traffic', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Reset view' })).toBeVisible();
    assert.deepEqual([...apiPaths], [weatherPath], 'Only weather may make a production API request');
    console.log('Published Chromium verified fresh KBOS, observation age, Boston lighting, ambient mode, Demo and LiveATC directory.');
  } finally {
    await browser.close();
  }
}

const [mode, wait] = process.argv.slice(2);
switch (mode) {
  case 'status': {
    await checkPages();
    const response = await request(weatherPath);
    assert.equal(response.status, 200);
    console.log('Public weather route', response.status, response.headers.get('content-type'));
    await response.body?.cancel();
    break;
  }
  case 'enabled':
  case 'disabled': {
    const seconds = Number(wait);
    assert.ok(Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 1920, 'Invalid verification deadline');
    await checkBackend(mode === 'enabled', seconds);
    break;
  }
  case 'site':
    await checkSite();
    break;
  default:
    throw new Error('Choose status, enabled, disabled or site.');
}
