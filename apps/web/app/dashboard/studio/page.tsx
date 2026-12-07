'use client';
import {
  type CreateStudioJobBody,
  type GarmentKind,
  type PersonaDescription,
  type PersonaView,
  type ProductListItem,
  STUDIO_TOOLS,
  type StudioJobView,
  type StudioPrecheck,
  type StudioTool,
  catalogEndpoints,
  garmentKindSchema,
  personaDescriptionSchema,
  studioEndpoints as ep,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Select, Skeleton, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { StudioJobCard } from '../../../components/studio/StudioJobCard';
import { AiUnavailableBanner, useAiStatus } from '../../../lib/ai-status';
import { authedCall, messageOf } from '../../../lib/api';
import { useShop } from '../../../lib/dashboard-context';

const label = (key: string) => t(key as never);
const shape = personaDescriptionSchema.shape;
const STATUS_FILTERS = ['', 'NEEDS_REVIEW', 'RUNNING', 'SUCCEEDED', 'FAILED'] as const;

/** Simple studio tools (M1.7 ب): pick a tool, check the input, make; my jobs below. */
export default function StudioPage() {
  const shop = useShop();
  const toast = useToast();
  const readOnly = shop.role === 'VIEWER';
  const ai = useAiStatus();
  const [tool, setTool] = useState<StudioTool>('DRESS');
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [personas, setPersonas] = useState<PersonaView[]>([]);
  const [jobs, setJobs] = useState<StudioJobView[] | null>(null);
  const [filter, setFilter] = useState<(typeof STATUS_FILTERS)[number]>('');
  const [productId, setProductId] = useState('');
  const [garmentKind, setGarmentKind] = useState<GarmentKind>('TOP');
  const [personaId, setPersonaId] = useState('');
  const [details, setDetails] = useState('');
  const [background, setBackground] = useState<'WHITE' | 'GRAY' | 'BRAND'>('WHITE');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [desc, setDesc] = useState<PersonaDescription>({
    gender: 'FEMALE',
    ageBand: '26_35',
    heightCm: 168,
    bodyShape: 'AVERAGE',
    skinTone: 'MEDIUM',
    hair: 'COVERED',
  });
  const [check, setCheck] = useState<StudioPrecheck | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per form submission: a double click never makes (or reserves) twice.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const params = { shopId: shop.id };

  const fetchJobs = useCallback(async () => {
    const params = { shopId: shop.id };
    const j = await authedCall(ep.list, undefined, {
      params,
      ...(filter ? { query: { status: filter } } : {}),
    });
    const p = await authedCall(ep.personaList, undefined, { params });
    return { j, p };
  }, [shop.id, filter]);
  const loadJobs = useCallback(async () => {
    try {
      const d = await fetchJobs();
      setJobs(d.j);
      setPersonas(d.p);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }, [fetchJobs, toast]);

  useEffect(() => {
    let cancelled = false;
    authedCall(catalogEndpoints.list, undefined, {
      params: { shopId: shop.id },
      query: { limit: '50', sort: 'updated' },
    })
      .then((r) => {
        if (!cancelled) setProducts(r.items.filter((p) => p.status !== 'ARCHIVED'));
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [shop.id, toast]);

  useEffect(() => {
    let cancelled = false;
    fetchJobs()
      .then((d) => {
        if (cancelled) return;
        setJobs(d.j);
        setPersonas(d.p);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [fetchJobs, toast]);

  // Jobs in progress: refresh every few seconds until they finish.
  const pending = jobs?.some((j) => j.status === 'QUEUED' || j.status === 'RUNNING') ?? false;
  useEffect(() => {
    if (!pending) return;
    const id = setInterval(() => void loadJobs(), 4000);
    return () => {
      clearInterval(id);
    };
  }, [pending, loadJobs]);

  const readyPersonas = personas.filter((p) => p.status === 'READY');
  const chosenPersona = personaId || readyPersonas[0]?.id || '';

  function body(): CreateStudioJobBody {
    if (tool === 'MODEL_CREATE') {
      return { tool, name: name.trim(), description: desc, text: text.trim() || null };
    }
    if (tool === 'PRODUCT_SHOT') {
      return { tool, productId: productId || null, colorName: null, mediaId: null, background };
    }
    return {
      tool,
      productId: productId || null,
      colorName: null,
      mediaId: null,
      garmentKind: productId ? null : garmentKind,
      personaId: chosenPersona,
      details: details.trim() || null,
    };
  }

  async function precheck() {
    setBusy(true);
    try {
      setCheck(await authedCall(ep.precheck, body(), { params }));
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    setBusy(true);
    try {
      await authedCall(ep.create, body(), { params, headers: { 'Idempotency-Key': key } });
      toast.show(t('studio.created'), 'success');
      setKey(crypto.randomUUID());
      setCheck(null);
      await loadJobs();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const changed = () => {
    setCheck(null);
    setKey(crypto.randomUUID());
  };

  const select = (
    field: 'gender' | 'ageBand' | 'bodyShape' | 'skinTone' | 'hair',
    values: readonly string[],
  ) => (
    <Select
      label={label(`photoshoot.packs.${field}`)}
      value={desc[field]}
      options={values.map((v) => ({ value: v, label: label(`photoshoot.packs.values.${v}`) }))}
      onChange={(e) => {
        setDesc({ ...desc, [field]: e.target.value });
        changed();
      }}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold">{t('studio.title')}</h1>
          <Link
            href="/dashboard/studio/personas"
            className="text-sm text-brand-700 underline"
            data-testid="studio-personas-link"
          >
            {t('studio.personas')}
          </Link>
        </div>
        <AiUnavailableBanner status={ai} />
        <p className="text-sm text-gray-700">{t('studio.intro')}</p>
        <p className="rounded bg-amber-50 p-2 text-xs text-amber-900">{t('studio.provisional')}</p>
      </header>

      {readOnly ? null : (
        <section className="flex flex-col gap-3 rounded-lg border border-gray-200 p-3">
          <div className="flex flex-wrap gap-2" role="tablist">
            {STUDIO_TOOLS.map((x) => (
              <button
                key={x}
                type="button"
                role="tab"
                aria-selected={tool === x}
                className={
                  tool === x
                    ? 'rounded-lg bg-brand-600 px-3 py-2 text-sm text-white'
                    : 'rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-800'
                }
                onClick={() => {
                  setTool(x);
                  changed();
                }}
                data-testid={`studio-tool-${x}`}
              >
                {label(`studio.tools.${x}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-600">{label(`studio.toolHints.${tool}`)}</p>

          {tool === 'MODEL_CREATE' ? (
            <>
              <Input
                label={t('studio.name')}
                value={name}
                maxLength={40}
                onChange={(e) => {
                  setName(e.target.value);
                  changed();
                }}
                data-testid="studio-model-name"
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
                    setDesc({ ...desc, heightCm: Number(e.target.value) || 168 });
                    changed();
                  }}
                />
                {select('ageBand', shape.ageBand.options)}
                {select('bodyShape', shape.bodyShape.options)}
                {select('skinTone', shape.skinTone.options)}
                {select('hair', shape.hair.options)}
              </div>
              <Input
                label={t('studio.text')}
                hint={t('studio.textHint')}
                value={text}
                maxLength={240}
                onChange={(e) => {
                  setText(e.target.value);
                  changed();
                }}
              />
            </>
          ) : (
            <>
              <Select
                label={t('studio.product')}
                value={productId}
                options={[
                  { value: '', label: t('studio.noProduct') },
                  ...products.map((p) => ({ value: p.id, label: p.title })),
                ]}
                onChange={(e) => {
                  setProductId(e.target.value);
                  changed();
                }}
                data-testid="studio-product"
              />
              {tool === 'DRESS' ? (
                <>
                  {productId ? null : (
                    <Select
                      label={t('studio.garmentKind')}
                      value={garmentKind}
                      options={garmentKindSchema.options.map((k) => ({
                        value: k,
                        label: label(`photoshoot.kinds.${k}`),
                      }))}
                      onChange={(e) => {
                        setGarmentKind(garmentKindSchema.parse(e.target.value));
                        changed();
                      }}
                    />
                  )}
                  <Select
                    label={t('studio.persona')}
                    value={chosenPersona}
                    options={readyPersonas.map((p) => ({
                      value: p.id,
                      label: `${p.name}${p.heightCm ? ` — ${toFaDigits(String(p.heightCm))}` : ''}`,
                    }))}
                    onChange={(e) => {
                      setPersonaId(e.target.value);
                      changed();
                    }}
                    data-testid="studio-persona"
                  />
                  <Input
                    label={t('studio.details')}
                    hint={t('studio.detailsHint')}
                    value={details}
                    maxLength={240}
                    onChange={(e) => {
                      setDetails(e.target.value);
                      changed();
                    }}
                  />
                </>
              ) : (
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
              )}
            </>
          )}

          {check ? (
            <div className="flex flex-col gap-2 text-sm" data-testid="studio-precheck">
              <p>
                {t('studio.cost', {
                  cost: toFaDigits(String(check.cost)),
                  available: toFaDigits(String(check.available)),
                })}
              </p>
              {check.issues.length === 0 ? (
                <p className="text-green-800">{t('studio.ready')}</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {check.issues.map((i) => (
                    <li
                      key={i.code}
                      className={i.severity === 'ERROR' ? 'text-red-700' : 'text-amber-800'}
                      data-testid="studio-issue"
                    >
                      {label(`studio.issues.${i.code}`)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={busy}
              onClick={() => void precheck()}
              data-testid="studio-check"
            >
              {t('studio.check')}
            </Button>
            <Button
              loading={busy}
              disabled={!check?.ok || !ai.available}
              onClick={() => void create()}
              data-testid="studio-create"
            >
              {t('studio.create')}
            </Button>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t('studio.jobs')}</h2>
          <Select
            label={t('studio.filter')}
            value={filter}
            options={STATUS_FILTERS.map((s) => ({
              value: s,
              label: s ? label(`studio.status.${s}`) : t('studio.filterAll'),
            }))}
            onChange={(e) => {
              setFilter(e.target.value as (typeof STATUS_FILTERS)[number]);
            }}
          />
        </div>
        {jobs === null ? (
          <Skeleton className="h-40" />
        ) : jobs.length === 0 ? (
          <p className="text-sm text-gray-600">{t('studio.empty')}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {jobs.map((j) => (
              <StudioJobCard
                key={j.id}
                shopId={shop.id}
                job={j}
                readOnly={readOnly}
                products={products}
                onChanged={loadJobs}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
