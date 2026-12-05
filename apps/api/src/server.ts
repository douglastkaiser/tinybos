import { createHash, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import Fastify from 'fastify';
import type { WeatherCache } from './weather';
import type { TransitCache } from './transit';
import type { Ingestion } from './ingestion';

function acceptsGzip(header = '') {
  const encodings = new Map(header.toLowerCase().split(',').map(entry => {
    const [name, quality] = entry.trim().split(';');
    return [name.trim(), quality === undefined ? 1 : Number(quality.trim().replace(/^q=/, ''))] as const;
  }));
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

export interface AircraftAccess {
  pilotToken?: string;
  expires: number;
  now: () => number;
}

export function createServer(feed: Ingestion, access?: AircraftAccess, weather?: WeatherCache, originToken?: string, transit?: TransitCache) {
  const app = Fastify({ requestTimeout: 10_000 });
  let cached: { etag: string; json: string; gzip: Buffer } | undefined;
  const active = () => !access || access.now() < access.expires;
  const hash = (value: string) => createHash('sha256').update(value).digest();
  const pilotToken = access?.pilotToken && hash('Bearer ' + access.pilotToken);
  const originDigest = originToken && hash(originToken);
  const permittedOrigin = (token?: string | string[]) =>
    !originDigest || timingSafeEqual(hash(typeof token === 'string' ? token : ''), originDigest);
  const authorized = (header?: string) => !!pilotToken && timingSafeEqual(hash(header ?? ''), pilotToken);
  app.get('/api/v1/state', (request, reply) => {
    if (!permittedOrigin(request.headers['x-tinybos-origin-token']) || pilotToken || !active()) return reply.header('cache-control', 'no-store').code(404).send();
    const state = feed.snapshot();
    const etag = 'W/"' + state.epoch + '-' + state.sequence + '"';
    reply.header('etag', etag).header('vary', 'Accept-Encoding')
      .header('cache-control', access || state.mode === 'live' ? 'no-store' : 'public, max-age=0, s-maxage=2, must-revalidate');
    const matches = request.headers['if-none-match']?.split(',').some(tag =>
      tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag.slice(2));
    if (matches) return reply.code(304).send();
    if (cached?.etag !== etag) {
      const json = JSON.stringify(state);
      cached = { etag, json, gzip: gzipSync(json) };
    }
    reply.type('application/json');
    if (acceptsGzip(request.headers['accept-encoding'])) {
      return reply.header('content-encoding', 'gzip').send(cached.gzip);
    }
    return reply.send(cached.json);
  });
  if (pilotToken) app.get('/api/v1/pilot/state', (request, reply) => {
    reply.header('cache-control', 'no-store');
    if (!active() || !authorized(request.headers.authorization)) return reply.code(404).send();
    return feed.snapshot();
  });
  app.get('/api/v1/weather', (request, reply) => {
    if (!permittedOrigin(request.headers['x-tinybos-origin-token'])) return reply.header('cache-control', 'no-store').code(404).send();
    const observation = weather?.snapshot() ?? null;
    reply.header('cache-control', observation ? 'public, max-age=60, s-maxage=60' : 'no-store');
    return { observation };
  });
  app.get('/api/v1/transit', (request, reply) => {
    reply.header('cache-control', 'no-store');
    if (!transit || !permittedOrigin(request.headers['x-tinybos-origin-token'])) return reply.code(404).send();
    const snapshot = transit.snapshot();
    if (snapshot?.source === 'mbta') reply.header('cache-control', 'public, max-age=0, s-maxage=15');
    return { snapshot };
  });
  app.get('/api/v1/health', (request, reply) => {
    reply.header('cache-control', 'no-store');
    if (pilotToken ? !authorized(request.headers.authorization) : !permittedOrigin(request.headers['x-tinybos-origin-token'])) {
      return { status: 'ok' };
    }
    const { health, mode, lastSuccessAtMs, lastValidPositionAtMs, tracks } = feed.snapshot();
    return { source: feed.source, health, mode, lastSuccessAtMs, lastValidPositionAtMs, trackCount: tracks.length, ...feed.metrics, weather: weather?.health(), transit: transit?.health() };
  });
  app.addHook('onClose', async () => { feed.disable(); weather?.stop(); transit?.stop(); });
  return app;
}
