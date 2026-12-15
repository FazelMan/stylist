'use client';
import {
  type StylistOutfit,
  type PublicProduct,
  storefrontEndpoints,
  tryonEndpoints,
} from '@stylist/contracts';
import { Button, Modal, toFaDigits } from '@stylist/ui';
import { t } from '@stylist/i18n';
import { Shirt } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api, messageOf } from '../../lib/api';
import { TryOn } from '../storefront/TryOn';

type Item = StylistOutfit['items'][number];
type Choice = { item: Item; product: PublicProduct; multi: boolean; unit: number };
async function check(item: Item): Promise<Choice | null> {
  const { shopSlug, productId } = item;
  const a = await api.call(tryonEndpoints.availability, undefined, {
    params: { shopSlug, productId },
    query: { buyer: '1' },
  });
  if (!a.available || a.buyerUnitCredits === undefined) return null;
  const product = await api.call(storefrontEndpoints.product, undefined, {
    params: { slug: shopSlug, productId },
  });
  if (!product.variants.some((v) => v.available && v.id === item.variantId)) return null;
  return { item, product, multi: a.multi, unit: a.buyerUnitCredits };
}
export function LookFitting({
  outfit,
  height,
  balance,
  signed,
}: {
  outfit: StylistOutfit;
  height: string;
  balance: number | null;
  signed: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [options, setOptions] = useState<Choice[]>([]);
  const [selection, setSelection] = useState<Choice[]>([]);
  const [shades, setShades] = useState<Record<string, string>>({});
  const shade = (choice: Choice) => shades[choice.item.productId] ?? choice.item.color;
  const [fit, setFit] = useState(false);
  const candidates = outfit.items.filter(
    (i) => !i.external && ['TOP', 'BOTTOM', 'DRESS', 'OUTER'].includes(i.slot),
  );
  if (!candidates.length) return null;
  function resumeLater() {
    try {
      sessionStorage.setItem('room.return', JSON.stringify(outfit));
    } catch {
      /* Private browsing */
    }
  }
  async function prepare() {
    setOpen(true);
    setBusy(true);
    setError('');
    setShades({});
    setFit(false);
    setSelection([]);
    setOptions([]);
    try {
      const choices = (await Promise.all(candidates.map(check))).filter((x): x is Choice => !!x);
      setOptions(choices);
      const layered = choices.filter((c) => c.multi);
      setSelection(layered.length > 1 ? layered.slice(0, 3) : choices.slice(0, 1));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  const [main, ...extra] = selection;
  const max = (main?.unit ?? 0) * selection.length;
  return (
    <>
      <Button onClick={() => void prepare()} loading={busy} data-testid="fit-look">
        <Shirt size={19} />
        {t('fitting.look')}
      </Button>
      <Modal
        open={open}
        title={t('fitting.choose')}
        closeLabel={t('common.close')}
        onClose={() => {
          setOpen(false);
        }}
      >
        {open && !busy ? (
          <div className="flex flex-col gap-3 text-sm leading-7">
            {error || !options.length ? (
              <p role="status">{error || t('fitting.unavailable')}</p>
            ) : (
              <>
                {options.length < outfit.items.length && <p>{t('fitting.partial')}</p>}
                {options.length > 1 && options.filter((c) => c.multi).length < 2 && (
                  <p>{t('fitting.onlyOne')}</p>
                )}
                {options.map((c) => (
                  <div key={c.item.variantId}>
                    <label className="flex min-h-11 items-center gap-2" key={c.item.variantId}>
                      <input
                        type="checkbox"
                        checked={selection.includes(c)}
                        disabled={fit}
                        onChange={(e) => {
                          if (!e.target.checked) setSelection(selection.filter((x) => x !== c));
                          else
                            setSelection(
                              c.multi && selection.every((x) => x.multi) && selection.length < 3
                                ? [...selection, c]
                                : [c],
                            );
                        }}
                      />
                      {c.item.title} · {c.item.color} · {toFaDigits(c.item.size)}
                    </label>
                    {selection.includes(c) && c.product.colors.length > 1 && (
                      <select
                        className="w-full rounded-lg border p-2"
                        aria-label={t('fitting.fitColor') + ' ' + c.item.title}
                        value={shade(c)}
                        disabled={fit}
                        onChange={(e) => {
                          setShades({ ...shades, [c.item.productId]: e.target.value });
                        }}
                      >
                        {c.product.colors
                          .filter((v) =>
                            c.product.variants.some(
                              (x) => x.available && x.colorName === v && x.size === c.item.size,
                            ),
                          )
                          .map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                      </select>
                    )}
                  </div>
                ))}
                {main && (
                  <>
                    <p className="rounded-xl bg-brand-50 p-3 font-semibold">
                      {t('fitting.tryCost', { n: toFaDigits(max) })}
                    </p>
                    {!signed ? (
                      <Button asChild>
                        <Link onClick={resumeLater} href="/login?next=%2Fstylist">
                          {t('fitting.login')}
                        </Link>
                      </Button>
                    ) : fit ? (
                      <TryOn
                        embedded
                        slug={main.item.shopSlug}
                        product={main.product}
                        color={shade(main)}
                        orderButtons={null}
                        look={{
                          height,
                          size: main.item.size,
                          max,
                          extra: extra.map(({ item: i }) => ({
                            productId: i.productId,
                            shopSlug: i.shopSlug,
                            colorName: shades[i.productId] ?? i.color,
                            size: i.size,
                          })),
                        }}
                      />
                    ) : balance !== null && balance < max ? (
                      <Link onClick={resumeLater} href="/account/credits">
                        {t('fitting.low')} · {t('fitting.wallet')}
                      </Link>
                    ) : (
                      <>
                        <p>{t('fitting.tryNote')}</p>
                        <Button
                          disabled={balance === null}
                          onClick={() => {
                            setFit(true);
                          }}
                        >
                          {t('fitting.start')}
                        </Button>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        ) : null}
      </Modal>
    </>
  );
}
