// Share card: one 1080x1350 image of a day (Instagram portrait size), drawn on a canvas.
import { SP, MOODS } from './config.js';
import { parse, WD, wrapLines } from './core.js';

const W = 1080, H = 1350, M = 120, NAVY = '#0f3557', INK = '#24425e', SOFT = '#6b829a';
const loadImg = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
function roundRect(x, l, t, w, h, r) {
  x.beginPath(); x.moveTo(l + r, t);
  x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r);
  x.closePath();
}
async function drawFit(x, src, l, t, maxW, maxH) { // contain
  const im = await loadImg(src), s = Math.min(maxW / im.width, maxH / im.height);
  x.drawImage(im, l + (maxW - im.width * s) / 2, t, im.width * s, im.height * s);
}

// day = {date, mood, text, photo: object URL or null}; returns a PNG Blob
export async function makeCard(day) {
  try { await Promise.all([document.fonts.load('700 64px "Pretendard Variable", sans-serif', '코롱이 노트0123456789월화수목금토일요일'), document.fonts.load('42px "Pretendard Variable", sans-serif', day.text + MOODS.map(m => m[1]).join('') + '0123456789년 ·…')]); } catch (e) {}
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), d = parse(day.date);

  x.fillStyle = '#eaf4fb'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#fffefb'; roundRect(x, 60, 60, W - 120, H - 120, 48); x.fill();
  x.strokeStyle = 'rgba(15,53,87,.12)'; x.lineWidth = 2; x.stroke();

  // header: date, year and mood, Korong's face on the right
  x.fillStyle = NAVY; x.font = '700 64px "Pretendard Variable", sans-serif';
  x.fillText(`${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`, M, 190);
  const mood = MOODS.find(m => m[0] === day.mood);
  x.fillStyle = SOFT; x.font = '36px "Pretendard Variable", sans-serif';
  x.fillText(`${d.getFullYear()}년${mood ? ' · ' + mood[1] : ''}`, M + 2, 245);
  await drawFit(x, SP[day.mood || 'front'], W - M - 210, 80, 210, 210);

  // body: photo (cover-cropped), then the text on ruled lines
  let y = 310;
  if (day.photo) {
    const im = await loadImg(day.photo), bw = W - 2 * M, bh = day.text ? 560 : 820;
    const s = Math.max(bw / im.width, bh / im.height), sw = bw / s, sh = bh / s;
    x.save(); roundRect(x, M, y, bw, bh, 28); x.clip();
    x.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, M, y, bw, bh);
    x.restore();
    y += bh + 50;
  }
  if (day.text) {
    const LH = 70, maxLines = Math.max(2, Math.floor((H - 230 - y) / LH));
    x.font = '42px "Pretendard Variable", sans-serif'; x.fillStyle = INK; x.strokeStyle = 'rgba(110,150,200,.25)'; x.lineWidth = 2;
    let lines = wrapLines(day.text, W - 2 * M, s => x.measureText(s).width);
    if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = lines[maxLines - 1].slice(0, -2) + '…'; }
    lines.forEach((ln, i) => {
      const base = y + 52 + i * LH;
      x.beginPath(); x.moveTo(M, base + 16); x.lineTo(W - M, base + 16); x.stroke();
      x.fillText(ln, M + 4, base);
    });
  } else if (!day.photo) {
    await drawFit(x, SP[day.mood || 'main'], M, 420, W - 2 * M, 560);
  }

  // footer
  await drawFit(x, SP.front, M - 4, H - 178, 70, 70);
  x.fillStyle = NAVY; x.font = '700 38px "Pretendard Variable", sans-serif'; x.fillText('코롱이 노트', M + 76, H - 122);
  return new Promise(r => c.toBlob(r, 'image/png'));
}
