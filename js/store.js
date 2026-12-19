// Everything kept on this device. Write here first; drive.js copies it to Google Drive later.
// Shared by every Korong app (same file in each repo); what is stored comes from config.COLLECTIONS.
import { DB, COLLECTIONS } from './config.js';

/* ---------- key-value storage: IndexedDB (stores Blobs), localStorage if IndexedDB is unavailable ---------- */
export const kv = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction('kv', mode), q = fn(t.objectStore('kv'));
    t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error);
  }));
  // read, change and write in one transaction, so two tabs take turns instead of overwriting each other
  const idbUpdate = (k, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction('kv', 'readwrite'), s = t.objectStore('kv'), q = s.get(k);
    q.onsuccess = () => { try { s.put(fn(q.result), k); } catch (e) { t.abort(); } };
    t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error || new Error('kv'));
  }));
  const idb = { update: idbUpdate, get: k => tx('readonly', s => s.get(k)), set: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)) };
  const ls = {
    get: async k => { const v = localStorage.getItem(DB + ':' + k); return v ? JSON.parse(v) : undefined; },
    set: async (k, v) => localStorage.setItem(DB + ':' + k, JSON.stringify(v)),
    del: async k => localStorage.removeItem(DB + ':' + k),
    update: async (k, fn) => ls.set(k, fn(await ls.get(k))),
  };
  let impl = idb;
  const safe = name => async (...a) => { try { return await impl[name](...a); } catch (e) { impl = ls; return ls[name](...a); } };
  return { get: safe('get'), set: safe('set'), del: safe('del'), update: safe('update') };
})();

/* ---------- state ----------
   ST[collection]: items by key, each {..., updated} or a deletion {deleted, updated, ...fields fileOf needs}
   dirty:   Drive files that need uploading
   remote:  Drive file id and modifiedTime per file, to skip unchanged downloads
   folders: Drive folder ids by name; trashQ: Drive file ids to move to the trash on next sync */
export const ST = { acct: null, dirty: new Set(), remote: {}, folders: {}, trashQ: [] };
export const COL = Object.fromEntries(COLLECTIONS.map(c => [c.name, c]));
for (const c of COLLECTIONS) ST[c.name] = {}; // empty until loadStore(), so an early redraw finds nothing instead of failing
const SAVED = ['remote', 'folders', 'trashQ', ...COLLECTIONS.map(c => c.name)];

export const storeKey = () => 'data:' + (ST.acct ? ST.acct.email : 'local');
let base = { dirty: [], trashQ: [] }; // what storage held when this tab last read or wrote it
export async function loadStore() {
  const d = (await kv.get(storeKey())) || {};
  base = { dirty: d.dirty || [], trashQ: d.trashQ || [] };
  ST.remote = d.remote || {}; ST.folders = d.folders || {}; ST.trashQ = d.trashQ || []; ST.dirty = new Set(d.dirty || []);
  for (const c of COLLECTIONS) ST[c.name] = d[c.name] || {};
}
// Saving also takes in what another tab stored since: the newer record wins on both sides, so an old tab
// can save (or be hidden) without erasing anything. Fields of other app versions stay as they are.
export function persistNow() {
  const mine = { dirty: ST.dirty }, was = base;
  for (const k of SAVED) mine[k] = ST[k];
  return kv.update(storeKey(), (stored = {}) => {
    for (const c of COLLECTIONS) for (const [k, v] of Object.entries(stored[c.name] || {})) {
      const l = mine[c.name][k];
      if (!l || (v.updated || 0) > (l.updated || 0)) mine[c.name][k] = v;
    }
    // only what the other tab added; what this tab finished uploading must not come back
    for (const f of stored.dirty || []) if (!was.dirty.includes(f)) mine.dirty.add(f);
    for (const id of stored.trashQ || []) if (!was.trashQ.includes(id) && !mine.trashQ.includes(id)) mine.trashQ.push(id);
    was.dirty = [...mine.dirty]; was.trashQ = [...mine.trashQ];
    return { ...stored, ...mine, dirty: was.dirty, trashQ: was.trashQ };
  });
}
// at once, but one write for edits made together: waiting lost records when the page was left right after
let queued = false;
export function persist() { if (queued) return; queued = true; queueMicrotask(() => { queued = false; persistNow(); }); }

// screens and sync subscribe here; called after every local edit
const listeners = new Set();
export const onChange = fn => listeners.add(fn);

/* ---------- items ---------- */
export const get = (name, key) => { const v = ST[name][key]; return v && !v.deleted ? v : null; };
export const live = (name, pred = () => true) => Object.entries(ST[name]).filter(([, v]) => !v.deleted && pred(v)).map(([key, v]) => ({ key, ...v }));
export function put(name, key, val) {
  const c = COL[name], old = ST[name][key];
  ST[name][key] = { ...val, updated: Date.now() };
  const f = c.fileOf(key, ST[name][key]);
  if (old && c.fileOf(key, old) !== f) ST.dirty.add(c.fileOf(key, old)); // moved to another file
  ST.dirty.add(f); persist(); listeners.forEach(fn => fn());
}
// a deletion keeps the fields fileOf needs (e.g. date), so it reaches the right Drive file
export const remove = (name, key, keep = {}) => put(name, key, { ...keep, deleted: true });
export function trashLater(driveId) { ST.trashQ.push(driveId); persist(); }

/* ---------- accounts ---------- */
// after the first login, records written before logging in move into the account
export async function adoptLocal() {
  const local = await kv.get('data:local');
  if (!local) return false;
  let n = 0;
  for (const c of COLLECTIONS) for (const [k, l] of Object.entries(local[c.name] || {})) {
    const a = ST[c.name][k];
    if (!a || l.updated > a.updated) { ST[c.name][k] = l; ST.dirty.add(c.fileOf(k, l)); n++; }
  }
  await kv.del('data:local');
  return n > 0;
}
