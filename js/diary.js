// Diary screens: "쓰기" (one day: mood, text, photos, share card) and "달력" (a month of faces).
import { SP, MOODS, SAYS, PHOTO_MAX } from './config.js';
import { ST, getEntry, putEntry, deleteEntry } from './store.js';
import { sync } from './drive.js';
import { today, addDays, ymd, pad, WD, dateLabel, streak } from './core.js';
import { addPhotos, photoURL, dropPhoto, renderThumbs } from './photos.js';
import { makeCard } from './card.js';
import { $, el, toast, saveBlob, twoTap, nav } from './ui.js';

// the day on screen; mood/photos are the unsaved draft, text lives in the textarea
export const day = { date: today(), month: today().slice(0, 7), mood: '', photos: [], typing: false };
let autosaveT = 0;
const hasBody = () => !!$('text').value.trim() || day.photos.length > 0;
export const isEditing = () => day.typing || document.activeElement === $('text');

/* ---------- write ---------- */
function save() {
  if (hasBody()) putEntry(day.date, day.mood, $('text').value, day.photos);
}
export function flushEdit() {
  clearTimeout(autosaveT);
  if (!day.typing) return;
  day.typing = false; save();
}
export function goDate(d) { flushEdit(); day.date = d; renderWrite(); }

export function renderWrite() {
  const d = day.date, e = getEntry(d), t = today();
  $('dateTitle').replaceChildren(dateLabel(d), el('small', {}, d === t ? '오늘' : d === addDays(t, -1) ? '어제' : d.slice(0, 4) + '년'));
  $('nextDay').disabled = d >= t;
  day.mood = e ? e.mood : ''; day.typing = false;
  day.photos = e && e.photos ? e.photos.map(p => ({ ...p })) : [];
  $('text').value = e ? e.text : '';
  $('delConfirm').hidden = true;
  renderMoods(); renderPhotos(); renderBuddy();
}
function renderMoods() {
  $('moods').replaceChildren(...MOODS.map(([k, label]) => el('button', {
    type: 'button', className: 'mood', id: 'mood-' + k, 'aria-pressed': String(day.mood === k),
    onclick: () => { day.mood = day.mood === k ? '' : k; renderMoods(); renderBuddy(); save(); },
  }, el('img', { src: SP[k], alt: '' }), el('span', {}, label))));
}
function renderBuddy(hop) {
  const say = $('buddySay'), img = $('buddyImg'), e = getEntry(day.date);
  if (!e && !hasBody() && !day.mood) { img.src = SP.lying; say.textContent = day.date === today() ? '오늘 하루 어땠어?' : '이 날은 아직 비어 있어'; }
  else { img.src = SP[day.mood || 'front']; say.textContent = day.mood ? SAYS[day.mood] : e ? '잘 썼어!' : '천천히 써도 돼'; }
  if (!hop) return;
  img.src = SP['main-hearts']; say.textContent = '저장했어!';
  const b = $('buddy'); b.classList.remove('hop'); void b.offsetWidth; b.classList.add('hop');
  for (let i = 0; i < 4; i++) {
    const h = el('span', { className: 'heart', style: { left: 24 + Math.random() * 40 + 'px', top: Math.random() * 20 + 'px', animationDelay: i * 0.08 + 's' } }, '♥');
    h.style.setProperty('--dx', Math.random() * 40 - 20 + 'px');
    b.append(h); setTimeout(() => h.remove(), 1400);
  }
  setTimeout(() => renderBuddy(), 1600);
}

$('text').addEventListener('input', () => {
  day.typing = true; $('delConfirm').hidden = true;
  clearTimeout(autosaveT); autosaveT = setTimeout(flushEdit, 700);
  if (!getEntry(day.date)) renderBuddy();
});
$('text').addEventListener('blur', flushEdit);
$('prevDay').addEventListener('click', () => goDate(addDays(day.date, -1)));
$('nextDay').addEventListener('click', () => { if (day.date < today()) goDate(addDays(day.date, 1)); });
$('saveBtn').addEventListener('click', () => {
  clearTimeout(autosaveT); day.typing = false;
  if (!hasBody()) { if (getEntry(day.date)) $('delConfirm').hidden = false; else toast('한 줄이라도 써 주세요'); return; }
  save(); renderBuddy(true); sync(true);
});
$('delYes').addEventListener('click', () => {
  const e = getEntry(day.date);
  for (const p of (e && e.photos) || []) dropPhoto(p);
  deleteEntry(day.date); toast('이 날 일기를 지웠어요'); renderWrite(); sync(true);
});
$('delNo').addEventListener('click', () => { $('delConfirm').hidden = true; });

/* ---------- photos ---------- */
function renderPhotos() { renderThumbs($('photos'), day.photos, PHOTO_MAX, { onOpen: openViewer, onAdd: () => $('photoInput').click() }); }
function photosChanged() {
  if (hasBody()) save(); else if (getEntry(day.date)) deleteEntry(day.date);
  renderPhotos(); renderBuddy();
}
$('photoInput').addEventListener('change', async ev => {
  const files = [...ev.target.files], room = PHOTO_MAX - day.photos.length; ev.target.value = '';
  if (files.length > room) toast(`사진은 하루 ${PHOTO_MAX}장까지예요`);
  const { added, failed } = await addPhotos(files.slice(0, Math.max(0, room)));
  if (failed) toast('못 읽은 사진이 있어요. 다른 사진으로 해 주세요');
  day.photos.push(...added); photosChanged();
});
let viewing = null;
function openViewer(p) {
  viewing = p; $('viewerImg').removeAttribute('src');
  photoURL(p).then(u => { if (u) $('viewerImg').src = u; });
  $('viewer').hidden = false; $('viewerClose').focus();
}
twoTap($('viewerDel'), '사진 지우기', '한 번 더 누르면 지워져요', () => {
  day.photos = day.photos.filter(x => x.k !== viewing.k); dropPhoto(viewing);
  $('viewer').hidden = true; photosChanged(); toast('사진을 지웠어요');
});
$('viewerClose').addEventListener('click', () => { $('viewer').hidden = true; });
$('viewer').addEventListener('click', ev => { if (ev.target.id === 'viewer') $('viewer').hidden = true; });

/* ---------- share card ---------- */
let card = null, cardURL = '';
async function renderCard() {
  const photo = $('cardPhoto').checked && day.photos.length ? await photoURL(day.photos[0]) : null;
  card = await makeCard({ date: day.date, mood: day.mood, text: $('cardText').checked ? $('text').value.trim() : '', photo });
  if (cardURL) URL.revokeObjectURL(cardURL);
  cardURL = URL.createObjectURL(card); $('cardImg').src = cardURL;
}
$('shareBtn').addEventListener('click', async () => {
  flushEdit();
  if (!hasBody() && !day.mood) return toast('먼저 오늘 일기를 써 주세요');
  $('cardPhoto').parentElement.hidden = !day.photos.length;
  $('cardImg').removeAttribute('src'); $('shareSheet').hidden = false;
  await renderCard();
});
$('cardText').addEventListener('change', renderCard);
$('cardPhoto').addEventListener('change', renderCard);
$('cardClose').addEventListener('click', () => { $('shareSheet').hidden = true; });
$('shareSheet').addEventListener('click', ev => { if (ev.target.id === 'shareSheet') $('shareSheet').hidden = true; });
$('cardSave').addEventListener('click', () => { if (card) saveBlob(card, `kolong-${day.date}.png`); });
$('cardSend').addEventListener('click', async () => {
  if (!card) return;
  const file = new File([card], `kolong-${day.date}.png`, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('보내지 못했어요. 이미지 저장을 눌러 주세요'); }
  } else { saveBlob(card, file.name); toast('이 기기에서는 바로 보내기가 안 돼서 이미지로 저장했어요', 3.5); }
});

/* ---------- calendar ---------- */
export function renderCal() {
  const [y, m] = day.month.split('-').map(Number), t = today();
  $('monthTitle').textContent = `${y}년 ${m}월`;
  $('nextMonth').disabled = day.month >= t.slice(0, 7);
  const cells = [...WD].map(w => el('div', { className: 'wd' }, w));
  for (let i = 0; i < new Date(y, m - 1, 1).getDay(); i++) cells.push(el('div', { className: 'day pad' }));
  let count = 0;
  for (let n = 1; n <= new Date(y, m, 0).getDate(); n++) {
    const s = `${y}-${pad(m)}-${pad(n)}`, e = getEntry(s);
    if (e) count++;
    const b = el('button', {
      type: 'button', className: 'day' + (s === t ? ' today' : '') + (e ? ' has' : ''), id: 'day-' + s, disabled: s > t,
      'aria-label': `${m}월 ${n}일${e ? ', 일기 있음' : ''}`, onclick: () => { day.date = s; nav.show('write'); },
    }, el('b', {}, String(n)), e && e.mood ? el('img', { src: SP[e.mood], alt: '' }) : e ? el('span', { className: 'dot' }) : null);
    cells.push(b);
  }
  $('grid').replaceChildren(...cells);
  const { n, wroteToday } = streak(x => !!getEntry(x), t);
  $('calStats').textContent = `이번 달 ${count}장 · ${wroteToday ? `${n}일 연속` : n ? `어제까지 ${n}일 연속` : '연속 기록 없음'}`;
}
function shiftMonth(k) { const [y, m] = day.month.split('-').map(Number); day.month = ymd(new Date(y, m - 1 + k, 1)).slice(0, 7); renderCal(); }
$('prevMonth').addEventListener('click', () => shiftMonth(-1));
$('nextMonth').addEventListener('click', () => shiftMonth(1));
