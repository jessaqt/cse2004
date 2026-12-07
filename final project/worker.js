// Worker entry: serve the site's files, and send /api/perenual/... to the Perenual proxy
// (the same code Cloudflare Pages would run from the functions folder).
import { onRequestGet } from './functions/api/perenual/[[path]].js';

const PREFIX = '/api/perenual/';
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

// let the site running on your own computer (localhost) use the same shared cache
function allowLocal(request, response) {
  const origin = request.headers.get('Origin') || '';
  if (!LOCAL.test(origin)) return response;
  const res = new Response(response.body, response);
  res.headers.set('Access-Control-Allow-Origin', origin);
  res.headers.set('Access-Control-Expose-Headers', 'X-Rooted-Cache');
  res.headers.append('Vary', 'Origin');
  return res;
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(PREFIX)) {
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      const path = pathname.slice(PREFIX.length).split('/').filter(Boolean);
      return allowLocal(request, await onRequestGet({ request, env, params: { path }, waitUntil: p => ctx.waitUntil(p) }));
    }
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  },
};
