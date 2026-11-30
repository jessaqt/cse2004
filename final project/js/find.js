/* Find Plants: preferences form → Perenual plant search, with an optional
   location lookup (Open-Meteo, no key needed) that turns a city into a USDA hardiness zone. */

const API = 'https://perenual.com/api';

// The key lives in js/config.js (not committed). Without it, the page runs on a few sample plants.
let KEY = '';
try { ({ PERENUAL_KEY: KEY } = await import('./config.js')); } catch { /* no config.js yet */ }
const demo = !KEY || new URLSearchParams(location.search).has('demo');
let demoPlants = [];

const $ = s => document.querySelector(s);
const form = $('#prefs'), results = $('#results'), statusEl = $('#status'), more = $('#more');
const dialog = $('#detail'), detailBody = $('#detailBody');
let page = 1, zone = null;

const LEAF = '<svg viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M22 39V22"/><path d="M22 24c0-6.5-4.5-10.5-11.5-10.5 0 6.5 4.5 10.5 11.5 10.5Z"/><path d="M22 20c0-7 4.5-11 11.5-11 0 7-4.5 11-11.5 11Z"/></svg>';

/* ---------- small helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Free Perenual keys get "Upgrade Plans…" text or an upgrade_access.jpg picture instead of some values; treat those as missing.
const clean = v => (typeof v === 'string' && (v.includes('Upgrade Plans') || v.includes('upgrade_access'))) ? null : v;
const list = v => (Array.isArray(v) ? v : v ? [v] : []).map(clean).filter(Boolean);
const careOf = d => { const c = clean(d?.care_level)?.toLowerCase(); return c === 'moderate' ? 'medium' : c; };
function setStatus(msg, warn = false) { statusEl.textContent = msg; statusEl.classList.toggle('warn', warn); }

// fetch JSON, remembering Perenual answers in localStorage so repeat searches don't use up the daily limit
const CACHE_HOURS = 20;  // Perenual photo links expire after 24 hours, so don't reuse saved answers longer than this
async function getJSON(url, cacheId) {
  const ck = cacheId && 'rooted:' + cacheId;
  try {
    const hit = ck && JSON.parse(localStorage.getItem(ck));
    if (hit?.t && Date.now() - hit.t < CACHE_HOURS * 3600e3) return hit.data;
  } catch { /* storage blocked or old format */ }
  const res = await fetch(url);
  if (res.status === 429) throw new Error('quota');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  try { if (ck) localStorage.setItem(ck, JSON.stringify({ t: Date.now(), data })); } catch { /* storage full or blocked */ }
  return data;
}
function perenual(path, params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null));
  const id = `${path}?${qs}`;  // cache id leaves the key out
  qs.set('key', KEY);
  return getJSON(`${API}${path}?${qs}`, id);
}

/* ---------- plant data (Perenual, or the sample file in demo mode) ---------- */
async function search(params) {
  if (!demo) return perenual('/v2/species-list', params);
  if (!demoPlants.length) demoPlants = await getJSON('data/demo-plants.json');
  const q = params.q?.toLowerCase();
  const data = demoPlants.filter(p =>
    (!q || [p.common_name, ...p.scientific_name, ...p.other_name].join(' ').toLowerCase().includes(q)) &&
    (!params.sunlight || p._sun.includes(params.sunlight)) &&
    (!params.watering || p.watering.toLowerCase() === params.watering) &&
    (!params.indoor || p.indoor) &&
    (!params.cycle || p.cycle.toLowerCase() === params.cycle) &&
    (params.poisonous !== 0 || !p.poisonous_to_pets) &&
    (!params.hardiness || (params.hardiness >= +p.hardiness.min && params.hardiness <= +p.hardiness.max)));
  return { data, last_page: 1, total: data.length };
}
const details = async id => demo ? demoPlants.find(p => p.id === id) : perenual(`/v2/species/details/${id}`);
async function careGuide(id) {
  if (demo) return (await details(id)).guide || [];
  const g = await perenual('/species-care-guide-list', { species_id: id });
  return g.data?.[0]?.section || [];
}

/* ---------- location → hardiness zone ---------- */
async function zoneFor(lat, lon) {
  // USDA zones come from the average coldest night of the year; we average the last 10 winters.
  const end = new Date().getFullYear() - 1;
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}` +
    `&start_date=${end - 9}-01-01&end_date=${end}-12-31&daily=temperature_2m_min&temperature_unit=fahrenheit&timezone=auto`;
  const { daily } = await getJSON(url);
  const coldest = {};
  daily.time.forEach((day, i) => {
    const y = day.slice(0, 4), t = daily.temperature_2m_min[i];
    if (t != null) coldest[y] = Math.min(coldest[y] ?? Infinity, t);
  });
  const temps = Object.values(coldest), avg = temps.reduce((a, b) => a + b, 0) / temps.length;
  return Math.min(13, Math.max(1, Math.floor((avg + 60) / 10) + 1)); // zone 1 starts at -60°F, each zone is 10°F
}
async function setLocation(lat, lon, label) {
  $('#zone').textContent = 'Working out your growing zone…';
  try {
    zone = await zoneFor(lat, lon);
    $('#zone').innerHTML = `${esc(label)} is about <b>hardiness zone ${zone}</b>. Outdoor searches in “Pick by preferences” will only show plants that survive your winters.`;
  } catch {
    zone = null; $('#zone').textContent = "Couldn't get climate data for that place, but here's a native plant anyway.";
  }
  loadNative(lat, lon, label);
}
$('#useLoc').addEventListener('click', () => {
  if (!navigator.geolocation) { $('#zone').textContent = "This browser can't share your location. Type a city instead."; return; }
  $('#zone').textContent = 'Asking for your location…';
  navigator.geolocation.getCurrentPosition(
    p => setLocation(p.coords.latitude.toFixed(2), p.coords.longitude.toFixed(2), 'Your area'),
    () => { $('#zone').textContent = 'Location was blocked. Type a city instead.'; },
    { timeout: 10000 });
});
async function lookUpCity() {
  const name = $('#city').value.trim();
  if (!name) return;
  $('#zone').textContent = 'Finding that city…';
  try {
    const { results: r } = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1`);
    if (!r?.length) { $('#zone').textContent = `No place called "${name}" found.`; return; }
    const c = r[0];
    setLocation(c.latitude, c.longitude, [c.name, c.admin1, c.country].filter(Boolean).join(', '));
  } catch { $('#zone').textContent = "Couldn't look up that city. Check your connection."; }
}
$('#findCity').addEventListener('click', lookUpCity);
$('#city').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); lookUpCity(); } });

/* ---------- results ---------- */
// When Perenual has no photo (free plan hides them for many plants), borrow one from iNaturalist by scientific name.
async function inatPhoto(sci) {
  const name = sci.replace(/'.*?'/g, '').trim();  // drop cultivar names like 'Variegata'
  if (!name) return null;
  try {
    const r = await getJSON(`https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(name)}&per_page=1`, `inat-photo-${name}`);
    return r.results?.[0]?.default_photo?.medium_url || null;
  } catch { return null; }
}
function fillPhoto(holder, sci, cls = '') {
  inatPhoto(sci).then(url => {
    if (url) holder.outerHTML = `<img src="${esc(url)}" alt="" loading="lazy"${cls ? ` class="${cls}"` : ''}>`;
  });
}

// say light and watering the same way the form does
const lightWords = v => v && ({ 'full shade': 'Low light', 'part shade': 'Medium light', 'part sun/part shade': 'Bright light', 'sun-part shade': 'Bright light', 'full sun': 'Full sun' })[v.toLowerCase()] || v;
const waterWords = v => v && ({ frequent: 'Water a lot', average: 'Water weekly', minimum: 'Water rarely', none: 'Almost no water' })[v.toLowerCase()] || v;

function card(p) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'card glass';
  const img = clean(p.default_image?.medium_url || p.default_image?.small_url);
  // the search list only has names; care details load when you open a plant
  const tags = [clean(p.cycle), waterWords(clean(p.watering)), lightWords(list(p.sunlight)[0]), !p.cycle && p.family].filter(Boolean);
  const name = p.common_name + (p.cultivar ? ` ‘${p.cultivar}’` : '');
  b.innerHTML = `${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<div class="noimg">${LEAF}</div>`}
    <div class="txt"><h3>${esc(name)}</h3><i>${esc(list(p.scientific_name)[0])}</i>
    ${tags.length ? `<div class="tags">${tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}</div>`;
  if (!img) fillPhoto(b.querySelector('.noimg'), list(p.scientific_name)[0] || p.common_name);
  b.addEventListener('click', () => openPlant(p.id));
  return b;
}

// one shared results list; it moves under whichever search you used (name or preferences)
let query = {}, relaxed = [], activeBtn = null;
// If nothing matches every choice, drop the least important one and try again, in this order.
// "Safe for pets" is never dropped.
const RELAX_ORDER = [['watering', 'watering'], ['sunlight', 'sunlight'], ['hardiness', 'your growing zone'], ['indoor', 'indoor only']];
async function load() {
  activeBtn.disabled = more.disabled = true;
  setStatus('Looking for plants…');
  try {
    let res = await search({ ...query, page });
    // closest match: on a new search with no results, loosen one choice at a time (each try is one request)
    while (page === 1 && !res.data?.length) {
      const next = RELAX_ORDER.find(([k]) => query[k]);
      if (!next) break;
      query = { ...query, [next[0]]: '' };
      relaxed.push(next[1]);
      setStatus(`No exact matches, loosening ${next[1]}…`);
      res = await search({ ...query, page });
    }
    (res.data || []).forEach(p => results.append(card(p)));
    more.hidden = page >= (res.last_page || 1);
    const shown = results.children.length;
    const note = relaxed.length ? ` No plant matched everything, so we ignored ${relaxed.join(' and ')}. These are the closest matches.` : '';
    setStatus(shown ? `Showing ${shown} plant${shown === 1 ? '' : 's'}.${note}${demo ? ' (Sample data: add your Perenual key in js/config.js for the full database.)' : ''}`
      : (query.q ? `No plants called "${query.q}" found. Try a shorter or different name.` : 'No plants found. Try different choices.'), !shown);
  } catch (err) {
    setStatus(err.message === 'quota'
      ? "Perenual's daily limit is used up (free plan: 100 requests a day). Searches you already did in the last 20 hours still work; new ones will work again tomorrow."
      : "Couldn't reach the plant database. Check your connection and try again.", true);
  } finally {
    activeBtn.disabled = more.disabled = false;
  }
}
function startSearch(section, btn, newQuery) {
  section.append(statusEl, results, more);  // show results right under this search
  query = newQuery; relaxed = []; activeBtn = btn; page = 1;
  results.replaceChildren(); load();
}
form.addEventListener('submit', e => {
  e.preventDefault();
  const prefs = { place: '', sunlight: '', watering: '', ...Object.fromEntries(new FormData(form)) };
  startSearch($('#prefsMode'), form.querySelector('.primary'), {
    sunlight: prefs.sunlight,
    watering: prefs.watering,
    poisonous: prefs.petsafe ? 0 : '',
    indoor: prefs.place === 'indoor' ? 1 : '',
    hardiness: prefs.place !== 'indoor' && zone ? zone : '',
  });
});
$('#nameForm').addEventListener('submit', e => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (q) startSearch($('#nameSearch'), $('#nameForm .primary'), { q });
});
more.addEventListener('click', () => { page++; load(); });

/* ---------- plant detail ---------- */
async function openPlant(id) {
  detailBody.innerHTML = '<div class="inner"><p>Loading…</p></div>';
  dialog.showModal();
  try {
    const [d, guide] = await Promise.all([details(id), careGuide(id).catch(() => [])]);
    const img = clean(d.default_image?.regular_url || d.default_image?.medium_url);
    const yes = v => v ? 'Yes' : 'No';
    const facts = [
      ['Cycle', clean(d.cycle)], ['Watering', clean(d.watering)], ['Sun', list(d.sunlight).join(', ')],
      ['Care level', careOf(d)], ['Growth rate', clean(d.growth_rate)],
      ['Hardiness zone', d.hardiness?.min && (d.hardiness.min === d.hardiness.max ? d.hardiness.min : `${d.hardiness.min}–${d.hardiness.max}`)],
      ['Indoor', d.indoor != null && yes(d.indoor)], ['Safe for pets', d.poisonous_to_pets != null && yes(!d.poisonous_to_pets)],
      ['Soil', list(d.soil).join(', ')], ['Flowers', d.flowers != null && yes(d.flowers)],
    ].filter(([, v]) => v);
    const aka = list(d.other_name);
    detailBody.innerHTML = `${img ? `<img src="${esc(img)}" alt="">` : '<div class="photo-slot"></div>'}
      <div class="inner">
        <h2>${esc(d.common_name + (clean(d.cultivar) ? ` ‘${d.cultivar}’` : ''))}</h2>
        <p class="sci">${esc(list(d.scientific_name).join(', '))}</p>
        ${aka.length ? `<p class="aka">Also known as ${esc(aka.join(', '))}</p>` : ''}
        ${clean(d.description) ? `<p>${esc(d.description)}</p>` : ''}
        <dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        ${guide.map(s => `<h3>${esc(s.type)}</h3><p>${esc(s.description)}</p>`).join('')}
      </div>`;
    const slot = detailBody.querySelector('.photo-slot');  // no Perenual photo: try iNaturalist
    if (slot) fillPhoto(slot, list(d.scientific_name)[0] || d.common_name);
  } catch (err) {
    detailBody.innerHTML = `<div class="inner"><p>${err.message === 'quota'
      ? "Perenual's daily limit is used up. Try this plant again tomorrow." : "Couldn't load this plant. Try again."}</p></div>`;
  }
}
dialog.querySelector('.close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); }); // click the backdrop to close

// clicking a plant label in the hero searches for that plant
document.querySelectorAll('.tag').forEach(t => t.addEventListener('click', () => {
  $('#q').value = t.dataset.q;
  $('#nameForm').requestSubmit();
  $('#nameSearch').scrollIntoView({ behavior: 'smooth' });
}));

/* ---------- native plant randomizer (iNaturalist, no key needed) ---------- */
// iNaturalist knows which wild plants people have photographed near a spot, and whether each one is native there.
let natives = [], nativePlace = '', shown = new Set();
async function loadNative(lat, lon, label) {
  const pick = $('#pick');
  pick.hidden = false; pick.querySelector('.spin').textContent = 'Finding plants that grow wild near you…';
  try {
    const url = `https://api.inaturalist.org/v1/observations/species_counts?lat=${lat}&lng=${lon}&radius=50` +
      `&iconic_taxa=Plantae&native=true&quality_grade=research&per_page=100`;
    const data = await getJSON(url);
    natives = (data.results || []).filter(r => r.taxon?.default_photo);
    nativePlace = label; shown = new Set();
    if (!natives.length) { pick.querySelector('.spin').textContent = 'No native plant sightings found near there yet.'; return; }
    spin();
  } catch { pick.querySelector('.spin').textContent = "Couldn't reach iNaturalist. Try again in a moment."; }
}
async function spin() {
  const pick = $('#pick'), name = pick.querySelector('h3'), btn = $('#again');
  if (shown.size >= natives.length) shown.clear();
  let r; do { r = natives[Math.floor(Math.random() * natives.length)]; } while (shown.has(r.taxon.id));
  shown.add(r.taxon.id);
  btn.disabled = true; pick.querySelector('.spin').textContent = '';
  // quick shuffle through a few names before landing, like a slot machine
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 9; i++) {
      const t = natives[Math.floor(Math.random() * natives.length)].taxon;
      name.textContent = t.preferred_common_name || t.name;
      await new Promise(res => setTimeout(res, 50 + i * 12));
    }
  }
  const t = r.taxon;
  name.textContent = t.preferred_common_name || t.name;
  pick.querySelector('i').textContent = t.name;
  pick.querySelector('.seen').textContent = `Native near ${nativePlace} · spotted ${r.count.toLocaleString()} times by iNaturalist users`;
  pick.querySelector('.pick-img').innerHTML = `<img src="${esc(t.default_photo.medium_url)}" alt="${esc(t.preferred_common_name || t.name)}">` +
    `<small>${esc(t.default_photo.attribution)}</small>`;
  pick.querySelector('.blurb').textContent = '';
  btn.disabled = false;
  pick.dataset.sci = t.name;
  try {  // short Wikipedia summary that iNaturalist keeps for each species
    const info = await getJSON(`https://api.inaturalist.org/v1/taxa/${t.id}`, `inat-taxon-${t.id}`);
    const html = info.results?.[0]?.wikipedia_summary || '';
    const text = new DOMParser().parseFromString(html, 'text/html').body.textContent.trim();
    if (pick.dataset.sci === t.name) pick.querySelector('.blurb').textContent = text.length > 360 ? text.slice(0, 360).replace(/\s\S*$/, '') + '…' : text;
  } catch { /* summary is optional */ }
}
$('#again').addEventListener('click', spin);
$('#careInfo').addEventListener('click', async () => {
  // find the same species in Perenual for watering / sunlight / care details
  const sci = $('#pick').dataset.sci, btn = $('#careInfo');
  btn.disabled = true;
  try {
    const res = demo ? { data: [] } : await perenual('/v2/species-list', { q: sci });
    const match = res.data?.[0];
    if (match) openPlant(match.id);
    else {
      detailBody.innerHTML = `<div class="inner"><h2>${esc($('#pick h3').textContent)}</h2><p class="sci">${esc(sci)}</p><p>${demo
        ? 'Care details come from Perenual. Add your Perenual key in js/config.js to see them.'
        : "Perenual doesn't have care details for this one yet. Native plants usually do well with little extra care once settled."}</p></div>`;
      dialog.showModal();
    }
  } catch (err) { setStatus(err.message === 'quota' ? "Perenual's daily limit is used up. Try again tomorrow." : "Couldn't reach Perenual.", true); }
  btn.disabled = false;
});

/* ---------- hero labels: line from a point on the leaf to the edge of its label ---------- */
function drawLeaders() {
  const art = $('.hero-art'), svg = art.querySelector('.leaders');
  const k = 480 / art.clientWidth;  // page pixels → picture units
  svg.innerHTML = [...art.querySelectorAll('.tag')].map(t => {
    const ax = +t.dataset.ax, ay = +t.dataset.ay;
    // the label is centred on its left/top point (translate -50%), so work out its box from that
    const w = t.offsetWidth * k, h = t.offsetHeight * k;
    const cx = t.offsetLeft * k, cy = t.offsetTop * k + 70; // picture starts at y=70 (viewBox)
    const left = cx - w / 2, right = cx + w / 2;
    // end on the side of the label that faces the leaf, with a short flat bit like a callout
    const dir = ax < cx ? -1 : 1, ex = dir < 0 ? left : right, kink = ex + dir * 14;
    return `<path d="M${ax} ${ay}L${kink.toFixed(1)} ${cy.toFixed(1)}L${ex.toFixed(1)} ${cy.toFixed(1)}" pathLength="1"/>` +
           `<circle cx="${ax}" cy="${ay}" r="3.5"/>`;
  }).join('');
}
drawLeaders();
document.fonts?.ready.then(drawLeaders);  // label widths change once the font loads
window.addEventListener('resize', drawLeaders);

/* ---------- choices can be clicked again to clear them ---------- */
const lastPicked = {};
form.querySelectorAll('input[type=radio]').forEach(r => r.addEventListener('click', () => {
  if (lastPicked[r.name] === r) { r.checked = false; lastPicked[r.name] = null; }
  else lastPicked[r.name] = r;
}));

/* ---------- in-page links ("Start choosing", the three cards) glide down to their section ---------- */
document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const target = document.querySelector(a.getAttribute('href'));
  if (!target) return;
  e.preventDefault();
  target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  history.replaceState(null, '', a.getAttribute('href'));
}));

/* ---------- smooth fade back to the pond ---------- */
document.querySelectorAll('a[href="index.html"]').forEach(a => a.addEventListener('click', e => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  document.body.classList.add('leaving');
  setTimeout(() => { location.href = a.href; }, 500);
}));
window.addEventListener('pageshow', () => document.body.classList.remove('leaving'));


