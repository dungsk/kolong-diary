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

// consecutive days with an entry, ending today (or yesterday if today is still empty)
export function streak(has, t) {
  const wroteToday = has(t);
  let d = wroteToday ? t : addDays(t, -1), n = 0;
  while (has(d)) { n++; d = addDays(d, -1); }
  return { n, wroteToday };
}

/* ---------- timesheet: time is kept as integer "units" of 0.1h = 6 minutes, always rounded up ---------- */
export const toMin = s => typeof s === 'string' && /^\d{2}:\d{2}/.test(s) ? +s.slice(0, 2) * 60 + +s.slice(3, 5) : null;
export function span(start, end) {
  const a = toMin(start), b = toMin(end);
  if (a == null || b == null) return { error: 'missing' };
  if (b <= a) return { error: 'order' };
  return { minutes: b - a, u: Math.ceil((b - a) / 6) };
}
export const hours = u => (u / 10).toFixed(1);
export const fmtH = u => hours(u) + '시간';
export const sumU = rows => rows.reduce((s, r) => s + r.u, 0);
export const byStart = (a, b) => a.date.localeCompare(b.date) || (a.start || '99').localeCompare(b.start || '99') || a.updated - b.updated;
export const rowLabel = r => r.start && r.end ? `${r.start} – ${r.end}` : (r.matter || '시간 기록'); // matter: rows from the first version

// tab separated, for pasting into Excel or an office system
export function toTSV(rows) {
  const clean = s => String(s || '').replace(/[\t\r\n]+/g, ' ');
  return ['날짜\t시작\t끝\t업무 내용\t시간']
    .concat([...rows].sort(byStart).map(r => [r.date, r.start || '', r.end || '', clean(r.desc || r.matter), hours(r.u)].join('\t')))
    .join('\n');
}
// CSV file with a BOM so Excel opens Korean text correctly
export function toCSV(rows) {
  const q = v => { v = String(v == null ? '' : v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const sorted = [...rows].sort(byStart);
  const lines = [['날짜', '요일', '시작', '끝', '업무 내용', '시간']]
    .concat(sorted.map(r => [r.date, WD[parse(r.date).getDay()], r.start || '', r.end || '', r.desc || r.matter || '', hours(r.u)]))
    .concat([['합계', '', '', '', `${rows.length}건`, hours(sumU(rows))]]);
  return '﻿' + lines.map(l => l.map(q).join(',')).join('\r\n');
}

// [first, last] day of a stats period
export function statBounds(range, t, from, to) {
  const d = parse(t), y = d.getFullYear(), m = d.getMonth();
  if (range === 'week') return [weekStart(t), addDays(weekStart(t), 6)];
  if (range === 'month') return [ymd(new Date(y, m, 1)), ymd(new Date(y, m + 1, 0))];
  if (range === 'last') return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
  if (range === 'year') return [`${y}-01-01`, `${y}-12-31`];
  let a = from || weekStart(t), b = to || t;
  if (a > b) [a, b] = [b, a];
  return [a, b];
}
// bars for the stats chart: one per day, or one per month when the period is longer than ~2 months
export function chartColumns(a, b, byDay) {
  const days = Math.round((parse(b) - parse(a)) / 864e5) + 1, cols = [];
  if (days > 62) {
    for (let d = parse(a); ymd(d) <= b; d.setMonth(d.getMonth() + 1, 1)) {
      const k = ymd(d).slice(0, 7); let u = 0;
      for (const [day, v] of byDay) if (day.startsWith(k)) u += v;
      cols.push({ label: `${d.getMonth() + 1}월`, u });
    }
  } else {
    for (let s = a; s <= b; s = addDays(s, 1)) cols.push({ label: days <= 7 ? WD[parse(s).getDay()] : String(parse(s).getDate()), u: byDay.get(s) || 0 });
  }
  return cols;
}

/* ---------- Drive files: diary "2026-12", timesheet "ts-2026-12" ---------- */
export const FILE_RE = /^(ts-)?\d{4}-\d{2}$/;
export const isTsFile = f => f.startsWith('ts-');
export const fileOfDiary = date => date.slice(0, 7);
export const fileOfTs = row => 'ts-' + row.date.slice(0, 7);
// does item (key, value) of the diary or timesheet map belong in file f?
export const inFile = (f, key, val) => isTsFile(f) ? !!val.date && fileOfTs(val) === f : fileOfDiary(key) === f;
export function itemsOfFile(map, f) { const o = {}; for (const k in map) if (inFile(f, k, map[k])) o[k] = map[k]; return o; }
// Last writer wins per item (a deletion is an item too: {deleted, updated}).
// Mutates map. changed: local data took something from remote. push: remote lacks something newer we have.
export function mergeFile(map, f, remote) {
  let changed = false, push = false;
  for (const k in remote) {
    const r = remote[k], l = map[k];
    if (!r || typeof r.updated !== 'number') continue;
    if (!l || r.updated > l.updated) { map[k] = r; changed = true; }
    else if (l.updated > r.updated) push = true;
  }
  for (const k in map) if (inFile(f, k, map[k]) && !(k in remote)) push = true;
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
