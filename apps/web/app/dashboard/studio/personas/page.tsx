'use client';
import Image from 'next/image';
import { type PersonaView, SHOP_PERSONA_LIMIT, studioEndpoints as ep } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import {
  Button,
  Input,
  JalaliDatePicker,
  Select,
  Skeleton,
  toFaDigits,
  todayIso,
  useToast,
} from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AiUnavailableBanner, useAiStatus } from '../../../../lib/ai-status';
import { authedCall, messageOf } from '../../../../lib/api';
import { uploadImage } from '../../../../lib/catalog';
import { useShop } from '../../../../lib/dashboard-context';

const label = (key: string) => t(key as never);

/** Persona library (M1.7 ب task 3): public synthetic models and the shop's own (at most 20). */
export default function PersonasPage() {
  const shop = useShop();
  const ai = useAiStatus();
  const toast = useToast();
  const readOnly = shop.role === 'VIEWER';
  const [list, setList] = useState<PersonaView[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [gender, setGender] = useState<'FEMALE' | 'MALE'>('FEMALE');
  const [height, setHeight] = useState(168);
  const [photo, setPhoto] = useState<File | null>(null);
  const [consent, setConsent] = useState<File | null>(null);
  const [until, setUntil] = useState('');

  const fetchList = useCallback(
    () => authedCall(ep.personaList, undefined, { params: { shopId: shop.id } }),
    [shop.id],
  );
  const load = useCallback(async () => {
    try {
      setList(await fetchList());
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }, [fetchList, toast]);

  useEffect(() => {
    let cancelled = false;
    fetchList()
      .then((l) => {
        if (!cancelled) setList(l);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [fetchList, toast]);

  async function addReal() {
    if (!photo || !consent || !until) return;
    setBusy(true);
    try {
      const noop = () => undefined;
      const p = await uploadImage(shop.id, null, photo, noop);
      const c = await uploadImage(shop.id, null, consent, noop);
      await authedCall(
        ep.personaCreate,
        {
          name: name.trim(),
          gender,
          heightCm: height,
          mediaId: p.id,
          consentMediaId: c.id,
          consentExpiresAt: new Date(`${until}T23:59:59Z`).toISOString(),
        },
        { params: { shopId: shop.id } },
      );
      setAdding(false);
      await load();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      await authedCall(ep.personaDelete, undefined, { params: { shopId: shop.id, personaId: id } });
      toast.show(t('studio.personaDeleted'), 'success');
      await load();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  const own = list?.filter((p) => !p.public) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <Link href="/dashboard/studio" className="text-sm text-brand-700 underline">
          {t('studio.title')}
        </Link>
        <h1 className="text-xl font-bold">{t('studio.personas')}</h1>
        <p className="text-sm text-gray-700">
          {t('studio.personasIntro')} ({toFaDigits(String(own.length))}/
          {toFaDigits(String(SHOP_PERSONA_LIMIT))})
        </p>
        <AiUnavailableBanner status={ai} />
      </header>
      {list === null ? (
        <Skeleton className="h-40" />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="persona-list">
          {list.map((p, index) => (
            <li
              key={p.id}
              className="flex flex-col gap-1 rounded-lg border border-gray-200 p-2 text-sm"
              data-testid="persona"
            >
              {p.imageUrl ? (
                <Image
                  loading={index < 4 ? 'eager' : 'lazy'}
                  unoptimized
                  width={400}
                  height={600}
                  src={p.imageUrl}
                  alt=""
                  className="aspect-[2/3] w-full rounded-xl object-cover"
                />
              ) : (
                <div className="flex aspect-[2/3] w-full items-center justify-center rounded bg-gray-50 p-2 text-center text-xs text-gray-500">
                  {p.public
                    ? t('studio.personaNoPhoto')
                    : label(`studio.personaStatus.${p.status}`)}
                </div>
              )}
              <span className="font-medium">{p.name}</span>
              <span className="text-xs text-gray-600">
                {p.public ? t('studio.personaPublic') : t('studio.personaOwn')}
                {p.heightCm ? ` · ${toFaDigits(String(p.heightCm))}` : ''}
                {' · '}
                {label(`studio.personaStatus.${p.status}`)}
              </span>
              {!readOnly && !p.public ? (
                <Button variant="ghost" onClick={() => void remove(p.id)}>
                  {t('studio.personaDelete')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {readOnly ? null : adding ? (
        <section className="flex flex-col gap-3 rounded-lg border border-gray-200 p-3">
          <Input
            label={t('studio.name')}
            value={name}
            maxLength={40}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label={t('studio.personaGender')}
              value={gender}
              options={(['FEMALE', 'MALE'] as const).map((g) => ({
                value: g,
                label: label(`photoshoot.packs.values.${g}`),
              }))}
              onChange={(e) => {
                setGender(e.target.value === 'MALE' ? 'MALE' : 'FEMALE');
              }}
            />
            <Input
              label={t('studio.personaHeight')}
              type="number"
              inputMode="numeric"
              min={150}
              max={200}
              value={height}
              onChange={(e) => {
                setHeight(Number(e.target.value) || 168);
              }}
            />
          </div>
          <label className="flex flex-col gap-1 text-sm">
            {t('studio.personaPhoto')}
            <span className="file-control">
              <span dir="auto">{photo?.name ?? t('editorial.selectPhoto')}</span>
              <input
                className="sr-only"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  setPhoto(e.target.files?.[0] ?? null);
                }}
              />
            </span>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t('studio.personaConsent')}
            <span className="file-control">
              <span dir="auto">{consent?.name ?? t('editorial.selectPhoto')}</span>
              <input
                className="sr-only"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  setConsent(e.target.files?.[0] ?? null);
                }}
              />
            </span>
          </label>
          <JalaliDatePicker
            label={t('studio.personaConsentUntil')}
            value={until}
            min={todayIso()}
            onChange={(v) => {
              setUntil(v);
            }}
          />
          <div>
            <Button
              loading={busy}
              disabled={!name.trim() || !photo || !consent || !until}
              onClick={() => void addReal()}
            >
              {t('studio.personaSave')}
            </Button>
          </div>
        </section>
      ) : (
        <div>
          <Button
            variant="secondary"
            onClick={() => {
              setAdding(true);
            }}
          >
            {t('studio.personaReal')}
          </Button>
        </div>
      )}
    </div>
  );
}
