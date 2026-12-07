'use client';
import { type ShopDomainView, type ShopView, domainEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, useToast } from '@stylist/ui';
import { type SubmitEvent, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

/**
 * M2.6 (ADR 0025): the shop's subdomain and its own domain. The owner adds a TXT record (proof of
 * ownership) and a CNAME (traffic); after verification the certificate is issued on first visit.
 */
export function DomainSettings({ shop, canEdit }: { shop: ShopView; canEdit: boolean }) {
  const toast = useToast();
  const [domain, setDomain] = useState<ShopDomainView | null>(null);
  const [subdomain, setSubdomain] = useState<string | null>(null);
  const [host, setHost] = useState('');
  const [busy, setBusy] = useState(false);
  const params = { shopId: shop.id };

  useEffect(() => {
    authedCall(domainEndpoints.get, undefined, { params: { shopId: shop.id } })
      .then((r) => {
        setDomain(r.domain);
        setSubdomain(r.subdomain);
      })
      .catch(() => undefined);
  }, [shop.id, shop.slug]);

  async function run(fn: () => Promise<{ domain: ShopDomainView | null }>, ok: string) {
    setBusy(true);
    try {
      const r = await fn();
      setDomain(r.domain);
      toast.show(ok, 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(
      () => authedCall(domainEndpoints.put, { hostname: host }, { params }),
      t('common.saved'),
    );
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm sm:p-6"
      data-testid="domain-settings"
    >
      <h2 className="text-lg font-semibold">{t('domain.title')}</h2>
      <p className="text-sm" dir="auto">
        {subdomain
          ? t('domain.subdomain', { host: subdomain })
          : t('domain.noRoot', { slug: shop.slug })}
      </p>
      <h3 className="font-medium">{t('domain.custom')}</h3>
      {domain ? (
        <div className="flex flex-col gap-2 text-sm" data-testid="domain-view">
          <p>
            <span dir="ltr" className="font-mono">
              {domain.hostname}
            </span>{' '}
            —{' '}
            <span className={domain.verified ? 'text-green-700' : 'text-amber-800'}>
              {domain.verified ? t('domain.ok') : t('domain.pending')}
            </span>
          </p>
          {!domain.verified ? (
            <>
              <p className="text-gray-700">{t('domain.steps')}</p>
              <ul className="flex list-disc flex-col gap-1 ps-5 text-xs">
                <li>{t('domain.txt', { name: domain.txtName, value: domain.txtValue })}</li>
                {domain.cnameTarget ? (
                  <li>{t('domain.cname', { target: domain.cnameTarget })}</li>
                ) : null}
              </ul>
            </>
          ) : null}
          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              {!domain.verified ? (
                <Button
                  loading={busy}
                  onClick={() =>
                    void run(
                      () => authedCall(domainEndpoints.verify, {}, { params }),
                      t('domain.verified'),
                    )
                  }
                  data-testid="domain-verify"
                >
                  {t('domain.verify')}
                </Button>
              ) : null}
              <Button
                variant="secondary"
                loading={busy}
                onClick={() =>
                  void run(async () => {
                    await authedCall(domainEndpoints.remove, undefined, { params });
                    return { domain: null };
                  }, t('domain.removed'))
                }
              >
                {t('domain.remove')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : canEdit ? (
        <form onSubmit={save} className="flex flex-col gap-2" noValidate>
          <Input
            label={t('domain.hostname')}
            value={host}
            dir="ltr"
            maxLength={253}
            onChange={(e) => {
              setHost(e.target.value);
            }}
            data-testid="domain-input"
          />
          <Button type="submit" loading={busy} disabled={host.trim().length < 4}>
            {t('domain.save')}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-gray-600">{t('domain.ownerOnly')}</p>
      )}
    </section>
  );
}
