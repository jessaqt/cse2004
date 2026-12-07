// Your own growth photos, kept in the browser's IndexedDB (it holds far more than localStorage).
// Stored as raw bytes (not a Blob), because Safari can't always show Blobs read back from IndexedDB.
// Each photo: { id, plant (garden key), data, type, taken (ms) }; reading adds a ready-to-use .blob.
const DB = 'rooted-photos', STORE = 'photos';
let opening;
function db() {
  return opening ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('plant', 'plant');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
// run one step on the photo store and wait until it's saved
async function run(mode, step) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode), req = step(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}

const withBlob = p => ({ ...p, blob: p.data ? new Blob([p.data], { type: p.type || 'image/jpeg' }) : p.blob });
export const photosFor = async plant =>
  (await run('readonly', s => s.index('plant').getAll(plant))).map(withBlob).sort((a, b) => a.taken - b.taken);
export async function addPhoto(plant, blob, taken) {
  const data = await blob.arrayBuffer();  // read first: a transaction can't wait for this
  return run('readwrite', s => s.put({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, plant, data, type: blob.type, taken }));
}
export const updatePhoto = ({ blob, ...photo }) => run('readwrite', s => s.put(photo.data ? photo : { ...photo, blob }));  // Blob is rebuilt on read
export const deletePhoto = id => run('readwrite', s => s.delete(id));

// delete photos of plants that are no longer in the garden
export async function deletePhotosExcept(keys) {
  const all = await run('readonly', s => s.getAll());
  const gone = all.filter(p => !keys.includes(p.plant));
  if (gone.length) await run('readwrite', s => { gone.forEach(p => s.delete(p.id)); });
}

// shrink a picked photo so it doesn't fill up storage (longest side 1280px, JPEG)
export async function shrink(file, max = 1280) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  img.close?.();
  return new Promise(res => c.toBlob(res, 'image/jpeg', 0.82));
}
