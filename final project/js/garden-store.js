// My Garden storage, shared by find.js and garden.js.
// Lives under its own key (not "rooted:...") so the API cache cleanup in find.js never deletes it.
const KEY = 'rooted-garden';

// say light and watering the same way the preferences form does
export const lightWords = v => v && ({ 'full shade': 'Low light', 'part shade': 'Medium light', 'part sun/part shade': 'Bright light', 'sun-part shade': 'Bright light', 'full sun': 'Full sun' })[v.toLowerCase()] || v;
export const waterWords = v => v && ({ frequent: 'Water a lot', average: 'Water weekly', minimum: 'Water rarely', none: 'Almost no water' })[v.toLowerCase()] || v;

// one id per plant: the Perenual id when there is one, otherwise the scientific name (native picks)
export const plantKey = p => p.id ? `p${p.id}` : `sci:${(p.sci || p.name || '').toLowerCase()}`;

export function getGarden() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; }
  catch { return []; }  // storage blocked or broken
}
function write(plants) {
  try { localStorage.setItem(KEY, JSON.stringify(plants)); return true; }
  catch { return false; }
}
export const inGarden = p => getGarden().some(g => g.key === plantKey(p));

// add a plant, or fill in more details for one that's already saved
export function savePlant(p) {
  const key = plantKey(p), plants = getGarden(), old = plants.find(g => g.key === key);
  const keep = Object.fromEntries(Object.entries(p).filter(([, v]) => v != null && v !== ''));
  if (old) Object.assign(old, keep);
  else plants.unshift({ ...keep, key, added: new Date().toISOString() });
  return write(plants);
}
export function removePlant(key) {
  const plants = getGarden(), i = plants.findIndex(g => g.key === key);
  if (i < 0) return null;
  const [gone] = plants.splice(i, 1);
  write(plants);
  return gone;
}
// put a removed plant back where it was (for "Undo")
export function restorePlant(plant, index = 0) {
  const plants = getGarden().filter(g => g.key !== plant.key);
  plants.splice(index, 0, plant);
  return write(plants);
}

// change some fields of a saved plant (watering log, notes, …)
export function updatePlant(key, fields) {
  const plants = getGarden(), p = plants.find(g => g.key === key);
  if (!p) return false;
  Object.assign(p, fields);
  return write(plants);
}

// roughly how many days between waterings, from Perenual's watering word
export const waterEvery = p => ({ frequent: 3, average: 7, minimum: 14, none: 30 })[String(p.watering || '').toLowerCase()] || null;
