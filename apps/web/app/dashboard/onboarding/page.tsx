'use client';
import { type ShopView, shopEndpoints, suggestSlug } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, toFaDigits, useToast } from '@stylist/ui';
import { useRouter } from 'next/navigation';
import { type SubmitEvent, useState } from 'react';
import { ChannelsEditor } from '../../../components/ChannelsEditor';
import { LogoField } from '../../../components/LogoField';
import { SlugField, slugUsable, useSlugStatus } from '../../../components/SlugField';
import { authedCall, messageOf } from '../../../lib/api';
import { useDashboard } from '../../../lib/dashboard-context';

const STEPS = ['onboarding.step1', 'onboarding.step2', 'onboarding.step3'] as const;

/** Three-step shop creation (phase-1 M1.2 task 1): name and slug, logo and color, channels. */
export default function OnboardingPage() {
  const router = useRouter();
  const toast = useToast();
  const { reload } = useDashboard();
  const [step, setStep] = useState(0);
  const [shop, setShop] = useState<ShopView | null>(null);

  // Step 1
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const slugStatus = useSlugStatus(slug);
  // One key per onboarding visit: a double submit creates one shop (Decision Q58).
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  // Step 2
  const [color, setColor] = useState('#6D28D9');

  async function create(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await authedCall(
        shopEndpoints.create,
        { name, slug },
        { headers: { 'idempotency-key': idempotencyKey } },
      );
      setShop(created);
      setStep(1);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function saveBrand() {
    if (!shop) return;
    setBusy(true);
    try {
      setShop(
        await authedCall(
          shopEndpoints.update,
          { brandColor: color },
          { params: { shopId: shop.id } },
        ),
      );
      setStep(2);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    await reload();
    toast.show(t('onboarding.done'), 'success');
    router.replace('/dashboard');
  }

  return (
    <section className="flex flex-col gap-5 rounded-xl bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-bold">{t('onboarding.title')}</h1>
        <p className="text-sm text-gray-500" data-testid="onboarding-step">
          {t('onboarding.step', { current: toFaDigits(step + 1), total: toFaDigits(STEPS.length) })}
          {' — '}
          {t(STEPS[step] ?? 'onboarding.step1')}
        </p>
        <ol className="grid grid-cols-3 gap-1" aria-hidden>
          {STEPS.map((s, i) => (
            <li
              key={s}
              className={`h-1.5 rounded-full ${i <= step ? 'bg-brand-600' : 'bg-gray-200'}`}
            />
          ))}
        </ol>
      </div>

      {step === 0 ? (
        <form onSubmit={(e) => void create(e)} className="flex flex-col gap-4" noValidate>
          <Input
            label={t('shop.name')}
            name="name"
            placeholder={t('shop.namePlaceholder')}
            value={name}
            maxLength={60}
            onChange={(e) => {
              setName(e.target.value);
              if (!slugEdited) setSlug(e.target.value.trim() ? suggestSlug(e.target.value) : '');
            }}
            required
          />
          <SlugField
            value={slug}
            onChange={(s) => {
              setSlugEdited(true);
              setSlug(s);
            }}
            status={slugStatus}
          />
          <Button
            type="submit"
            loading={busy}
            disabled={name.trim().length < 2 || !slugUsable(slugStatus)}
          >
            {t('onboarding.create')}
          </Button>
        </form>
      ) : null}

      {step === 1 && shop ? (
        <div className="flex flex-col gap-5">
          <LogoField shop={shop} onChange={setShop} />
          <label className="flex items-center gap-3 text-sm font-medium text-gray-800">
            <input
              type="color"
              value={color}
              onChange={(e) => {
                setColor(e.target.value);
              }}
              className="h-11 w-16 cursor-pointer rounded-lg border border-gray-300"
            />
            {t('shop.brandColor')}
            <span dir="ltr" className="font-mono text-gray-500">
              {color.toUpperCase()}
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} onClick={() => void saveBrand()}>
              {t('common.next')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setStep(2);
              }}
            >
              {t('common.skip')}
            </Button>
          </div>
        </div>
      ) : null}

      {step === 2 && shop ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-gray-600">{t('onboarding.channelsIntro')}</p>
          <ChannelsEditor
            shopId={shop.id}
            initial={[]}
            canEdit
            saveLabel={t('onboarding.finish')}
            onSaved={() => void finish()}
          />
          <Button variant="ghost" className="self-start" onClick={() => void finish()}>
            {t('common.skip')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
