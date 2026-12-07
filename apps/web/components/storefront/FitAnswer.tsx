'use client';
import { SIZE_FIT_ANSWERS, tryonEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button } from '@stylist/ui';
import { useState } from 'react';
import { api } from '../../lib/api';

export function FitAnswer({ token }: { token: string }) {
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'gone'>('ask');
  if (state === 'done' || state === 'gone') {
    return (
      <p role="status" className="text-sm" data-testid={`fit-${state}`}>
        {t(state === 'done' ? 'tryon.fitThanks' : 'tryon.fitGone')}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {SIZE_FIT_ANSWERS.map((fit) => (
        <Button
          key={fit}
          variant="secondary"
          className="h-12"
          disabled={state === 'busy'}
          data-testid={`fit-${fit}`}
          onClick={() => {
            setState('busy');
            api
              .call(tryonEndpoints.sizeFit, { fit }, { params: { token } })
              .then(() => {
                setState('done');
              })
              .catch(() => {
                setState('gone');
              });
          }}
        >
          {t(`tryon.fit.${fit}`)}
        </Button>
      ))}
    </div>
  );
}
