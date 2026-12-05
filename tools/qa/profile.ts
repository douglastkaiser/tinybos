import { chromium, devices } from '@playwright/test';

const url = process.env.TINYBOS_URL ?? 'http://localhost:4173/';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-precise-memory-info'],
});

try {
  for (const mode of ['desktop', 'portrait-low']) {
    const portrait = mode === 'portrait-low';
    const page = await browser.newPage({
      ...(portrait ? devices['iPhone 13'] : {}),
      viewport: portrait ? {width:390,height:844} : {width:1120,height:720},
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('canvas[data-rendered]')) return;
        performance.mark('model-painted');
        observer.disconnect();
      });
      observer.observe(document,{subtree:true,attributes:true,attributeFilter:['data-rendered']});
    });
    await page.goto(new URL(portrait ? '?quality=low&environment=day' : '?environment=day', url).href);
    await page.locator('canvas[data-rendered]').waitFor({timeout:90_000});
    const startup = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas')!;
      const memory = (performance as Performance & {memory?: {usedJSHeapSize: number}}).memory;
      const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      return {
        startupMs: Math.round(performance.getEntriesByName('model-painted')[0].startTime),
        heapMiB: memory ? Math.round(memory.usedJSHeapSize / 104857.6) / 10 : null,
        meshMs: performance.getEntriesByName('airport-model')[0]?.duration,
        triangles: Number(canvas.dataset.triangles),
        calls: Number(canvas.dataset.drawCalls),
        transferBytes: resources.filter(resource => resource.name.includes('/assets/'))
          .reduce((sum, resource) => sum + resource.encodedBodySize, 0),
      };
    });
    await page.emulateMedia({reducedMotion:'no-preference'});
    const frame = await page.evaluate(async () => {
      const samples: number[] = [];
      for (let i = 0; i < 4; i++) await new Promise<number>(requestAnimationFrame);
      let previous = await new Promise<number>(requestAnimationFrame);
      while (samples.length < 24) {
        const now = await new Promise<number>(requestAnimationFrame);
        samples.push(now - previous);
        previous = now;
      }
      samples.sort((a,b) => a-b);
      return {p50:Math.round((samples[11]+samples[12])/2), p95:Math.round(samples[22])};
    });
    console.log(JSON.stringify({mode,...startup,frame}));
    await page.close();
  }
} finally {
  await browser.close();
}
