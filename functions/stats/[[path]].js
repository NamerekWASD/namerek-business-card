// Umami behind the site's own origin, as a Cloudflare Pages Function:
// `/stats/script.js` and `/stats/api/send`. The page never talks to Umami's
// address, and neither that address nor the website id is in the repository —
// both are Pages variables, see "Visitor statistics" in the README.

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const BODY_LIMIT = 64 * 1024;
const TIMEOUT = 3000;
const MAX_AGE = 3600;
/** How long a copy is kept for the hours when Umami is down, in seconds. */
const KEEP = 30 * 24 * 3600;
const FETCHED = 'X-Fetched';

const empty = (status, headers) => new Response(null, {
  status, headers: { 'Cache-Control': 'no-store', ...headers },
});

/** Umami's own script, from the cache while it is fresh or Umami is down. */
async function tracker(base, key, waitUntil) {
  const cached = await caches.default.match(key);
  if (cached && Date.now() - Number(cached.headers.get(FETCHED)) < MAX_AGE * 1000) return cached.text();
  try {
    const response = await fetch(new URL('script.js', base), { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    waitUntil(caches.default.put(key, new Response(body, {
      headers: { 'Cache-Control': `public, max-age=${KEEP}`, [FETCHED]: String(Date.now()) },
    })));
    return body;
  } catch (error) {
    console.error('Umami tracker unavailable:', error.message);
    return cached ? cached.text() : null;
  }
}

async function script(request, base, websiteId, waitUntil) {
  const body = await tracker(base, new URL('/stats/script.js', request.url).href, waitUntil);
  if (body === null) return empty(503);
  const prefix = `window.umamiConfig={...window.umamiConfig,websiteId:${JSON.stringify(websiteId)}};\n`;
  return new Response(request.method === 'HEAD' ? null : prefix + body, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': `public, max-age=${MAX_AGE}`,
    },
  });
}

/** The request body, or null once it runs over the limit. */
async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > BODY_LIMIT) return null;
    chunks.push(chunk);
  }
  return new Blob(chunks).text();
}

async function send(request, base) {
  const text = await readBody(request);
  if (text === null) return empty(413);
  let visit = null;
  try { visit = JSON.parse(text); } catch { /* answered below */ }
  if (typeof visit?.payload !== 'object') return empty(400);
  const headers = new Headers();
  for (const name of ['content-type', 'user-agent', 'x-umami-cache']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // In the payload as well, where Umami looks first: Tailscale Funnel replaces
  // X-Forwarded-For with the address that connected to it, Cloudflare's, and
  // every visitor with the same browser would become one.
  const visitor = request.headers.get('cf-connecting-ip');
  if (visitor) {
    headers.set('X-Forwarded-For', visitor);
    visit.payload = { ...visit.payload, ip: visitor };
  }
  try {
    const response = await fetch(new URL('api/send', base), {
      method: 'POST', headers, body: JSON.stringify(visit), signal: AbortSignal.timeout(TIMEOUT),
    });
    return new Response(await response.arrayBuffer(), {
      status: response.status,
      headers: {
        'Content-Type': response.headers.get('content-type') ?? 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Umami send failed:', error.message);
    return empty(502);
  }
}

export async function onRequest({ request, env, waitUntil }) {
  const { UMAMI_URL: url, UMAMI_WEBSITE_ID: websiteId } = env;
  if (!websiteId) return empty(404);
  if (!url || !UUID.test(websiteId)) {
    console.error('Set UMAMI_URL, and UMAMI_WEBSITE_ID to the website ID from the Umami settings');
    return empty(503);
  }
  const base = new URL(url.replace(/\/?$/, '/'));
  const { pathname } = new URL(request.url);
  if (pathname === '/stats/script.js' && ['GET', 'HEAD'].includes(request.method)) {
    return script(request, base, websiteId, waitUntil);
  }
  if (pathname === '/stats/api/send') {
    return request.method === 'POST' ? send(request, base) : empty(405, { Allow: 'POST' });
  }
  return empty(404);
}
