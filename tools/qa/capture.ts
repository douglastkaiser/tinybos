import { chromium, devices, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const output = 'screenshots';
const url = process.env.TINYBOS_URL ?? 'http://localhost:3000/';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function frame(page: Page, route = '') {
  await page.goto(new URL(route, url).href);
  await page.locator('canvas[data-rendered="true"]').waitFor();
}

async function capture(page: Page, name: string) {
  await page.screenshot({ path: path.join(output, name + '.png'), scale: 'css' });
}

try {
  await mkdir(output, { recursive:true });
  const desktop = await browser.newPage({ viewport: { width:1440, height:900 }, reducedMotion:'reduce' });
  await frame(desktop);
  console.log('Desktop render', await desktop.locator('canvas').evaluate(node => ({...node.dataset})));
  await capture(desktop, 'desktop');
  await desktop.getByRole('button',{name:'North up'}).click();
  await desktop.waitForFunction(() => document.querySelector<HTMLSpanElement>('.compass span')?.style.transform === 'rotate(0rad)');
  await capture(desktop,'north-up');
  await desktop.getByRole('button',{name:'Reset view'}).click();
  await desktop.getByRole('button',{name:'Zoom in'}).click();
  await desktop.getByRole('button',{name:'Zoom in'}).click();
  await desktop.getByText('Terminal E',{exact:true}).waitFor();
  await capture(desktop,'terminals');
  await desktop.getByRole('button',{name:'Reset view'}).click();
  await desktop.getByRole('button',{name:'Orbit mode'}).click();
  await desktop.mouse.move(720,460);
  await desktop.mouse.down();
  await desktop.mouse.move(800,415,{steps:6});
  await desktop.mouse.up();
  await capture(desktop,'harbor-oblique');
  await frame(desktop,'?quality=low');
  await capture(desktop,'low-quality');

  const portrait = await browser.newPage({ ...devices['iPhone 13'], viewport:{width:390,height:844}, deviceScaleFactor:1, reducedMotion:'reduce' });
  await frame(portrait);
  await capture(portrait,'portrait');
  await portrait.close();
  await desktop.bringToFront();

  await desktop.emulateMedia({ reducedMotion:'no-preference' });
  await frame(desktop,'?quality=low');
  const timing = await desktop.evaluate(async () => {
    const intervals: number[] = [];
    let previous = performance.now();
    while (intervals.length < 30) {
      const time = await new Promise<number>(requestAnimationFrame);
      if (time > previous) intervals.push(time - previous);
      previous = time;
    }
    intervals.sort((a,b) => a-b);
    return { p50Ms: intervals[14], p95Ms: intervals[28], frames: intervals.length };
  });
  console.log('Chromium software renderer, low quality', timing);
  await writeFile(path.join(output,'timings.json'), JSON.stringify(timing,null,2) + '\n');
} finally {
  await browser.close();
}
