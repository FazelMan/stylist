'use client';
import {
  GARMENT_EXTRACT_STYLES,
  type GarmentExtractStyle,
  type Headwear,
  type PersonaView,
  type ProductListItem,
  STUDIO_BATCH_MAX,
  STUDIO_BATCH_TOOLS,
  type StudioBatchBody,
  type StudioBatchPrecheck,
  type StudioBatchView,
  studioEndpoints as ep,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Select, toFaDigits, useToast } from '@stylist/ui';
import { useCallback, useEffect, useState } from 'react';
import { useAiStatus } from '../../lib/ai-status';
import { authedCall, messageOf } from '../../lib/api';
import { HeadwearFields } from './HeadwearFields';
import { AUTO_PERSONA, PersonaPicker } from './PersonaPicker';

type BatchTool = (typeof STUDIO_BATCH_TOOLS)[number];
const label = (key: string) => t(key as never);
const FINAL = new Set(['SUCCEEDED', 'NEEDS_REVIEW', 'FAILED', 'CANCELED']);

/**
 * Studio batch (M2.5, ADR 0024): one tool over a collection. Every product is checked, the total
 * cost is shown and confirmed once, and «approve all» publishes every passing image at once.
 */
export function StudioBatchSection({
  shopId,
  products,
  personas,
  defaultPersonaId,
  headDefault,
  onCreated,
}: {
  shopId: string;
  products: ProductListItem[];
  personas: PersonaView[];
  defaultPersonaId: string;
  /** The brand kit's «فقط تصاویر با حجاب» and «پوشش سر». */
  headDefault: { hijabOnly: boolean; headwear: Headwear | null };
  onCreated: () => Promise<void>;
}) {
  const toast = useToast();
  const ai = useAiStatus();
  const [tool, setTool] = useState<BatchTool>('PRODUCT_SHOT');
  const [chosen, setChosen] = useState<string[]>([]);
  const [background, setBackground] = useState<'WHITE' | 'GRAY' | 'BRAND'>('WHITE');
  const [style, setStyle] = useState<GarmentExtractStyle>('GHOST');
  const [personaId, setPersonaId] = useState('');
  const [head, setHead] = useState<{ hijabOnly: boolean; headwear: Headwear | null } | null>(null);
  const { hijabOnly, headwear } = head ?? headDefault;
  const [check, setCheck] = useState<StudioBatchPrecheck | null>(null);
  const [batch, setBatch] = useState<StudioBatchView | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per confirmation: a double click never makes (or reserves) the batch twice.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const params = { shopId };
  // «مدل خودکار» sends no model: each product gets one fitted to it (ADR 0063).
  const persona = personaId === AUTO_PERSONA ? '' : personaId || defaultPersonaId;

  const changed = () => {
    setCheck(null);
    setKey(crypto.randomUUID());
  };

  function body(): StudioBatchBody {
    if (tool === 'PRODUCT_SHOT') return { tool, productIds: chosen, background };
    if (tool === 'GARMENT_EXTRACT') return { tool, productIds: chosen, style };
    return { tool, productIds: chosen, personaId: persona || null, hijabOnly, headwear };
  }

  async function precheck() {
    setBusy(true);
    try {
      setCheck(await authedCall(ep.batchPrecheck, body(), { params }));
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    setBusy(true);
    try {
      const b = await authedCall(ep.batchCreate, body(), {
        params,
        headers: { 'Idempotency-Key': key },
      });
      setBatch(b);
      toast.show(t('studio.batch.created'), 'success');
      changed();
      setChosen([]);
      await onCreated();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const refresh = useCallback(
    async (id: string) => {
      try {
        setBatch(await authedCall(ep.batchGet, undefined, { params: { shopId, batchId: id } }));
      } catch (err) {
        toast.show(messageOf(err), 'error');
      }
    },
    [shopId, toast],
  );

  const running = batch !== null && !batch.done;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => void refresh(batch.id), 4000);
    return () => {
      clearInterval(id);
    };
  }, [running, batch, refresh]);

  async function approveAll() {
    if (!batch) return;
    setBusy(true);
    try {
      setBatch(await authedCall(ep.batchApproveAll, {}, { params: { shopId, batchId: batch.id } }));
      toast.show(t('studio.batch.approvedAll'), 'success');
      await onCreated();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const ready = check?.items.filter((i) => i.ok).length ?? 0;
  const done = batch?.jobs.filter((j) => FINAL.has(j.status)).length ?? 0;
  const pendingApproval =
    batch?.jobs.some((j) => j.status === 'SUCCEEDED' && j.decision === 'PENDING') ?? false;
  const needsReview = batch?.jobs.some((j) => j.status === 'NEEDS_REVIEW') ?? false;

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border border-gray-200 p-3"
      data-testid="studio-batch"
    >
      <h2 className="text-lg font-semibold">{t('studio.batch.title')}</h2>
      <p className="text-xs text-gray-600">{t('studio.batch.intro')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t('studio.batch.tool')}
          value={tool}
          options={STUDIO_BATCH_TOOLS.map((x) => ({ value: x, label: label(`studio.tools.${x}`) }))}
          onChange={(e) => {
            setTool(e.target.value as BatchTool);
            changed();
          }}
          data-testid="studio-batch-tool"
        />
        {tool === 'PRODUCT_SHOT' ? (
          <Select
            label={t('studio.background')}
            value={background}
            options={(['WHITE', 'GRAY', 'BRAND'] as const).map((b) => ({
              value: b,
              label: label(`studio.backgrounds.${b}`),
            }))}
            onChange={(e) => {
              setBackground(e.target.value as 'WHITE' | 'GRAY' | 'BRAND');
              changed();
            }}
          />
        ) : tool === 'GARMENT_EXTRACT' ? (
          <Select
            label={t('studio.extractStyle')}
            value={style}
            options={GARMENT_EXTRACT_STYLES.map((v) => ({
              value: v,
              label: label(`studio.extractStyles.${v}`),
            }))}
            onChange={(e) => {
              setStyle(e.target.value as GarmentExtractStyle);
              changed();
            }}
          />
        ) : (
          <div className="flex flex-col gap-2">
            <PersonaPicker
              label={t('studio.persona')}
              value={persona || AUTO_PERSONA}
              allowAuto
              personas={personas}
              onChange={(id) => {
                setPersonaId(id);
                changed();
              }}
            />
            <HeadwearFields
              hijabOnly={hijabOnly}
              headwear={headwear}
              testId="studio-batch"
              onChange={(next) => {
                setHead(next);
                changed();
              }}
            />
          </div>
        )}
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">{t('studio.batch.products')}</legend>
        {products.length === 0 ? (
          <p className="text-sm text-gray-600">{t('studio.batch.empty')}</p>
        ) : (
          <>
            <button
              type="button"
              className="min-h-11 self-start text-sm text-brand-700 underline"
              onClick={() => {
                setChosen(products.slice(0, STUDIO_BATCH_MAX).map((p) => p.id));
                changed();
              }}
            >
              {t('studio.batch.selectAll')}
            </button>
            <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
              {products.map((p) => (
                <label key={p.id} className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={chosen.includes(p.id)}
                    disabled={!chosen.includes(p.id) && chosen.length >= STUDIO_BATCH_MAX}
                    onChange={(e) => {
                      setChosen(
                        e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id),
                      );
                      changed();
                    }}
                    data-testid="studio-batch-product"
                  />
                  {p.title}
                </label>
              ))}
            </div>
          </>
        )}
      </fieldset>
      {check ? (
        <div className="flex flex-col gap-1 text-sm" data-testid="studio-batch-precheck">
          <p>
            {t('studio.batch.cost', {
              cost: toFaDigits(String(check.cost)),
              count: toFaDigits(String(ready)),
              available: toFaDigits(String(check.available)),
            })}
          </p>
          {check.items.length > ready ? (
            <p className="text-amber-800">
              {t('studio.batch.skipped', { count: toFaDigits(String(check.items.length - ready)) })}
            </p>
          ) : null}
          {check.issues.map((i) => (
            <p key={i.code} className="text-red-700">
              {label(`studio.issues.${i.code}`)}
            </p>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          loading={busy}
          disabled={chosen.length === 0}
          onClick={() => void precheck()}
          data-testid="studio-batch-check"
        >
          {t('studio.batch.check')}
        </Button>
        <Button
          loading={busy}
          disabled={!check?.ok || !ai.available}
          onClick={() => void create()}
          data-testid="studio-batch-create"
        >
          {t('studio.batch.create')}
        </Button>
      </div>
      {batch ? (
        <div className="flex flex-col gap-2 text-sm" data-testid="studio-batch-progress">
          <p>
            {t('studio.batch.progress', {
              done: toFaDigits(String(done)),
              total: toFaDigits(String(batch.jobs.length)),
            })}
          </p>
          {needsReview ? <p className="text-amber-800">{t('studio.batch.reviewNote')}</p> : null}
          {batch.done && pendingApproval ? (
            <Button
              loading={busy}
              onClick={() => void approveAll()}
              className="self-start"
              data-testid="studio-batch-approve-all"
            >
              {t('studio.batch.approveAll')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
