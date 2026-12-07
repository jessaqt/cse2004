import { getGarden, savePlant, removePlant, restorePlant, lightWords, waterWords } from './garden-store.js';

const API = 'https://perenual.com/api';
let KEY = '';  // only needed if you ask for care tips that weren't loaded before
try { ({ PERENUAL_KEY: KEY } = await import('./config.js')); } catch { /* no config.js */ }

const $ = s => document.querySelector(s);
const grid = $('#plants'), empty = $('#empty'), count = $('#count');
const dialog = $('#detail'), detailBody = $('#detailBody'), toast = $('#toast');

const LEAF = '<svg viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M22 39V22"/><path d="M22 24c0-6.5-4.5-10.5-11.5-10.5 0 6.5 4.5 10.5 11.5 10.5Z"/><path d="M22 20c0-7 4.5-11 11.5-11 0 7-4.5 11-11.5 11Z"/></svg>';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clean = v => (typeof v === 'string' && (v.includes('Upgrade Plans') || v.includes('upgrade_access'))) ? null : v;
const list = v => (Array.isArray(v) ? v : v ? [v] : []).map(clean).filter(Boolean);
const day = iso => iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';

// Perenual answers that Find Plants already saved (same "rooted:" cache), so opening a plant here costs nothing
function cached(path) {
  try { return JSON.parse(localStorage.getItem('rooted:' + path))?.data || null; } catch { return null; }
}

/* ---------- the garden ---------- */
const tagsOf = p => [
  p.native && 'Native', lightWords(list(p.sunlight)[0]), waterWords(clean(p.watering)), p.indoor && 'Indoor', clean(p.cycle),
].filter(Boolean);

function card(p) {
  const el = document.createElement('article');
  el.className = 'card glass g-card';
  el.innerHTML = `<button type="button" class="open">
      ${p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy">` : `<div class="noimg">${LEAF}</div>`}
      <div class="txt"><h3>${esc(p.name || p.sci)}</h3><i>${esc(p.sci)}</i>
        <div class="tags">${tagsOf(p).map(t => `<span${t === 'Native' ? ' class="tag-native"' : ''}>${esc(t)}</span>`).join('')}</div>
        <small class="added">Added ${esc(day(p.added))}</small></div>
    </button>
    <button type="button" class="remove" aria-label="Remove ${esc(p.name || p.sci)} from your garden" title="Remove">×</button>`;
  const img = el.querySelector('img');
  if (!p.photo || p.photo.includes('perenual.com')) refreshPhoto(p, el);  // old Perenual links expire
  else img.addEventListener('error', () => refreshPhoto(p, el), { once: true });
  el.querySelector('.open').addEventListener('click', () => openPlant(p));
  el.querySelector('.remove').addEventListener('click', () => remove(p, el));
  return el;
}

function render() {
  const plants = getGarden();
  grid.replaceChildren(...plants.map(card));
  empty.hidden = plants.length > 0;
  $('.find-more').hidden = !plants.length;  // the empty message has its own button
  count.textContent = plants.length
    ? `${plants.length} plant${plants.length === 1 ? '' : 's'} growing here. Tap one for its care info.`
    : '';
}

// get a lasting photo from iNaturalist (falls back to the genus) and remember it in the garden
async function refreshPhoto(p, el) {
  const name = (p.sci || '').replace(/'.*?'/g, '').replace(/\s+(var\.|subsp\.|ssp\.|f\.)\s.*$/, '').trim();
  if (!name) return;
  const photoFor = async (q, rank) => {
    const r = await fetch(`https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(q)}&per_page=5${rank ? `&rank=${rank}` : ''}`).then(r => r.json());
    return (r.results || []).find(t => t.default_photo)?.default_photo.medium_url || null;
  };
  try {
    const genus = name.split(/\s+/)[0];
    const url = await photoFor(name) || (genus !== name ? await photoFor(genus, 'genus') : null);
    if (!url) return;
    savePlant({ id: p.id, sci: p.sci, name: p.name, photo: url });
    p.photo = url;
    el.querySelector('.open > img, .open > .noimg').outerHTML = `<img src="${esc(url)}" alt="" loading="lazy">`;
  } catch { /* keep the leaf placeholder */ }
}

/* ---------- remove + undo ---------- */
let undoTimer;
function remove(p, el) {
  const index = getGarden().findIndex(g => g.key === p.key);
  removePlant(p.key);
  el.classList.add('going');
  setTimeout(render, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 250);
  toast.querySelector('span').textContent = `Removed ${p.name || p.sci}.`;
  toast.hidden = false;
  toast.querySelector('.undo').onclick = () => { restorePlant(p, index); toast.hidden = true; render(); };
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { toast.hidden = true; }, 6000);
}

/* ---------- care info popup ---------- */
// Uses what was saved with the plant plus any Perenual answers already cached. It only asks
// Perenual (1 of the 100 daily requests) if you press "Load care tips".
function openPlant(p) {
  const d = p.id ? cached(`/v2/species/details/${p.id}?`) : null;
  const yes = v => v ? 'Yes' : 'No';
  const pick = (a, b) => a ?? b;
  const facts = [
    ['Cycle', clean(pick(d?.cycle, p.cycle))],
    ['Watering', waterWords(clean(pick(d?.watering, p.watering)))],
    ['Light', list(pick(d?.sunlight, p.sunlight)).map(lightWords).join(', ')],
    ['Care level', p.care],
    ['Growth rate', clean(d?.growth_rate)],
    ['Hardiness zone', d?.hardiness?.min && (d.hardiness.min === d.hardiness.max ? d.hardiness.min : `${d.hardiness.min}–${d.hardiness.max}`)],
    ['Indoor', p.indoor != null && yes(p.indoor)],
    ['Safe for pets', p.petSafe != null && yes(p.petSafe)],
    ['Soil', list(d?.soil).join(', ')],
    ['Added', day(p.added)],
  ].filter(([, v]) => v);
  const about = clean(d?.description) || p.about;
  detailBody.innerHTML = `${p.photo ? `<img src="${esc(p.photo)}" alt="">` : ''}
    <div class="inner"><h2>${esc(p.name || p.sci)}</h2><p class="sci">${esc(p.sci)}</p>
      ${p.native ? `<p class="native-note">Native near ${esc(p.native)}</p>` : ''}
      ${about ? `<p>${esc(about)}</p>` : ''}
      <dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <div class="guide"></div></div>`;
  dialog.showModal();
  dialog.scrollTop = 0;

  const guideBox = detailBody.querySelector('.guide');
  if (!p.id) {
    guideBox.innerHTML = '<p class="loading">Native plants usually do well with little extra care once they settle in.</p>';
    return;
  }
  const tipsPath = `/species-care-guide-list?species_id=${p.id}`;
  const showTips = data => {
    const guide = data?.data?.[0]?.section || [];
    guideBox.innerHTML = guide.length ? guide.map(g => `<h3>${esc(g.type)}</h3><p>${esc(g.description)}</p>`).join('')
      : '<p class="loading">No extra care tips for this plant.</p>';
  };
  const saved = cached(tipsPath);
  if (saved) return showTips(saved);
  guideBox.innerHTML = `<button type="button" class="ghost tips-btn">Load care tips</button>
    <p class="hint">Uses 1 of today's 100 plant-database lookups.</p>`;
  guideBox.querySelector('button').addEventListener('click', async () => {
    guideBox.innerHTML = '<p class="loading">Loading care tips…</p>';
    try { showTips(await askPerenual(tipsPath)); }
    catch (err) {
      guideBox.innerHTML = `<p class="loading">${err.message === 'quota' ? "Perenual's daily limit is used up; try again tomorrow."
        : err.message === 'nokey' ? 'No Perenual key found in js/config.js.' : "Couldn't load care tips. Check your connection."}</p>`;
    }
  });
}

// one Perenual request, saved in the same cache Find Plants uses
async function askPerenual(path) {
  if (!KEY) throw new Error('nokey');
  try {  // keep the shared daily counter honest
    const today = new Date().toDateString(), c = JSON.parse(localStorage.getItem('rooted-count') || '{}');
    localStorage.setItem('rooted-count', JSON.stringify({ day: today, n: c.day === today ? c.n + 1 : 1 }));
  } catch { /* storage blocked */ }
  const res = await fetch(`${API}${path}&key=${encodeURIComponent(KEY)}`);
  if (res.status === 429) throw new Error('quota');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  try { localStorage.setItem('rooted:' + path, JSON.stringify({ t: Date.now(), data })); } catch { /* full: fine */ }
  return data;
}
dialog.querySelector('.close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

/* ---------- page transitions ---------- */
document.querySelectorAll('a[href="index.html"], a[href="find.html"]').forEach(a => a.addEventListener('click', e => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  document.body.classList.add('leaving');
  setTimeout(() => { location.href = a.href; }, 500);
}));
render();
window.addEventListener('pageshow', e => { document.body.classList.remove('leaving'); if (e.persisted) render(); });  // back button: show fresh list
window.addEventListener('storage', e => { if (e.key === 'rooted-garden') render(); });  // changed in another tab
