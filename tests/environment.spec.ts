import { devices, expect, test } from '@playwright/test';

test('manual lighting modes, weather fixtures and the public radio fallback render without a backend', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const api: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) api.push(request.url());
  });
  await page.goto('/?environment=night&radio=test');
  await expect(page.locator('canvas[data-rendered]')).toBeVisible();
  await expect(page.locator('summary')).toContainText('6:00 PM EST · Night');
  await expect(page.locator('summary')).toContainText('Demo environment');
  await page.getByRole('button', { name: 'Boston radio Unavailable' }).click();
  await expect(page.getByRole('link', { name: /LiveATC Boston directory/ })).toHaveAttribute('href', 'https://www.liveatc.net/search/?icao=KBOS');
  await expect(page.locator('audio')).not.toHaveAttribute('src');
  await page.getByRole('combobox', { name: 'Choose demo aircraft' }).selectOption('BOS 201');
  await expect(page.getByRole('complementary', { name: 'Selected aircraft' })).toBeVisible();
  await expect(page.getByRole('link', { name: /LiveATC Boston directory/ })).toBeHidden();
  for (const [mode, phase] of [['day','Day'], ['twilight','Twilight'], ['rain','Day'], ['snow','Day'], ['fog','Day']]) {
    await page.goto('/?quality=low&environment=' + mode);
    await expect(page.locator('summary')).toHaveAttribute('data-phase', phase);
    await expect(page.locator('canvas[data-rendered]')).toBeVisible();
    if (mode === 'rain' || mode === 'snow') {
      await expect(page.locator('.precipitation')).toHaveAttribute('data-kind', mode);
      expect(await page.locator('.precipitation').evaluate(node => getComputedStyle(node, '::before').animationName)).toBe('none');
    }
  }
  expect(api).toEqual([]);
});

test.describe('mobile night radio sheet', () => {
  test.use({ userAgent: devices['iPhone 13'].userAgent, isMobile: true, hasTouch: true,
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  test('radio and aircraft selection share the context area', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?environment=night');
    await expect(page.locator('canvas[data-rendered]')).toBeVisible();
    await page.getByRole('combobox', { name: 'Choose demo aircraft' }).selectOption('BOS 201');
    await page.getByRole('button', { name: 'Boston radio Unavailable' }).tap();
    await expect(page.getByRole('complementary', { name: 'Selected aircraft' })).toBeHidden();
    const box = await page.getByRole('link', { name: /LiveATC Boston directory/ }).boundingBox();
    expect(box?.y).toBeGreaterThan(422);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(844);
  });
});

test('ambient link respects reduced motion and returns to the same manual map', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?ambient=1&camera=drift&environment=twilight&quality=low');
  const map = page.getByRole('region', { name: 'Interactive airport map' });
  await expect(map.locator('canvas[data-rendered]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gentle camera movement' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Exit ambient view' })).toBeVisible();
  await expect(page.getByText('Demo traffic')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Reset view' })).toBeVisible();
  await expect(page).toHaveURL(/\?environment=twilight&quality=low$/);
  await expect(page.locator('.weather summary')).toHaveAttribute('data-phase', 'Twilight');
});
