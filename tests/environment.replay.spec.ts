import { expect, test } from '@playwright/test';

test('synthetic radio waits for play, switches one player, supports volume/mute, reconnects and stops', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?radio=test&environment=night&quality=low');
  const audio = page.locator('audio');
  await expect(audio).not.toHaveAttribute('src');
  const radio = page.getByRole('complementary', { name: 'Boston radio' });
  await radio.getByRole('button', { name: 'Boston radio Ready' }).click();
  await expect(radio.getByText('Synthetic test audio')).toBeVisible();
  await radio.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(radio.getByRole('button', { name: 'Boston radio Playing' })).toBeVisible();
  const firstUrl = await audio.getAttribute('src');
  expect(firstUrl).toMatch(/^blob:/);
  await radio.getByRole('combobox', { name: 'Radio channel' }).selectOption('tone-b');
  await expect(radio.getByRole('button', { name: 'Boston radio Playing' })).toBeVisible();
  expect(await audio.getAttribute('src')).not.toBe(firstUrl);
  await radio.getByRole('slider', { name: 'Volume' }).fill('0.25');
  expect(await audio.evaluate((node: HTMLAudioElement) => node.volume)).toBe(.25);
  await radio.getByRole('button', { name: 'Mute' }).click();
  expect(await audio.evaluate((node: HTMLAudioElement) => node.muted)).toBe(true);
  await audio.dispatchEvent('error');
  await expect(radio.getByRole('button', { name: 'Boston radio Reconnecting' })).toBeVisible();
  await expect(radio.getByRole('button', { name: 'Boston radio Playing' })).toBeVisible({ timeout: 15_000 });
  await radio.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(radio.getByRole('button', { name: 'Boston radio Stopped' })).toBeVisible();
  await expect(audio).not.toHaveAttribute('src');
});

test('browser shows age and only uses a current or explicitly stale KBOS METAR', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let ageMinutes = 94;
  await page.route('**/api/v1/weather', route => route.fulfill({ json: { observation: {
    station: 'KBOS', observedAtMs: Date.now() - ageMinutes * 60_000,
    cloud: 'BKN', visibilitySm: 2, visibilityAtLeast: false,
    windFromDeg: 90, windKt: 15, gustKt: 20, precipitation: 'rain',
  } } }));
  await page.goto('/?quality=low&debug=1');
  await expect(page.locator('.weather summary')).toContainText(/Stale METAR · 9[34] min old/);
  await page.locator('.weather summary').click();
  await expect(page.getByText(/Broken clouds.*2 mi visibility.*90° 15 kt gusting 20.*Rain/)).toBeVisible();
  ageMinutes = 181;
  await page.reload();
  await expect(page.locator('.weather summary')).toContainText('Weather unavailable');
  await expect(page.locator('.precipitation')).toHaveCount(0);
  await expect(page.getByText(/Expired · 18[01] min old/)).toBeVisible();
  await expect(page.locator('.map canvas[data-rendered]')).toBeVisible();
  ageMinutes = 10;
  await page.reload();
  await expect(page.locator('.weather summary')).toContainText(/METAR · (9|10) min old/);
});

test('weather keeps Boston lighting through a backend failure and refreshes when the tab returns', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let failed = false;
  await page.route('**/api/v1/weather', route => failed
    ? route.fulfill({ status: 502 })
    : route.fulfill({ json: { observation: {
      station: 'KBOS', observedAtMs: Date.now() - 2 * 60_000, cloud: 'OVC',
      visibilitySm: 3, visibilityAtLeast: false, windFromDeg: 160, windKt: 9, gustKt: null, precipitation: 'rain',
    } } }));
  const setHidden = (value: boolean) => page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  await page.goto('/?quality=low&debug=1');
  await expect(page.locator('.precipitation')).toHaveAttribute('data-kind', 'rain');
  await setHidden(true);
  failed = true;
  const outage = page.waitForResponse(response => response.url().endsWith('/api/v1/weather') && response.status() === 502);
  await setHidden(false);
  await outage;
  await expect(page.getByText('HTTP 502', { exact: true })).toBeVisible();
  await expect(page.locator('.weather summary')).toContainText('Last METAR');
  await expect(page.locator('.map canvas[data-rendered]')).toBeVisible();
  await expect(page.getByText('Demo traffic', { exact: true })).toBeVisible();
  await expect(page.locator('.precipitation')).toHaveAttribute('data-kind', 'rain');
  await expect(page.locator('.weather-time')).toContainText(/\b(EST|EDT)\b/);
  await setHidden(true);
  failed = false;
  const recovery = page.waitForResponse(response => response.url().endsWith('/api/v1/weather') && response.ok());
  await setHidden(false);
  await recovery;
  await expect(page.locator('.weather summary')).toContainText(/METAR · [12] min old/);
});

test('transportation is optional and fixture vehicles are labeled on the map', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const requests: string[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/api/v1/transit')) requests.push(request.url());
  });
  await page.goto('/?quality=low&environment=day');
  await expect(page.locator('canvas[data-rendered]')).toBeVisible();
  const about = page.getByRole('button', { name: 'About this model' });
  await about.click();
  expect(requests).toEqual([]);
  const ready = page.waitForResponse(response => response.url().endsWith('/api/v1/transit'));
  await page.getByLabel('Demo transportation').check();
  const payload = await (await ready).json();
  expect(payload.snapshot.source).toBe('fixture');
  expect(payload.snapshot.vehicles.map((vehicle: { route: string }) => vehicle.route)).toEqual(['741', 'Blue']);
  await expect(page.getByText('Synthetic transportation', { exact: false })).toBeVisible();
  await expect(page.getByText('Demo transit', { exact: true })).toBeVisible();
  await page.getByLabel('Demo transportation').uncheck();
  await expect(page.getByText('Demo transit', { exact: true })).toBeHidden();
});

test('live weather survives a disabled renderer and identifies a missing upstream observation', async ({ browser, baseURL }) => {
  const disabled = await browser.browserType().launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-webgl'],
  });
  try {
    const page = await disabled.newPage();
    let observation: unknown = null;
    await page.route('**/api/v1/weather', route => route.fulfill({ json: { observation } }));
    const url = new URL('/?debug=1&quality=low', baseURL).href;
    await page.goto(url);
    await expect(page.getByText('Static map · WebGL 2 could not start')).toBeVisible();
    await expect(page.locator('.weather summary')).toContainText('Weather unavailable');
    await expect(page.getByText('No observation', { exact: true })).toHaveCount(2);
    observation = {
      station: 'KBOS', observedAtMs: Date.now() - 12 * 60_000, cloud: 'SCT', visibilitySm: 10,
      visibilityAtLeast: true, windFromDeg: 300, windKt: 10, gustKt: null, precipitation: null,
    };
    await page.reload();
    await expect(page.locator('.weather summary')).toContainText(/METAR · (11|12) min old/);
    await expect(page.getByText('Static map · WebGL 2 could not start')).toBeVisible();
    await expect(page.getByText('Observation received', { exact: true })).toBeVisible();
  } finally {
    await disabled.close();
  }
});
