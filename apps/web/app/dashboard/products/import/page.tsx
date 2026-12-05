'use client';
import { type CsvImportResult, catalogEndpoints, csvTemplate } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useState } from 'react';
import { authedCall, messageOf } from '../../../../lib/api';
import { useShop } from '../../../../lib/dashboard-context';

/** CSV import (task 7): downloadable template, upload, per-row error report. */
export default function ImportProductsPage() {
  const shop = useShop();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CsvImportResult | null>(null);

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([csvTemplate()], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'stylist-products-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function upload() {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    setBusy(true);
    setResult(null);
    try {
      setResult(
        await authedCall(catalogEndpoints.importCsv, undefined, {
          params: { shopId: shop.id },
          formData: form,
        }),
      );
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href="/dashboard/products" className="text-sm text-brand-700 underline">
        {t('products.backToList')}
      </Link>
      <h1 className="text-xl font-bold">{t('csv.title')}</h1>
      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
        <p className="text-sm text-gray-600">{t('csv.intro')}</p>
        <Button variant="secondary" onClick={downloadTemplate}>
          {t('csv.template')}
        </Button>
        <label className="flex h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-dashed border-gray-300 px-3 text-sm">
          <span className="font-medium">{t('csv.choose')}</span>
          <span className="min-w-0 truncate text-gray-500" dir="auto" data-testid="csv-file-name">
            {file ? file.name : t('csv.noFile')}
          </span>
          {/* Native control hidden: its button text follows the browser language, not fa.json. */}
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            aria-label={t('csv.choose')}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
            }}
          />
        </label>
        <Button
          disabled={!file || shop.role === 'VIEWER'}
          loading={busy}
          onClick={() => void upload()}
        >
          {t('csv.upload')}
        </Button>
      </section>
      {result ? (
        <section
          className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
          data-testid="csv-result"
        >
          <p className="font-medium">
            {t('csv.result', {
              created: toFaDigits(result.productsCreated),
              rows: toFaDigits(result.rowsImported),
              rejected: toFaDigits(result.productsRejected),
            })}
          </p>
          <p className="text-sm text-gray-500">{t('csv.draftNote')}</p>
          {result.errors.length === 0 ? (
            <p className="text-sm text-green-700">{t('csv.noErrors')}</p>
          ) : (
            <>
              <h2 className="text-sm font-medium">{t('csv.errorsTitle')}</h2>
              <ul
                className="flex flex-col divide-y divide-gray-100 text-sm"
                data-testid="csv-errors"
              >
                {result.errors.map((e, i) => (
                  <li key={i} className="flex flex-col gap-0.5 py-2">
                    <span className="text-gray-500">
                      {t('csv.row')} {toFaDigits(e.row)}
                      {e.column ? (
                        <>
                          {' · '}
                          {t('csv.column')} <span dir="ltr">{e.column}</span>
                        </>
                      ) : null}
                    </span>
                    <span className="text-red-700">{e.message}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}
