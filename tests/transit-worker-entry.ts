// Test-only clock on the SQLite object. Production bundles transit.ts directly.
import worker, { Sl1Transit } from '../deploy/workers/transit';

export class TestTransit extends Sl1Transit {
  async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname !== '/test-clock') return super.fetch(request);
    const systemNow = Date.now;
    Date.now = () => Number(url.searchParams.get('at'));
    try {
      if (url.searchParams.has('alarm')) {
        await this.alarm();
        return new Response(null, { status: 204 });
      }
      return await super.fetch(new Request('https://transit.internal/api/v1/transit'));
    } finally {
      Date.now = systemNow;
    }
  }
}

export default {
  fetch(request: Request, env: Parameters<typeof worker.fetch>[1], ctx: Parameters<typeof worker.fetch>[2]) {
    if (new URL(request.url).pathname === '/test-clock') return env.TRANSIT.getByName('transit:SL1:v1').fetch(request);
    return worker.fetch(request, env, ctx);
  },
};
