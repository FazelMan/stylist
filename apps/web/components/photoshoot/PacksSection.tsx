'use client';
import {
  type IdentityPackView,
  type PersonaDescription,
  personaDescriptionSchema,
  photoshootEndpoints as ep,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import {
  Button,
  Input,
  JalaliDatePicker,
  Modal,
  Select,
  toFaDigits,
  todayIso,
  useToast,
} from '@stylist/ui';
import { useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';
import { uploadImage } from '../../lib/catalog';

const shape = personaDescriptionSchema.shape;
const PACK_COST = 20;

function valueOptions(values: readonly string[]) {
  return values.map((v) => ({ value: v, label: t(`photoshoot.packs.values.${v}` as never) }));
}

/** Brand model (Identity Pack, docs/08 §1.2): synthetic or real with consent; lock. */
export function PacksSection({
  shopId,
  packs,
  readOnly,
  onChanged,
}: {
  shopId: string;
  packs: IdentityPackView[];
  readOnly: boolean;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<'SYNTHETIC' | 'REAL' | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState<PersonaDescription>({
    gender: 'FEMALE',
    ageBand: '26_35',
    heightCm: 170,
    bodyShape: 'AVERAGE',
    skinTone: 'MEDIUM',
    hair: 'LONG_WAVY',
  });
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [consent, setConsent] = useState<File | null>(null);
  const [expires, setExpires] = useState('');
  const [lockId, setLockId] = useState<string | null>(null);

  async function createSynthetic() {
    setBusy(true);
    try {
      await authedCall(
        ep.packCreate,
        { kind: 'SYNTHETIC', name, description: desc, text: text.trim() || null },
        { params: { shopId }, headers: { 'Idempotency-Key': crypto.randomUUID() } },
      );
      setMode(null);
      await onChanged();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function createReal() {
    if (!consent || files.length < 6 || files.length > 8 || !expires) return;
    setBusy(true);
    try {
      const upload = async (f: File) => {
        const m = await uploadImage(shopId, null, f, () => undefined);
        if (m.status !== 'APPROVED') throw new Error(m.errorCode ?? 'MEDIA_NOT_UPLOADED');
        return m.id;
      };
      const mediaIds: string[] = [];
      for (const f of files) mediaIds.push(await upload(f));
      const consentMediaId = await upload(consent);
      await authedCall(
        ep.packCreate,
        {
          kind: 'UPLOADED_CONSENTED',
          name,
          gender: desc.gender,
          heightCm: desc.heightCm,
          mediaIds,
          consentMediaId,
          consentExpiresAt: new Date(`${expires}T23:59:59Z`).toISOString(),
        },
        { params: { shopId }, headers: { 'Idempotency-Key': crypto.randomUUID() } },
      );
      setMode(null);
      await onChanged();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function lock(packId: string) {
    setBusy(true);
    try {
      await authedCall(ep.packPatch, { lock: true }, { params: { shopId, packId } });
      setLockId(null);
      await onChanged();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const select = (key: keyof typeof shape, values: readonly string[]) => (
    <Select
      label={t(`photoshoot.packs.${key}` as never)}
      value={String(desc[key])}
      onChange={(e) => {
        setDesc({ ...desc, [key]: e.target.value });
      }}
      options={valueOptions(values)}
      data-testid={`pack-${key}`}
    />
  );

  return (
    <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm" data-testid="packs">
      <h2 className="font-medium">{t('photoshoot.packs.title')}</h2>
      <p className="text-sm text-gray-600">{t('photoshoot.packs.hint')}</p>
      {packs.length === 0 ? (
        <p className="text-sm text-gray-500">{t('photoshoot.packs.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {packs.map((p) => (
            <li key={p.id} className="flex flex-col gap-2 rounded-lg border p-3" data-testid="pack">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{p.name}</span>
                <span className="text-sm text-gray-600" data-testid="pack-status">
                  {t(`photoshoot.packs.status.${p.status}`)} · {toFaDigits(p.heightCm)} cm
                </span>
              </div>
              {p.images.length > 0 ? (
                <div className="grid grid-cols-4 gap-1 sm:grid-cols-8">
                  {p.images.map((img) => (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
                    <img
                      key={img.mediaId}
                      src={img.url}
                      alt=""
                      className="aspect-[2/3] w-full rounded object-cover"
                    />
                  ))}
                </div>
              ) : null}
              {!readOnly && p.status === 'READY' ? (
                <div>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setLockId(p.id);
                    }}
                    data-testid="pack-lock"
                  >
                    {t('photoshoot.packs.lock')}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {readOnly ? null : (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setMode('SYNTHETIC');
            }}
            data-testid="pack-new-synthetic"
          >
            {t('photoshoot.packs.newSynthetic')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setMode('REAL');
            }}
          >
            {t('photoshoot.packs.newReal')}
          </Button>
        </div>
      )}
      {mode ? (
        <div className="flex flex-col gap-3 rounded-lg border border-brand-200 p-3">
          <Input
            label={t('photoshoot.packs.name')}
            value={name}
            maxLength={40}
            onChange={(e) => {
              setName(e.target.value);
            }}
            data-testid="pack-name"
          />
          <div className="grid gap-3 sm:grid-cols-3">
            {select('gender', shape.gender.options)}
            <Input
              label={t('photoshoot.packs.heightCm')}
              type="number"
              inputMode="numeric"
              min={150}
              max={200}
              value={desc.heightCm}
              onChange={(e) => {
                setDesc({ ...desc, heightCm: Number(e.target.value) || 170 });
              }}
            />
            {mode === 'SYNTHETIC' ? (
              <>
                {select('ageBand', shape.ageBand.options)}
                {select('bodyShape', shape.bodyShape.options)}
                {select('skinTone', shape.skinTone.options)}
                {select('hair', shape.hair.options)}
              </>
            ) : null}
          </div>
          {mode === 'SYNTHETIC' ? (
            <>
              <Input
                label={t('photoshoot.packs.text')}
                hint={t('photoshoot.packs.textHint')}
                value={text}
                maxLength={240}
                onChange={(e) => {
                  setText(e.target.value);
                }}
              />
              <div>
                <Button
                  loading={busy}
                  disabled={!name.trim()}
                  onClick={() => void createSynthetic()}
                  data-testid="pack-create"
                >
                  {t('photoshoot.packs.create', { cost: toFaDigits(PACK_COST) })}
                </Button>
              </div>
            </>
          ) : (
            <>
              <label className="flex flex-col gap-1 text-sm">
                {t('photoshoot.packs.photos')}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => {
                    setFiles([...(e.target.files ?? [])]);
                  }}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t('photoshoot.packs.consent')}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    setConsent(e.target.files?.[0] ?? null);
                  }}
                />
              </label>
              <JalaliDatePicker
                label={t('photoshoot.packs.consentExpiresAt')}
                value={expires}
                min={todayIso()}
                onChange={(v) => {
                  setExpires(v);
                }}
              />
              <div>
                <Button
                  loading={busy}
                  disabled={
                    !name.trim() || files.length < 6 || files.length > 8 || !consent || !expires
                  }
                  onClick={() => void createReal()}
                >
                  {busy ? t('photoshoot.packs.uploading') : t('photoshoot.packs.createReal')}
                </Button>
              </div>
            </>
          )}
        </div>
      ) : null}
      <Modal
        open={lockId !== null}
        title={t('photoshoot.packs.lock')}
        closeLabel={t('common.close')}
        onClose={() => {
          setLockId(null);
        }}
      >
        <div className="flex flex-col gap-4 p-4">
          <p className="text-sm">{t('photoshoot.packs.lockConfirm')}</p>
          <div className="flex gap-2">
            <Button
              loading={busy}
              onClick={() => void (lockId ? lock(lockId) : undefined)}
              data-testid="pack-lock-confirm"
            >
              {t('photoshoot.packs.lock')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setLockId(null);
              }}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
