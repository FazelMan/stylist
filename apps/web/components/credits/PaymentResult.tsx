'use client';
import { t } from '@stylist/i18n';
import { useSearchParams } from 'next/navigation';

/** The result the payment callback redirected with (`?payment=…&status=paid|failed`). */
export function PaymentResult() {
  const status = useSearchParams().get('status');
  if (status === 'paid') {
    return (
      <p
        role="status"
        data-testid="payment-result"
        className="rounded-lg bg-green-50 p-3 text-sm text-green-800"
      >
        {t('credits.paymentPaid')}
      </p>
    );
  }
  if (status === 'failed') {
    return (
      <p
        role="alert"
        data-testid="payment-result"
        className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
      >
        {t('credits.paymentFailed')}
      </p>
    );
  }
  return null;
}
