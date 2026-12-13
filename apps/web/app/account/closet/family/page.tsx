'use client';
import {
  FAMILY_RELATIONS,
  type FamilyCoordinate,
  type FamilyList,
  type FamilyRelation,
  STYLIST_OCCASIONS,
  type StylistSlot,
  familyEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Skeleton, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../../../lib/api';
import { useRequireLogin } from '../../../../lib/require-login';

type Occasion = (typeof STYLIST_OCCASIONS)[number];
const label = (k: string, vars?: Record<string, string>) => t(`family.${k}` as MessageKey, vars);
const slotList = (slots: readonly StylistSlot[]) =>
  slots.map((s) => t(`stylist.slots.${s}` as MessageKey)).join('، ');

/**
 * Family and couple styling (M4.6, ADR 0041). Nothing is shared until the other person accepts
 * in their own account; either of you ends it at any time. Only closet items are shared: no
 * sizes, no measurements, no photos, no orders.
 */
export default function FamilyPage() {
  const ok = useRequireLogin('/account/closet/family');
  const toast = useToast();
  const [list, setList] = useState<FamilyList | null>(null);
  const [phone, setPhone] = useState('');
  const [relation, setRelation] = useState<FamilyRelation>('PARTNER');
  const [occasion, setOccasion] = useState<Occasion>('CASUAL');
  const [looks, setLooks] = useState<{ linkId: string; plan: FamilyCoordinate } | null>(null);

  const reload = useCallback(() => {
    authedCall(familyEndpoints.list)
      .then(setList)
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
  }, [toast]);

  useEffect(() => {
    if (ok) reload();
  }, [ok, reload]);

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      if (done) toast.show(label(done), 'success');
      reload();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  async function coordinate(linkId: string) {
    try {
      const plan = await authedCall(
        familyEndpoints.coordinate,
        { occasion },
        { params: { linkId } },
      );
      setLooks({ linkId, plan });
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  if (!ok) return null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <Link href="/account/closet" className="text-sm underline">
        {t('closet.title')}
      </Link>
      <h1 className="text-xl font-bold">{label('title')}</h1>
      <p className="text-sm text-gray-700">{label('intro')}</p>

      <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">{label('inviteTitle')}</h2>
        <label className="flex flex-col gap-1 text-sm">
          <span>{label('phone')}</span>
          <input
            dir="ltr"
            inputMode="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
            }}
            placeholder={label('phonePlaceholder')}
            className="h-10 rounded-lg border border-gray-300 p-2"
            data-testid="family-phone"
          />
        </label>
        <div className="flex gap-2" role="radiogroup">
          {FAMILY_RELATIONS.map((r) => (
            <label key={r} className="flex items-center gap-1 text-sm">
              <input
                type="radio"
                name="relation"
                checked={relation === r}
                onChange={() => {
                  setRelation(r);
                }}
              />
              {label(`relations.${r}`)}
            </label>
          ))}
        </div>
        <p className="text-xs text-gray-600">{label('consentNote')}</p>
        <Button
          disabled={phone.trim().length < 10}
          onClick={() =>
            void act(async () => {
              await authedCall(familyEndpoints.invite, { phone: phone.trim(), relation });
              setPhone('');
            }, 'invited')
          }
          data-testid="family-invite"
        >
          {label('invite')}
        </Button>
      </section>

      <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">{label('linksTitle')}</h2>
        {!list ? (
          <Skeleton className="h-16" />
        ) : list.links.length === 0 ? (
          <p className="text-sm text-gray-600">{label('none')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.links.map((l) => (
              <li
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 p-2 text-sm"
                data-testid="family-link"
              >
                <span>
                  {toFaDigits(l.other)} · {label(`relations.${l.relation}`)} ·{' '}
                  {label(`status.${l.status}_${l.direction}`)}
                </span>
                <span className="flex gap-2">
                  {l.status === 'PENDING' && l.direction === 'INCOMING' ? (
                    <Button
                      onClick={() =>
                        void act(
                          () =>
                            authedCall(familyEndpoints.accept, undefined, {
                              params: { linkId: l.id },
                            }),
                          'accepted',
                        )
                      }
                      data-testid="family-accept"
                    >
                      {label('accept')}
                    </Button>
                  ) : null}
                  {l.status === 'ACCEPTED' ? (
                    <Button
                      variant="secondary"
                      onClick={() => void coordinate(l.id)}
                      data-testid="family-coordinate"
                    >
                      {label('coordinate')}
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void act(async () => {
                        await authedCall(familyEndpoints.end, undefined, {
                          params: { linkId: l.id },
                        });
                        if (looks?.linkId === l.id) setLooks(null);
                      }, 'ended')
                    }
                    data-testid="family-end"
                  >
                    {l.status === 'PENDING' && l.direction === 'INCOMING'
                      ? label('decline')
                      : label('end')}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <label className="flex items-center gap-2 text-sm">
          <span>{t('stylist.occasion')}</span>
          <select
            value={occasion}
            onChange={(e) => {
              setOccasion(e.target.value as Occasion);
            }}
            className="h-10 rounded-lg border border-gray-300 p-2"
            data-testid="family-occasion"
          >
            {STYLIST_OCCASIONS.map((o) => (
              <option key={o} value={o}>
                {t(`stylist.occasions.${o}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
      </section>

      {looks ? (
        <section
          className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
          data-testid="family-looks"
        >
          <h2 className="font-bold">{label('looksTitle')}</h2>
          {looks.plan.base || looks.plan.accent ? (
            <p className="text-sm" data-testid="family-palette">
              {label('palette', {
                base: looks.plan.base ?? label('noShared'),
                accent: looks.plan.accent ?? label('noShared'),
              })}
            </p>
          ) : (
            <p className="text-sm text-gray-600">{label('noPalette')}</p>
          )}
          {looks.plan.looks.map((look) => (
            <div
              key={look.who}
              className="flex flex-col gap-1"
              data-testid={`family-look-${look.who}`}
            >
              <h3 className="text-sm font-bold">{label(`who.${look.who}`)}</h3>
              {look.items.length === 0 ? (
                <p className="text-sm text-gray-600">{label('nothing')}</p>
              ) : (
                <ul className="flex flex-wrap gap-2 text-sm">
                  {look.items.map((i) => (
                    <li key={i.id} className="rounded-lg bg-gray-100 px-2 py-1">
                      {i.title} · {i.colorName}
                    </li>
                  ))}
                </ul>
              )}
              {look.missing.length > 0 ? (
                <p className="text-xs text-gray-600">
                  {label('missing', { slots: slotList(look.missing) })}{' '}
                  {look.who === 'ME' ? (
                    <Link href="/stylist" className="underline">
                      {label('completeWithStylist')}
                    </Link>
                  ) : null}
                </p>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
    </main>
  );
}
