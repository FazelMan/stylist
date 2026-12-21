'use client';
import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  endImpersonation,
  impersonationSnapshot,
  onImpersonationChange,
  parseImpersonation,
} from '../lib/api';

const mmss = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return toFaDigits(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
};

/**
 * ADR 0081: on every page of a tab where an admin is signed in as someone else, a fixed bar says
 * so, counts down the 30 minutes and offers the way back. At zero the session is ended and the
 * console page that started it is reopened.
 */
export function ImpersonationBanner() {
  const raw = useSyncExternalStore(onImpersonationChange, impersonationSnapshot, () => null);
  const state = parseImpersonation(raw);
  const [left, setLeft] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  const expiresAt = state?.expiresAt;

  useEffect(() => {
    if (!expiresAt) return;
    const end = new Date(expiresAt).getTime();
    const tick = () => {
      const ms = end - Date.now();
      setLeft(ms);
      if (ms <= 0) {
        clearInterval(timer);
        void endImpersonation().then((back) => {
          window.location.assign(back);
        });
      }
    };
    const timer = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [expiresAt]);

  if (!state) return null;

  async function exit() {
    setLeaving(true);
    window.location.assign(await endImpersonation());
  }

  return (
    <div
      role="status"
      data-testid="impersonation-banner"
      className="sticky top-0 z-[60] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-red-700 px-3 py-2 text-center text-sm text-white shadow print:hidden"
    >
      <span className="font-semibold">
        {t('admin.impersonate.banner', { name: state.label })}
      </span>
      {left !== null ? (
        <span className="tabular-nums opacity-90" data-testid="impersonation-left">
          {left > 0
            ? t('admin.impersonate.remaining', { time: mmss(left) })
            : t('admin.impersonate.expired')}
        </span>
      ) : null}
      <button
        type="button"
        onClick={() => void exit()}
        disabled={leaving}
        className="rounded-full bg-white px-3 py-1 text-xs font-bold text-red-800 hover:bg-red-50 disabled:opacity-60"
        data-testid="impersonation-exit"
      >
        {t('admin.impersonate.exit')}
      </button>
    </div>
  );
}
