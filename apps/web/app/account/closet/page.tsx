'use client';
import {
  ApiError,
  CLIMATES,
  type CapsuleResponse,
  type Climate,
  type ClosetItem,
  type ClosetResponse,
  type StylistSlot,
  TREND_COLORS,
  VISUAL_PHOTO_CONTENT_TYPES,
  VISUAL_PHOTO_MAX_BYTES,
  type VisualGarment,
  closetEndpoints,
  buyerEndpoints,
  visualEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Skeleton, formatJalali, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { ImagePlus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, authedCall, messageOf } from '../../../lib/api';
import { loadOffline, saveOffline } from '../../../lib/offline';
import { useRequireLogin } from '../../../lib/require-login';

const slotName = (s: StylistSlot) => t(`stylist.slots.${s}` as MessageKey);
const slotList = (slots: readonly StylistSlot[]) => slots.map(slotName).join('، ');
const sleep = (ms: number) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

/**
 * The buyer's digital closet (M4.2, ADR 0037): delivered purchases come in by themselves; a
 * product link or a photo adds more. The photo goes through visual search and is deleted right
 * after the garment is recognised; only its category and the chosen colour are kept.
 */
export default function ClosetPage() {
  const ok = useRequireLogin('/account/closet');
  const [fitting, setFitting] = useState(false);
  useEffect(() => {
    if (!ok) return;
    let live = true;
    void authedCall(buyerEndpoints.sizeProfile)
      .then((data) => {
        if (live) setFitting(data.privateFitting === true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [ok]);
  const toast = useToast();
  const [closet, setCloset] = useState<ClosetResponse | null>(null);
  const [url, setUrl] = useState('');
  const [photo, setPhoto] = useState<
    | { kind: 'idle' }
    | { kind: 'busy' }
    | { kind: 'pick'; id: string; garments: VisualGarment[]; garment: number; color: string }
  >({ kind: 'idle' });
  const [days, setDays] = useState(3);
  const [climate, setClimate] = useState<Climate>('MILD');
  const [plan, setPlan] = useState<CapsuleResponse | null>(null);
  const tripVersion = useRef(0);
  const [planning, setPlanning] = useState(false);
  const invalidateTrip = useCallback(() => {
    tripVersion.current += 1;
    setPlanning(false);
    setPlan(null);
  }, []);
  const [offlineAt, setOfflineAt] = useState<number | null>(null);

  const reload = useCallback(() => {
    authedCall(closetEndpoints.list)
      .then((c) => {
        invalidateTrip();
        setCloset(c);
        setOfflineAt(null);
        saveOffline('closet', c);
      })
      .catch((err: unknown) => {
        // No network (M4.6): the copy last seen online, marked as such.
        const saved = err instanceof ApiError ? null : loadOffline<ClosetResponse>('closet');
        if (saved) {
          setCloset(saved.value);
          setOfflineAt(saved.at);
        } else toast.show(messageOf(err), 'error');
      });
  }, [toast, invalidateTrip]);

  useEffect(() => {
    if (ok) reload();
  }, [ok, reload]);

  async function addLink() {
    try {
      await authedCall(closetEndpoints.addLink, { url });
      setUrl('');
      toast.show(t('closet.added'), 'success');
      reload();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  async function fromPhoto(file: File) {
    if (
      !(VISUAL_PHOTO_CONTENT_TYPES as readonly string[]).includes(file.type) ||
      file.size > VISUAL_PHOTO_MAX_BYTES
    ) {
      toast.show(t('discovery.visualBadType'), 'error');
      return;
    }
    setPhoto({ kind: 'busy' });
    try {
      const signed = await api.call(visualEndpoints.upload, {
        contentType: file.type as (typeof VISUAL_PHOTO_CONTENT_TYPES)[number],
        bytes: file.size,
      });
      const put = await fetch(signed.uploadUrl, {
        method: 'PUT',
        headers: signed.headers,
        body: file,
      });
      if (!put.ok) throw new Error(t('errors.VISUAL_SEARCH_FAILED'));
      const params = { id: signed.id };
      let v = await api.call(visualEndpoints.submit, undefined, { params });
      const end = Date.now() + 60_000;
      while ((v.status === 'QUEUED' || v.status === 'RUNNING') && Date.now() < end) {
        await sleep(1500);
        v = await api.call(visualEndpoints.get, undefined, { params });
      }
      if (v.status !== 'DONE' || v.garments.length === 0) {
        throw new Error(v.errorMessage ?? t('errors.CLOSET_CATEGORY_UNKNOWN'));
      }
      setPhoto({
        kind: 'pick',
        id: v.id,
        garments: v.garments,
        garment: 0,
        color: TREND_COLORS[0],
      });
    } catch (err) {
      setPhoto({ kind: 'idle' });
      toast.show(messageOf(err), 'error');
    }
  }

  async function savePhoto() {
    if (photo.kind !== 'pick') return;
    try {
      await authedCall(closetEndpoints.addPhoto, {
        visualSearchId: photo.id,
        garment: photo.garment,
        colorName: photo.color,
      });
      setPhoto({ kind: 'idle' });
      toast.show(t('closet.added'), 'success');
      reload();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  async function remove(item: ClosetItem) {
    try {
      await authedCall(closetEndpoints.remove, undefined, { params: { itemId: item.id } });
      invalidateTrip();
      const items = closet?.items.filter((i) => i.id !== item.id) ?? [];
      const updated = {
        items,
        ownedSlots: [...new Set(items.flatMap((i) => (i.slot ? [i.slot] : [])))],
      };
      setCloset(updated);
      saveOffline('closet', updated);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  async function planTrip() {
    if (planning) return;
    const version = ++tripVersion.current;
    setPlanning(true);
    try {
      const result = await authedCall(closetEndpoints.capsule, {
        days,
        climate,
        occasion: 'TRAVEL',
      });
      if (version === tripVersion.current) setPlan(result);
    } catch (err) {
      if (version === tripVersion.current) toast.show(messageOf(err), 'error');
    } finally {
      if (version === tripVersion.current) setPlanning(false);
    }
  }

  const byId = new Map((closet?.items ?? []).map((i) => [i.id, i]));
  const stylistHref = (owned: readonly StylistSlot[]) =>
    `/stylist${owned.length ? `?owned=${owned.join(',')}` : ''}`;
  const owned = closet?.ownedSlots ?? [];

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <Link href="/account" className="text-sm underline">
        {t('buyer.account')}
      </Link>
      <h1 className="text-xl font-bold">{t('closet.title')}</h1>
      {ok && fitting && (
        <Link
          href="/admin/private-beta"
          className="rounded-2xl bg-[#f6f1eb] px-4 py-3 text-sm text-[#542536]"
        >
          پرو با عکس من · استایل‌های ذخیره‌شده ←
        </Link>
      )}
      <p className="text-sm text-gray-700">{t('closet.intro')}</p>
      {offlineAt !== null ? (
        <p
          className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900"
          data-testid="closet-offline"
        >
          {t('closet.offline', { date: formatJalali(new Date(offlineAt), true) })}
        </p>
      ) : null}
      <Link href="/account/closet/family" className="text-sm underline" data-testid="closet-family">
        {t('closet.familyLink')}
      </Link>

      <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <label className="flex flex-col gap-1 text-sm">
          <span>{t('closet.addLink')}</span>
          <span className="flex gap-2">
            <input
              dir="ltr"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
              }}
              placeholder={t('closet.linkPlaceholder')}
              className="h-10 min-w-0 flex-1 rounded-lg border border-gray-300 p-2"
              data-testid="closet-link"
            />
            <Button onClick={() => void addLink()} disabled={url.trim().length < 8}>
              {t('closet.add')}
            </Button>
          </span>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>{t('closet.addPhoto')}</span>
          <span className="photo-upload flex min-h-14 items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 bg-gray-50 px-3 text-brand-700">
            <ImagePlus size={20} aria-hidden />
            {t('editorial.selectPhoto')}
            <input
              className="sr-only"
              type="file"
              accept={VISUAL_PHOTO_CONTENT_TYPES.join(',')}
              disabled={photo.kind === 'busy'}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void fromPhoto(f);
                e.target.value = '';
              }}
              data-testid="closet-photo"
            />
          </span>
          <span className="text-xs text-gray-600">{t('closet.photoNote')}</span>
        </label>
        {photo.kind === 'busy' ? (
          <p className="text-sm text-gray-700" role="status">
            {t('closet.photoChecking')}
          </p>
        ) : null}
        {photo.kind === 'pick' ? (
          <div className="flex flex-wrap items-end gap-2" data-testid="closet-photo-pick">
            {photo.garments.length > 1 ? (
              <label className="flex flex-col gap-1 text-sm">
                <span>{t('closet.garment')}</span>
                <select
                  value={photo.garment}
                  onChange={(e) => {
                    setPhoto({ ...photo, garment: Number(e.target.value) });
                  }}
                  className="h-10 rounded-lg border border-gray-300 px-2"
                >
                  {photo.garments.map((g) => (
                    <option key={g.index} value={g.index}>
                      {g.categoryName ?? '—'}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="text-sm font-medium">{photo.garments[0]?.categoryName ?? '—'}</span>
            )}
            <label className="flex flex-col gap-1 text-sm">
              <span>{t('closet.color')}</span>
              <select
                value={photo.color}
                onChange={(e) => {
                  setPhoto({ ...photo, color: e.target.value });
                }}
                className="h-10 rounded-lg border border-gray-300 px-2"
                data-testid="closet-photo-color"
              >
                {TREND_COLORS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <Button onClick={() => void savePhoto()}>{t('closet.save')}</Button>
          </div>
        ) : null}
      </section>

      {closet === null ? (
        <Skeleton className="h-40 w-full" />
      ) : closet.items.length === 0 ? (
        <p className="text-sm text-gray-700">{t('closet.empty')}</p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="closet">
            {closet.items.map((i) => (
              <li key={i.id} className="flex flex-col gap-1 text-sm" data-testid="closet-item">
                <div className="aspect-[3/4] overflow-hidden rounded-lg bg-gray-100">
                  {i.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- WebP from public-media
                    <img src={i.image.w400} alt={i.title} className="size-full object-cover" />
                  ) : (
                    <span className="flex size-full items-center justify-center p-2 text-center text-gray-600">
                      {i.slot ? slotName(i.slot) : i.categoryId}
                    </span>
                  )}
                </div>
                <span className="font-medium">{i.title}</span>
                <span className="text-gray-600">
                  {i.colorName} · {t(`closet.source.${i.source}`)}
                </span>
                <Button variant="ghost" className="self-start" onClick={() => void remove(i)}>
                  {t('closet.remove')}
                </Button>
              </li>
            ))}
          </ul>
          {owned.length > 0 ? (
            <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
              <p className="text-sm text-gray-700">
                {t('closet.completeNote', { slots: slotList(owned) })}
              </p>
              <Link
                href={stylistHref(owned)}
                className="self-start rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white"
                data-testid="closet-complete"
              >
                {t('closet.completeWithStylist')}
              </Link>
            </section>
          ) : null}
        </>
      )}

      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">{t('closet.tripTitle')}</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span>{t('closet.days')}</span>
            <select
              value={days}
              onChange={(e) => {
                invalidateTrip();
                setDays(Number(e.target.value));
              }}
              className="h-10 rounded-lg border border-gray-300 px-2"
              data-testid="closet-days"
            >
              {Array.from({ length: 14 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {toFaDigits(d)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span>{t('closet.climateLabel')}</span>
            <select
              value={climate}
              onChange={(e) => {
                invalidateTrip();
                setClimate(e.target.value as Climate);
              }}
              className="h-10 rounded-lg border border-gray-300 px-2"
              data-testid="closet-climate"
            >
              {CLIMATES.map((c) => (
                <option key={c} value={c}>
                  {t(`closet.climate.${c}`)}
                </option>
              ))}
            </select>
          </label>
          <Button loading={planning} onClick={() => void planTrip()} data-testid="closet-plan">
            {t('closet.plan')}
          </Button>
        </div>
        {plan ? (
          <div className="flex flex-col gap-2 text-sm" data-testid="closet-trip">
            {plan.pack.length > 0 ? (
              <p className="font-medium">
                {t('closet.pack', {
                  count: toFaDigits(plan.pack.length),
                  combos: toFaDigits(plan.combos),
                })}
              </p>
            ) : null}
            <ol className="flex flex-col gap-1">
              {plan.days.map((d) => (
                <li key={d.day}>
                  {t('closet.day', { day: toFaDigits(d.day) })}:{' '}
                  {d.items.map((id) => byId.get(id)?.title ?? '').join(' + ')}
                </li>
              ))}
            </ol>
            {plan.missing.length > 0 ? (
              <>
                <p className="text-amber-800" data-testid="closet-missing">
                  {t('closet.missing', { slots: slotList(plan.missing) })}
                </p>
                <Link
                  href={stylistHref(owned.filter((s) => !plan.missing.includes(s)))}
                  className="self-start underline"
                >
                  {t('closet.findMissing')}
                </Link>
              </>
            ) : null}
          </div>
        ) : null}
      </section>
    </main>
  );
}
