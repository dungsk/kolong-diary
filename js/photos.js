// Diary photos: shrunk on the device, kept as Blobs under 'img:<k>', uploaded by drive.js.
// A photo in an entry is {k, w, h, id?}: k = local key, id = Drive file id once uploaded.
import { PHOTO_EDGE, PHOTO_FOLDER } from './config.js';
import { ST, kv, trashLater, persistNow } from './store.js';
import { hasToken, fetchFile, folder, createFile, addSyncStep } from './drive.js';
import { newId } from './core.js';
import { el } from './ui.js';

const urls = new Map(); // k -> object URL

async function shrink(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight, s = Math.min(1, PHOTO_EDGE / Math.max(w0, h0));
  const c = el('canvas', { width: Math.round(w0 * s), height: Math.round(h0 * s) });
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  if (!blob) throw new Error('encode');
  return { blob, w: c.width, h: c.height };
}

// returns the new photo records; failed counts files that could not be read
export async function addPhotos(files) {
  const added = []; let failed = 0;
  for (const f of files) {
    try {
      const { blob, w, h } = await shrink(f), k = newId();
      await kv.set('img:' + k, blob);
      added.push({ k, w, h });
    } catch (e) { failed++; }
  }
  return { added, failed };
}

// object URL for a photo: from this device, else downloaded from Drive (and kept)
export async function photoURL(p) {
  if (urls.has(p.k)) return urls.get(p.k);
  let b = await kv.get('img:' + p.k);
  if (!(b instanceof Blob) && p.id && hasToken()) {
    try { b = await fetchFile(p.id); await kv.set('img:' + p.k, b); } catch (e) { b = null; }
  }
  if (!(b instanceof Blob)) return null;
  const u = URL.createObjectURL(b); urls.set(p.k, u); return u;
}

export function dropPhoto(p) {
  if (p.id) trashLater(p.id);
  kv.del('img:' + p.k);
  if (urls.has(p.k)) { URL.revokeObjectURL(urls.get(p.k)); urls.delete(p.k); }
}

// on logout: forget every photo copy on this device
export async function forgetPhotos(entries) {
  for (const e of Object.values(entries)) for (const p of e.photos || []) await kv.del('img:' + p.k);
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
}

// sync step: photos taken on this device have no Drive id yet; the entry is re-saved once they have one
addSyncStep(async () => {
  for (const [d, e] of Object.entries(ST.entries)) {
    if (e.deleted || !e.photos) continue;
    let uploaded = false;
    for (const [i, p] of e.photos.entries()) {
      if (p.id) continue;
      const blob = await kv.get('img:' + p.k);
      if (!(blob instanceof Blob)) continue; // taken on another device that has not synced yet
      let pf;
      try { pf = await folder(PHOTO_FOLDER); } catch (err) { if (err.status !== 404) throw err; delete ST.folders[PHOTO_FOLDER]; pf = await folder(PHOTO_FOLDER); }
      p.id = (await (await createFile(`${d}-${i + 1}.jpg`, pf, 'image/jpeg', blob)).json()).id;
      uploaded = true;
    }
    if (uploaded) { e.updated = Date.now(); ST.dirty.add(d.slice(0, 7)); await persistNow(); }
  }
});

// thumbnail strip with an "add" tile while there is room
export function renderThumbs(box, photos, max, { onOpen, onAdd }) {
  box.replaceChildren(...photos.map((p, i) => {
    const wait = el('span', { className: 'wait' }, '불러오는 중');
    const b = el('button', { type: 'button', className: 'ph', 'aria-label': `사진 ${i + 1} 크게 보기`, onclick: () => onOpen(p) }, wait);
    photoURL(p).then(u => {
      if (u) b.replaceChildren(el('img', { src: u, alt: '' }));
      else wait.textContent = p.id ? '드라이브 연결하면 보여요' : '다른 기기에서 올리는 중';
    });
    return b;
  }));
  if (photos.length < max) box.append(el('button', { type: 'button', className: 'ph add', id: 'addPhoto', onclick: onAdd }, el('b', {}, '+'), el('span', {}, '사진')));
}
