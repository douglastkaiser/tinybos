interface Bindings {
  API_ORIGIN: string;
  TINYBOS_ORIGIN_TOKEN: string;
}

export async function proxy(request: Request, env: Bindings, cache: Cache, upstream = fetch) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/v1/state' && url.pathname !== '/api/v1/weather' && url.pathname !== '/api/v1/transit') return new Response(null, { status: 404 });
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  let origin: URL;
  try {
    origin = new URL(env.API_ORIGIN);
    if (origin.protocol !== 'https:' || origin.username || origin.password || env.TINYBOS_ORIGIN_TOKEN?.length < 32
      || !env.TINYBOS_ORIGIN_TOKEN) throw new Error('Origin configuration');
  } catch {
    return new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
  const ttl = request.method !== 'GET' ? null
    : url.pathname.endsWith('/weather') ? 'public, max-age=60, s-maxage=60'
    : url.pathname.endsWith('/transit') ? 'public, max-age=0, s-maxage=15' : null;
  // Normalize queries and avoid forwarding caller credentials, cookies or cache directives.
  const cacheKey = new Request(url.origin + url.pathname);
  if (ttl) {
    const cached = await cache.match(cacheKey).catch(() => undefined);
    if (cached) return cached;
  }
  const headers = new Headers({ 'x-tinybos-origin-token': env.TINYBOS_ORIGIN_TOKEN });
  const conditional = request.headers.get('if-none-match');
  if (!ttl && url.pathname.endsWith('/state') && conditional) headers.set('if-none-match', conditional);
  try {
    const response = await upstream(new URL(url.pathname, origin), {
      method: request.method, headers, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(8000),
    });
    if (response.status >= 300 && response.status < 400 && response.status !== 304) {
      return new Response(null, { status: 502, headers: { 'cache-control': 'no-store' } });
    }
    if (ttl && response.ok && response.headers.get('cache-control') === ttl) {
      // Failure to populate a regional cache should not fail a valid observation.
      await cache.put(cacheKey, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return new Response(null, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
}

export default {
  fetch(request: Request, env: Bindings) {
    return proxy(request, env, (caches as CacheStorage & { default: Cache }).default);
  },
};
