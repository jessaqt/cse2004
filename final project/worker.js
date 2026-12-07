// Worker entry: serve the site's files, and send /api/perenual/... to the Perenual proxy
// (the same code Cloudflare Pages would run from the functions folder).
import { onRequestGet } from './functions/api/perenual/[[path]].js';

const PREFIX = '/api/perenual/';

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(PREFIX)) {
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      const path = pathname.slice(PREFIX.length).split('/').filter(Boolean);
      return onRequestGet({ request, env, params: { path }, waitUntil: p => ctx.waitUntil(p) });
    }
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  },
};
