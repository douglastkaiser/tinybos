import { expect, test, devices, type Page } from '@playwright/test';

async function load(page: Page, path = '/') {
  await page.goto(path);
  await expect(page.getByRole('heading', {name: /Boston Logan\s*KBOS/i})).toBeVisible();
  await expect(page.locator('canvas[data-rendered]')).toBeVisible();
  await expect(page.getByText('3D view unavailable.', {exact:false})).toBeHidden();
}

test('desktop paints the model, handles pan, zoom, orbit, selection, follow and reset', async ({ page }) => {
  await page.setViewportSize({width:1120,height:720});
  await page.emulateMedia({reducedMotion:'reduce'});
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await load(page, '/?quality=low');
  const canvas = page.locator('canvas[data-rendered]');
  const before = await canvas.screenshot();
  await page.mouse.move(720,470);
  await page.mouse.down();
  await page.mouse.move(790,530,{steps:6});
  await page.mouse.up();
  expect((await canvas.screenshot()).equals(before)).toBe(false);
  await page.getByRole('button',{name:'Reset view'}).click();
  await page.getByRole('button',{name:'Zoom in'}).click();
  await expect(page.getByText('Terminal E',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Orbit mode'}).click();
  await expect(page.getByRole('button',{name:'Orbit mode'})).toHaveAttribute('aria-pressed','true');
  await page.mouse.move(720,460);
  await page.mouse.down();
  await page.mouse.move(825,465,{steps:6});
  await page.mouse.up();
  await page.getByRole('button',{name:'North up'}).click();
  await page.getByRole('combobox',{name:'Choose demo aircraft'}).selectOption('BOS 201');
  await page.getByRole('button',{name:'Follow',exact:true}).click();
  await expect(page.getByRole('button',{name:'Stop following'})).toBeVisible();
  await page.getByRole('button',{name:'Reset view'}).click();
  await expect(page.getByRole('button',{name:'Follow',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Close aircraft'}).click();
  await expect(page.getByRole('complementary',{name:'Selected aircraft'})).toBeHidden();
  expect(errors).toEqual([]);
});

test('ambient view keeps the scene and traffic provenance visible and can be dismissed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await load(page, '/?environment=night');
  await page.getByRole('button', { name: 'Ambient view' }).click();
  await expect(page.getByRole('heading', { name: /Boston Logan/ })).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Demo traffic' })).toBeVisible();
  await expect(page.getByRole('link', { name: /OpenStreetMap contributors/ })).toBeVisible();
  await expect(page.locator('canvas[data-rendered]')).toBeVisible();
  await page.getByRole('button', { name: 'Exit ambient view' }).click();
  await expect(page.getByRole('heading', { name: /Boston Logan/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ambient view' })).toBeFocused();
});

test('production prototype renders using only same-origin assets', async ({page, request, baseURL}) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin !== origin) {
      external.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  await load(page);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content','https://tinybos.com/social.jpg');
  expect((await request.get('/favicon.svg')).ok()).toBe(true);
  expect((await request.get('/social.jpg')).headers()['content-type']).toContain('image/jpeg');
  expect(external).toEqual([]);
});

test.describe('emulated touch viewport', () => {
  test.use({ userAgent:devices['iPhone 13'].userAgent, isMobile:true, hasTouch:true, viewport:{width:390,height:844}, deviceScaleFactor:1 });
  test('portrait fits the screen and touch pinch changes the map', async ({page, context}) => {
    await page.emulateMedia({reducedMotion:'reduce'});
    await load(page);
    const canvas = page.locator('canvas[data-rendered]');
    const before = await canvas.screenshot();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:150,y:410,id:0},{x:240,y:410,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:85,y:410,id:0},{x:305,y:410,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    expect((await canvas.screenshot()).equals(before)).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
    await page.getByRole('button', { name: 'Search aircraft' }).tap();
    await page.getByRole('searchbox').fill('demo-201');
    await page.getByRole('button', { name: /BOS 201.*Airbus A321neo/ }).tap();
    const panel = page.getByRole('complementary', { name: 'Selected aircraft' });
    await expect(panel.getByText('Synthetic flight information')).toBeVisible();
    await expect(panel.getByText('Saltmarsh Airways · DEMO-201')).toBeVisible();
    await expect(panel.getByLabel('Origin and destination')).toContainText('ORD');
    const bounds = await panel.boundingBox();
    expect(bounds?.y).toBeGreaterThan(422);
    const thumbnail = panel.locator('canvas[data-preview-rendered]');
    const silhouette = await thumbnail.screenshot();
    await panel.getByRole('slider', { name: 'Rotate aircraft preview' }).fill('-45');
    expect((await thumbnail.screenshot()).equals(silhouette)).toBe(false);
    await panel.getByRole('button', { name: 'Follow', exact: true }).tap();
    await panel.getByRole('button', { name: 'Overview' }).tap();
    await expect(panel.getByRole('button', { name: 'Follow', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Close aircraft' }).tap();
    await page.getByRole('button',{name:'About this model'}).tap();
    await expect(page.getByText('About this model',{exact:true})).toBeVisible();
  });
});
