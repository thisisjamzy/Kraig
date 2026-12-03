// Dates and times in the workbooks (app/src/shared/exchange/dateTime.ts;
// brief 3 Dec 2026, data workflow, sections 2.4 and 10.9).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dateText, isoWeekOf, localInstant, localParts, longDateText, readDate, readTime, weekDates, weekMonday } from '../app/src/shared/exchange/dateTime';

const today = { y: 2026, m: 12, d: 3 };
const DOUALA = 'Africa/Douala';
// 9 December 2026 14:30 in Douala (UTC+1) is 13:30 UTC.
const NINE_DEC_1430 = Date.UTC(2026, 11, 9, 13, 30);

function instantOf(dateCell: unknown, timeCell: unknown): number {
  const d = readDate(dateCell, today);
  assert.ok(d.ok, `date ${String(dateCell)}`);
  const t = timeCell === null ? { ok: true as const, time: d.ok ? d.time : null } : readTime(timeCell);
  assert.ok(t.ok, `time ${String(timeCell)}`);
  if (!d.ok || !t.ok || !d.date || !t.time) throw new Error('unread');
  return localInstant(d.date, t.time, DOUALA).getTime();
}

describe('reading dates and times the same way every time', () => {
  test('09/12/2026 with 14:30', () => assert.equal(instantOf('09/12/2026', '14:30'), NINE_DEC_1430));
  test('an Excel serial with a time fraction', () => {
    // 46365 is 9 Dec 2026; .6041666 is 14:30.
    assert.equal(instantOf(46365 + 14.5 / 24, null), NINE_DEC_1430);
  });
  test('9 Dec 2026 with 2:30 pm', () => assert.equal(instantOf('9 Dec 2026', '2:30 pm'), NINE_DEC_1430));
  test('09/12/2026 14:30 in one cell', () => assert.equal(instantOf('09/12/2026 14:30', null), NINE_DEC_1430));
  test('ISO, French months and other time forms', () => {
    assert.equal(instantOf('2026-12-09', '1430'), NINE_DEC_1430);
    assert.equal(instantOf('9 décembre 2026', '14h30'), NINE_DEC_1430);
  });
  test('day first when ambiguous', () => {
    const d = readDate('05/12/2026', today);
    assert.ok(d.ok && d.date === '2026-12-05');
  });
  test('a block at 00:15 Douala time stays on its own date', () => {
    const at = localInstant('2026-12-09', '00:15', DOUALA);
    assert.equal(at.getTime(), Date.UTC(2026, 11, 8, 23, 15));
    assert.deepEqual(localParts(at, DOUALA), { date: '2026-12-09', time: '00:15' });
  });
  test('blank cells read as nothing; nonsense is a problem', () => {
    assert.deepEqual(readDate('', today), { ok: true, date: null, time: null });
    assert.deepEqual(readTime(''), { ok: true, time: null });
    assert.equal(readDate('next week sometime', today).ok, false);
    assert.equal(readTime('25:00').ok, false);
  });
});

describe('writing dates and weeks', () => {
  test('dates as dd/mm/yyyy', () => {
    assert.equal(dateText('2026-12-09'), '09/12/2026');
    assert.equal(longDateText('2026-12-07'), 'Monday 07/12/2026');
  });
  test('ISO weeks run Monday to Sunday', () => {
    assert.equal(isoWeekOf('2026-12-07'), '2026-W50');
    assert.equal(isoWeekOf('2026-12-13'), '2026-W50');
    assert.equal(isoWeekOf('2026-12-14'), '2026-W51');
    assert.equal(weekMonday('2026-W50'), '2026-12-07');
    assert.deepEqual(weekDates('2026-W50'), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    // Week 1 of 2027 starts on Monday 4 January; 1 January 2027 is in 2026-W53.
    assert.equal(weekMonday('2027-W01'), '2027-01-04');
    assert.equal(isoWeekOf('2027-01-01'), '2026-W53');
    assert.equal(weekMonday('2026-W60'), null);
  });
});
