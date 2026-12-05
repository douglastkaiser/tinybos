import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proxy } from '../deploy/edge/worker';

test('edge routes normalize cache keys, isolate the private pilot and forward aircraft conditionals', async () => {
  const env = { API_ORIGIN: 'https://origin.example.test', TINYBOS_ORIGIN_TOKEN: 'local-test-placeholder-32-character-secret' };
  const stored = new Map<string, Response>();
  const cache = {
    async match(request: Request) { return stored.get(request.url)?.clone(); },
    async put(request: Request, reply: Response) { stored.set(request.url, reply); },
  } as unknown as Cache;
  let calls = 0;
  const upstream: typeof fetch = async (url, init) => {
    calls++;
    assert.equal(init!.redirect, 'manual');
    const path = new URL(String(url));
    assert.equal(path.origin, env.API_ORIGIN);
    assert.equal(path.search, '');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('x-tinybos-origin-token'), env.TINYBOS_ORIGIN_TOKEN);
    assert.equal(headers.get('cookie'), null);
    if (path.pathname.endsWith('state')) {
      assert.equal(headers.get('if-none-match'), 'W/"version"');
      return new Response(null, { status: 304, headers: { etag: 'W/"version"', 'cache-control': 'no-store' } });
    }
    return Response.json({ observation: {} }, { headers: { 'cache-control': 'public, max-age=60, s-maxage=60' } });
  };
  const get = (path: string, headers?: HeadersInit) => proxy(new Request('https://preview.example.test' + path, { headers }), env, cache, upstream);
  assert.equal((await get('/api/v1/pilot/state')).status, 404);
  assert.equal((await get('/api/v1/weather?nocache=1', { cookie: 'x=1' })).status, 200);
  assert.equal((await get('/api/v1/weather?nocache=2')).status, 200);
  assert.equal(calls, 1);
  for (let i = 0; i < 2; i++) {
    assert.equal((await get('/api/v1/state', { 'if-none-match': 'W/"version"' })).status, 304);
  }
  assert.equal(calls, 3);
  assert.equal((await proxy(new Request('https://preview.example.test/api/v1/weather'),
    { ...env, API_ORIGIN: 'http://origin.example.test' }, cache, upstream)).status, 503);
  assert.equal(calls, 3);
});

test('transit cache has its own key and does not cache origin failures', async () => {
  const env = { API_ORIGIN: 'https://origin.example.test', TINYBOS_ORIGIN_TOKEN: 'local-test-placeholder-32-character-secret' };
  const entries = new Map<string, Response>();
  const cache = {
    async match(request: Request) { return entries.get(request.url)?.clone(); },
    async put(request: Request, response: Response) { entries.set(request.url, response); },
  } as unknown as Cache;
  let calls = 0;
  const upstream: typeof fetch = async (input, init) => {
    calls++;
    assert.equal(new URL(String(input)).search, '');
    assert.equal(new Headers(init?.headers).get('authorization'), null);
    if (calls === 1) throw new Error('origin unavailable');
    return Response.json({ snapshot: { source: 'mbta' } }, { headers: { 'cache-control': 'public, max-age=0, s-maxage=15' } });
  };
  const get = (query: string) => proxy(new Request('https://tinybos.com/api/v1/transit?' + query,
    { headers: { authorization: 'Bearer caller' } }), env, cache, upstream);
  assert.equal((await get('outage')).status, 502);
  assert.equal(entries.size, 0);
  assert.equal((await get('recovery')).status, 200);
  assert.equal((await get('alternate-key')).status, 200);
  assert.equal(calls, 2);
  assert.deepEqual([...entries.keys()], ['https://tinybos.com/api/v1/transit']);
});
