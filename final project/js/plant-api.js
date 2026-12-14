// Live Worker: Perenual key + 30-day shared cache. Localhost uses it too so dev and prod share answers.
const LIVE = 'https://rooted.chenjessica005.workers.dev';
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const PLANT_API = (local ? LIVE : '') + '/api/perenual';
