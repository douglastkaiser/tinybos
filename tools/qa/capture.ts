import { chromium, devices, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const output = process.env.TINYBOS_SCREENSHOTS ?? 'screenshots/m15';
const url = process.env.TINYBOS_URL ?? 'http://localhost:4173/';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function frame(page: Page, route = '') {
  await page.goto(new URL(route, url).href);
  await page.locator('canvas[data-rendered="true"]').waitFor({timeout:90_000});
}

async function capture(page: Page, name: string) {
  await page.screenshot({path:path.join(output, name + '.png'),scale:'css'});
}

async function drag(page: Page, x: number, y: number, toX: number, toY: number) {
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(toX,toY,{steps:5});
  await page.mouse.up();
}

async function terminalClose(page: Page, mode: string, name: string) {
  await frame(page, '?environment=' + mode);
  const viewport = page.viewportSize()!;
  const zoom = page.getByRole('button', {name:'Zoom in'});
  if (viewport.width < 601) {
    // The portrait home frame puts Terminal E near the left edge. Pan before
    // zooming so the terminal stays in view as its label clears nearby labels.
    await drag(page, viewport.width * .31, viewport.height * .45,
      viewport.width * .65, viewport.height * .45);
    for (let step = 0; step < 3; step++) await zoom.click();
    await capture(page, name);
    return;
  }
  await zoom.click();
  const terminal = page.getByText('Terminal E', {exact:true});
  await terminal.waitFor();
  const label = (await terminal.boundingBox())!;
  await drag(page, label.x + label.width / 2, label.y + label.height / 2,
    viewport.width * .49, viewport.height * .47);
  await zoom.click();
  await zoom.click();
  await capture(page, name);
}

try {
  await mkdir(output,{recursive:true});
  const desktop = await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
  await frame(desktop, '?environment=day');
  await capture(desktop, 'desktop');
  if (process.env.TINYBOS_CAPTURE_STILL) {
    const overlays = await desktop.addStyleTag({
      content:'.identity,.toolbar,.controls,footer,.shade,.place-labels,.weather,.radio{visibility:hidden}',
    });
    const canvas = desktop.locator('canvas');
    await canvas.screenshot({path: process.env.TINYBOS_CAPTURE_STILL,scale:'css'});
    await overlays.evaluate(node => node.parentNode?.removeChild(node));
  }
  await desktop.getByRole('button',{name:'North up'}).click();
  await desktop.waitForFunction(() => {
    const rotation = document.querySelector<HTMLSpanElement>('.compass span')?.style.transform;
    return rotation && Math.abs(Number(rotation.slice(7, -4))) < 1e-6;
  });
  await capture(desktop,'north-up');

  await desktop.getByRole('button',{name:'Reset view'}).click();
  const zoom = desktop.getByRole('button',{name:'Zoom in'});
  await zoom.click();
  const terminal = desktop.getByText('Terminal E',{exact:true});
  await terminal.waitFor();
  const label = (await terminal.boundingBox())!;
  const x = label.x + label.width / 2;
  const y = label.y + label.height / 2;
  await drag(desktop,x,y,685,464);
  await zoom.click();
  await terminal.waitFor();
  await capture(desktop,'terminals');

  await desktop.getByRole('button',{name:'Reset view'}).click();
  await desktop.getByRole('button',{name:'Orbit mode'}).click();
  await drag(desktop,720,460,810,477);
  await capture(desktop,'harbor-oblique');

  await frame(desktop,'?quality=low&environment=day');
  await capture(desktop,'low-quality');
  for (const mode of ['twilight', 'night', 'rain']) {
    await frame(desktop, '?environment=' + mode);
    await capture(desktop, 'desktop-' + mode);
  }
  await terminalClose(desktop, 'day', 'desktop-terminal-day');
  await terminalClose(desktop, 'night', 'desktop-terminal-night');
  await frame(desktop, '?environment=night');
  for (let step = 0; step < 5; step++) await desktop.getByRole('button', {name:'Zoom in'}).click();
  await desktop.getByRole('combobox', {name:'Choose demo aircraft'}).selectOption('BOS 218');
  await desktop.getByRole('button', {name:'Follow', exact:true}).click();
  await capture(desktop, 'aircraft-night');
  await desktop.close();

  const portrait = await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:1,reducedMotion:'reduce'});
  await frame(portrait, '?environment=day');
  await capture(portrait,'portrait');
  await frame(portrait, '?environment=night');
  await capture(portrait, 'portrait-overview-night');
  await portrait.getByRole('button', { name: 'Boston radio Unavailable' }).tap();
  await capture(portrait, 'portrait-night');
  await terminalClose(portrait, 'day', 'portrait-terminal-day');
  await terminalClose(portrait, 'night', 'portrait-terminal-night');
} finally {
  await browser.close();
}
