import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

for (const [month, kind, name] of [
  [1, 'eider', 'Common eider'],
  [4, 'right', 'North Atlantic right whale'],
  [7, 'humpback', 'Humpback whale'],
  [10, 'goose', 'Canada goose'],
] as const) {
  const touch = month === 10;
  test.describe(kind, () => {
    test.use({
      hasTouch: touch,
      viewport: touch ? { width: 390, height: 844 } : { width: 1120, height: 720 },
      reducedMotion: 'reduce',
    });
    test('seasonal miniature and inspection', async ({ page }, info) => {
      await page.goto('/?month=' + month + '&nature=' + kind);
      const canvas = page.locator('canvas[data-rendered]');
      await canvas.waitFor();
      const viewport = page.viewportSize()!;
      const x = viewport.width / 2,
        y = viewport.height / 2;
      await page.screenshot({ path: info.outputPath(kind + '-harbor.png') });
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      const card = page.getByLabel('Selected wildlife');
      await expect(card.getByRole('heading')).toHaveText(name);
      await expect(card).toContainText('Simulated encounter');
      if (kind === 'goose' || kind === 'eider') await expect(card).toContainText('Group of');
      await card.getByText('Follow', { exact: true }).click();
      await expect(card.getByText('Stop following')).toBeVisible();
      await page.screenshot({ path: info.outputPath(kind + '-card-harbor.png') });
      await card.getByText('Overview').click();
      await expect(card.getByText('Follow', { exact: true })).toBeVisible();
      await card.getByLabel('Close wildlife').click();
      await expect(card).toHaveCount(0);
      await page.screenshot({ path: info.outputPath(month + '-overview-harbor.png') });
    });
  });
}

test('120 aircraft budget with and without all harbor groups', async ({ page }, info) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1120, height: 720 });
  const rows = [];
  for (const nature of ['off', 'all']) {
    await page.goto('/?month=4&nature=' + nature);
    const canvas = page.locator('canvas[data-rendered]');
    await canvas.waitFor();
    await expect(page.getByRole('combobox', { name: 'Choose demo aircraft' }).locator('option')).toHaveCount(121);
    const stats = await canvas.evaluate(async (node) => {
      const tick = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
      for (let i = 0; i < 5; i++) await tick();
      const times = [];
      let last = await tick();
      for (let i = 0; i < 24; i++) {
        const now = await tick();
        times.push(now - last);
        last = now;
      }
      return {
        calls: Number(node.getAttribute('data-draw-calls')),
        triangles: Number(node.getAttribute('data-triangles')),
        medianMs: times.sort((a, b) => a - b)[12],
        p95Ms: times[22],
      };
    });
    rows.push({ nature, ...stats });
    expect(stats.calls).toBeLessThanOrEqual(120);
    expect(stats.triangles).toBeLessThanOrEqual(300000);
  }
  console.log(rows);
  await writeFile(info.outputPath('budget.json'), JSON.stringify(rows, null, 2));
  expect(rows[1].calls - rows[0].calls).toBeLessThanOrEqual(1);
});
