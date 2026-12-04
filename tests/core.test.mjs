// node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';

test('dates', () => {
  assert.equal(C.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(C.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(C.weekStart('2026-12-04'), '2026-11-30'); // Friday -> Monday
  assert.equal(C.weekStart('2026-12-06'), '2026-11-30'); // Sunday belongs to the week before
  assert.equal(C.weekStart('2026-11-30'), '2026-11-30');
  assert.equal(C.dateLabel('2026-12-04'), '12월 4일 금요일');
});

test('streak counts back from today, or from yesterday if today is empty', () => {
  const days = new Set(['2026-12-02', '2026-12-03', '2026-12-04']);
  assert.deepEqual(C.streak(d => days.has(d), '2026-12-04'), { n: 3, wroteToday: true });
  assert.deepEqual(C.streak(d => days.has(d), '2026-12-05'), { n: 3, wroteToday: false });
  assert.deepEqual(C.streak(() => false, '2026-12-05'), { n: 0, wroteToday: false });
});

test('time span rounds up to 6-minute units', () => {
  assert.deepEqual(C.span('09:00', '10:25'), { minutes: 85, u: 15 });
  assert.deepEqual(C.span('09:00', '09:06'), { minutes: 6, u: 1 });
  assert.deepEqual(C.span('09:00', '09:07'), { minutes: 7, u: 2 });
  assert.deepEqual(C.span('09:00', '09:01'), { minutes: 1, u: 1 });
  assert.deepEqual(C.span('10:25', '15:40'), { minutes: 315, u: 53 });
  assert.deepEqual(C.span('10:00', '10:00'), { error: 'order' });
  assert.deepEqual(C.span('11:00', '10:00'), { error: 'order' });
  assert.deepEqual(C.span('', '10:00'), { error: 'missing' });
  assert.equal(C.fmtH(53), '5.3시간');
});

const rows = [
  { date: '2026-12-04', start: '13:30', end: '15:40', desc: '기일 출석', u: 22, updated: 2 },
  { date: '2026-12-04', start: '09:00', end: '10:25', desc: '준비서면\t초안', u: 15, updated: 1 },
  { date: '2026-12-03', start: '16:00', end: '16:05', desc: '통화, "급함"', u: 1, updated: 3 },
];

test('TSV is sorted by date and start, tabs in text removed', () => {
  const lines = C.toTSV(rows).split('\n');
  assert.equal(lines[0], '날짜\t시작\t끝\t업무 내용\t시간');
  assert.equal(lines[1], '2026-12-03\t16:00\t16:05\t통화, "급함"\t0.1');
  assert.equal(lines[2], '2026-12-04\t09:00\t10:25\t준비서면 초안\t1.5');
  assert.equal(lines.length, 4);
});

test('CSV has BOM, quotes, weekday and a total row', () => {
  const csv = C.toCSV(rows);
  assert.ok(csv.startsWith('﻿날짜,요일,시작,끝,업무 내용,시간\r\n'));
  assert.ok(csv.includes('2026-12-03,목,16:00,16:05,"통화, ""급함""",0.1'));
  assert.ok(csv.endsWith('합계,,,,3건,3.8'));
});

test('stats periods', () => {
  assert.deepEqual(C.statBounds('week', '2026-12-04'), ['2026-11-30', '2026-12-06']);
  assert.deepEqual(C.statBounds('month', '2026-12-04'), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(C.statBounds('last', '2026-01-15'), ['2025-12-01', '2025-12-31']);
  assert.deepEqual(C.statBounds('year', '2026-12-04'), ['2026-01-01', '2026-12-31']);
  assert.deepEqual(C.statBounds('custom', '2026-12-04', '2026-12-10', '2026-12-01'), ['2026-12-01', '2026-12-10']);
});

test('chart switches from days to months past ~2 months', () => {
  const byDay = new Map([['2026-12-01', 10], ['2026-12-03', 5], ['2026-11-02', 7]]);
  const week = C.chartColumns('2026-11-30', '2026-12-06', byDay);
  assert.equal(week.length, 7);
  assert.deepEqual(week[1], { label: '화', u: 10 });
  const year = C.chartColumns('2026-01-01', '2026-12-31', byDay);
  assert.equal(year.length, 12);
  assert.deepEqual(year[11], { label: '12월', u: 15 });
  assert.deepEqual(year[10], { label: '11월', u: 7 });
});

test('merge: last writer wins per item, deletions travel, push when remote is behind', () => {
  const map = {
    '2026-12-01': { text: 'local newer', updated: 20 },
    '2026-12-02': { text: 'local older', updated: 5 },
    '2026-12-03': { text: 'only local', updated: 1 },
    '2026-11-30': { text: 'other month', updated: 1 },
  };
  const remote = {
    '2026-12-01': { text: 'remote older', updated: 10 },
    '2026-12-02': { deleted: true, updated: 9 },
    '2026-12-04': { text: 'only remote', updated: 3 },
  };
  const r = C.mergeFile(map, '2026-12', remote);
  assert.deepEqual(r, { changed: true, push: true });
  assert.equal(map['2026-12-01'].text, 'local newer');
  assert.equal(map['2026-12-02'].deleted, true);
  assert.equal(map['2026-12-04'].text, 'only remote');
  assert.deepEqual(Object.keys(C.itemsOfFile(map, '2026-12')).sort(), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  // same data both sides: nothing to do
  const again = C.mergeFile(map, '2026-12', C.itemsOfFile(map, '2026-12'));
  assert.deepEqual(again, { changed: false, push: false });
});

test('timesheet rows go to the file of their date', () => {
  const ts = { a: { date: '2026-12-04', u: 1, updated: 1 }, b: { date: '2026-11-30', u: 1, updated: 1 } };
  assert.deepEqual(Object.keys(C.itemsOfFile(ts, 'ts-2026-12')), ['a']);
  assert.ok(C.FILE_RE.test('ts-2026-12') && C.FILE_RE.test('2026-12') && !C.FILE_RE.test('사진'));
});

test('wrapLines breaks by width and keeps paragraphs', () => {
  const measure = s => s.length; // one unit per character
  assert.deepEqual(C.wrapLines('가나다라마바\n\n사아', 4, measure), ['가나다라', '마바', '', '사아']);
  assert.deepEqual(C.wrapLines('abc def', 4, measure), ['abc ', 'def']);
  assert.deepEqual(C.wrapLines('끝\n\n', 4, measure), ['끝']);
});
