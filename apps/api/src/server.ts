import { gzipSync } from 'node:zlib';
import Fastify from 'fastify';
import type { Ingestion } from './ingestion';

function acceptsGzip(header = '') {
  const encodings = new Map(header.toLowerCase().split(',').map(entry => {
    const [name, quality] = entry.trim().split(';');
    return [name.trim(), quality === undefined ? 1 : Number(quality.trim().replace(/^q=/, ''))] as const;
  }));
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

export function createServer(feed: Ingestion) {
  const app = Fastify({ requestTimeout: 10_000 });
  let cached: { etag: string; json: string; gzip: Buffer } | undefined;
  app.get('/api/v1/state', (request, reply) => {
    const state = feed.snapshot();
    const etag = 'W/"' + state.epoch + '-' + state.sequence + '"';
    reply.header('etag', etag).header('vary', 'Accept-Encoding')
      .header('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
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
  app.get('/api/v1/health', (_request, reply) => {
    const { health, mode, lastSuccessAtMs, lastValidPositionAtMs, tracks } = feed.snapshot();
    reply.header('cache-control', 'no-store');
    return { health, mode, lastSuccessAtMs, lastValidPositionAtMs, trackCount: tracks.length, ...feed.metrics };
  });
  app.addHook('onClose', async () => feed.disable());
  return app;
}
