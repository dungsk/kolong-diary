// Timesheet screen: enter start-end times, list per day with edit/delete, copy, period stats, CSV file.
import { SP } from './config.js';
import { tsRows, putTs, deleteTs } from './store.js';
import { today, addDays, ymd, weekStart, shortDate, monthDay, longDate, span, hours, fmtH, sumU, byStart, rowLabel, toTSV, toCSV, statBounds, chartColumns, newId } from './core.js';
import { $, el, toast, copyText, saveBlob, twoTap } from './ui.js';

export const sheet = { date: today(), editId: null, range: 'week' };

/* ---------- form: new record, or editing one (editId) ---------- */
function calc() {
  const r = span($('tsStart').value, $('tsEnd').value);
  $('tsHint').textContent = '';
  if (r.error) {
    $('tsCalc').textContent = '–';
    $('tsCalcNote').textContent = r.error === 'order' ? '끝 시각이 시작보다 늦어야 해요' : '시작과 끝 시각을 넣어 주세요';
    return null;
  }
  $('tsCalc').textContent = hours(r.u);
  $('tsCalcNote').textContent = `${Math.floor(r.minutes / 60) ? Math.floor(r.minutes / 60) + '시간 ' : ''}${r.minutes % 60}분 · 6분 단위 올림`;
  return r.u;
}
function setEditing(row) {
  sheet.editId = row ? row.id : null;
  $('formTitle').textContent = row ? '기록 고치기' : '업무 기록';
  $('tsSave').textContent = row ? '고치기' : '기록';
  $('tsCancel').hidden = !row;
  $('tsForm').classList.toggle('editing', !!row);
}
export function resetForm() {
  setEditing(null);
  const last = tsRows(e => e.date === sheet.date && e.end).sort(byStart).pop(); // continue from the last record of the day
  $('tsDate').value = sheet.date; $('tsStart').value = last ? last.end : ''; $('tsEnd').value = ''; $('tsDesc').value = '';
  calc();
}
function editRow(r) {
  setEditing(r);
  $('tsDate').value = r.date; $('tsStart').value = r.start || ''; $('tsEnd').value = r.end || ''; $('tsDesc').value = r.desc || '';
  calc(); renderList();
  $('tsForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('tsStart').addEventListener('input', calc);
$('tsEnd').addEventListener('input', calc);
$('tsCancel').addEventListener('click', () => { resetForm(); renderList(); });
$('tsSave').addEventListener('click', () => {
  const date = $('tsDate').value, desc = $('tsDesc').value.trim(), u = calc();
  const hint = msg => { $('tsHint').textContent = msg; };
  if (!date) return hint('날짜를 골라 주세요');
  if (u == null) return hint($('tsCalcNote').textContent);
  if (!desc) { $('tsDesc').focus(); return hint('업무 내용을 적어 주세요'); }
  const editing = sheet.editId;
  putTs(editing || newId(), { date, start: $('tsStart').value, end: $('tsEnd').value, desc, u });
  sheet.date = date;
  toast(editing ? '고쳤어요' : `${fmtH(u)} 기록했어요`);
  resetForm(); renderTs();
});

/* ---------- day list ---------- */
function renderList() {
  const d = sheet.date, t = today(), rows = tsRows(e => e.date === d).sort(byStart);
  $('tsDayTitle').textContent = d === t ? `오늘 · ${shortDate(d)}` : shortDate(d);
  $('tsNext').disabled = d >= t;
  $('tsList').replaceChildren(...(rows.length ? rows.map(r => el('div', { className: 'tsrow' + (r.id === sheet.editId ? ' editing' : ''), id: 'ts-' + r.id },
    el('div', { className: 'm' }, rowLabel(r)),
    el('div', { className: 'h' }, hours(r.u)),
    el('div', { className: 'd' }, r.desc || ''),
    el('div', { className: 'acts' },
      el('button', { type: 'button', className: 'linkbtn', onclick: () => editRow(r) }, '고치기'),
      twoTap(el('button', { type: 'button', className: 'linkbtn danger' }), '지우기', '한 번 더 누르면 지워져요', () => {
        deleteTs(r.id, r.date);
        if (sheet.editId === r.id) resetForm();
        renderTs(); toast('지웠어요');
      })),
  )) : [el('p', { className: 'empty' }, '이 날 기록이 없어요')]));
  $('tsDayTotal').textContent = fmtH(sumU(rows));
  const ws = weekStart(d), we = addDays(ws, 6);
  $('tsWeekLabel').textContent = `이 주 (${monthDay(ws)}~${monthDay(we)})`;
  $('tsWeekTotal').textContent = fmtH(sumU(tsRows(e => e.date >= ws && e.date <= we)));
}
function renderBuddy() {
  const u = sumU(tsRows(e => e.date === today()));
  const [k, say] = u >= 100 ? ['tired', `오늘 ${fmtH(u)}… 너무 고생했어`] : u >= 60 ? ['love', `오늘 ${fmtH(u)}, 대단해!`]
    : u > 0 ? ['front', `오늘 ${fmtH(u)} 기록했어`] : ['default', '오늘 업무도 화이팅!'];
  $('tsBuddy').src = SP[k]; $('tsSay').textContent = say;
}
function renderDescs() { // autocomplete: most recent first
  const seen = new Set(tsRows(e => !!e.desc).sort((a, b) => b.updated - a.updated).map(e => e.desc));
  $('descs').replaceChildren(...[...seen].slice(0, 30).map(v => el('option', { value: v })));
}
const step = k => () => {
  const d = addDays(sheet.date, k);
  if (d > today()) return;
  sheet.date = d; renderTs();
  if (!sheet.editId) resetForm();
};
$('tsPrev').addEventListener('click', step(-1));
$('tsNext').addEventListener('click', step(1));

/* ---------- copy / file ---------- */
async function copyRows(rows, what) {
  if (!rows.length) return toast('복사할 기록이 없어요');
  toast(await copyText(toTSV(rows)) ? `${what}${rows.length}건 복사했어요` : '복사를 못 했어요. 다시 눌러 주세요');
}
const between = (a, b) => tsRows(e => e.date >= a && e.date <= b);
$('copyDay').addEventListener('click', () => copyRows(between(sheet.date, sheet.date), ''));
$('copyWeek').addEventListener('click', () => { const ws = weekStart(sheet.date); copyRows(between(ws, addDays(ws, 6)), '이 주 '); });
$('copyPeriod').addEventListener('click', () => copyRows(between(...bounds()), ''));
$('csvPeriod').addEventListener('click', () => {
  const [a, b] = bounds(), rows = between(a, b);
  if (!rows.length) return toast('이 기간 기록이 없어요');
  saveBlob(new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }), `타임시트_${a}_${b}.csv`);
  toast(`${rows.length}건을 파일로 받았어요`);
});

/* ---------- period stats ---------- */
const bounds = () => statBounds(sheet.range, today(), $('statFrom').value, $('statTo').value);
function renderStats() {
  for (const b of $('statRange').children) b.setAttribute('aria-pressed', String(b.dataset.r === sheet.range));
  $('customRange').hidden = sheet.range !== 'custom';
  const [a, b] = bounds(), rows = between(a, b), total = sumU(rows), byDay = new Map();
  for (const r of rows) byDay.set(r.date, (byDay.get(r.date) || 0) + r.u);
  $('statPeriod').textContent = `${longDate(a)} ~ ${longDate(b)} · ${rows.length}건`;
  $('statTotal').textContent = hours(total);
  $('statDaysN').textContent = byDay.size;
  $('statAvg').textContent = byDay.size ? hours(total / byDay.size) : '0.0';
  const cols = chartColumns(a, b, byDay), max = Math.max(1, ...cols.map(c => c.u));
  $('statChart').style.gridTemplateColumns = `repeat(${cols.length},1fr)`;
  $('statChart').replaceChildren(...cols.map((c, i) => el('div', { className: 'col' },
    el('i', { className: c.u ? '' : 'zero', title: `${c.label} ${fmtH(c.u)}`, style: { height: c.u / max * 100 + '%' } }),
    el('span', {}, cols.length > 16 && i % 5 && i !== cols.length - 1 ? '' : c.label))));
}
$('statRange').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  sheet.range = b.dataset.r;
  if (sheet.range === 'custom' && !$('statFrom').value) { const n = new Date(); $('statFrom').value = ymd(new Date(n.getFullYear(), n.getMonth(), 1)); $('statTo').value = today(); }
  renderStats();
});
$('statFrom').addEventListener('change', renderStats);
$('statTo').addEventListener('change', renderStats);

export function renderTs() { renderList(); renderBuddy(); renderDescs(); renderStats(); }
