'use client';
import { roomEndpoints, type StylistOutfit } from '@stylist/contracts';
import { Button, formatToman, toFaDigits } from '@stylist/ui';
import { t } from '@stylist/i18n';
import { useState } from 'react';
import Link from 'next/link';
import { authedCall, messageOf } from '../../lib/api';
import { LookFitting } from './LookFitting';

export function Album({
  looks,
  onRemove,
  signed,
  balance,
  height,
}: {
  looks: StylistOutfit[];
  onRemove: (o: StylistOutfit) => void;
  signed: boolean;
  balance: number | null;
  height: string;
}) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function share() {
    setBusy(true);
    setMessage('');
    try {
      const poll = await authedCall(roomEndpoints.create, {
        looks: looks.map((o) => o.items.map((i) => ({ slug: i.shopSlug, productId: i.productId }))),
      });
      setUrl(location.origin + '/stylist/vote/' + poll.id);
    } catch (e) {
      setMessage(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="album">
      <summary>
        {t('fitting.album')} · {toFaDigits(looks.length)}
        {looks.length > 1 && t('fitting.compare')}
      </summary>
      <p>{t('fitting.compareHint')}</p>
      <div className="saved-looks">
        {looks.map((o, i) => (
          <article key={o.items.map((x) => x.variantId).join(':')}>
            <strong>{t('fitting.lookNo', { n: toFaDigits(i + 1) })}</strong>
            {o.items.map((x) => (
              <Link
                key={x.variantId}
                href={
                  x.external
                    ? '/r/' + encodeURIComponent(x.productId)
                    : '/s/' +
                      encodeURIComponent(x.shopSlug) +
                      '/p/' +
                      encodeURIComponent(x.productId)
                }
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- public product media */}
                {x.image && <img loading="lazy" src={x.image.w400} alt="" />}
                {x.title} · {x.color}
              </Link>
            ))}
            <strong>{formatToman(BigInt(o.totalRial))}</strong>
            <LookFitting outfit={o} signed={signed} balance={balance} height={height} />
            <Button
              variant="ghost"
              onClick={() => {
                onRemove(o);
                setUrl('');
              }}
            >
              {t('fitting.unpin')}
            </Button>
          </article>
        ))}
      </div>
      {looks.length >= 2 && looks.every((o) => o.items.every((i) => !i.external)) && (
        <div className="space-y-2 py-3">
          <p>{t('fitting.voteNote')}</p>
          {signed ? (
            <Button loading={busy} onClick={() => void share()}>
              {t('fitting.private')}
            </Button>
          ) : (
            <Link href="/login?next=%2Fstylist">{t('fitting.login')}</Link>
          )}
          {url && (
            <>
              <Link dir="ltr" className="block break-all" href={url}>
                {url}
              </Link>
              <Button
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(url)
                    .then(() => {
                      setMessage(t('fitting.copied'));
                    })
                    .catch(() => {
                      setMessage(url);
                    })
                }
              >
                {t('fitting.copy')}
              </Button>
            </>
          )}
          {message && <p role="status">{message}</p>}
        </div>
      )}
    </details>
  );
}
