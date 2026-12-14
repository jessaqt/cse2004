// Proxy /api/perenual/* → Perenual (PERENUAL_KEY server-side). KV keeps search lists 30 days, plant details and care tips for good.
import { SEED } from './seed.js';  // built-in answers for common plants the free plan skips

export const ONLY = /^(v2\/species-list|v2\/species\/details\/\d+|species-care-guide-list)$/;  // the 3 lookups the site uses
export const KEEP_DAYS = 30, PHOTO_HOURS = 20;  // Perenual photo links stop working after about a day, so we copy photos before that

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

// Perenual's photo links expire after about a day. So the first time we see a photo (while its link still
// works) we save a copy in KV, and hand the site a permanent link to that copy: /api/perenual/img/<photo path>.
// Downloading the photo file doesn't count toward Perenual's 100 requests a day.
const PHOTO_HOST = /^https:\/\/[^/]*wasabisys\.com\/perenual\/(species_image\/[^?]+)/;
async function savePhoto(env, key, url) {
  if (!env.PLANT_CACHE || /upgrade_access/.test(key)) return;
  const have = await env.PLANT_CACHE.get('img:' + key, 'stream');
  if (have) { have.cancel(); return; }
  const res = await fetch(url);
  if (!res.ok) return;
  await env.PLANT_CACHE.put('img:' + key, await res.arrayBuffer(), { metadata: { type: res.headers.get('Content-Type') || 'image/jpeg' } });
}
function keepPhotos(body, { env, origin, fresh, waitUntil }) {
  try {
    const data = JSON.parse(body);
    let changed = false;
    (Array.isArray(data?.data) ? data.data : [data]).forEach(p => {
      const img = p?.default_image;
      if (!img || img.ours) return;
      for (const [k, v] of Object.entries(img)) {
        const m = typeof v === 'string' && v.match(PHOTO_HOST);
        if (!m) continue;
        if (/upgrade_access/.test(m[1])) continue;  // the free plan's "upgrade" placeholder: leave it, the site skips it
        if (fresh) waitUntil(savePhoto(env, m[1], v));
        img[k] = `${origin}/api/perenual/img/${m[1]}`;
        changed = true;
      }
    });
    return changed ? JSON.stringify(data) : body;
  } catch { return body; }
}
async function servePhoto(env, key) {
  const hit = env.PLANT_CACHE && await env.PLANT_CACHE.getWithMetadata('img:' + key, 'arrayBuffer');
  if (!hit?.value) return new Response('not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(hit.value, { headers: { 'Content-Type': hit.metadata?.type || 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' } });
}

export async function onRequestGet({ request, env, params, waitUntil }) {
  const path = [].concat(params.path || []).join('/');
  if (path.startsWith('img/species_image/')) return servePhoto(env, path.slice(4));  // our saved copy of a Perenual photo
  if (!ONLY.test(path)) return reply('{"error":"not found"}', 404);
  if (!env.PERENUAL_KEY) return reply('{"error":"nokey"}', 503);

  // same question → same cache id, whatever order the options came in
  const qs = new URLSearchParams([...new URL(request.url).searchParams].filter(([k]) => k !== 'key').sort());
  const id = cacheId(path, qs);
  const photos = fresh => ({ env, origin: new URL(request.url).origin, fresh, waitUntil });

  // built-in answer (never expires), then: plants above #3000 aren't on the free plan, so don't spend a request
  if (SEED[id]) return reply(JSON.stringify(SEED[id]), 200, { 'X-Rooted-Cache': 'seed' });
  const plantId = +(path.match(/details\/(\d+)/)?.[1] || qs.get('species_id') || 0);
  if (plantId > 3000) return reply('{"error":"locked"}', 403);

  if (env.PLANT_CACHE) {
    const saved = await env.PLANT_CACHE.get(id, 'json');
    if (saved) return reply(fillFromSeed(keepPhotos(saved.body, photos(Date.now() - saved.t < PHOTO_HOURS * 3600e3)), path), 200, { 'X-Rooted-Cache': 'kv' });
  }
  const edge = caches.default, edgeKey = new Request(`https://rooted-cache.internal/${id}`);
  const hit = await edge.match(edgeKey);
  if (hit) return reply(fillFromSeed(keepPhotos(await hit.text(), photos(true)), path), 200, { 'X-Rooted-Cache': 'edge' });

  qs.set('key', env.PERENUAL_KEY);
  const res = await fetch(`https://perenual.com/api/${path}?${qs}`);
  if (res.status === 429) return /upgrade/i.test(await res.text()) ? reply('{"error":"locked"}', 403) : reply('{"error":"quota"}', 429);
  if (!res.ok) return reply(`{"error":"perenual ${res.status}"}`, 502);
  const body = await res.text();

  // search lists expire after 30 days (Perenual adds plants); plant details and care tips barely change, so keep them for good
  const keep = path.startsWith('v2/species-list') ? { expirationTtl: KEEP_DAYS * 86400 } : {};
  if (env.PLANT_CACHE) waitUntil(env.PLANT_CACHE.put(id, JSON.stringify({ t: Date.now(), body }), keep));
  waitUntil(edge.put(edgeKey, new Response(body, { headers: { 'Cache-Control': `public, max-age=${PHOTO_HOURS * 3600}` } })));
  return reply(fillFromSeed(keepPhotos(body, photos(true)), path), 200, { 'X-Rooted-Cache': 'miss' });
}
