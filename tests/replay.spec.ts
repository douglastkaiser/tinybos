import { devices, expect, test } from '@playwright/test';
import { normalizeAdsbLol } from '../apps/api/src/provider';
import { replayFrame } from '../apps/api/src/replay';
import type { AircraftSnapshot } from '../packages/contracts/aircraft';
import { planeModel } from '../apps/web/src/render/planeModel';

test('120-track scene follows a stable ID through interruption, recovery, and removal', async ({ page, request }) => {
  await page.setViewportSize({ width: 1120, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));

  const liveServer = await request.get('/api/v1/state');
  expect(liveServer.ok()).toBe(true);
  const fromServer = await liveServer.json() as AircraftSnapshot;
  expect(fromServer.mode).toBe('fixture');
  expect(fromServer.tracks.length).toBeGreaterThanOrEqual(100);

  let phase: 'fresh' | 'offline' | 'recover' | 'remove' | 'disabled' = 'fresh';
  let sequence = 0;
  await page.route('**/api/v1/state', async route => {
    if (phase === 'offline') return route.abort('internetdisconnected');
    const now = Date.now();
    const { tracks } = normalizeAdsbLol(replayFrame(phase === 'recover' ? 2 : 1, now), now, true);
    const state: AircraftSnapshot = {
      v: 1, epoch: 'browser-replay', sequence: sequence++, mode: phase === 'disabled' ? 'off' : 'fixture',
      health: phase === 'disabled' ? 'unavailable' : 'ready',
      lastSuccessAtMs: phase === 'disabled' ? null : now,
      lastValidPositionAtMs: phase === 'disabled' ? null : now - 400,
      tracks: phase === 'disabled' ? [] : phase === 'remove' ? tracks.slice(1) : tracks,
    };
    await route.fulfill({ json: state });
  });

  await page.goto('/');
  const canvas = page.locator('canvas[data-rendered]');
  await expect(canvas).toBeVisible();
  const chooser = page.getByRole('combobox', { name: 'Choose demo aircraft' });
  await expect(chooser.locator('option')).toHaveCount(121);
  await expect(page.getByRole('status')).toHaveText('Demo traffic');
  await page.getByRole('button', { name: 'Search aircraft' }).click();
  await page.getByRole('searchbox').fill('sim 1 replay001');
  await page.getByRole('searchbox').press('Enter');
  await expect(chooser).toHaveValue('fixture:f00000');
  await expect(page.getByText('Airbus A321neo · A21N')).toBeVisible();
  const thumbnail = page.locator('canvas[data-preview-rendered]');
  await expect(thumbnail).toBeVisible();
  const previewCanvas = await thumbnail.elementHandle();
  await chooser.selectOption({ label: 'REPLAY019' });
  await expect(page.getByText('Aircraft type unknown')).toBeVisible();
  expect(await previewCanvas?.evaluate(node => node.isConnected)).toBe(true);
  await chooser.selectOption({ label: 'REPLAY001' });
  await expect(page.locator('aside time')).toContainText('UTC');
  await page.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop following' })).toBeVisible();
  const statistics = await canvas.evaluate(node => ({
    calls: Number(node.getAttribute('data-draw-calls')),
    triangles: Number(node.getAttribute('data-triangles')),
  }));
  expect(statistics.calls).toBeLessThanOrEqual(120);
  expect(statistics.triangles).toBeLessThanOrEqual(300_000);
  console.log('120-track fixture scene', statistics);
  const version = await (await request.get('/version.json')).json() as { commit: string };
  expect(version.commit).toMatch(/^[0-9a-f]{40,64}$/);

  phase = 'offline';
  await expect(page.getByRole('status')).toHaveText('Demo delayed', { timeout: 12_000 });
  await expect(chooser).toHaveValue('fixture:f00000');
  await expect(page.getByRole('button', { name: 'Stop following' })).toBeVisible();

  phase = 'recover';
  await expect(page.getByRole('status')).toHaveText('Demo traffic', { timeout: 12_000 });
  await expect(chooser).toHaveValue('fixture:f00000');
  await expect(page.getByRole('button', { name: 'Stop following' })).toBeVisible();

  phase = 'remove';
  await expect(page.getByRole('complementary', { name: 'Selected aircraft' })).toBeHidden({ timeout: 12_000 });
  await expect(chooser).toHaveValue('');
  phase = 'disabled';
  await expect(page.getByRole('status')).toHaveText('Demo unavailable', { timeout: 12_000 });
  await expect(chooser.locator('option')).toHaveCount(1);
  await page.getByRole('button', { name: 'Reset view' }).click();
  await expect(canvas).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('emulated touch fixture preview', () => {
  test.use({ userAgent: devices['iPhone 13'].userAgent, isMobile: true, hasTouch: true,
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  test('portrait frame displays the crowded fixture within the low-quality rendering budget', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const now = Date.now();
    const { tracks } = normalizeAdsbLol(replayFrame(1, now), now, true);
    const state: AircraftSnapshot = {
      v: 1, epoch: 'browser-portrait', sequence: 0, mode: 'fixture', health: 'ready',
      lastSuccessAtMs: now, lastValidPositionAtMs: now - 400, tracks,
    };
    let populated = false;
    await page.route('**/api/v1/state', route =>
      route.fulfill({ json: populated ? { ...state, sequence: 1 } : { ...state, tracks: [] } }));
    await page.goto('/?environment=day');
    const canvas = page.locator('canvas[data-rendered]');
    await expect(canvas).toBeVisible();
    const initialTriangles = Number(await canvas.getAttribute('data-triangles'));
    populated = true;
    await expect(page.getByRole('combobox').locator('option')).toHaveCount(121);
    const fleetTriangles = tracks.reduce((total, track) => total + planeModel(track.identity?.typeCode).geometry.attributes.position.count / 3, 0);
    await expect(canvas).toHaveAttribute('data-triangles', String(initialTriangles + fleetTriangles));
    const statistics = await canvas.evaluate(node => ({
      calls: Number(node.getAttribute('data-draw-calls')),
      triangles: Number(node.getAttribute('data-triangles')),
    }));
    expect(statistics.triangles).toBeLessThanOrEqual(150_000);
    expect(statistics.calls).toBeLessThanOrEqual(120);
    console.log('120-track portrait fixture scene', statistics);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(844);
    await page.getByRole('combobox').selectOption({ label: 'REPLAY019' });
    const panel = page.getByRole('complementary', { name: 'Selected aircraft' });
    await expect(panel.getByText('Aircraft type unknown')).toBeVisible();
    await expect(panel.getByText('Synthetic flight information')).toBeVisible();
    await expect(panel.getByLabel('Origin and destination')).toHaveCount(0);
  });
});
