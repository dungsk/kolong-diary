// Google sign-in and Drive sync. The only module that talks to the network.
// Shared by every Korong app (same file in each repo). Each app keeps its files in its own Drive folder (config.FOLDER).
import { CLIENT_ID, SCOPE, FOLDER, COLLECTIONS } from './config.js';
import { ST, persist, persistNow, onChange } from './store.js';
import { itemsOfFile, mergeFile } from './core.js';

const API = 'https://www.googleapis.com/drive/v3', UPL = 'https://www.googleapis.com/upload/drive/v3';
export class NeedAuth extends Error {}

/* ---------- token ----------
   About 1 hour. Kept in localStorage so reopening the app (or another Korong app: same origin, same client) does not
   ask again. Getting a new one opens a popup, which browsers only allow right after a tap. */
const TOK = 'kolong-tok';
let tok = null;
try { tok = JSON.parse(localStorage.getItem(TOK) || 'null'); } catch (e) {}
export const hasToken = () => !!tok && Date.now() < tok.exp - 60000 && (!ST.acct || !tok.email || tok.email === ST.acct.email);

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
        tok = { token: r.access_token, exp: Date.now() + (+r.expires_in || 3600) * 1000, email: ST.acct ? ST.acct.email : '' };
        try { localStorage.setItem(TOK, JSON.stringify(tok)); } catch (e) {}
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
  tok.email = u.emailAddress;
  try { localStorage.setItem(TOK, JSON.stringify(tok)); } catch (e) {}
  return { email: u.emailAddress, name: u.displayName || u.emailAddress };
}
export function signOut() {
  try { if (tok && window.google) google.accounts.oauth2.revoke(tok.token, () => {}); } catch (e) {}
  tok = null;
  try { localStorage.removeItem(TOK); } catch (e) {}
}

export async function gfetch(url, opt = {}) {
  if (!hasToken()) throw new NeedAuth();
  const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + tok.token } });
  if (r.status === 401) { tok = null; throw new NeedAuth(); }
  if (!r.ok) { const e = new Error('drive ' + r.status); e.status = r.status; throw e; }
  return r;
}
export const fetchFile = async id => (await gfetch(`${API}/files/${id}?alt=media`)).blob();

/* ---------- Drive files ---------- */
const q = s => encodeURIComponent(s);
async function findOrMakeFolder(name, parent) {
  const where = `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false` + (parent ? ` and '${parent}' in parents` : '');
  const j = await (await gfetch(`${API}/files?q=${q(where)}&fields=files(id)&spaces=drive`)).json();
  if (j.files && j.files.length) return j.files[0].id;
  const meta = { name, mimeType: 'application/vnd.google-apps.folder', ...(parent ? { parents: [parent] } : {}) };
  return (await (await gfetch(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta) })).json()).id;
}
// the app folder (no name) or a folder inside it
export async function folder(sub) {
  const key = sub || '/';
  if (!ST.folders[key]) { ST.folders[key] = await findOrMakeFolder(sub || FOLDER, sub ? await folder() : null); persist(); }
  return ST.folders[key];
}
async function listFiles(fid) {
  return (await (await gfetch(`${API}/files?q=${q(`'${fid}' in parents and trashed=false`)}&fields=files(id,name,modifiedTime)&pageSize=1000&spaces=drive`)).json()).files || [];
}
// new file with metadata + content in one request; content is a string or a Blob
export function createFile(name, parent, mime, content) {
  const b = 'kolong' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent], mimeType: mime })}\r\n`,
    `--${b}\r\nContent-Type: ${mime}\r\n\r\n`, content, `\r\n--${b}--`]);
  return gfetch(`${UPL}/files?uploadType=multipart&fields=id,modifiedTime`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
}

/* ---------- one sync pass: pull changed files, merge, run extra steps (photos), push dirty files ---------- */
const colOf = f => COLLECTIONS.find(c => c.re.test(f));
const steps = [];
export const addSyncStep = fn => steps.push(fn); // runs after merging, before pushing

async function syncOnce() {
  await persistNow(); // another tab's records go up too
  let fid, files;
  try { fid = await folder(); files = await listFiles(fid); }
  catch (e) { // folder was deleted in Drive: start over with a fresh one
    if (e.status !== 404) throw e;
    ST.folders = {}; ST.remote = {}; fid = await folder(); files = [];
  }
  const seen = new Set(); let changed = false;
  for (const file of files) {
    const f = file.name.replace(/\.json$/, ''), c = colOf(f);
    if (!c || seen.has(f)) continue;
    seen.add(f);
    const known = ST.remote[f];
    if (known && known.id === file.id && known.modified === file.modifiedTime) continue;
    const data = await (await gfetch(`${API}/files/${file.id}?alt=media`)).json();
    const r = mergeFile(ST[c.name], f, (data && data.entries) || {}, c.fileOf);
    if (r.changed) changed = true;
    if (r.push) ST.dirty.add(f);
    ST.remote[f] = { id: file.id, modified: file.modifiedTime };
  }
  for (const f in ST.remote) if (!seen.has(f)) { delete ST.remote[f]; ST.dirty.add(f); } // file removed in Drive
  for (const c of COLLECTIONS) for (const [k, v] of Object.entries(ST[c.name])) { const f = c.fileOf(k, v); if (f && !ST.remote[f]) ST.dirty.add(f); }
  for (const step of steps) await step();
  while (ST.trashQ.length) {
    try { await gfetch(`${API}/files/${ST.trashQ[0]}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); }
    catch (err) { if (err.status !== 404 && err.status !== 403) throw err; }
    ST.trashQ.shift(); persist();
  }
  for (const f of [...ST.dirty]) {
    const c = colOf(f);
    if (!c) { ST.dirty.delete(f); continue; }
    const write = () => JSON.stringify({ app: FOLDER, kind: c.name, v: 1, file: f, entries: itemsOfFile(ST[c.name], f, c.fileOf) }, null, 1), body = write();
    const known = ST.remote[f];
    const r = known
      ? await gfetch(`${UPL}/files/${known.id}?uploadType=media&fields=id,modifiedTime`, { method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body })
      : await createFile(f + '.json', fid, 'application/json', body);
    const j = await r.json();
    ST.remote[f] = { id: j.id, modified: j.modifiedTime };
    if (write() === body) ST.dirty.delete(f); else again = true; // edited while it was going up
  }
  await persistNow();
  return changed;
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

// The token ran out: the next tap anywhere reconnects quietly (Google closes the popup by itself
// once the user has agreed before). At most once every 5 minutes, so a refusal is not nagged about.
let lastTry = 0;
addEventListener('pointerup', () => {
  if (!CLIENT_ID || !ST.acct || hasToken() || !navigator.onLine || Date.now() - lastTry < 5 * 60000) return;
  lastTry = Date.now(); sync(true);
}, true);
