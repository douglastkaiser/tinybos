// Workerd test entry. The deployment bundles weather.ts directly.
import worker, { KbosWeather } from './weather';

export class TestWeather extends KbosWeather {
  alarm() {
    return super.alarm();
  }

  // Override only the synthetic clock of an explicit, serialized test event.
  async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname !== '/test-alarm') return super.fetch(request);
    const systemNow = Date.now;
    Date.now = () => Number(url.searchParams.get('now'));
    try {
      await this.alarm();
      return new Response(null, { status: 204 });
    } finally {
      Date.now = systemNow;
    }
  }
}

export default {
  async fetch(request: Request, env: Parameters<typeof worker.fetch>[1], ctx: Parameters<typeof worker.fetch>[2]) {
    const url = new URL(request.url);
    if (url.pathname === '/tick') {
      await worker.scheduled(undefined, env);
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/test-alarm') {
      return env.KBOS_WEATHER.getByName('weather:KBOS:v1').fetch(request.url);
    }
    if (url.pathname === '/report') {
      return env.KBOS_WEATHER.getByName('weather:KBOS:v1').fetch(request.url);
    }
    return worker.fetch(request, env, ctx);
  },
};
