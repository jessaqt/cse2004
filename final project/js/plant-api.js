// Where plant data (Perenual) comes from: the live site's Cloudflare Worker. It holds the Perenual key
// and a 30-day cache shared by everyone. Pages on your computer (localhost) ask the live site too,
// so local and live searches fill the same cache and the same question is never paid for twice.
const LIVE = 'https://rooted.chenjessica005.workers.dev';
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const PLANT_API = (local ? LIVE : '') + '/api/perenual';
