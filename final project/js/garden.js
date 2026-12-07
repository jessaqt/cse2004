import { photosFor, addPhoto, updatePhoto, deletePhoto, deletePhotosExcept, shrink } from './photo-store.js';
import { getGarden, savePlant, removePlant, restorePlant, updatePlant, waterEvery, lightWords, waterWords } from './garden-store.js';

// same as Find Plants: config.js key locally, our Cloudflare function (which holds the key) when live
let KEY = '';
try { ({ PERENUAL_KEY: KEY } = await import('./config.js')); } catch { /* no config.js: use the Cloudflare function */ }
const API = KEY ? 'https://perenual.com/api' : '/api/perenual';

const $ = s => document.querySelector(s);
const grid = $('#plants'), empty = $('#empty'), count = $('#count');
const dialog = $('#detail'), detailBody = $('#detailBody'), toast = $('#toast');

const LEAF = '<svg viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M22 39V22"/><path d="M22 24c0-6.5-4.5-10.5-11.5-10.5 0 6.5 4.5 10.5 11.5 10.5Z"/><path d="M22 20c0-7 4.5-11 11.5-11 0 7-4.5 11-11.5 11Z"/></svg>';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clean = v => (typeof v === 'string' && (v.includes('Upgrade Plans') || v.includes('upgrade_access'))) ? null : v;
const list = v => (Array.isArray(v) ? v : v ? [v] : []).map(clean).filter(Boolean);
const day = iso => iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
const DROP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5s6 6.4 6 10.9a6 6 0 0 1-12 0c0-4.5 6-10.9 6-10.9Z"/></svg>';

/* ---------- watering ---------- */
// whole calendar days since a date (0 = today), so "watered last night" counts as yesterday
const daysBetween = (from, to) => {
  const a = new Date(from), b = new Date(to);
  return Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
};
const daysSince = iso => daysBetween(iso, Date.now());
const ago = n => n === 0 ? 'Today' : n === 1 ? 'Yesterday' : `${n} days ago`;
const fullDay = iso => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const pad = n => String(n).padStart(2, '0');
const inputDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;  // YYYY-MM-DD in your time zone
const PENCIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>';
const lastWatered = p => p.waterings?.at(-1) || null;
// how many days until the next watering is due (0 or less = water now)
function dueIn(p) {
  const every = waterEvery(p) || 7;  // no info: check about once a week
  return every - daysSince(lastWatered(p) || p.added);
}
function waterStatus(p) {
  const last = lastWatered(p);
  if (dueIn(p) <= 0) return { due: true, text: 'Needs water' };
  if (!last) return { due: false, text: 'Not watered yet' };
  const n = daysSince(last);
  return { due: false, text: n === 0 ? 'Watered today' : n === 1 ? 'Watered yesterday' : `Watered ${n} days ago` };
}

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
        <small class="water${waterStatus(p).due ? ' due' : ''}">${DROP}${esc(waterStatus(p).text)}</small></div>
    </button>
    <button type="button" class="remove" aria-label="Remove ${esc(p.name || p.sci)} from your garden" title="Remove">×</button>`;
  photosFor(p.key).catch(() => []).then(mine => {
    if (mine.length) return setCover(el, urlOf(mine.at(-1)));  // your newest photo is the cover
    const img = el.querySelector('.open > img');
    if (!p.photo || p.photo.includes('perenual.com')) refreshPhoto(p, el);  // old Perenual links expire
    else img.addEventListener('error', () => refreshPhoto(p, el), { once: true });
  });
  el.querySelector('.open').addEventListener('click', () => openPlant(p));
  el.querySelector('.remove').addEventListener('click', () => remove(p, el));
  return el;
}

function render() {
  const plants = getGarden();
  // last tile in the grid: a spot for the next plant
  const addTile = Object.assign(document.createElement('a'), { className: 'add-tile', href: 'find.html' });
  addTile.innerHTML = '<span class="plus" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span><strong>Find more plants</strong>';
  grid.replaceChildren(...plants.map(card), ...(plants.length ? [addTile] : []));
  empty.hidden = plants.length > 0;
  const thirsty = plants.filter(p => dueIn(p) <= 0).length;
  count.textContent = plants.length
    ? `${plants.length} plant${plants.length === 1 ? '' : 's'} growing here.` +
      (thirsty ? ` ${thirsty} need${thirsty === 1 ? 's' : ''} water.` : ' Tap one to log watering or add notes.')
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
    setCover(el, url);
  } catch { /* keep the leaf placeholder */ }
}

function setCover(el, url) {
  el.querySelector('.open > img, .open > .noimg').outerHTML = `<img src="${esc(url)}" alt="" loading="lazy">`;
}
// one reusable link per stored photo
const urls = new Map();
const urlOf = ph => { if (!urls.has(ph.id)) urls.set(ph.id, URL.createObjectURL(ph.blob)); return urls.get(ph.id); };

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
  undoTimer = setTimeout(() => { toast.hidden = true; cleanPhotos(); }, 6000);  // too late to undo: drop its photos
}

/* ---------- your plant popup ---------- */
// All about your own plant: how long you've had it, watering, notes. Care basics come from what was saved
// with the plant plus any cached Perenual answers; Perenual is only asked if you press "Load care tips".
function openPlant(p) {
  const d = p.id ? cached(`/v2/species/details/${p.id}?`) : null;
  const yes = v => v ? 'Yes' : 'No';
  const pick = (a, b) => a ?? b;
  const facts = [
    ['Watering', waterWords(clean(pick(d?.watering, p.watering)))],
    ['Light', list(pick(d?.sunlight, p.sunlight)).map(lightWords).join(', ')],
    ['Care level', p.care],
    ['Indoor', p.indoor != null && yes(p.indoor)],
    ['Safe for pets', p.petSafe != null && yes(p.petSafe)],
    ['Hardiness zone', d?.hardiness?.min && (d.hardiness.min === d.hardiness.max ? d.hardiness.min : `${d.hardiness.min}–${d.hardiness.max}`)],
    ['Cycle', clean(pick(d?.cycle, p.cycle))],
  ].filter(([, v]) => v);
  detailBody.innerHTML = `${p.photo ? `<img src="${esc(p.photo)}" alt="">` : ''}
    <div class="inner"><h2>${esc(p.name || p.sci)}</h2><p class="sci">${esc(p.sci)}</p>
      ${p.native ? `<p class="native-note">Native near ${esc(p.native)}</p>` : ''}
      <section class="mine" aria-label="Your plant">
        <div class="stats"></div>
        <button type="button" class="water-btn"></button>
        <label class="notes"><span>My notes</span>
          <textarea rows="3" placeholder="Where it lives, when you repotted it, how it's doing…">${esc(p.notes || '')}</textarea></label>
        <div class="growth"><span class="label">Growth photos</span><div class="strip"></div></div>
      </section>
      ${facts.length ? `<h3 class="sub">Care basics</h3><dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
      <div class="guide"></div></div>`;
  dialog.showModal();
  dialog.scrollTop = 0;

  // how long you've had it + watering
  const stats = detailBody.querySelector('.stats'), waterBtn = detailBody.querySelector('.water-btn');
  const showWater = () => {
    const last = lastWatered(p), due = dueIn(p), every = waterEvery(p);
    stats.innerHTML = `
      <div class="since"><span>Had it since</span>
        <b><button type="button" class="edit-day" title="Change the date">${esc(fullDay(p.added))}${PENCIL}</button>
        <input type="date" value="${inputDay(new Date(p.added))}" max="${inputDay(new Date())}" aria-label="Date you got this plant" hidden></b></div>
      <div><span>Last watered</span><b>${last ? ago(daysSince(last)) : 'Not yet'}</b>${last ? `<small>${esc(day(last))}</small>` : ''}</div>
      <div class="${due <= 0 ? 'due' : ''}"><span>Next water</span><b>${due <= 0 ? 'Now' : due === 1 ? 'Tomorrow' : `In ${due} days`}</b>
        <small>${every ? `about every ${every} days` : 'check the soil weekly'}</small></div>`;
    const today = last && daysSince(last) === 0;
    waterBtn.classList.toggle('on', !!today);
    waterBtn.innerHTML = today ? `${DROP}Watered today ✓` : `${DROP}I watered it today`;
    waterBtn.title = today ? 'Click to undo' : '';

    // change the "had it since" date (e.g. you've owned it longer than it's been saved here)
    const edit = stats.querySelector('.edit-day'), input = stats.querySelector('input[type=date]');
    edit.addEventListener('click', () => {
      edit.hidden = true; input.hidden = false; input.focus();
      try { input.showPicker(); } catch { /* older browsers: just type the date */ }
    });
    const done = () => {
      if (input.value) {
        const [y, m, dd] = input.value.split('-').map(Number);
        const picked = new Date(y, m - 1, dd, 12);  // midday, so time zones can't shift it a day
        if (picked <= new Date()) { p.added = picked.toISOString(); updatePlant(p.key, { added: p.added }); }
      }
      showWater();  // also updates "Next water" if it hasn't been watered yet
    };
    input.addEventListener('change', done);
    input.addEventListener('blur', done);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } if (e.key === 'Escape') { e.preventDefault(); input.value = ''; input.blur(); } });
  };
  waterBtn.addEventListener('click', () => {
    const log = [...(p.waterings || [])], last = log.at(-1);
    if (last && daysSince(last) === 0) log.pop();  // pressed again today: undo
    else log.push(new Date().toISOString());
    p.waterings = log.slice(-30);  // keep the last 30 waterings
    updatePlant(p.key, { waterings: p.waterings });
    showWater();
  });
  showWater();

  showGrowth(p);

  // notes save as you type
  let noteTimer;
  detailBody.querySelector('textarea').addEventListener('input', e => {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { p.notes = e.target.value; updatePlant(p.key, { notes: p.notes }); }, 300);
  });

  const guideBox = detailBody.querySelector('.guide');
  if (!p.id) return;  // native picks have no Perenual care guide
  const tipsPath = `/species-care-guide-list?species_id=${p.id}`;
  // care tips stay folded away behind a button; opening saved tips is free, new ones cost 1 request
  const showTips = data => {
    const guide = data?.data?.[0]?.section || [];
    guideBox.innerHTML = `<button type="button" class="ghost tips-btn" aria-expanded="true">Hide care tips</button>
      <div class="tips">${guide.length ? guide.map(g => `<h3>${esc(g.type)}</h3><p>${esc(g.description)}</p>`).join('')
        : '<p class="loading">No extra care tips for this plant.</p>'}</div>`;
    const btn = guideBox.querySelector('button'), tips = guideBox.querySelector('.tips');
    btn.addEventListener('click', () => {
      tips.hidden = !tips.hidden;
      btn.textContent = tips.hidden ? 'Show care tips' : 'Hide care tips';
      btn.setAttribute('aria-expanded', !tips.hidden);
    });
  };
  const saved = cached(tipsPath);
  guideBox.innerHTML = saved ? '<button type="button" class="ghost tips-btn" aria-expanded="false">Show care tips</button>'
    : `<button type="button" class="ghost tips-btn">Load care tips</button>
    <p class="hint">Uses 1 of today's 100 plant-database lookups.</p>`;
  guideBox.querySelector('button').addEventListener('click', async () => {
    if (saved) return showTips(saved);
    guideBox.innerHTML = '<p class="loading">Loading care tips…</p>';
    try { showTips(await askPerenual(tipsPath)); }
    catch (err) {
      guideBox.innerHTML = `<p class="loading">${err.message === 'quota' ? "Perenual's daily limit is used up; try again tomorrow."
        : err.message === 'nokey' ? "The plant database isn't set up here (no Perenual key)." : "Couldn't load care tips. Check your connection."}</p>`;
    }
  });
}

/* ---------- growth photos ---------- */
const CAMERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4Z"/><circle cx="12" cy="13" r="3.5"/></svg>';
let growth = [];  // photos of the plant that's open, oldest first

async function showGrowth(p) {
  const strip = detailBody.querySelector('.strip');
  if (!strip) return;
  try { growth = await photosFor(p.key); } catch { strip.innerHTML = '<p class="hint">Photos can\'t be saved in this browser.</p>'; return; }
  strip.innerHTML = growth.map((ph, i) => `<div class="shot-wrap"><button type="button" class="shot" data-i="${i}">
      <img src="${urlOf(ph)}" alt="${esc(p.name)} on ${esc(fullDay(ph.taken))}"></button>
      <span class="shot-day"><button type="button" class="edit-day" data-i="${i}" title="Change the date">${esc(fullDay(ph.taken))}${PENCIL}</button>
        <input type="date" data-i="${i}" value="${inputDay(new Date(ph.taken))}" max="${inputDay(new Date())}" aria-label="Date of this photo" hidden></span></div>`).join('') +
    `<label class="add-shot">${CAMERA}<span>${growth.length ? 'Add photo' : 'Add your first photo'}</span>
      <input type="file" accept="image/*" multiple hidden></label>`;
  strip.querySelectorAll('.shot').forEach(b => b.addEventListener('click', () => openViewer(p, +b.dataset.i)));
  // change a photo's date right under it (photos often get uploaded days after they were taken)
  strip.querySelectorAll('.edit-day').forEach(b => b.addEventListener('click', () => {
    const input = b.nextElementSibling;
    b.hidden = true; input.hidden = false; input.focus();
    try { input.showPicker(); } catch { /* older browsers: type it */ }
  }));
  strip.querySelectorAll('input[type=date]').forEach(input => {
    const done = async () => {
      if (input.dataset.done) return;
      input.dataset.done = 1;
      if (input.value) await setPhotoDay(growth[+input.dataset.i], input.value);
      showGrowth(p);
    };
    input.addEventListener('change', done);
    input.addEventListener('blur', done);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  });
  strip.querySelector('input[type=file]').addEventListener('change', async e => {
    const files = [...e.target.files];
    const add = strip.querySelector('.add-shot span');
    add.textContent = 'Saving…';
    for (const f of files) {
      try { await addPhoto(p.key, await shrink(f), Math.min(f.lastModified || Date.now(), Date.now())); }
      catch { add.textContent = "Couldn't save that photo"; }
    }
    await showGrowth(p);
    strip.scrollLeft = strip.scrollWidth;  // show the newest
  });
  // newest photo of yours becomes the big picture at the top
  const top = detailBody.querySelector(':scope > img');
  if (growth.length) {
    const url = urlOf(growth.at(-1));
    if (top) top.src = url; else detailBody.insertAdjacentHTML('afterbegin', `<img src="${url}" alt="">`);
  } else if (top && p.photo) top.src = p.photo;
}

// full-size view with arrows, date and delete
const viewer = $('#viewer');
let viewing = null;  // { p, i }
function openViewer(p, i) {
  viewing = { p, i };
  const ph = growth[i];
  viewer.querySelector('img').src = urlOf(ph);
  const date = viewer.querySelector('input[type=date]');
  date.value = inputDay(new Date(ph.taken)); date.max = inputDay(new Date());
  viewer.querySelector('.v-count').textContent = `${i + 1} of ${growth.length}`;
  viewer.querySelector('.prev').disabled = i === 0;
  viewer.querySelector('.next').disabled = i === growth.length - 1;
  viewer.hidden = false;
}
function closeViewer() { viewer.hidden = true; viewing = null; }
viewer.querySelector('.v-close').addEventListener('click', closeViewer);
viewer.querySelector('.prev').addEventListener('click', () => viewing && viewing.i > 0 && openViewer(viewing.p, viewing.i - 1));
viewer.querySelector('.next').addEventListener('click', () => viewing && viewing.i < growth.length - 1 && openViewer(viewing.p, viewing.i + 1));
viewer.addEventListener('click', e => { if (e.target === viewer) closeViewer(); });
dialog.addEventListener('keydown', e => {
  if (!viewing) return;
  if (e.key === 'ArrowLeft') viewer.querySelector('.prev').click();
  if (e.key === 'ArrowRight') viewer.querySelector('.next').click();
});
dialog.addEventListener('cancel', e => { if (viewing) { e.preventDefault(); closeViewer(); } });  // Esc closes the photo first
viewer.querySelector('input[type=date]').addEventListener('change', async e => {
  if (!viewing || !e.target.value) return;
  const ph = growth[viewing.i], { p } = viewing;
  await setPhotoDay(ph, e.target.value);
  await showGrowth(p);
  openViewer(p, growth.findIndex(g => g.id === ph.id));  // order may change
});
viewer.querySelector('.v-delete').addEventListener('click', async () => {
  if (!viewing || !confirm('Delete this photo? This can\'t be undone.')) return;
  const ph = growth[viewing.i], { p } = viewing;
  await deletePhoto(ph.id);
  URL.revokeObjectURL(urls.get(ph.id)); urls.delete(ph.id);
  closeViewer(); showGrowth(p);
});

async function setPhotoDay(ph, value) {
  const [y, m, d] = value.split('-').map(Number);
  ph.taken = Math.min(new Date(y, m - 1, d, 12).getTime(), Date.now());  // midday, so time zones can't shift it
  await updatePhoto(ph);
}

function cleanPhotos() { deletePhotosExcept(getGarden().map(g => g.key)).catch(() => {}); }

// one Perenual request, saved in the same cache Find Plants uses
async function askPerenual(path) {
  if (KEY) try {  // keep the shared daily counter honest
    const today = new Date().toDateString(), c = JSON.parse(localStorage.getItem('rooted-count') || '{}');
    localStorage.setItem('rooted-count', JSON.stringify({ day: today, n: c.day === today ? c.n + 1 : 1 }));
  } catch { /* storage blocked */ }
  const res = await fetch(`${API}${path}${KEY ? `&key=${encodeURIComponent(KEY)}` : ''}`);
  if (res.status === 429) throw new Error('quota');
  if (!KEY && (res.status === 404 || res.status === 503)) throw new Error('nokey');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  try { localStorage.setItem('rooted:' + path, JSON.stringify({ t: Date.now(), data })); } catch { /* full: fine */ }
  return data;
}
dialog.querySelector('.close').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => { closeViewer(); setTimeout(render, 350); });  // update watering status on the cards (after notes finish saving)
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

/* ---------- page transitions ---------- */
document.addEventListener('click', e => {  // works for links added later too, like the "Find more plants" tile
  const a = e.target.closest('a[href="index.html"], a[href="find.html"]');
  if (!a || matchMedia('(prefers-reduced-motion: reduce)').matches || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  document.body.classList.add('leaving');
  setTimeout(() => { location.href = a.href; }, 500);
});
render();
cleanPhotos();  // photos left behind by plants removed earlier
window.addEventListener('pageshow', e => { document.body.classList.remove('leaving'); if (e.persisted) render(); });  // back button: show fresh list
window.addEventListener('storage', e => { if (e.key === 'rooted-garden') render(); });  // changed in another tab
