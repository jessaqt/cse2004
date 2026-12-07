// Cloudflare Pages Function: /api/perenual/<path>?<query>  →  https://perenual.com/api/<path>?<query>&key=…
// - The Perenual key stays here (secret PERENUAL_KEY), never in the browser.
// - Every answer is saved once and shared by all visitors, so the 100-a-day limit goes much further:
//   in KV (binding PLANT_CACHE, kept 30 days, same everywhere) if you set it up, plus Cloudflare's edge cache.

export const ONLY = /^(v2\/species-list|v2\/species\/details\/\d+|species-care-guide-list)$/;  // the 3 lookups the site uses
export const KEEP_DAYS = 30, PHOTO_HOURS = 20;  // Perenual photo links stop working after about a day

// one cache id per question: path without the leading slash + options sorted by name, e.g. "v2/species-list?page=1&q=monstera"
export const cacheId = (path, qs) => `${path.replace(/^\/+/, '')}?${new URLSearchParams([...qs].filter(([k]) => k !== 'key').sort())}`;

const reply = (body, status = 200, extra = {}) => new Response(body, {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
});

// old saved answers: drop photo links (they've expired); the site falls back to iNaturalist photos
function freshen(saved) {
  if (Date.now() - saved.t < PHOTO_HOURS * 3600e3) return saved.body;
  const data = JSON.parse(saved.body);
  (Array.isArray(data?.data) ? data.data : [data]).forEach(p => { if (p && 'default_image' in p) p.default_image = null; });
  return JSON.stringify(data);
}

export async function onRequestGet({ request, env, params, waitUntil }) {
  const path = [].concat(params.path || []).join('/');
  if (!ONLY.test(path)) return reply('{"error":"not found"}', 404);
  if (!env.PERENUAL_KEY) return reply('{"error":"nokey"}', 503);

  // same question → same cache id, whatever order the options came in
  const qs = new URLSearchParams([...new URL(request.url).searchParams].filter(([k]) => k !== 'key').sort());
  const id = cacheId(path, qs);

  if (env.PLANT_CACHE) {
    const saved = await env.PLANT_CACHE.get(id, 'json');
    if (saved) return reply(freshen(saved), 200, { 'X-Rooted-Cache': 'kv' });
  }
  const edge = caches.default, edgeKey = new Request(`https://rooted-cache.internal/${id}`);
  const hit = await edge.match(edgeKey);
  if (hit) return reply(await hit.text(), 200, { 'X-Rooted-Cache': 'edge' });

  qs.set('key', env.PERENUAL_KEY);
  const res = await fetch(`https://perenual.com/api/${path}?${qs}`);
  if (res.status === 429) return reply('{"error":"quota"}', 429);
  if (!res.ok) return reply(`{"error":"perenual ${res.status}"}`, 502);
  const body = await res.text();

  if (env.PLANT_CACHE) waitUntil(env.PLANT_CACHE.put(id, JSON.stringify({ t: Date.now(), body }), { expirationTtl: KEEP_DAYS * 86400 }));
  waitUntil(edge.put(edgeKey, new Response(body, { headers: { 'Cache-Control': `public, max-age=${PHOTO_HOURS * 3600}` } })));
  return reply(body, 200, { 'X-Rooted-Cache': 'miss' });
}
