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
  await desktop.close();

  const portrait = await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:1,reducedMotion:'reduce'});
  await frame(portrait, '?environment=day');
  await capture(portrait,'portrait');
  await frame(portrait, '?environment=night');
  await portrait.getByRole('button', { name: 'Boston radio Unavailable' }).tap();
  await capture(portrait, 'portrait-night');
} finally {
  await browser.close();
}
