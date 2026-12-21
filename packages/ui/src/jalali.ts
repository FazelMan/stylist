// Jalali (Solar Hijri) ⇄ Gregorian, the jalaali-js algorithm (Borkowski), no dependency.
// Dates cross the API as Gregorian ISO "YYYY-MM-DD"; people only see and pick Jalali (rule 10).
// Ported from the owner's Holiday panel picker (2026-12-21), the reference design.

import { toFaDigits } from './format';

const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394,
  2456, 3178,
] as const;
const div = (a: number, b: number) => Math.trunc(a / b);
const mod = (a: number, b: number) => a - Math.trunc(a / b) * b;

function jalCal(jy: number) {
  const gy = jy + 621;
  let leapJ = -14;
  let jp: number = BREAKS[0];
  let jump = 0;
  for (let i = 1; i < BREAKS.length; i++) {
    const jm = BREAKS[i] ?? 0;
    jump = jm - jp;
    if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}

function g2d(gy: number, gm: number, gd: number) {
  const d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
}

function d2g(jdn: number) {
  let j = 4 * jdn + 139361631;
  j += div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy: number, jm: number, jd: number) {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn: number): JDate {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  let k = jdn - g2d(gy, 3, r.march);
  if (k >= 0) {
    if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}

export interface JDate {
  jy: number;
  jm: number;
  jd: number;
}

export const toJalali = (gy: number, gm: number, gd: number): JDate => d2j(g2d(gy, gm, gd));
export const toGregorian = (jy: number, jm: number, jd: number) => d2g(j2d(jy, jm, jd));
export const isLeapJalali = (jy: number) => jalCal(jy).leap === 0;
export const jalaliMonthLength = (jy: number, jm: number) =>
  jm <= 6 ? 31 : jm <= 11 ? 30 : isLeapJalali(jy) ? 30 : 29;

/** 0 = Saturday … 6 = Friday (the Iranian week). */
export function jalaliWeekday(jy: number, jm: number, jd: number): number {
  const { gy, gm, gd } = toGregorian(jy, jm, jd);
  return (new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay() + 1) % 7;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Gregorian ISO "YYYY-MM-DD" (a time part is ignored) → Jalali, or null. */
export function isoToJalali(iso: string | null | undefined): JDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? toJalali(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

export function jalaliToIso({ jy, jm, jd }: JDate): string {
  const { gy, gm, gd } = toGregorian(jy, jm, jd);
  return `${String(gy)}-${pad(gm)}-${pad(gd)}`;
}

/** Today in Tehran as ISO "YYYY-MM-DD". */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(now);
}

export function addDaysIso(iso: string, days: number): string {
  const [y = 1970, m = 1, d = 1] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${String(t.getUTCFullYear())}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

// Month and weekday names come from the platform's Persian calendar data, not from literals.
const monthFmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', timeZone: 'UTC' });
const weekdayFmt = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', timeZone: 'UTC' });
const weekdayNarrowFmt = new Intl.DateTimeFormat('fa-IR', { weekday: 'narrow', timeZone: 'UTC' });
const utcOf = (j: JDate) => {
  const { gy, gm, gd } = toGregorian(j.jy, j.jm, j.jd);
  return new Date(Date.UTC(gy, gm - 1, gd, 12));
};

/** فروردین … اسفند. */
export const JALALI_MONTHS: readonly string[] = Array.from({ length: 12 }, (_, i) =>
  monthFmt.format(utcOf({ jy: 1405, jm: i + 1, jd: 10 })),
);
// 1405/01/01 is a Saturday (2026-03-21): seven days from it are شنبه … جمعه.
const SAT = { jy: 1405, jm: 1, jd: 1 };
/** شنبه … جمعه. */
export const JALALI_WEEKDAYS: readonly string[] = Array.from({ length: 7 }, (_, i) =>
  weekdayFmt.format(utcOf({ ...SAT, jd: 1 + i })),
);
/** ش … ج. */
export const JALALI_WEEKDAYS_SHORT: readonly string[] = Array.from({ length: 7 }, (_, i) =>
  weekdayNarrowFmt.format(utcOf({ ...SAT, jd: 1 + i })),
);

/** «۲۶ آبان ۱۴۰۵», or «سه‌شنبه ۲۶ آبان ۱۴۰۵» with the weekday. */
export function formatJalaliIso(iso: string, withWeekday = false): string {
  const j = isoToJalali(iso);
  if (!j) return '';
  const text = `${toFaDigits(j.jd)} ${JALALI_MONTHS[j.jm - 1] ?? ''} ${toFaDigits(j.jy)}`;
  return withWeekday ? `${JALALI_WEEKDAYS[jalaliWeekday(j.jy, j.jm, j.jd)] ?? ''} ${text}` : text;
}
