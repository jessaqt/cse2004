// Proxy /api/perenual/* → Perenual (PERENUAL_KEY server-side). KV keeps search lists 30 days, plant details and care tips for good.
import { SEED } from './seed.js';  // built-in answers for common plants the free plan skips

export const ONLY = /^(v2\/species-list|v2\/species\/details\/\d+|species-care-guide-list)$/;  // the 3 lookups the site uses
export const KEEP_DAYS = 30, PHOTO_HOURS = 20;  // Perenual photo links stop working after about a day

// Cache id: path + sorted query (no key), e.g. v2/species-list?page=1&q=monstera
export const cacheId = (path, qs) => `${path.replace(/^\/+/, '')}?${new URLSearchParams([...qs].filter(([k]) => k !== 'key').sort())}`;

const reply = (body, status = 200, extra = {}) => new Response(body, {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
});

// search lists leave watering/light (and give an "upgrade" picture) for plants above #3000: fill them in from the built-in answers
function fillFromSeed(body, path) {
  if (!path.startsWith('v2/species-list')) return body;
  try {
    const data = JSON.parse(body);
    let changed = false;
    (data.data || []).forEach(p => {
      const d = SEED[`v2/species/details/${p.id}?`];
      if (!d) return;
      for (const k of ['cycle', 'watering', 'sunlight']) if (!p[k] || (Array.isArray(p[k]) && !p[k].length)) { p[k] = d[k]; changed = true; }
      if (d.default_image?.ours) { p.default_image = d.default_image; changed = true; }  // our own photo beats Perenual's "upgrade" picture
    });
    return changed ? JSON.stringify(data) : body;
  } catch { return body; }
}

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

  // built-in answer (never expires), then: plants above #3000 aren't on the free plan, so don't spend a request
  if (SEED[id]) return reply(JSON.stringify(SEED[id]), 200, { 'X-Rooted-Cache': 'seed' });
  const plantId = +(path.match(/details\/(\d+)/)?.[1] || qs.get('species_id') || 0);
  if (plantId > 3000) return reply('{"error":"locked"}', 403);

  if (env.PLANT_CACHE) {
    const saved = await env.PLANT_CACHE.get(id, 'json');
    if (saved) return reply(fillFromSeed(freshen(saved), path), 200, { 'X-Rooted-Cache': 'kv' });
  }
  const edge = caches.default, edgeKey = new Request(`https://rooted-cache.internal/${id}`);
  const hit = await edge.match(edgeKey);
  if (hit) return reply(fillFromSeed(await hit.text(), path), 200, { 'X-Rooted-Cache': 'edge' });

  qs.set('key', env.PERENUAL_KEY);
  const res = await fetch(`https://perenual.com/api/${path}?${qs}`);
  if (res.status === 429) return /upgrade/i.test(await res.text()) ? reply('{"error":"locked"}', 403) : reply('{"error":"quota"}', 429);
  if (!res.ok) return reply(`{"error":"perenual ${res.status}"}`, 502);
  const body = await res.text();

  // search lists expire after 30 days (Perenual adds plants); plant details and care tips barely change, so keep them for good
  const keep = path.startsWith('v2/species-list') ? { expirationTtl: KEEP_DAYS * 86400 } : {};
  if (env.PLANT_CACHE) waitUntil(env.PLANT_CACHE.put(id, JSON.stringify({ t: Date.now(), body }), keep));
  waitUntil(edge.put(edgeKey, new Response(body, { headers: { 'Cache-Control': `public, max-age=${PHOTO_HOURS * 3600}` } })));
  return reply(fillFromSeed(body, path), 200, { 'X-Rooted-Cache': 'miss' });
}
