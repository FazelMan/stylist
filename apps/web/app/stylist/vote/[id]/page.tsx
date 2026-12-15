'use client';
import { type PollView, roomEndpoints, storefrontEndpoints } from '@stylist/contracts';
import { Button, toFaDigits } from '@stylist/ui';
import { t } from '@stylist/i18n';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { api, authedCall, messageOf } from '../../../../lib/api';
import { useSignedIn } from '../../../../lib/buyer';
import { Brand } from '../../../../components/Brand';

function Item({ item }: { item: PollView['looks'][number][number] }) {
  const [data, setData] = useState<{ title: string; src: string } | null>(null);
  useEffect(() => {
    void api
      .call(storefrontEndpoints.product, undefined, {
        params: { slug: item.slug, productId: item.productId },
      })
      .then((p) => {
        setData({ title: p.title, src: p.images[0]?.w400 ?? '' });
      })
      .catch(() => {
        setData({ title: t('fitting.expired'), src: '' });
      });
  }, [item.slug, item.productId]);
  return (
    <Link href={'/s/' + item.slug + '/p/' + item.productId}>
      {/* eslint-disable-next-line @next/next/no-img-element -- public product */}
      {data?.src && <img src={data.src} alt="" />}
      {data?.title}
    </Link>
  );
}
export default function VotePage() {
  const { id } = useParams<{ id: string }>();
  const [poll, setPoll] = useState<PollView | null>(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState(-1);
  const signed = useSignedIn();
  useEffect(() => {
    void api
      .call(roomEndpoints.poll, undefined, { params: { id } })
      .then(setPoll)
      .catch(() => {
        setError(t('fitting.expired'));
      });
  }, [id]);
  async function vote(index: number) {
    try {
      setPoll(await authedCall(roomEndpoints.vote, { index }, { params: { id } }));
      setChoice(index);
    } catch (e) {
      setError(messageOf(e));
    }
  }
  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4">
      <Brand />
      <h1 className="text-2xl font-bold">{t('fitting.poll')}</h1>
      {error && <p role="alert">{error}</p>}
      <div className="saved-looks">
        {poll?.looks.map((look, i) => (
          <article key={i}>
            <strong>
              {t('fitting.lookNo', { n: toFaDigits(i + 1) })} ·{' '}
              {t('fitting.votes', { n: toFaDigits(poll.votes[i] ?? 0) })}
            </strong>
            {look.map((x) => (
              <Item key={x.productId} item={x} />
            ))}
            {signed ? (
              <Button aria-pressed={choice === i} onClick={() => void vote(i)}>
                {t(choice === i ? 'fitting.pollDone' : 'fitting.vote')}
              </Button>
            ) : (
              <Link href={'/login?next=' + encodeURIComponent('/stylist/vote/' + id)}>
                {t('fitting.vote')}
              </Link>
            )}
          </article>
        ))}
      </div>
    </main>
  );
}
