// Pure logic. No DOM, no storage, no network: everything here is checked by tests/core.test.mjs.

/* ---------- dates: 'YYYY-MM-DD' strings in local time ---------- */
export const WD = '일월화수목금토';
export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => ymd(new Date());
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
export const weekStart = s => { const d = parse(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return ymd(d); }; // Monday
export const monthDay = s => { const d = parse(s); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
export const dateLabel = s => `${monthDay(s)} ${WD[parse(s).getDay()]}요일`;
export const shortDate = s => `${monthDay(s)} (${WD[parse(s).getDay()]})`;
export const longDate = s => { const d = parse(s); return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`; };

// the same day one month earlier; a day the earlier month lacks becomes its last day (3/31 -> 2/28)
export function monthAgo(s) {
  const d = parse(s), last = new Date(d.getFullYear(), d.getMonth(), 0).getDate();
  return ymd(new Date(d.getFullYear(), d.getMonth() - 1, Math.min(d.getDate(), last)));
}

// consecutive days with an entry, ending today (or yesterday if today is still empty)
export function streak(has, t) {
  const wroteToday = has(t);
  let d = wroteToday ? t : addDays(t, -1), n = 0;
  while (has(d)) { n++; d = addDays(d, -1); }
  return { n, wroteToday };
}

/* ---------- sync: a collection is split into Drive files by fileOf(key, value) ---------- */
export function itemsOfFile(map, f, fileOf) { const o = {}; for (const k in map) if (fileOf(k, map[k]) === f) o[k] = map[k]; return o; }
// Last writer wins per item (a deletion is an item too: {deleted, updated}).
// Mutates map. changed: local data took something from remote. push: remote lacks something newer we have.
export function mergeFile(map, f, remote, fileOf) {
  let changed = false, push = false;
  for (const k in remote) {
    const r = remote[k], l = map[k];
    if (!r || typeof r.updated !== 'number') continue;
    if (!l || r.updated > l.updated) { map[k] = r; changed = true; }
    else if (l.updated > r.updated) push = true;
  }
  for (const k in map) if (fileOf(k, map[k]) === f && !(k in remote)) push = true;
  return { changed, push };
}

/* ---------- share card text ---------- */
// break text into lines no wider than maxW; measure(str) gives the drawn width
export function wrapLines(text, maxW, measure) {
  const out = [];
  for (const para of text.replace(/\r/g, '').split('\n')) {
    let line = '';
    for (const ch of para) {
      if (line && measure(line + ch) > maxW) { out.push(line); line = ch.trim() ? ch : ''; }
      else line += ch;
    }
    out.push(line);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out;
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
