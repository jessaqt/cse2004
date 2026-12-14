import { lightWords, waterWords, plantKey, inGarden, savePlant, removePlant } from './garden-store.js';
import { PLANT_API as API } from './plant-api.js';  // shared Perenual proxy (live + localhost)

const $ = s => document.querySelector(s);
const form = $('#prefs'), results = $('#results'), statusEl = $('#status'), more = $('#more');
const dialog = $('#detail'), detailBody = $('#detailBody');
let page = 1, zone = null;

const LEAF = '<svg viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M22 39V22"/><path d="M22 24c0-6.5-4.5-10.5-11.5-10.5 0 6.5 4.5 10.5 11.5 10.5Z"/><path d="M22 20c0-7 4.5-11 11.5-11 0 7-4.5 11-11.5 11Z"/></svg>';

/* ---------- small helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Free-plan Perenual may return upgrade text/images — treat as missing.
const clean = v => (typeof v === 'string' && (v.includes('Upgrade Plans') || v.includes('upgrade_access'))) ? null : v;
const list = v => (Array.isArray(v) ? v : v ? [v] : []).map(clean).filter(Boolean);
const careOf = d => { const c = clean(d?.care_level)?.toLowerCase(); return c === 'moderate' ? 'medium' : c; };
function setStatus(msg, warn = false) { statusEl.textContent = msg; statusEl.classList.toggle('warn', warn); }

/* ---------- cache ---------- */
const KEEP_DAYS = 30, PHOTO_HOURS = 20;
const ourCopy = url => String(url || '').includes('/api/perenual/img/');  // a Perenual photo the Worker saved a copy of
const dropPhotos = data => {
  (Array.isArray(data?.data) ? data.data : [data]).forEach(p => { if (p && 'default_image' in p && !p.default_image?.ours && !ourCopy(p.default_image?.medium_url)) p.default_image = null; });  // our own photos and saved copies never expire
  return data;
};
function readSaved(ck) {
  try {
    const hit = JSON.parse(localStorage.getItem(ck));
    if (!hit?.t) return null;
    const age = Date.now() - hit.t;
    if (age > KEEP_DAYS * 864e5) return null;
    return age > PHOTO_HOURS * 3600e3 ? dropPhotos(hit.data) : hit.data;
  } catch { return null; }  // storage blocked or an old format
}
function save(ck, data) {
  const value = JSON.stringify({ t: Date.now(), data });
  try { localStorage.setItem(ck, value); }
  catch {  // storage full: forget the oldest third of our saved answers and try once more
    try {
      const ours = Object.keys(localStorage).filter(k => k.startsWith('rooted:'))
        .map(k => [k, JSON.parse(localStorage.getItem(k))?.t || 0]).sort((x, y) => x[1] - y[1]);
      ours.slice(0, Math.ceil(ours.length / 3)).forEach(([k]) => localStorage.removeItem(k));
      localStorage.setItem(ck, value);
    } catch { /* give up quietly; the page still works without saving */ }
  }
}
async function getJSON(url, cacheId) {
  const ck = cacheId && 'rooted:' + cacheId;
  const saved = ck && readSaved(ck);
  if (saved) return saved;
  const res = await fetch(url).catch(() => { throw new Error('offline'); });  // no internet, or the live site can't be reached
  if (res.status === 403) throw new Error('locked');  // the Worker says: not on Perenual's free plan
  if (res.status === 429) throw new Error(/upgrade/i.test(await res.text().catch(() => '')) ? 'locked' : 'quota');  // 429 + "Please Upgrade Plan" = not on the free plan
  if (url.startsWith(API) && (res.status === 404 || res.status === 503)) throw new Error('nokey');  // Worker missing or has no key
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (ck) save(ck, data);
  return data;
}
const isSaved = cacheId => !!readSaved('rooted:' + cacheId);
function perenual(path, params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null));
  const id = `${path}?${qs}`;  // cache id leaves the key out
  return getJSON(`${API}${path}?${qs}`, id);
}

/* ---------- plant data ---------- */
const search = params => perenual('/v2/species-list', params);
// Plants above #3000 aren't on Perenual's free plan. The Worker answers those from its built-in list,
// or says "locked" (403) without spending a request, so the page just asks it.
const details = id => perenual(`/v2/species/details/${id}`);

// Quota or no key: reuse plants saved from earlier searches (same filters).
// Perenual's docs say "sun-part_shade" for bright light, but it returns almost nothing; "part_sun" is what works
const SUN_WORDS = { full_shade: ['full shade'], part_shade: ['part shade'], part_sun: ['part sun/part shade', 'part sun', 'sun-part shade'], full_sun: ['full sun'] };
function savedPlants(q) {
  const lists = [], info = new Map(), toxic = new Set();
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith('rooted:/v2/species')) continue;
    const data = readSaved(k);
    if (!data) continue;
    if (k.startsWith('rooted:/v2/species/details/')) { info.set(data.id, data); continue; }
    const from = new URLSearchParams(k.split('?')[1] || '');
    if (from.get('poisonous') === '1') (data.data || []).forEach(p => toxic.add(p.id));
    lists.push({ from, plants: data.data || [] });
  }
  const fits = (p, from) => {
    const d = info.get(p.id), same = k => from?.get(k) === String(q[k]);
    const names = [p.common_name, ...list(p.scientific_name), ...list(p.other_name)].join(' ').toLowerCase();
    if (q.q && !same('q') && !names.includes(q.q.toLowerCase())) return false;
    if (q.sunlight && !same('sunlight') && !list((d || p).sunlight).some(x => SUN_WORDS[q.sunlight]?.includes(x.toLowerCase()))) return false;
    if (q.watering && !same('watering') && String((d || p).watering).toLowerCase() !== q.watering) return false;
    if (q.indoor && !same('indoor') && !(d && (q.indoor === 'false' ? !d.indoor : d.indoor))) return false;
    if (q.hardiness && !same('hardiness') && !(d?.hardiness && +d.hardiness.min <= q.hardiness && q.hardiness <= +d.hardiness.max)) return false;
    if (q.poisonous === 0 && (toxic.has(p.id) || d?.poisonous_to_pets || d?.poisonous_to_humans)) return false;
    return true;
  };
  const found = new Map();
  lists.forEach(({ from, plants }) => plants.forEach(p => { if (!found.has(p.id) && fits(p, from)) found.set(p.id, p); }));
  info.forEach(d => { if (!found.has(d.id) && fits(d, null)) found.set(d.id, d); });
  return [...found.values()];
}
async function careGuide(id) {
  const g = await perenual('/species-care-guide-list', { species_id: id });
  return g.data?.[0]?.section || [];
}

/* ---------- location → hardiness zone ---------- */
async function zoneFor(lat, lon) {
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
// turn coordinates into a place name, e.g. "St. Louis, Missouri" (free, no key; falls back to "Your area")
async function placeName(lat, lon) {
  try {
    const d = await getJSON(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
    const city = d.city || d.locality;
    return [city, d.principalSubdivision || d.countryName].filter(Boolean).join(', ') || 'Your area';
  } catch { return 'Your area'; }
}
$('#useLoc').addEventListener('click', () => {
  if (!navigator.geolocation) { $('#zone').textContent = "This browser can't share your location. Type a city instead."; return; }
  $('#zone').textContent = 'Asking for your location…';
  navigator.geolocation.getCurrentPosition(
    async p => {
      const lat = p.coords.latitude.toFixed(2), lon = p.coords.longitude.toFixed(2);
      $('#zone').textContent = 'Finding your city…';
      setLocation(lat, lon, await placeName(lat, lon));
    },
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
// iNat photo by scientific name; fall back to genus if species missing or renamed.
async function inatPhoto(sci) {
  const name = sci.replace(/'.*?'/g, '').replace(/\s+(var\.|subsp\.|ssp\.|f\.)\s.*$/, '').trim();  // drop cultivars and varieties
  if (!name) return null;
  const photoFor = async (q, rank) => {
    const r = await getJSON(`https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(q)}&per_page=5${rank ? `&rank=${rank}` : ''}`, `inat-photo-${q}-${rank || ''}`);
    return (r.results || []).find(t => t.default_photo)?.default_photo.medium_url || null;
  };
  try {
    const genus = name.split(/\s+/)[0];
    return await photoFor(name) || (genus !== name ? await photoFor(genus, 'genus') : null);
  } catch { return null; }
}
function fillPhoto(holder, sci, cls = '') {
  inatPhoto(sci).then(url => {
    if (url) holder.outerHTML = `<img src="${esc(url)}" alt="" loading="lazy"${cls ? ` class="${cls}"` : ''}>`;
  });
}

/* ---------- my garden ---------- */
const icon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PLUS = icon('<path d="M12 6v12M6 12h12"/>');
const CHECK = icon('<path d="m5 12.5 4.5 4.5L19 7.5"/>');
const CROSS = icon('<path d="M7 7l10 10M17 7 7 17"/>');
// Add/remove garden toggle for getPlant().
function wireGarden(b, getPlant) {
  b.sync = () => {
    const p = getPlant(), on = !!p && inGarden(p);
    b.classList.toggle('on', on);
    b.innerHTML = on ? `<span class="is"><i>${CHECK}</i>In your garden</span><span class="rm"><i>${CROSS}</i>Remove</span>` : `<i>${PLUS}</i>Add to garden`;
    b.setAttribute('aria-label', on ? 'In your garden. Click to remove' : 'Add to my garden');
  };
  b.addEventListener('click', () => {
    const p = getPlant();
    if (!p) return;
    if (inGarden(p)) removePlant(plantKey(p));
    else if (savePlant(p)) { keepPhoto(p); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop', 'just'); }  // little bounce when added; "just" keeps "Remove" hidden until the mouse leaves
    b.sync();
  });
  b.addEventListener('mouseleave', () => b.classList.remove('just'));
  b.sync();
  return b;
}
// Perenual photos expire ~24h — replace with iNat.
function keepPhoto(p) {
  const swap = () => inatPhoto(p.sci || p.name || '').then(url => { if (url && inGarden(p)) savePlant({ id: p.id, sci: p.sci, name: p.name, photo: url }); });
  if (ourCopy(p.photo)) { const t = new Image(); t.onerror = swap; t.src = p.photo; return; }  // permanent copy: keep it if it loads
  if (!p.photo || p.photo.includes('perenual')) swap();  // raw Perenual links expire after a day
}
// a photo that fails to load (e.g. a copy the Worker never got to save) falls back to iNaturalist
function photoFallback(img, sci) {
  img?.addEventListener('error', () => {
    const slot = document.createElement('div');
    slot.className = img.closest('.card') ? 'noimg' : 'photo-slot';
    if (slot.className === 'noimg') slot.innerHTML = LEAF;
    img.replaceWith(slot);
    if (sci) fillPhoto(slot, sci);
  }, { once: true });
}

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
  else photoFallback(b.querySelector('img'), list(p.scientific_name)[0] || p.common_name);
  b.addEventListener('click', () => openPlant(p.id, { name, sci: list(p.scientific_name)[0], photo: b.querySelector('img')?.src,
    watering: clean(p.watering), sunlight: list(p.sunlight), cycle: clean(p.cycle) }));
  return b;
}

// Perenual ignores poisonous=0; exclude IDs from a poisonous=1 search instead.
const toxicLists = new Map();
function toxicIds(choices) {
  const key = JSON.stringify(choices);
  if (!toxicLists.has(key)) toxicLists.set(key, (async () => {
    const ids = new Set();
    for (let page = 1, last = 1; page <= Math.min(last, 5); page++) {  // at most 5 pages (150 plants)
      const r = await search({ ...choices, poisonous: 1, page });
      (r.data || []).forEach(p => ids.add(p.id));
      last = r.last_page || 1;
    }
    return ids;
  })());
  return toxicLists.get(key);
}
async function fetchPage(choices, page) {
  const { poisonous, ...rest } = choices;
  if (poisonous !== 0) return search({ ...choices, page });
  const [res, toxic] = await Promise.all([search({ ...rest, page }), toxicIds(rest)]);
  return { ...res, data: (res.data || []).filter(p => !toxic.has(p.id)) };
}

let query = {}, relaxed = [], activeBtn = null, waiting = [], lastPage = 1;
const RELAX_ORDER = [['watering', 'watering'], ['sunlight', 'sunlight'], ['hardiness', 'your growing zone'], ['indoor', 'indoor/outdoor']];
async function load() {
  activeBtn.disabled = more.disabled = true;
  setStatus('Looking for plants…');
  try {
    let res = await fetchPage(query, page);
    while (page === 1 && !res.data?.length) {
      const next = RELAX_ORDER.find(([k]) => query[k]);
      if (!next) break;
      query = { ...query, [next[0]]: '' };
      relaxed.push(next[1]);
      setStatus(`No exact matches, loosening ${next[1]}…`);
      res = await fetchPage(query, page);
    }
    waiting.push(...(res.data || []));
    lastPage = res.last_page || 1;
    showBatch();
    const shown = results.children.length;
    const note = relaxed.length ? ` No plant matched everything, so we ignored ${relaxed.join(' and ')}. These are the closest matches.` : '';
    setStatus(shown ? `Showing ${shown} plant${shown === 1 ? '' : 's'}.${note}`
      : (query.q ? `No plants called "${query.q}" found. Try a shorter or different name.` : 'No plants found. Try different choices.'), !shown);
  } catch (err) {
    const blocked = ['quota', 'nokey', 'offline'].includes(err.message);
    if (blocked && page === 1) {  // fall back to plants saved from earlier searches
      waiting = savedPlants(query); lastPage = page; showBatch();
      const why = { quota: "Perenual's daily limit is used up (100 requests a day)", nokey: "The plant database isn't set up here (no Perenual key)",
        offline: "Couldn't reach the plant database" }[err.message];
      const n = results.children.length + waiting.length;
      setStatus(n ? `${why}, so these are ${n} matching plant${n === 1 ? '' : 's'} saved from earlier searches.`
        : `${why}, and no saved plants match these choices yet. ${err.message === 'quota' ? 'New searches will work again tomorrow.' : 'Check your connection and try again.'}`, true);
    } else {
      setStatus(err.message === 'quota' ? "Perenual's daily limit is used up. More plants will load again tomorrow."
        : "Couldn't reach the plant database. Check your connection and try again.", true);
    }
  } finally {
    activeBtn.disabled = more.disabled = false;
  }
}
// show three rows of cards at a time (however many cards fit across the screen)
function showBatch() {
  const cols = Math.max(1, Math.floor((results.clientWidth + 16) / (220 + 16)));  // matches the grid's 220px min card width + 16px gap
  waiting.splice(0, cols * 3).forEach(p => results.append(card(p)));
  more.hidden = !waiting.length && page >= lastPage;
}
function startSearch(section, btn, newQuery) {
  section.append(statusEl, results, more);  // show results right under this search
  query = newQuery; relaxed = []; activeBtn = btn; page = 1; waiting = []; lastPage = 1;
  results.replaceChildren(); load();
}
form.addEventListener('submit', e => {
  e.preventDefault();
  const prefs = { place: '', sunlight: '', watering: '', ...Object.fromEntries(new FormData(form)) };
  startSearch($('#prefsMode'), form.querySelector('.primary'), {
    sunlight: prefs.sunlight,
    watering: prefs.watering,
    poisonous: prefs.petsafe ? 0 : '',
    indoor: prefs.place === 'indoor' ? 1 : prefs.place === 'outdoor' ? 'false' : '', // Perenual ignores indoor=0 but honours indoor=false
    hardiness: prefs.place !== 'indoor' && zone ? zone : '',
  });
});
$('#nameForm').addEventListener('submit', e => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (q) startSearch($('#nameSearch'), $('#nameForm .primary'), { q });
});
more.addEventListener('click', () => {
  if (waiting.length) {  // plants already fetched: just show the next rows
    showBatch();
    setStatus(statusEl.textContent.replace(/Showing \d+ plants?/, `Showing ${results.children.length} plants`));
  } else { page++; load(); }
});

/* ---------- plant detail ---------- */
let openToken = 0;
async function openPlant(id, known = {}) {
  const token = ++openToken;  // if another plant is opened meanwhile, ignore this one's late answers
  const header = (name, sci, photo) => `<div class="photo-wrap">${photo ? `<img src="${esc(photo)}" alt="">` : '<div class="photo-slot"></div>'}</div>
    <div class="inner"><h2>${esc(name || '')}</h2><p class="sci">${esc(sci || '')}</p><div class="more-info"><p class="loading">Loading details…</p></div></div>`;
  const plant = { id, name: known.name, sci: known.sci, photo: known.photo, watering: known.watering, sunlight: known.sunlight, cycle: known.cycle };
  const gardenBtn = wireGarden(Object.assign(document.createElement('button'), { type: 'button', className: 'garden-btn' }), () => plant);
  const showHeader = (...a) => { detailBody.innerHTML = header(...a); detailBody.querySelector('.photo-wrap').append(gardenBtn); photoFallback(detailBody.querySelector('.photo-wrap > img'), a[1]); };
  showHeader(known.name, known.sci, known.photo);
  dialog.showModal();
  dialog.scrollTop = 0;
  try {
    const d = await details(id);
    if (token !== openToken) return;
    const name = d.common_name + (clean(d.cultivar) ? ` ‘${d.cultivar}’` : '');
    const sci = list(d.scientific_name).join(', ');
    if (!known.name) showHeader(name, sci, clean(d.default_image?.medium_url));
    Object.assign(plant, {
      name: plant.name || name, sci: plant.sci || list(d.scientific_name)[0], photo: plant.photo || clean(d.default_image?.medium_url),
      watering: clean(d.watering), sunlight: list(d.sunlight), cycle: clean(d.cycle), indoor: d.indoor, care: careOf(d),
      petSafe: d.poisonous_to_pets == null ? null : !d.poisonous_to_pets,
    });
    if (inGarden(plant)) { savePlant(plant); keepPhoto(plant); }  // saved before details loaded: fill them in
    const yes = v => v ? 'Yes' : 'No';
    const facts = [
      ['Cycle', clean(d.cycle)], ['Watering', waterWords(clean(d.watering))], ['Light', list(d.sunlight).map(lightWords).join(', ')],
      ['Care level', careOf(d)], ['Growth rate', clean(d.growth_rate)],
      ['Hardiness zone', d.hardiness?.min && (d.hardiness.min === d.hardiness.max ? d.hardiness.min : `${d.hardiness.min}–${d.hardiness.max}`)],
      ['Indoor', d.indoor != null && yes(d.indoor)], ['Safe for pets', d.poisonous_to_pets != null && yes(!d.poisonous_to_pets)],
      ['Soil', list(d.soil).join(', ')], ['Flowers', d.flowers != null && yes(d.flowers)],
    ].filter(([, v]) => v);
    const aka = list(d.other_name);
    detailBody.querySelector('.more-info').innerHTML = `
      ${aka.length ? `<p class="aka">Also known as ${esc(aka.join(', '))}</p>` : ''}
      ${clean(d.description) ? `<p>${esc(d.description)}</p>` : ''}
      <dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <div class="guide"></div>`;
    const slot = detailBody.querySelector('.photo-slot');  // no photo yet: try iNaturalist
    if (slot) fillPhoto(slot, list(d.scientific_name)[0] || d.common_name);
    const guideBox = detailBody.querySelector('.guide');
    const showTips = () => {
      guideBox.innerHTML = '<p class="loading">Loading care tips…</p>';
      careGuide(id).then(guide => {
        if (token !== openToken) return;
        guideBox.innerHTML = guide.length ? guide.map(g => `<h3>${esc(g.type)}</h3><p>${esc(g.description)}</p>`).join('')
          : '<p class="loading">No extra care tips for this plant.</p>';
      }).catch(err => {
        if (token === openToken) guideBox.innerHTML = `<p class="loading">${err.message === 'quota' ? "Perenual's daily limit is used up; try again tomorrow."
          : err.message === 'locked' ? "Care tips for this plant aren't included in Perenual's free plan." : "Couldn't load care tips."}</p>`;
      });
    };
    if (isSaved(`/species-care-guide-list?species_id=${id}`)) showTips();
    else {
      guideBox.innerHTML = '<button type="button" class="ghost tips-btn">Show care tips</button>';
      guideBox.querySelector('button').addEventListener('click', showTips);
    }
  } catch (err) {
    if (token !== openToken) return;
    if (err.message === 'locked') {  // not on the free plan: show what the search list already told us
      const facts = [['Cycle', known.cycle], ['Watering', waterWords(known.watering)], ['Light', (known.sunlight || []).map(lightWords).join(', ')]].filter(([, v]) => v);
      detailBody.querySelector('.more-info').innerHTML = `${facts.length ? `<dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
        <p class="loading">Full details and care tips for this plant aren't included in Perenual's free plan.</p>`;
      const slot = detailBody.querySelector('.photo-slot');
      if (slot && known.sci) fillPhoto(slot, known.sci);
      return;
    }
    detailBody.querySelector('.more-info').innerHTML = `<p>${err.message === 'quota'
      ? "Perenual's daily limit is used up. Try this plant again tomorrow." : "Couldn't load this plant's details. Try again."}</p>`;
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

/* ---------- native plants (iNaturalist) ---------- */
let natives = [], nativePlace = '', shown = new Set(), picked = null;
const pickGarden = wireGarden($('#pickGarden'), () => picked);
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
  pick.querySelector('.pick-img').innerHTML = `<div class="photo-wrap"><img src="${esc(t.default_photo.medium_url)}" alt="${esc(t.preferred_common_name || t.name)}"></div>` +
    `<small>${esc(t.default_photo.attribution)}</small>`;
  pick.querySelector('.blurb').textContent = '';
  btn.disabled = false;
  pick.dataset.sci = t.name;
  picked = { name: t.preferred_common_name || t.name, sci: t.name, photo: t.default_photo.medium_url, native: nativePlace };
  pick.querySelector('.photo-wrap').append(pickGarden);  // the button sits on the photo
  pickGarden.hidden = false; pickGarden.sync();
  try {  // short Wikipedia summary that iNaturalist keeps for each species
    const info = await getJSON(`https://api.inaturalist.org/v1/taxa/${t.id}`, `inat-taxon-${t.id}`);
    const html = info.results?.[0]?.wikipedia_summary || '';
    let text = new DOMParser().parseFromString(html, 'text/html').body.textContent.trim();
    if (text.replace(/[.\s…]/g, '').length < 20) {  // iNaturalist sometimes only has "..." here: ask Wikipedia itself
      const page = decodeURIComponent((info.results?.[0]?.wikipedia_url || '').split('/wiki/')[1] || t.name).replace(/ /g, '_');
      const wiki = await getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(page)}`, `wiki-${page}`).catch(() => null);
      text = wiki?.type === 'standard' ? (wiki.extract || '').trim() : '';
    }
    if (pick.dataset.sci !== t.name) return;
    pick.querySelector('.blurb').textContent = text.length > 360 ? text.slice(0, 360).replace(/\s\S*$/, '') + '…' : text;
    if (text.length > 20) picked.about = pick.querySelector('.blurb').textContent;
    if (inGarden(picked)) savePlant(picked);
  } catch { /* summary is optional */ }
}
$('#again').addEventListener('click', spin);
$('#careInfo').addEventListener('click', async () => {
  // find the same species in Perenual for watering / sunlight / care details
  const sci = $('#pick').dataset.sci, btn = $('#careInfo');
  btn.disabled = true;
  try {
    const res = await perenual('/v2/species-list', { q: sci });
    const match = res.data?.[0];
    if (match) openPlant(match.id);
    else {
      detailBody.innerHTML = `<div class="inner"><h2>${esc($('#pick h3').textContent)}</h2><p class="sci">${esc(sci)}</p><p>Perenual doesn't have care details for this one yet. Native plants usually do well with little extra care once settled.</p></div>`;
      dialog.showModal();
    }
  } catch (err) { setStatus(err.message === 'quota' ? "Perenual's daily limit is used up. Try again tomorrow." : "Couldn't reach Perenual.", true); }
  btn.disabled = false;
});

/* ---------- hero callout lines ---------- */
function drawLeaders() {
  const art = $('.hero-art'), svg = art.querySelector('.leaders');
  const k = 480 / art.clientWidth;  // page pixels → picture units
  svg.innerHTML = [...art.querySelectorAll('.tag')].map(t => {
    const ax = +t.dataset.ax, ay = +t.dataset.ay;
    const w = t.offsetWidth * k, h = t.offsetHeight * k;
    const cx = t.offsetLeft * k, cy = t.offsetTop * k + 70; // picture starts at y=70 (viewBox)
    const left = cx - w / 2, right = cx + w / 2;
    const dir = ax < cx ? -1 : 1, ex = dir < 0 ? left : right, kink = ex + dir * 14;
    return `<path d="M${ax} ${ay}L${kink.toFixed(1)} ${cy.toFixed(1)}L${ex.toFixed(1)} ${cy.toFixed(1)}" pathLength="1"/>` +
           `<circle cx="${ax}" cy="${ay}" r="3.5"/>`;
  }).join('');
}
drawLeaders();
document.fonts?.ready.then(drawLeaders);  // label widths change once the font loads
window.addEventListener('resize', drawLeaders);

/* ---------- clearable radios ---------- */
const lastPicked = {};
form.querySelectorAll('input[type=radio]').forEach(r => r.addEventListener('click', () => {
  if (lastPicked[r.name] === r) { r.checked = false; lastPicked[r.name] = null; }
  else lastPicked[r.name] = r;
}));

/* ---------- in-page nav ---------- */
document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const target = document.querySelector(a.getAttribute('href'));
  if (!target) return;
  e.preventDefault();
  target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  history.replaceState(null, '', a.getAttribute('href'));
}));

/* ---------- back to home ---------- */
document.querySelectorAll('a[href="index.html"], a[href="garden.html"]').forEach(a => a.addEventListener('click', e => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  document.body.classList.add('leaving');
  setTimeout(() => { location.href = a.href; }, 500);
}));
window.addEventListener('pageshow', () => document.body.classList.remove('leaving'));


