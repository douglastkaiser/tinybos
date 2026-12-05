import { devices, expect, test } from '@playwright/test';

test('SL1 shows measured age and stops requests while hidden or off', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  let requests = 0;
  let unavailable = false;
  await page.route('**/api/v1/transit', route => {
    requests++;
    const now = Date.now();
    return route.fulfill({ json: { snapshot: unavailable ? null : {
      source: 'fixture', receivedAtMs: now, vehicles: [{
        id: 'fixture-sl1', route: '741', longitude: -71.01874, latitude: 42.36694, bearing: 76, observedAtMs: now - 100_000,
      }],
    } } });
  });
  const setHidden = (value: boolean) => page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);

  await page.goto('/?quality=low&environment=day');
  await page.getByRole('button', { name: 'About this model' }).click();
  expect(requests).toBe(0);
  const overlay = page.getByRole('checkbox', { name: 'Demo transportation' });
  await overlay.check();
  const credits = page.locator('.credits');
  await expect(credits).toContainText('Includes stale fixes');
  await expect(credits.locator('time')).toHaveAttribute('datetime', /Z$/);
  expect(requests).toBe(1);

  await setHidden(true);
  await page.clock.fastForward(31_000);
  expect(requests).toBe(1);
  unavailable = true;
  await setHidden(false);
  await expect(credits).toContainText('Transportation unavailable');
  expect(requests).toBe(2);
  await overlay.uncheck();
  await page.clock.fastForward(31_000);
  expect(requests).toBe(2);
});

for (const form of [
  { name: 'desktop', options: { viewport: { width: 1440, height: 900 } } },
  { name: 'mobile', options: { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } } },
]) {
  test('capture fixture SL1 on ' + form.name, async ({ browser, baseURL }, info) => {
    const page = await browser.newPage({ ...form.options, reducedMotion: 'reduce', deviceScaleFactor: 1 });
    try {
      await page.route('**/api/v1/transit', async route => {
        const reply = await route.fetch();
        const body = await reply.json();
        body.snapshot.vehicles = body.snapshot.vehicles.filter((vehicle: { route: string }) => vehicle.route === '741');
        await route.fulfill({ response: reply, json: body });
      });
      await page.goto(new URL('/?transit=1&environment=day&quality=low', baseURL).href);
      await expect(page.locator('canvas[data-rendered="true"]')).toBeVisible();
      const about = page.getByRole('button', { name: 'About this model' });
      await about.click();
      await expect(page.getByText('Synthetic transportation', { exact: false })).toBeVisible();
      await about.click();
      const viewport = page.viewportSize()!;
      if (form.name === 'mobile') {
        await page.mouse.move(viewport.width * .31, viewport.height * .45);
        await page.mouse.down();
        await page.mouse.move(viewport.width * .65, viewport.height * .45, { steps: 5 });
        await page.mouse.up();
      }
      const zoom = page.getByRole('button', { name: 'Zoom in' });
      await zoom.click();
      if (form.name === 'desktop') {
        const terminal = (await page.getByText('Terminal E', { exact: true }).boundingBox())!;
        await page.mouse.move(terminal.x + terminal.width / 2, terminal.y + terminal.height / 2);
        await page.mouse.down();
        await page.mouse.move(viewport.width * .49, viewport.height * .47, { steps: 5 });
        await page.mouse.up();
      }
      await zoom.click();
      await zoom.click();
      if (form.name === 'mobile') {
        // Bring the terminal roads east of Terminal E clear of the control rail.
        await page.mouse.move(viewport.width * .68, viewport.height * .47);
        await page.mouse.down();
        await page.mouse.move(viewport.width * .34, viewport.height * .40, { steps: 5 });
        await page.mouse.up();
      }
      await page.screenshot({ path: info.outputPath(form.name + '-sl1.png'), scale: 'css' });
    } finally {
      await page.close();
    }
  });
}
