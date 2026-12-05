import { devices, expect as playwrightExpect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce', viewport: { width: 960, height: 640 } });
const expect = playwrightExpect.configure({ timeout: 20_000 });
const url = '/?debug=1&quality=low&environment=day';
const meshPath = /\/assets\/logan-.*\.bmesh$/;

test('WebGL-disabled browser gets an intentional still without a mesh download', async ({ browser, baseURL }) => {
  const disabled = await browser.browserType().launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-webgl'],
  });
  try {
    const page = await disabled.newPage({ reducedMotion: 'reduce' });
    let meshes = 0;
    page.on('request', request => { if (meshPath.test(request.url())) meshes++; });
    await page.goto(new URL(url, baseURL).href);
    await expect(page.getByText('Static map · WebGL 2 could not start')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Static overview of Boston Logan and its runways' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zoom in' })).toBeDisabled();
    await page.getByRole('button', { name: 'Retry 3D' }).click();
    await expect(page.getByText('Static map · WebGL 2 could not start')).toBeVisible();
    await expect(page.getByText('Low · idle')).toBeVisible();
    expect(meshes).toBe(0);

    await page.getByRole('combobox', { name: 'Choose demo aircraft' }).selectOption('BOS 218');
    const aircraft = page.getByRole('complementary', { name: 'Selected aircraft' });
    await expect(aircraft.getByText('Synthetic flight information')).toBeVisible();
    await expect(aircraft.getByRole('button', { name: 'Follow', exact: true })).toBeDisabled();
    await expect(page.locator('canvas')).toHaveCount(0);
  } finally {
    await disabled.close();
  }
});

test('portrait 3D can start without native gzip support and shows local diagnostics', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ ...devices['iPhone 13'], reducedMotion: 'reduce' });
  try {
    await page.addInitScript(() => { Object.defineProperty(window, 'DecompressionStream', { value: undefined }); });
    await page.goto(new URL(url, baseURL).href);
    await expect(page.locator('.map canvas[data-rendered]')).toBeVisible();
    await expect(page.getByText('Unavailable (JavaScript decoder)', { exact: true })).toBeVisible();
    await expect(page.getByText('Low · ready')).toBeVisible();
    await expect(page.getByText(/^\d+ \/ [\d,.]+$/).first()).toBeVisible();
    await page.getByText('Diagnostics', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Zoom in' })).toBeInViewport();
    await page.getByRole('button', { name: 'Zoom in' }).tap();
    await page.getByRole('combobox', { name: 'Choose demo aircraft' }).selectOption('BOS 218');
    await expect(page.locator('.aircraft-preview canvas[data-preview-rendered]')).toBeVisible();
  } finally {
    await page.close();
  }
});

test('a failed context initialization can be retried in place', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    let unavailable = true;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
      if (kind === 'webgl2' && unavailable) {
        unavailable = false;
        return null;
      }
      return Reflect.apply(original, this, [kind, options]);
    } as typeof original;
  });
  await page.goto(url);
  await expect(page.getByText('Static map · WebGL 2 could not start')).toBeVisible();
  await page.getByRole('button', { name: 'Retry 3D' }).click();
  await expect(page.locator('.map canvas[data-rendered]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeEnabled();
});

test('a lost WebGL context recovers on the same canvas without loading the mesh again', async ({ page }) => {
  let meshes = 0;
  page.on('request', request => { if (meshPath.test(request.url())) meshes++; });
  await page.goto(url);
  const canvas = page.locator('.map canvas');
  await expect(canvas).toHaveAttribute('data-rendered', 'true');
  await canvas.evaluate((node: HTMLCanvasElement) => {
    const gl = node.getContext('webgl2')!;
    const extension = gl.getExtension('WEBGL_lose_context')!;
    node.dataset.recoveryTest = 'same-canvas';
    node.addEventListener('test-restore-webgl', () => extension.restoreContext(), { once: true });
    extension.loseContext();
  });
  await expect(page.getByText('Static map · The browser interrupted 3D rendering')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeDisabled();
  await canvas.dispatchEvent('test-restore-webgl');
  await expect(canvas).toHaveAttribute('data-rendered', 'true');
  await expect(canvas).toHaveAttribute('data-recovery-test', 'same-canvas');
  await expect(page.getByRole('button', { name: 'Retry 3D' })).toHaveCount(0);
  expect(meshes).toBe(1);

  await canvas.evaluate((node: HTMLCanvasElement) => node.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
  await expect(page.getByRole('button', { name: 'Retry 3D' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry 3D' }).click();
  await expect(canvas).toHaveAttribute('data-rendered', 'true');
  await expect(canvas).not.toHaveAttribute('data-recovery-test', 'same-canvas');
  expect(meshes).toBe(1);
});

test('mesh-download and decode errors show separate diagnostics and can recover', async ({ page }) => {
  let attempt = 0;
  await page.route(meshPath, route => {
    attempt++;
    if (attempt === 1) return route.fulfill({ status: 503 });
    if (attempt === 2) return route.fulfill({ contentType: 'application/octet-stream', body: 'broken' });
    return route.continue();
  });
  await page.goto(url);
  await expect(page.getByText('Static map · Mesh download failed (HTTP 503)')).toBeVisible();
  await expect(page.getByText('Demo traffic')).toBeVisible();
  await page.getByRole('button', { name: 'Retry 3D' }).click();
  await expect(page.getByText('Static map · Mesh decompression failed')).toBeVisible();
  await page.getByRole('button', { name: 'Retry 3D' }).click();
  await expect(page.locator('.map canvas[data-rendered]')).toBeVisible();
  await expect(page.getByText('Low · ready')).toBeVisible();
});

test('normal visits do not show diagnostics or poll disabled providers', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (/\/api\/v1\/(state|transit|radio)/.test(request.url())) requests.push(request.url()); });
  await page.goto('/?quality=low&environment=day');
  await expect(page.locator('.map canvas[data-rendered]')).toBeVisible();
  await expect(page.getByText('Diagnostics', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Demo traffic')).toBeVisible();
  expect(requests).toEqual([]);
});

test('short landscape keeps map and aircraft controls reachable', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto('/?quality=low&environment=day');
  const search = page.getByRole('button', { name: 'Search aircraft' });
  const north = page.getByRole('button', { name: 'North up' });
  await expect(north).toBeEnabled();
  const searchBox = (await search.boundingBox())!;
  const northBox = (await north.boundingBox())!;
  expect(northBox.y).toBeGreaterThan(searchBox.y + searchBox.height);
  await search.click();
  const input = page.getByRole('searchbox');
  await expect(input).toBeFocused();
  await input.press('Escape');
  await expect(search).toBeFocused();
  await north.click();
  await page.getByRole('combobox', { name: 'Choose demo aircraft' }).selectOption('BOS 218');
  const detail = page.getByRole('complementary', { name: 'Selected aircraft' });
  await expect(detail.getByRole('button', { name: 'Close aircraft' })).toBeInViewport();
  await detail.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(detail.getByRole('button', { name: 'Stop following' })).toBeInViewport();
});
