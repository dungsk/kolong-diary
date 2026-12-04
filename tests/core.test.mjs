// npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';

test('dates', () => {
  assert.equal(C.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(C.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(C.weekStart('2026-12-04'), '2026-11-30');
  assert.equal(C.dateLabel('2026-12-04'), '12월 4일 금요일');
});

test('a month ago clamps to the end of the shorter month', () => {
  assert.equal(C.monthAgo('2026-12-04'), '2026-11-04');
  assert.equal(C.monthAgo('2026-03-31'), '2026-02-28');
  assert.equal(C.monthAgo('2028-03-30'), '2028-02-29'); // leap year
  assert.equal(C.monthAgo('2026-01-15'), '2025-12-15');
  assert.equal(C.monthAgo('2026-05-31'), '2026-04-30');
});

test('streak counts back from today, or from yesterday if today is empty', () => {
  const days = new Set(['2026-12-02', '2026-12-03', '2026-12-04']);
  assert.deepEqual(C.streak(d => days.has(d), '2026-12-04'), { n: 3, wroteToday: true });
  assert.deepEqual(C.streak(d => days.has(d), '2026-12-05'), { n: 3, wroteToday: false });
  assert.deepEqual(C.streak(() => false, '2026-12-05'), { n: 0, wroteToday: false });
});

test('merge: last writer wins per item, deletions travel, push when remote is behind', () => {
  const fileOf = k => k.slice(0, 7);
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
  assert.deepEqual(C.mergeFile(map, '2026-12', remote, fileOf), { changed: true, push: true });
  assert.equal(map['2026-12-01'].text, 'local newer');
  assert.equal(map['2026-12-02'].deleted, true);
  assert.equal(map['2026-12-04'].text, 'only remote');
  assert.deepEqual(Object.keys(C.itemsOfFile(map, '2026-12', fileOf)).sort(), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assert.deepEqual(C.mergeFile(map, '2026-12', C.itemsOfFile(map, '2026-12', fileOf), fileOf), { changed: false, push: false });
});

test('wrapLines breaks by width and keeps paragraphs', () => {
  const measure = s => s.length;
  assert.deepEqual(C.wrapLines('가나다라마바\n\n사아', 4, measure), ['가나다라', '마바', '', '사아']);
  assert.deepEqual(C.wrapLines('abc def', 4, measure), ['abc ', 'def']);
  assert.deepEqual(C.wrapLines('끝\n\n', 4, measure), ['끝']);
});
