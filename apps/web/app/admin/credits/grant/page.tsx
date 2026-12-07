'use client';
import { t } from '@stylist/i18n';
import { Button } from '@stylist/ui';
import { useState } from 'react';
import { CreditsNav, Section } from '../../../../components/admin/CreditsNav';
import {
  type GrantRecipient,
  GrantForm,
  RecipientPicker,
} from '../../../../components/admin/GrantForm';
import { faN, useAdmin } from '../../../../lib/admin';

/** Manual grant or deduct to any shop or user, wallet or not (docs/07 §5.1 item 4). */
export default function GrantPage() {
  const { canChange } = useAdmin();
  const [recipient, setRecipient] = useState<GrantRecipient | null>(null);
  const [done, setDone] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <CreditsNav />
      <Section title={t('admin.credits.grant')}>
        {!canChange ? (
          <p className="text-sm text-gray-500">{t('admin.readOnly')}</p>
        ) : recipient ? (
          <>
            <div className="flex items-center justify-between gap-2 rounded bg-gray-50 p-2 text-sm">
              <span dir="auto" data-testid="grant-recipient">
                {t('admin.credits.confirmRecipient', { name: recipient.label })} ·{' '}
                {t('admin.credits.balance')}: {faN(recipient.balance)}
              </span>
              <Button
                variant="secondary"
                onClick={() => {
                  setRecipient(null);
                }}
              >
                {t('common.change')}
              </Button>
            </div>
            <GrantForm
              key={JSON.stringify(recipient.owner)}
              recipient={recipient}
              onDone={() => {
                setRecipient(null);
                setDone(true);
              }}
            />
          </>
        ) : (
          <>
            {done ? (
              <p role="status" className="text-sm text-green-700" data-testid="grant-done">
                {t('admin.credits.done')}
              </p>
            ) : null}
            <RecipientPicker
              onPick={(r) => {
                setDone(false);
                setRecipient(r);
              }}
            />
          </>
        )}
      </Section>
    </div>
  );
}
