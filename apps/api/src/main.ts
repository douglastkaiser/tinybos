import { aircraftRuntime, integer } from './aircraft-config';
import { noaaWeather } from './weather';
import { transitRuntime } from './transit';
import { createServer } from './server';

const runtime = aircraftRuntime(process.env);
const weatherMode = process.env.WEATHER_PROVIDER ?? 'off';
if (weatherMode !== 'off' && weatherMode !== 'noaa') throw new Error('Invalid WEATHER_PROVIDER');
const weather = weatherMode === 'noaa' ? noaaWeather() : undefined;
const originToken = process.env.TINYBOS_ORIGIN_TOKEN;
if (originToken !== undefined && originToken.length < 32) throw new Error('Invalid TINYBOS_ORIGIN_TOKEN');
const transit = transitRuntime(process.env);
const app = createServer(runtime.feed, runtime.access, weather, originToken, transit);
if (runtime.close) app.addHook('onClose', async () => runtime.close());
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: integer(process.env, 'PORT', 8787, 1, 65535) });
runtime.feed.start();
weather?.start();
transit?.start();
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    runtime.feed.disable();
    weather?.stop();
    void app.close();
  });
}
