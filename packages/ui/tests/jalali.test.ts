import { describe, expect, it } from 'vitest';
import {
  JALALI_MONTHS,
  JALALI_WEEKDAYS_SHORT,
  addDaysIso,
  formatJalaliIso,
  isoToJalali,
  jalaliMonthLength,
  jalaliToIso,
  jalaliWeekday,
  presetRange,
  todayIso,
} from '../src';

describe('Jalali calendar (the date picker of the whole web)', () => {
  it('converts both ways, across Nowruz and leap years', () => {
    expect(isoToJalali('2026-03-21')).toEqual({ jy: 1405, jm: 1, jd: 1 });
    expect(isoToJalali('2026-12-21')).toEqual({ jy: 1405, jm: 9, jd: 30 });
    expect(jalaliToIso({ jy: 1403, jm: 12, jd: 30 })).toBe('2025-03-20'); // 1403 is leap
    expect(jalaliMonthLength(1403, 12)).toBe(30);
    expect(jalaliMonthLength(1404, 12)).toBe(29);
    for (let d = 0; d < 800; d += 7) {
      const iso = addDaysIso('2025-01-01', d);
      const j = isoToJalali(iso);
      expect(j && jalaliToIso(j)).toBe(iso);
    }
  });

  it('names months and the Saturday-first week in Persian, Fridays last', () => {
    expect(JALALI_MONTHS[0]).toBe('فروردین');
    expect(JALALI_MONTHS[9]).toBe('دی');
    expect(JALALI_WEEKDAYS_SHORT).toHaveLength(7);
    expect(jalaliWeekday(1405, 9, 30)).toBe(2); // Monday 2026-12-21
    expect(formatJalaliIso('2026-12-21', true)).toBe('دوشنبه ۳۰ آذر ۱۴۰۵');
  });

  it('quick ranges end today or yesterday in Tehran', () => {
    expect(todayIso(new Date('2026-12-20T21:00:00Z'))).toBe('2026-12-21'); // 00:30 Tehran
    expect(presetRange('today', '2026-12-21')).toEqual({ from: '2026-12-21', to: '2026-12-21' });
    expect(presetRange('yesterday', '2026-12-21')).toEqual({
      from: '2026-12-20',
      to: '2026-12-20',
    });
    expect(presetRange('last7', '2026-12-21')).toEqual({ from: '2026-12-15', to: '2026-12-21' });
    expect(presetRange('last31', '2026-03-01')).toEqual({ from: '2026-01-30', to: '2026-03-01' });
  });
});
