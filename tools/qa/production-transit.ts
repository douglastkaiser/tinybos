import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { record } from '../../packages/contracts/aircraft';
import { inSl1TerminalArea, isTransitSnapshot, TRANSIT_EXPIRES_MS } from '../../packages/contracts/transit';

const origin = 'https://tinybos.com';
const path = '/api/v1/transit';

function request(target: string, method = 'GET') {
  return fetch(origin + target, { method, redirect: 'error', signal: AbortSignal.timeout(8000) });
}

function verifyResponse(data: unknown) {
  assert.ok(record(data));
  const snapshot = data.snapshot;
  if (snapshot === null) return null;
  const now = Date.now();
  assert.ok(isTransitSnapshot(snapshot) && snapshot.source === 'mbta');
  assert.ok(now - snapshot.receivedAtMs < TRANSIT_EXPIRES_MS);
  assert.ok(snapshot.vehicles.every(vehicle => vehicle.route === '741'
    && inSl1TerminalArea(vehicle.longitude, vehicle.latitude) && now - vehicle.observedAtMs < TRANSIT_EXPIRES_MS));
  return snapshot;
}

async function getTransit() {
  const response = await request(path);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return { snapshot: verifyResponse(await response.json()), cache: response.headers.get('x-tinybos-transit-cache') };
}

async function verifyMode(expected: 'enabled' | 'disabled') {
  const deadline = Date.now() + 90_000;
  do {
    const head = await request(path, 'HEAD');
    if (head.status === 200 && head.headers.get('x-tinybos-transit') === expected) {
      assert.equal(await head.text(), '');
      assert.equal(head.headers.get('cache-control'), 'no-store');
      return;
    }
    if (Date.now() < deadline) await sleep(3000);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for transit provider state ' + expected);
}

async function verifyBackend(enabled: boolean) {
  await verifyMode(enabled ? 'enabled' : 'disabled');
  const write = await request(path, 'POST');
  assert.equal(write.status, 405);
  assert.equal(write.headers.get('allow'), 'GET, HEAD');
  for (const outside of ['/operator/transit', path + '/', path + '?verification=route-scope']) {
    const response = await request(outside, 'HEAD');
    assert.ok(response.status === 404 || (response.ok && response.headers.get('content-type')?.startsWith('text/html')),
      outside + ' should remain outside the exact transit route');
  }

  if (!enabled) {
    assert.deepEqual(await getTransit(), { snapshot: null, cache: null });
    console.log('Transit is disabled and returns no snapshot.');
    return;
  }

  const deadline = Date.now() + 60_000;
  do {
    const first = await getTransit();
    if (first.snapshot) {
      const second = await getTransit();
      if (second.cache === 'HIT') {
        assert.deepEqual(second.snapshot, first.snapshot);
        console.log('Current route 741 snapshot and regional cache verified. Terminal-area fixes:', first.snapshot.vehicles.length);
        return;
      }
    }
    if (Date.now() < deadline) await sleep(3000);
  } while (Date.now() < deadline);
  throw new Error('No valid normalized transit snapshot and cache hit within 60 seconds.');
}

async function verifySite(enabled: boolean) {
  await verifyMode(enabled ? 'enabled' : 'disabled');
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 720 }, reducedMotion: 'reduce' });
    let transitRequests = 0;
    page.on('request', event => { if (event.url() === origin + path) transitRequests++; });
    await page.goto(origin + '/?quality=low&debug=1');
    await expect(page.locator('canvas[data-rendered]')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Low · ready', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'About this model' }).click();
    const toggle = page.getByRole('checkbox', { name: 'MBTA SL1 vehicles' });
    assert.equal(transitRequests, 0);
    if (!enabled) {
      await expect(toggle).toHaveCount(0);
      return;
    }

    await expect(toggle).not.toBeChecked();
    const reading = page.waitForResponse(response => response.url() === origin + path && response.ok());
    await toggle.check();
    verifyResponse(await (await reading).json());
    await expect(page.locator('footer').getByRole('link', { name: 'Transit data by MassDOT' })).toBeVisible();
    await expect(page.locator('.credits')).toContainText(/Reported positions|No recent fixes|Transportation unavailable/);
    await toggle.uncheck();
    await expect(page.locator('footer').getByRole('link', { name: 'Transit data by MassDOT' })).toHaveCount(0);
    console.log('Published site verified rendering diagnostics, opt-in SL1, and MassDOT credit.');
  } finally {
    await browser.close();
  }
}

switch (process.argv[2]) {
  case 'status': {
    const response = await request(path, 'HEAD');
    assert.ok(response.status === 404 || response.status === 200);
    console.log('Public transit HEAD', response.status, response.headers.get('x-tinybos-transit') ?? 'unrouted');
    break;
  }
  case 'enabled': await verifyBackend(true); break;
  case 'disabled': await verifyBackend(false); break;
  case 'verify-site': await verifySite(true); break;
  case 'verify-site-disabled': await verifySite(false); break;
  default: throw new Error('Choose status, enabled, disabled, verify-site or verify-site-disabled.');
}
