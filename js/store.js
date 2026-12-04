// Everything kept on this device. Write here first; drive.js copies it to Google Drive later.
import { fileOfDiary, fileOfTs } from './core.js';

/* ---------- key-value storage: IndexedDB (stores Blobs), localStorage if IndexedDB is unavailable ---------- */
export const kv = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('kolong-note', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction('kv', mode), q = fn(t.objectStore('kv'));
    t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error);
  }));
  const idb = { get: k => tx('readonly', s => s.get(k)), set: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)) };
  const ls = {
    get: async k => { const v = localStorage.getItem('kn:' + k); return v ? JSON.parse(v) : undefined; },
    set: async (k, v) => localStorage.setItem('kn:' + k, JSON.stringify(v)),
    del: async k => localStorage.removeItem('kn:' + k),
  };
  let impl = idb;
  const safe = name => async (...a) => { try { return await impl[name](...a); } catch (e) { impl = ls; return ls[name](...a); } };
  return { get: safe('get'), set: safe('set'), del: safe('del') };
})();

/* ---------- state ----------
   entries: diary by date      { mood, text, photos?: [{k, w, h, id?}], updated } or { deleted, updated }
   ts:      timesheet by id    { date, start, end, desc, u, updated }             or { date, deleted, updated }
   dirty:   Drive files that need uploading ("2026-12", "ts-2026-12")
   remote:  Drive file id and modifiedTime per file, to skip unchanged downloads
   trashQ:  Drive photo ids to move to the trash on next sync                                          */
export const ST = { acct: null, entries: {}, ts: {}, dirty: new Set(), remote: {}, folderId: null, photoFolderId: null, trashQ: [] };
const SAVED = ['entries', 'ts', 'remote', 'folderId', 'photoFolderId', 'trashQ'];

export const storeKey = () => 'data:' + (ST.acct ? ST.acct.email : 'local');
export async function loadStore() {
  const d = (await kv.get(storeKey())) || {};
  ST.entries = d.entries || {}; ST.ts = d.ts || {}; ST.remote = d.remote || {}; ST.trashQ = d.trashQ || [];
  ST.folderId = d.folderId || null; ST.photoFolderId = d.photoFolderId || null; ST.dirty = new Set(d.dirty || []);
}
export function persistNow() {
  const o = { dirty: [...ST.dirty] };
  for (const k of SAVED) o[k] = ST[k];
  return kv.set(storeKey(), o);
}
let persistT = 0;
export function persist() { clearTimeout(persistT); persistT = setTimeout(persistNow, 120); }

// screens and sync subscribe here; called after every local edit
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
function changed(file) { ST.dirty.add(file); persist(); listeners.forEach(fn => fn()); }

/* ---------- diary ---------- */
export const getEntry = d => { const e = ST.entries[d]; return e && !e.deleted ? e : null; };
export function putEntry(d, mood, text, photos = []) {
  const old = getEntry(d);
  // keep Drive ids that sync assigned while this draft was open
  photos = photos.map(p => ({ ...p, ...(!p.id && old && old.photos && old.photos.find(o => o.k === p.k && o.id) ? { id: old.photos.find(o => o.k === p.k).id } : {}) }));
  if (old && old.text === text && old.mood === mood && JSON.stringify(old.photos || []) === JSON.stringify(photos)) return false;
  ST.entries[d] = { mood: mood || '', text, updated: Date.now() };
  if (photos.length) ST.entries[d].photos = photos;
  changed(fileOfDiary(d));
  return true;
}
export function deleteEntry(d) { ST.entries[d] = { deleted: true, updated: Date.now() }; changed(fileOfDiary(d)); }
export function trashLater(driveId) { ST.trashQ.push(driveId); persist(); }

/* ---------- timesheet ---------- */
export const tsRows = pred => Object.entries(ST.ts).filter(([, e]) => !e.deleted && pred(e)).map(([id, e]) => ({ id, ...e }));
export function putTs(id, row) {
  const old = ST.ts[id];
  ST.ts[id] = { ...row, updated: Date.now() };
  if (old && old.date && fileOfTs(old) !== fileOfTs(row)) ST.dirty.add(fileOfTs(old)); // moved to another month
  changed(fileOfTs(row));
}
export const deleteTs = (id, date) => putTs(id, { date, deleted: true });

/* ---------- accounts ---------- */
// after the first login, records written before logging in move into the account
export async function adoptLocal() {
  const local = await kv.get('data:local');
  if (!local) return false;
  let n = 0;
  for (const [d, l] of Object.entries(local.entries || {})) { const a = ST.entries[d]; if (!a || l.updated > a.updated) { ST.entries[d] = l; ST.dirty.add(fileOfDiary(d)); n++; } }
  for (const [id, l] of Object.entries(local.ts || {})) { const a = ST.ts[id]; if (l.date && (!a || l.updated > a.updated)) { ST.ts[id] = l; ST.dirty.add(fileOfTs(l)); n++; } }
  await kv.del('data:local');
  return n > 0;
}
