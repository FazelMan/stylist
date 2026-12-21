'use client';
import { type NotificationList, notificationEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { formatJalali, toFaDigits } from '@stylist/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { authedCall } from '../lib/api';

const POLL_MS = 30_000;

/** In-app notifications (ADR 0015): unread count in the header, list on click, polled. */
export function NotificationBell() {
  const router = useRouter();
  const [data, setData] = useState<NotificationList | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(
    () =>
      authedCall(notificationEndpoints.list).then(setData, () => {
        // Not signed in or offline: the bell stays empty.
      }),
    [],
  );

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => {
      document.removeEventListener('mousedown', close);
    };
  }, [open]);

  async function openItem(id: string, link: string | null) {
    await authedCall(notificationEndpoints.markRead, undefined, { params: { id } }).catch(
      () => undefined,
    );
    setOpen(false);
    await load();
    if (link?.startsWith('/')) router.push(link);
  }

  async function readAll() {
    await authedCall(notificationEndpoints.markAllRead).catch(() => undefined);
    await load();
  }

  const unread = data?.unread ?? 0;
  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
        }}
        aria-label={
          unread > 0
            ? t('notifications.unread', { count: toFaDigits(unread) })
            : t('notifications.bell')
        }
        aria-expanded={open}
        data-testid="notification-bell"
        className="relative flex h-11 w-11 items-center justify-center rounded-lg border border-gray-200 bg-white hover:bg-gray-50"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden
        >
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unread > 0 ? (
          <span
            className="absolute -top-1 -start-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-xs font-bold text-white"
            data-testid="notification-count"
          >
            {toFaDigits(unread > 99 ? '99+' : unread)}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute end-0 z-20 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-gray-100 p-3">
            <p className="font-bold">{t('notifications.bell')}</p>
            {unread > 0 ? (
              <button
                type="button"
                className="text-sm text-brand-600"
                onClick={() => void readAll()}
              >
                {t('notifications.markAllRead')}
              </button>
            ) : null}
          </div>
          {data && data.items.length > 0 ? (
            <ul
              className="max-h-96 divide-y divide-gray-100 overflow-y-auto"
              data-testid="notification-list"
            >
              {data.items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => void openItem(n.id, n.link)}
                    className={`flex w-full flex-col gap-1 p-3 text-start hover:bg-gray-50 ${n.readAt ? 'text-gray-500' : ''}`}
                  >
                    <span className={n.readAt ? 'text-sm' : 'text-sm font-bold'}>{n.titleFa}</span>
                    {n.bodyFa ? (
                      <span className="whitespace-pre-line text-xs">{n.bodyFa}</span>
                    ) : null}
                    <span className="text-xs text-gray-400">
                      {formatJalali(new Date(n.createdAt), true)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-3 text-sm text-gray-500">{t('notifications.empty')}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
