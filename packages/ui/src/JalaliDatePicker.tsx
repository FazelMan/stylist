'use client';
import { t } from '@stylist/i18n';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from './cn';
import { toFaDigits } from './format';
import {
  JALALI_MONTHS,
  JALALI_WEEKDAYS_SHORT,
  type JDate,
  addDaysIso,
  formatJalaliIso,
  isoToJalali,
  jalaliMonthLength,
  jalaliToIso,
  jalaliWeekday,
  todayIso,
} from './jalali';

/**
 * The one date field of the whole web (owner request 2026-12-21: «تمام datepickerها», the design of
 * the Holiday panel). No native <input type="date"> anywhere: it shows mm/dd/yyyy and a Gregorian
 * calendar. Phone: a sheet from the bottom with large touch targets; wider screens: a popover under
 * the field. Value in and out is Gregorian ISO "YYYY-MM-DD", so the APIs keep their format; people
 * only ever see Jalali.
 */
export interface JalaliDatePickerProps {
  /** Visible label above the field (like Input). */
  label: string;
  value: string;
  onChange: (iso: string) => void;
  /** Earliest / latest day that may be picked, ISO. */
  min?: string | undefined;
  max?: string | undefined;
  clearable?: boolean;
  placeholder?: string;
  hint?: string | undefined;
  error?: string | undefined;
  disabled?: boolean;
  className?: string;
  testId?: string;
}

function Svg({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
const CALENDAR = 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4';
const DOWN = 'M6 9l6 6 6-6';
const RIGHT = 'M9 6l6 6-6 6';
const LEFT = 'M15 6l-6 6 6 6';
const CLOSE = 'M6 6l12 12M18 6L6 18';

export function JalaliDatePicker({
  label,
  value,
  onChange,
  min,
  max,
  clearable = false,
  placeholder,
  hint,
  error,
  disabled = false,
  className,
  testId,
}: JalaliDatePickerProps) {
  const id = useId();
  const date = value ? value.slice(0, 10) : '';
  const selected = isoToJalali(date);
  const today = todayIso();
  const todayJ = isoToJalali(today) ?? { jy: 1405, jm: 1, jd: 1 };

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<{ jy: number; jm: number }>(() => {
    const j = selected ?? todayJ;
    return { jy: j.jy, jm: j.jm };
  });
  const [mode, setMode] = useState<'days' | 'months'>('days');
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  const show = () => {
    const j = selected ?? todayJ;
    setView({ jy: j.jy, jm: j.jm });
    setMode('days');
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (box.current && e.target instanceof Node && !box.current.contains(e.target))
        setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    // The keyboard starts on the chosen (or today's) day.
    const frame = requestAnimationFrame(() => {
      sheet.current
        ?.querySelector<HTMLButtonElement>("[data-focus='1']")
        ?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const allowed = (iso: string) =>
    (!min || iso >= min.slice(0, 10)) && (!max || iso <= max.slice(0, 10));

  const pick = (j: JDate) => {
    const iso = jalaliToIso(j);
    if (!allowed(iso)) return;
    onChange(iso);
    setOpen(false);
  };

  const move = (delta: number) => {
    setView((v) => {
      const m = v.jm + delta;
      if (m < 1) return { jy: v.jy - 1, jm: 12 };
      if (m > 12) return { jy: v.jy + 1, jm: 1 };
      return { jy: v.jy, jm: m };
    });
  };

  const cells = useMemo(() => {
    const lead = jalaliWeekday(view.jy, view.jm, 1);
    const days = jalaliMonthLength(view.jy, view.jm);
    return [
      ...Array.from({ length: lead }, () => null),
      ...Array.from({ length: days }, (_, i) => i + 1),
    ];
  }, [view]);

  const shown = date ? formatJalaliIso(date, true) : '';
  const focusDay =
    selected && selected.jy === view.jy && selected.jm === view.jm
      ? selected.jd
      : todayJ.jy === view.jy && todayJ.jm === view.jm
        ? todayJ.jd
        : 1;
  const empty = placeholder ?? t('datePicker.placeholder');

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <span id={`${id}-label`} className="text-sm font-medium text-gray-800">
        {label}
      </span>
      <div ref={box} className="relative">
        <button
          type="button"
          disabled={disabled}
          data-testid={testId}
          data-value={date}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-labelledby={`${id}-label ${id}-value`}
          aria-invalid={error ? true : undefined}
          onClick={() => {
            if (open) setOpen(false);
            else show();
          }}
          className={cn(
            'flex h-12 w-full min-w-0 items-center gap-2 rounded-xl border bg-white px-3 text-start text-base outline-none transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:opacity-60',
            error ? 'border-red-500' : open ? 'border-brand-500' : 'border-gray-300',
          )}
        >
          <span className="text-gray-500">
            <Svg d={CALENDAR} />
          </span>
          <span
            id={`${id}-value`}
            className={cn('flex-1 truncate', shown ? 'text-gray-900' : 'text-gray-400')}
          >
            {shown || empty}
          </span>
          <span className="text-gray-500">
            <Svg d={DOWN} size={14} />
          </span>
        </button>

        {open ? (
          <>
            {/* Dims the page behind the phone sheet. */}
            <div
              className="fixed inset-0 z-[90] bg-black/30 sm:hidden"
              aria-hidden="true"
              onClick={() => {
                setOpen(false);
              }}
            />
            <div
              ref={sheet}
              role="dialog"
              aria-label={label}
              data-testid={testId ? `${testId}-calendar` : undefined}
              className="fixed inset-x-0 bottom-0 z-[100] max-h-[90vh] overflow-y-auto rounded-t-2xl border border-gray-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:start-0 sm:top-full sm:mt-2 sm:w-[320px] sm:rounded-2xl sm:p-3"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-gray-300 sm:hidden" />
              <div className="mb-2 flex items-center justify-between gap-2 sm:hidden">
                <span className="font-bold">{label}</span>
                <button
                  type="button"
                  className="grid size-9 place-items-center rounded-lg border border-gray-200 hover:bg-gray-50"
                  onClick={() => {
                    setOpen(false);
                  }}
                  aria-label={t('datePicker.close')}
                >
                  <Svg d={CLOSE} />
                </button>
              </div>

              <div className="mb-2 flex items-center justify-between">
                <button
                  type="button"
                  className="grid size-9 place-items-center rounded-lg border border-gray-200 hover:bg-gray-50"
                  onClick={() => {
                    if (mode === 'days') move(-1);
                    else setView((v) => ({ ...v, jy: v.jy - 1 }));
                  }}
                  aria-label={t(mode === 'days' ? 'datePicker.prevMonth' : 'datePicker.prevYear')}
                >
                  <Svg d={RIGHT} size={18} />
                </button>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded-lg px-3 py-1.5 font-bold hover:bg-gray-100"
                  onClick={() => {
                    setMode(mode === 'days' ? 'months' : 'days');
                  }}
                  aria-label={t('datePicker.pickMonth')}
                  data-testid={testId ? `${testId}-month` : undefined}
                >
                  {mode === 'days'
                    ? `${JALALI_MONTHS[view.jm - 1] ?? ''} ${toFaDigits(view.jy)}`
                    : toFaDigits(view.jy)}
                  <Svg d={DOWN} size={14} />
                </button>
                <button
                  type="button"
                  className="grid size-9 place-items-center rounded-lg border border-gray-200 hover:bg-gray-50"
                  onClick={() => {
                    if (mode === 'days') move(1);
                    else setView((v) => ({ ...v, jy: v.jy + 1 }));
                  }}
                  aria-label={t(mode === 'days' ? 'datePicker.nextMonth' : 'datePicker.nextYear')}
                >
                  <Svg d={LEFT} size={18} />
                </button>
              </div>

              {mode === 'months' ? (
                <div className="grid grid-cols-3 gap-2">
                  {JALALI_MONTHS.map((m, i) => (
                    <button
                      key={m}
                      type="button"
                      className={cn(
                        'h-12 rounded-xl text-sm',
                        view.jm === i + 1
                          ? 'bg-brand-600 font-bold text-white'
                          : 'bg-gray-50 hover:bg-brand-50',
                      )}
                      onClick={() => {
                        setView((v) => ({ ...v, jm: i + 1 }));
                        setMode('days');
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-7 gap-1 text-center" role="grid">
                  {JALALI_WEEKDAYS_SHORT.map((w, i) => (
                    <div
                      key={w}
                      className={cn(
                        'pb-1 text-xs font-bold',
                        i === 6 ? 'text-red-600' : 'text-gray-500',
                      )}
                    >
                      {w}
                    </div>
                  ))}
                  {cells.map((d, i) => {
                    if (d === null) return <div key={`e${String(i)}`} />;
                    const iso = jalaliToIso({ jy: view.jy, jm: view.jm, jd: d });
                    const isSel = iso === date;
                    const isToday = iso === today;
                    const off = !allowed(iso);
                    const friday = i % 7 === 6;
                    return (
                      <button
                        key={iso}
                        type="button"
                        disabled={off}
                        data-focus={d === focusDay ? '1' : undefined}
                        data-iso={iso}
                        onClick={() => {
                          pick({ jy: view.jy, jm: view.jm, jd: d });
                        }}
                        aria-label={formatJalaliIso(iso, true)}
                        aria-pressed={isSel}
                        className={cn(
                          'h-11 rounded-xl text-[15px] tabular-nums sm:h-9 sm:text-sm',
                          isSel
                            ? 'bg-brand-600 font-bold text-white'
                            : off
                              ? 'cursor-not-allowed text-gray-300'
                              : cn(
                                  'hover:bg-brand-50',
                                  friday && 'text-red-600',
                                  isToday && 'font-bold ring-2 ring-inset ring-brand-500',
                                ),
                        )}
                      >
                        {toFaDigits(d)}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50"
                  disabled={!allowed(today)}
                  onClick={() => {
                    setView({ jy: todayJ.jy, jm: todayJ.jm });
                    setMode('days');
                    pick(todayJ);
                  }}
                >
                  {t('datePicker.today')}
                </button>
                {clearable && value ? (
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-sm text-brand-700 hover:bg-brand-50"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                    }}
                  >
                    {t('datePicker.clear')}
                  </button>
                ) : null}
              </div>
            </div>
          </>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p className="text-sm text-gray-500">{hint}</p>
      ) : null}
    </div>
  );
}

/** Quick ranges of a report filter, as in the Holiday panel: today, yesterday, 7 and 31 days. */
export const DATE_PRESETS = [
  { key: 'today', days: 1, back: 0 },
  { key: 'yesterday', days: 1, back: 1 },
  { key: 'last7', days: 7, back: 0 },
  { key: 'last31', days: 31, back: 0 },
] as const;
export type DatePreset = (typeof DATE_PRESETS)[number]['key'];

/** The from/to of a preset, ISO, ending today (Tehran) or yesterday. */
export function presetRange(preset: DatePreset, today: string = todayIso()) {
  const p = DATE_PRESETS.find((x) => x.key === preset) ?? DATE_PRESETS[0];
  const to = addDaysIso(today, -p.back);
  return { from: addDaysIso(to, -(p.days - 1)), to };
}

export interface JalaliDateRangeProps {
  fromLabel: string;
  toLabel: string;
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
  /** Latest selectable day; defaults to today (report filters never look into the future). */
  max?: string | undefined;
  presets?: boolean;
  clearable?: boolean;
  className?: string;
  testId?: string;
}

/** A from/to pair whose ends cannot cross, with the quick-range chips under it. */
export function JalaliDateRange({
  fromLabel,
  toLabel,
  from,
  to,
  onChange,
  max,
  presets = true,
  clearable = true,
  className,
  testId,
}: JalaliDateRangeProps) {
  const today = todayIso();
  const last = max ?? today;
  const active = DATE_PRESETS.find((p) => {
    const r = presetRange(p.key, today);
    return r.from === from && r.to === to;
  })?.key;
  return (
    <div className={cn('flex flex-col gap-2', className)} data-testid={testId}>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <JalaliDatePicker
          label={fromLabel}
          value={from}
          max={to || last}
          clearable={clearable}
          onChange={(v) => {
            onChange({ from: v, to });
          }}
          testId={testId ? `${testId}-from` : undefined}
        />
        <JalaliDatePicker
          label={toLabel}
          value={to}
          min={from || undefined}
          max={last}
          clearable={clearable}
          onChange={(v) => {
            onChange({ from, to: v });
          }}
          testId={testId ? `${testId}-to` : undefined}
        />
      </div>
      {presets ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('datePicker.quick')}>
          {DATE_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={active === p.key}
              onClick={() => {
                onChange(presetRange(p.key, today));
              }}
              className={cn(
                'rounded-full border px-4 py-1.5 text-sm',
                active === p.key
                  ? 'border-brand-600 bg-brand-50 font-bold text-brand-700'
                  : 'border-gray-300 text-gray-700 hover:bg-gray-50',
              )}
            >
              {t(`datePicker.${p.key}`)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
