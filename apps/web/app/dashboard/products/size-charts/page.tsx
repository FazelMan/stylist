'use client';
import {
  type SizeChartImportResult,
  SIZE_CHART_MAX_BYTES,
  catalogEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useState } from 'react';
import { SizeChartView } from '../../../../components/SizeChartView';
import { authedCall, messageOf } from '../../../../lib/api';
import { useShop } from '../../../../lib/dashboard-context';

const STATE_CLASS: Record<string, string> = {
  READY: 'bg-green-100 text-green-800',
  NO_PRODUCT: 'bg-gray-100 text-gray-700',
  NO_SIZES: 'bg-amber-100 text-amber-800',
  PART_MISMATCH: 'bg-gray-100 text-gray-700',
};

/**
 * ADR 0076: the seller's size tables from Excel or CSV. Upload → preview of every table and the
 * products its item code reaches → «ثبت» writes the READY matches (one Idempotency-Key per file).
 */
export default function SizeChartImportPage() {
  const shop = useShop();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const [result, setResult] = useState<SizeChartImportResult | null>(null);

  const ready = new Set(
    result?.items.flatMap((i) =>
      i.products.filter((p) => p.state === 'READY').map((p) => p.productId),
    ) ?? [],
  );

  async function send(step: 'preview' | 'apply') {
    if (!file) return;
    if (file.size > SIZE_CHART_MAX_BYTES) {
      toast.show(t('errors.SIZE_CHART_TOO_LARGE'), 'error');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    setBusy(step);
    try {
      const endpoint =
        step === 'preview' ? catalogEndpoints.previewSizeCharts : catalogEndpoints.applySizeCharts;
      const res = await authedCall(endpoint, undefined, {
        params: { shopId: shop.id },
        formData: form,
        ...(step === 'apply' ? { headers: { 'Idempotency-Key': key } } : {}),
      });
      setResult(res);
      if (step === 'apply') {
        toast.show(
          res.updated > 0
            ? t('sizeCharts.applied', { count: toFaDigits(res.updated) })
            : t('sizeCharts.nothingReady'),
          res.updated > 0 ? 'success' : 'error',
        );
      }
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href="/dashboard/products" className="text-sm text-brand-700 underline">
        {t('products.backToList')}
      </Link>
      <h1 className="text-xl font-bold">{t('sizeCharts.title')}</h1>
      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
        <p className="text-sm text-gray-700">{t('sizeCharts.intro')}</p>
        <p className="text-xs text-gray-500">{t('sizeCharts.formats')}</p>
        <label className="flex h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-dashed border-gray-300 px-3 text-sm">
          <span className="font-medium">{t('sizeCharts.choose')}</span>
          <span className="min-w-0 truncate text-gray-500" dir="auto" data-testid="chart-file-name">
            {file ? file.name : t('sizeCharts.noFile')}
          </span>
          <input
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            aria-label={t('sizeCharts.choose')}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setKey(crypto.randomUUID());
              setResult(null);
            }}
          />
        </label>
        <Button
          variant="secondary"
          disabled={!file || shop.role === 'VIEWER'}
          loading={busy === 'preview'}
          onClick={() => void send('preview')}
        >
          {t('sizeCharts.preview')}
        </Button>
      </section>

      {result ? (
        <>
          {result.issues.length > 0 ? (
            <section
              className="flex flex-col gap-2 rounded-xl bg-amber-50 p-4 text-sm"
              data-testid="chart-issues"
            >
              <h2 className="font-medium">{t('sizeCharts.issuesTitle')}</h2>
              <ul className="flex flex-col gap-1">
                {result.issues.map((i, n) => (
                  <li key={n}>
                    {t(`sizeCharts.issues.${i.issue}` as MessageKey)}
                    {i.row > 0 ? (
                      <span className="text-gray-600">
                        {' '}
                        ({t('sizeCharts.sheetRow', { sheet: i.sheet, row: toFaDigits(i.row) })})
                      </span>
                    ) : null}
                    {i.detail ? (
                      <span className="text-gray-600" dir="auto">
                        {' '}
                        {i.detail}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {result.items.map((item, n) => (
            <section
              key={n}
              className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
              data-testid="chart-item"
            >
              <h2 className="font-bold" dir="auto">
                {t('sizeCharts.code', { code: item.code })}
              </h2>
              <SizeChartView
                chart={{ tables: [item.table], code: item.code, updatedAt: '' }}
                digits={toFaDigits}
                testId="chart-preview-table"
              />
              {item.products.length === 0 ? (
                <p className="text-sm text-gray-600">{t('sizeCharts.noProducts')}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-gray-100 text-sm">
                  {item.products.map((p) => (
                    <li key={p.productId} className="flex flex-col gap-1 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/dashboard/products/${p.productId}`}
                          className="font-medium text-brand-700 underline"
                        >
                          {p.title}
                        </Link>
                        <span
                          className={`rounded px-1.5 py-0.5 text-xs ${STATE_CLASS[p.state] ?? ''}`}
                        >
                          {t(`sizeCharts.states.${p.state}` as MessageKey)}
                        </span>
                        {p.hadChart && p.state === 'READY' ? (
                          <span className="text-xs text-gray-500">{t('sizeCharts.replaces')}</span>
                        ) : null}
                      </div>
                      {p.state === 'READY' ? (
                        <span className="text-xs text-gray-600">
                          {t('sizeCharts.measurements', { count: toFaDigits(p.measurements) })}
                        </span>
                      ) : null}
                      {p.sizesMissing.length > 0 && p.state !== 'PART_MISMATCH' ? (
                        <span className="text-xs text-gray-500">
                          {t('sizeCharts.sizesMissing', {
                            sizes: p.sizesMissing.map((s) => toFaDigits(s)).join('، '),
                          })}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          {!result.applied ? (
            <Button
              disabled={ready.size === 0 || shop.role === 'VIEWER'}
              loading={busy === 'apply'}
              onClick={() => void send('apply')}
              data-testid="chart-apply"
            >
              {t('sizeCharts.apply', { count: toFaDigits(ready.size) })}
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
