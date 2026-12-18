import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../../functions/stats/[[path]].js';

const SITE = 'https://card.example.com';
const UMAMI_WEBSITE_ID = '00000000-0000-4000-8000-000000000000';
const env = { UMAMI_URL: 'https://umami.example.com', UMAMI_WEBSITE_ID };
const HOUR = 3600_000;

let upstream;
let stored;

/** One request through the Function, with what it left to `waitUntil` finished. */
const ask = async (path, init, settings = env) => {
  const pending = [];
  const response = await onRequest({
    request: new Request(SITE + path, init),
    env: settings,
    waitUntil: (promise) => pending.push(promise),
  });
  await Promise.all(pending);
  return response;
};

const send = (init) => ask('/stats/api/send', { method: 'POST', body: '{"payload":{}}', ...init });

beforeEach(() => {
  upstream = vi.fn(async () => new Response('tracker()'));
  stored = new Map();
  vi.stubGlobal('fetch', upstream);
  vi.stubGlobal('caches', {
    default: {
      match: async (key) => stored.get(String(key))?.clone(),
      put: async (key, response) => { stored.set(String(key), response); },
    },
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the settings', () => {
  it('without a website id every stats path is a 404 and Umami is not asked', async () => {
    for (const settings of [{}, { UMAMI_URL: env.UMAMI_URL }]) {
      expect((await ask('/stats/script.js', {}, settings)).status).toBe(404);
      expect((await ask('/stats/api/send', { method: 'POST', body: '{}' }, settings)).status).toBe(404);
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it('a half-made setup says so in the log instead of passing for switched off', async () => {
    for (const settings of [{ UMAMI_WEBSITE_ID }, { ...env, UMAMI_WEBSITE_ID: 'my-site' }]) {
      expect((await ask('/stats/script.js', {}, settings)).status).toBe(503);
    }
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it('any other path is a 404', async () => {
    expect((await ask('/stats/api/websites')).status).toBe(404);
    expect((await ask('/stats/script.js', { method: 'POST' })).status).toBe(404);
  });
});

describe('the tracker', () => {
  it('comes from Umami with the website id set before it runs', async () => {
    const response = await ask('/stats/script.js');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/javascript/);
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(await response.text()).toBe(
      `window.umamiConfig={...window.umamiConfig,websiteId:"${UMAMI_WEBSITE_ID}"};\ntracker()`,
    );
    expect(String(upstream.mock.calls[0][0])).toBe('https://umami.example.com/script.js');
  });

  it('is fetched again only after an hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await ask('/stats/script.js');
    vi.setSystemTime(Date.now() + HOUR - 1);
    await ask('/stats/script.js');
    expect(upstream).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 1);
    await ask('/stats/script.js');
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('is served from the cache while Umami is down, however old the copy', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await ask('/stats/script.js');
    vi.setSystemTime(Date.now() + 5 * HOUR);
    for (const down of [
      async () => { throw new Error('refused'); },
      async () => new Response('bad gateway', { status: 502 }),
    ]) {
      upstream.mockImplementation(down);
      const response = await ask('/stats/script.js');
      expect(response.status).toBe(200);
      expect(await response.text()).toMatch(/tracker\(\)$/);
    }
  });

  it('is a 503 nobody may keep when Umami is down and there is no copy', async () => {
    upstream.mockRejectedValue(new Error('refused'));
    const response = await ask('/stats/script.js');
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('gives a hanging Umami three seconds', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
    upstream.mockImplementation(async (url, { signal }) => signal.throwIfAborted());
    expect((await ask('/stats/script.js')).status).toBe(503);
    expect((await send()).status).toBe(502);
    expect(timeout.mock.calls).toEqual([[3000], [3000]]);
  });
});

describe('a visit', () => {
  it('reaches Umami with the visitor address and nothing else of the request', async () => {
    upstream.mockResolvedValue(Response.json({ cache: 'token' }));
    const payload = { website: UMAMI_WEBSITE_ID, url: '/' };
    const response = await send({
      body: JSON.stringify({ type: 'event', payload: { ...payload, ip: '198.51.100.7' } }),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (iPhone)',
        'X-Umami-Cache': 'previous',
        'CF-Connecting-IP': '203.0.113.9',
        'X-Forwarded-For': '198.51.100.7',
        'X-Real-IP': '198.51.100.7',
        Authorization: 'Bearer secret',
      },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ cache: 'token' });

    const [url, sent] = upstream.mock.calls[0];
    expect(String(url)).toBe('https://umami.example.com/api/send');
    expect(sent.method).toBe('POST');
    expect(JSON.parse(sent.body)).toEqual({ type: 'event', payload: { ...payload, ip: '203.0.113.9' } });
    expect(Object.fromEntries(new Headers(sent.headers))).toEqual({
      'content-type': 'application/json',
      'user-agent': 'Mozilla/5.0 (iPhone)',
      'x-umami-cache': 'previous',
      'x-forwarded-for': '203.0.113.9',
    });
  });

  it('is only a POST of up to 64 KB', async () => {
    const read = await ask('/stats/api/send');
    expect(read.status).toBe(405);
    expect(read.headers.get('allow')).toBe('POST');
    const sized = (bytes) => `{"payload":{"url":"${'x'.repeat(bytes - 22)}"}}`;
    expect((await send({ body: sized(64 * 1024 + 1) })).status).toBe(413);
    expect(upstream).not.toHaveBeenCalled();
    expect((await send({ body: sized(64 * 1024) })).status).toBe(200);
  });

  it('that is not a visit is a 400', async () => {
    for (const body of ['', 'x', 'null', '{"payload":"x"}']) expect((await send({ body })).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('is a 502 while Umami is down', async () => {
    upstream.mockRejectedValue(new Error('refused'));
    expect((await send()).status).toBe(502);
  });
});

describe('the page', () => {
  it('loads the tracker from its own address without waiting for it', () => {
    const tag = readFileSync('index.html', 'utf8').match(/<script[^>]*\/stats\/script\.js[^>]*>/)?.[0];
    expect(tag).toMatch(/\sasync\b/);
    expect(tag).toContain('src="/stats/script.js"');
  });
});
