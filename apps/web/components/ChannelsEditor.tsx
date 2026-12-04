'use client';
import {
  type ChannelView,
  MAX_CHANNELS,
  MESSENGER_TYPES,
  type MessengerType,
  channelLink,
  normalizeChannelValue,
  shopEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, EmptyState, Input, Select, toFaDigits, useToast } from '@stylist/ui';
import { useState } from 'react';
import { authedCall, messageOf } from '../lib/api';

interface Row {
  key: number;
  type: MessengerType;
  value: string;
  enabled: boolean;
}

let nextKey = 1;

/** Stored phone values are international digits; show them the way sellers type them. */
function displayValue(c: ChannelView): string {
  if ((c.type === 'WHATSAPP' || c.type === 'PHONE') && c.value.startsWith('98')) {
    return toFaDigits(`0${c.value.slice(2)}`);
  }
  return c.value;
}

const TYPE_OPTIONS = MESSENGER_TYPES.map((type) => ({
  value: type,
  label: t(`channels.types.${type}`),
}));

/** Edits the full channel list (PUT replaces it; Decision Q55: up to 10, no duplicates). */
export function ChannelsEditor({
  shopId,
  initial,
  canEdit,
  onSaved,
  saveLabel = t('common.save'),
}: {
  shopId: string;
  initial: ChannelView[];
  canEdit: boolean;
  onSaved?: (channels: ChannelView[]) => void;
  saveLabel?: string;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>(() =>
    initial.map((c) => ({
      key: nextKey++,
      type: c.type,
      value: displayValue(c),
      enabled: c.enabled,
    })),
  );
  const [busy, setBusy] = useState(false);

  const update = (key: number, patch: Partial<Row>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const move = (index: number, delta: number) => {
    setRows((prev) => {
      const next = [...prev];
      const target = index + delta;
      const a = next[index];
      const b = next[target];
      if (!a || !b) return prev;
      next[index] = b;
      next[target] = a;
      return next;
    });
  };

  const normalized = rows.map((r) => normalizeChannelValue(r.type, r.value));
  const allValid = normalized.every((v) => v !== null);

  async function save() {
    setBusy(true);
    try {
      const res = await authedCall(
        shopEndpoints.putChannels,
        { channels: rows.map(({ type, value, enabled }) => ({ type, value, enabled })) },
        { params: { shopId } },
      );
      setRows(
        res.channels.map((c) => ({
          key: nextKey++,
          type: c.type,
          value: displayValue(c),
          enabled: c.enabled,
        })),
      );
      toast.show(t('common.saved'), 'success');
      onSaved?.(res.channels);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {rows.length === 0 ? <EmptyState title={t('channels.empty')} /> : null}
      <ol className="flex flex-col gap-3">
        {rows.map((row, index) => {
          const value = normalized[index];
          const invalid = row.value.trim() !== '' && value === null;
          return (
            <li
              key={row.key}
              data-testid="channel-row"
              className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-3"
            >
              <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                <Select
                  label={t('channels.type')}
                  options={TYPE_OPTIONS}
                  value={row.type}
                  disabled={!canEdit}
                  onChange={(e) => {
                    update(row.key, { type: e.target.value as MessengerType });
                  }}
                />
                <Input
                  label={t('channels.value')}
                  dir="ltr"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={t(`channels.placeholders.${row.type}`)}
                  value={row.value}
                  disabled={!canEdit}
                  onChange={(e) => {
                    update(row.key, { value: e.target.value });
                  }}
                  error={invalid ? t('channels.invalid') : undefined}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={row.enabled}
                    disabled={!canEdit}
                    onChange={(e) => {
                      update(row.key, { enabled: e.target.checked });
                    }}
                  />
                  {t('channels.enabled')}
                </label>
                {value ? (
                  <span className="truncate text-gray-500" dir="ltr" data-testid="channel-link">
                    {channelLink(row.type, value)}
                  </span>
                ) : null}
                {canEdit ? (
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      className="h-9 px-2"
                      disabled={index === 0}
                      onClick={() => {
                        move(index, -1);
                      }}
                    >
                      {t('common.moveUp')}
                    </Button>
                    <Button
                      variant="ghost"
                      className="h-9 px-2"
                      disabled={index === rows.length - 1}
                      onClick={() => {
                        move(index, 1);
                      }}
                    >
                      {t('common.moveDown')}
                    </Button>
                    <Button
                      variant="ghost"
                      className="h-9 px-2 text-red-600"
                      onClick={() => {
                        setRows((prev) => prev.filter((r) => r.key !== row.key));
                      }}
                    >
                      {t('common.remove')}
                    </Button>
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={rows.length >= MAX_CHANNELS}
            onClick={() => {
              setRows((prev) => [
                ...prev,
                { key: nextKey++, type: 'WHATSAPP', value: '', enabled: true },
              ]);
            }}
          >
            {t('channels.add')}
          </Button>
          <Button loading={busy} disabled={!allValid} onClick={() => void save()}>
            {saveLabel}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-gray-500">{t('common.readOnly')}</p>
      )}
    </div>
  );
}
