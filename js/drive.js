// Google sign-in and Drive sync. The only module that talks to the network.
// Drive layout, inside the user's own Drive:  코롱이 노트/2026-12.json, ts-2026-12.json, 사진/2026-12-04-1.jpg
import { CLIENT_ID, SCOPE, FOLDER, PHOTO_FOLDER } from './config.js';
import { ST, kv, persist, persistNow, onChange } from './store.js';
import { FILE_RE, isTsFile, fileOfDiary, fileOfTs, itemsOfFile, mergeFile } from './core.js';

const API = 'https://www.googleapis.com/drive/v3', UPL = 'https://www.googleapis.com/upload/drive/v3';
export class NeedAuth extends Error {}

/* ---------- token (about 1 hour; a new one needs a user tap because it opens a popup) ---------- */
let token = null, tokenExp = 0;
try { const t = JSON.parse(sessionStorage.getItem('kn-tok') || 'null'); if (t && t.exp > Date.now()) ({ token, exp: tokenExp } = t); } catch (e) {}
export const hasToken = () => !!token && Date.now() < tokenExp - 60000;

let gsiP = null;
export function loadGsi() {
  if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  return gsiP || (gsiP = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => { gsiP = null; rej(new Error('gsi')); };
    document.head.append(s);
  }));
}
async function requestToken() {
  await loadGsi();
  return new Promise((res, rej) => {
    const c = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID, scope: SCOPE,
      callback: r => {
        if (r.error) return rej(new Error(r.error));
        token = r.access_token; tokenExp = Date.now() + (+r.expires_in || 3600) * 1000;
        try { sessionStorage.setItem('kn-tok', JSON.stringify({ token, exp: tokenExp })); } catch (e) {}
        res();
      },
      error_callback: e => rej(new Error((e && e.type) || 'popup')),
    });
    c.requestAccessToken(ST.acct ? { prompt: '', login_hint: ST.acct.email } : { prompt: 'select_account' });
  });
}
export async function signIn() {
  await requestToken();
  const u = (await (await gfetch(`${API}/about?fields=user(emailAddress,displayName)`)).json()).user;
  return { email: u.emailAddress, name: u.displayName || u.emailAddress };
}
export function signOut() {
  try { if (token && window.google) google.accounts.oauth2.revoke(token, () => {}); } catch (e) {}
  token = null; tokenExp = 0;
  try { sessionStorage.removeItem('kn-tok'); } catch (e) {}
}

async function gfetch(url, opt = {}) {
  if (!hasToken()) throw new NeedAuth();
  const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + token } });
  if (r.status === 401) { token = null; throw new NeedAuth(); }
  if (!r.ok) { const e = new Error('drive ' + r.status); e.status = r.status; throw e; }
  return r;
}
export const fetchFile = async id => (await gfetch(`${API}/files/${id}?alt=media`)).blob();

/* ---------- Drive files ---------- */
const q = s => encodeURIComponent(s);
async function folder(name, parent) {
  const where = `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false` + (parent ? ` and '${parent}' in parents` : '');
  const j = await (await gfetch(`${API}/files?q=${q(where)}&fields=files(id)&spaces=drive`)).json();
  if (j.files && j.files.length) return j.files[0].id;
  const meta = { name, mimeType: 'application/vnd.google-apps.folder', ...(parent ? { parents: [parent] } : {}) };
  return (await (await gfetch(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta) })).json()).id;
}
async function mainFolder() { if (!ST.folderId) { ST.folderId = await folder(FOLDER); persist(); } return ST.folderId; }
async function photoFolder() { if (!ST.photoFolderId) { ST.photoFolderId = await folder(PHOTO_FOLDER, await mainFolder()); persist(); } return ST.photoFolderId; }
async function listFiles(fid) {
  return (await (await gfetch(`${API}/files?q=${q(`'${fid}' in parents and trashed=false`)}&fields=files(id,name,modifiedTime)&pageSize=1000&spaces=drive`)).json()).files || [];
}
// new file with metadata + content in one request; content is a string or a Blob
function createFile(name, parent, mime, content) {
  const b = 'kolong' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent], mimeType: mime })}\r\n`,
    `--${b}\r\nContent-Type: ${mime}\r\n\r\n`, content, `\r\n--${b}--`]);
  return gfetch(`${UPL}/files?uploadType=multipart&fields=id,modifiedTime`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
}

/* ---------- one sync pass: pull changed files, merge, upload photos, push dirty files ---------- */
async function syncOnce() {
  let fid = await mainFolder(), files;
  try { files = await listFiles(fid); }
  catch (e) { // folder was deleted in Drive: start over with a fresh one
    if (e.status !== 404) throw e;
    ST.folderId = ST.photoFolderId = null; ST.remote = {}; fid = await mainFolder(); files = [];
  }
  const seen = new Set(); let changed = false;
  for (const file of files) {
    const f = file.name.replace(/\.json$/, '');
    if (!FILE_RE.test(f) || seen.has(f)) continue;
    seen.add(f);
    const known = ST.remote[f];
    if (known && known.id === file.id && known.modified === file.modifiedTime) continue;
    const data = await (await gfetch(`${API}/files/${file.id}?alt=media`)).json();
    const r = mergeFile(isTsFile(f) ? ST.ts : ST.entries, f, (data && data.entries) || {});
    if (r.changed) changed = true;
    if (r.push) ST.dirty.add(f);
    ST.remote[f] = { id: file.id, modified: file.modifiedTime };
  }
  for (const f in ST.remote) if (!seen.has(f)) { delete ST.remote[f]; ST.dirty.add(f); }  // file removed in Drive
  for (const d in ST.entries) if (!ST.remote[fileOfDiary(d)]) ST.dirty.add(fileOfDiary(d));
  for (const id in ST.ts) if (ST.ts[id].date && !ST.remote[fileOfTs(ST.ts[id])]) ST.dirty.add(fileOfTs(ST.ts[id]));
  await uploadPhotos();
  await trashPhotos();
  for (const f of [...ST.dirty]) {
    const body = JSON.stringify({ app: 'kolong-note', kind: isTsFile(f) ? 'timesheet' : 'diary', v: 1, month: f.replace('ts-', ''), entries: itemsOfFile(isTsFile(f) ? ST.ts : ST.entries, f) }, null, 1);
    const known = ST.remote[f];
    const r = known
      ? await gfetch(`${UPL}/files/${known.id}?uploadType=media&fields=id,modifiedTime`, { method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body })
      : await createFile(f + '.json', fid, 'application/json', body);
    const j = await r.json();
    ST.remote[f] = { id: j.id, modified: j.modifiedTime }; ST.dirty.delete(f);
  }
  await persistNow();
  return changed;
}
// photos taken on this device have no Drive id yet; the entry is re-saved once they have one
async function uploadPhotos() {
  for (const [d, e] of Object.entries(ST.entries)) {
    if (e.deleted || !e.photos) continue;
    let uploaded = false;
    for (const [i, p] of e.photos.entries()) {
      if (p.id) continue;
      const blob = await kv.get('img:' + p.k);
      if (!(blob instanceof Blob)) continue; // taken on another device that has not synced yet
      let pf;
      try { pf = await photoFolder(); } catch (err) { if (err.status !== 404) throw err; ST.photoFolderId = null; pf = await photoFolder(); }
      p.id = (await (await createFile(`${d}-${i + 1}.jpg`, pf, 'image/jpeg', blob)).json()).id;
      uploaded = true;
    }
    if (uploaded) { e.updated = Date.now(); ST.dirty.add(fileOfDiary(d)); await persistNow(); }
  }
}
async function trashPhotos() {
  while (ST.trashQ.length) {
    try { await gfetch(`${API}/files/${ST.trashQ[0]}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); }
    catch (err) { if (err.status !== 404 && err.status !== 403) throw err; }
    ST.trashQ.shift(); persist();
  }
}

/* ---------- public sync entry points ---------- */
export const sync$ = { busy: false, err: '', last: 0 };  // read by the status line
const subs = new Set();
export const onSync = fn => subs.add(fn);           // fn('state') while running, fn('remote') when Drive brought new data
const emit = what => subs.forEach(fn => fn(what));
let again = false;

// interactive = called from a tap, so a popup may be opened to get a fresh token
export async function sync(interactive) {
  if (!CLIENT_ID || !ST.acct) return;
  if (sync$.busy) { again = true; return; }
  if (!navigator.onLine) return emit('state');
  if (!hasToken()) {
    if (!interactive) return emit('state');
    try { await requestToken(); } catch (e) { return emit('state'); }
  }
  sync$.busy = true; sync$.err = ''; emit('state');
  try {
    if (await syncOnce()) emit('remote');
    sync$.last = Date.now();
  } catch (e) {
    if (!(e instanceof NeedAuth)) sync$.err = e.message || 'error';
  } finally {
    sync$.busy = false; emit('state');
    if (again) { again = false; scheduleSync(); }
  }
}
let syncT = 0;
export function scheduleSync() { clearTimeout(syncT); syncT = setTimeout(() => sync(false), 2500); }
onChange(scheduleSync);
