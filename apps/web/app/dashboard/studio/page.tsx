'use client';
import {
  type CreateStudioJobBody,
  GARMENT_EXTRACT_STYLES,
  type GarmentExtractStyle,
  type GarmentKind,
  type MediaView,
  type PersonaDescription,
  type PersonaView,
  type ProductListItem,
  RACK_MAX,
  RACK_MIN,
  STUDIO_POSES,
  STUDIO_SCENES,
  STUDIO_TOOLS,
  STUDIO_TOOL_JOB,
  aiStatusStudioType,
  studioFeature,
  type StudioJobView,
  type StudioPrecheck,
  type StudioTool,
  catalogEndpoints,
  garmentKindSchema,
  defaultModelHair,
  HEAD_COVER_HAIR,
  posesFor,
  personaDescriptionSchema,
  photoshootEndpoints,
  studioEndpoints as ep,
  featureEndpoints,
  type ShopFeatures,
  type Headwear,
  type ModelBodySize,
  type ProductView,
  wooEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, CheckList, Input, Select, Skeleton, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { GarmentDrop, type GarmentPhoto } from '../../../components/studio/GarmentDrop';
import { HeadwearFields } from '../../../components/studio/HeadwearFields';
import { ArtGrid, BackdropArt, HeadArt, PoseGallery } from '../../../components/studio/StyleArt';
import { AUTO_PERSONA, PersonaPicker } from '../../../components/studio/PersonaPicker';
import { StudioBatchSection } from '../../../components/studio/StudioBatchSection';
import { StudioJobCard } from '../../../components/studio/StudioJobCard';
import {
  SizeFitFields,
  autoFitModel,
  personaFitModel,
} from '../../../components/studio/SizeFitFields';
import { AiUnavailableBanner, useAiStatus } from '../../../lib/ai-status';
import { authedCall, messageOf } from '../../../lib/api';
import { allProducts } from '../../../lib/seller-products';
import { useShop } from '../../../lib/dashboard-context';

const label = (key: string) => t(key as never);
const shape = personaDescriptionSchema.shape;
const STATUS_FILTERS = ['', 'NEEDS_REVIEW', 'RUNNING', 'SUCCEEDED', 'FAILED'] as const;
const PLAIN = ['WHITE', 'GRAY', 'BRAND'] as const;
type Plain = (typeof PLAIN)[number];
// The tools that work on one garment photo: the merchant may give it here (owner, 2026-12-22).
const PHOTO_TOOLS: readonly StudioTool[] = ['DRESS', 'PRODUCT_SHOT', 'GARMENT_EXTRACT'];
type Backdrop = Plain | (typeof STUDIO_SCENES)[number];
const BACKDROPS: readonly Backdrop[] = [...PLAIN, ...STUDIO_SCENES];
// The garment kind of a catalogue category, for the poses that suit it (ADR 0078); the API
// checks again with the category's own kind.
const KIND_OF_PREFIX: Record<string, GarmentKind> = {
  top: 'TOP',
  bottom: 'BOTTOM',
  outer: 'OUTERWEAR',
  one: 'ONE_PIECE',
  set: 'FULL_SET',
};
const kindOfCategory = (categoryId: string): GarmentKind | null =>
  KIND_OF_PREFIX[categoryId.split('.')[0] ?? ''] ?? null;

/** Simple studio tools (M1.7 ب): pick a tool, check the input, make; my jobs below. */
export default function StudioPage() {
  const shop = useShop();
  const toast = useToast();
  const readOnly = shop.role === 'VIEWER';
  const [tool, setTool] = useState<StudioTool>('DRESS');
  // ADR 0074: the server may run "garment on model" alone while the other AI tools are off.
  const ai = useAiStatus(aiStatusStudioType(STUDIO_TOOL_JOB[tool]));
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [personas, setPersonas] = useState<PersonaView[]>([]);
  const [jobs, setJobs] = useState<StudioJobView[] | null>(null);
  const [filter, setFilter] = useState<(typeof STATUS_FILTERS)[number]>('');
  const [productId, setProductId] = useState('');
  const [garmentKind, setGarmentKind] = useState<GarmentKind>('TOP');
  const [garmentPhoto, setGarmentPhoto] = useState<GarmentPhoto | null>(null);
  const [personaId, setPersonaId] = useState('');
  const [details, setDetails] = useState('');
  const [background, setBackground] = useState<Plain>('WHITE');
  // M2.5 (ADR 0024)
  const [extractStyle, setExtractStyle] = useState<GarmentExtractStyle>('GHOST');
  const [pose, setPose] = useState<(typeof STUDIO_POSES)[number] | ''>('');
  const [backdrop, setBackdrop] = useState<Backdrop | ''>('');
  const [rackBackdrop, setRackBackdrop] = useState<Backdrop>('WHITE');
  const [brandHex, setBrandHex] = useState<string | null>(null);
  const [rackIds, setRackIds] = useState<string[]>([]);
  const [images, setImages] = useState<MediaView[]>([]);
  const [mediaId, setMediaId] = useState('');
  const [brandPersonaId, setBrandPersonaId] = useState<string | null>(null);
  // «فقط تصاویر با حجاب»: null = the brand kit's default (owner request 2026-12-08).
  // «پوشش سر» too: null = the brand kit's defaults.
  const [head, setHead] = useState<{ hijabOnly: boolean; headwear: Headwear | null } | null>(null);
  const [kitHead, setKitHead] = useState<{ hijabOnly: boolean; headwear: Headwear | null }>({
    hijabOnly: false,
    headwear: null,
  });
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [desc, setDesc] = useState<PersonaDescription>({
    gender: 'FEMALE',
    ageBand: '26_35',
    heightCm: 168,
    bodyShape: 'AVERAGE',
    skinTone: 'MEDIUM',
    // Owner request 2026-12-20: a new woman model wears a bandana unless the merchant changes it.
    hair: defaultModelHair('FEMALE'),
  });
  // ADR 0079: the product size the model wears and the model's own body size ('' = automatic).
  const [dressDetail, setDressDetail] = useState<ProductView | null>(null);
  const [fitSize, setFitSize] = useState('');
  const [fitModelSize, setFitModelSize] = useState<ModelBodySize | ''>('');
  // ADR 0079: approved images may go to the WooCommerce gallery of a connected shop.
  const [wooConnected, setWooConnected] = useState(false);
  const [check, setCheck] = useState<StudioPrecheck | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per form submission: a double click never makes (or reserves) twice.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const params = { shopId: shop.id };
  // ADR 0074: the platform switches of this shop; null until loaded (the API refuses anyway).
  const [switches, setSwitches] = useState<ShopFeatures['features'] | null>(null);
  useEffect(() => {
    authedCall(featureEndpoints.shop, undefined, { params: { shopId: shop.id } })
      .then((r) => {
        setSwitches(r.features);
      })
      .catch(() => {
        setSwitches(null);
      });
  }, [shop.id]);
  const featureOff = switches?.[studioFeature(tool)] === false;
  useEffect(() => {
    authedCall(wooEndpoints.get, undefined, { params: { shopId: shop.id } })
      .then((w) => {
        setWooConnected(w.connected && (w.status === 'ACTIVE' || w.status === 'ERROR'));
      })
      .catch(() => {
        setWooConnected(false);
      });
  }, [shop.id]);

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
    allProducts(shop.id)
      .then((items) => {
        if (!cancelled) setProducts(items);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [shop.id, toast]);

  // «Persona برند» (M2.5): the brand kit's locked pack is the default model.
  useEffect(() => {
    let cancelled = false;
    const params = { shopId: shop.id };
    Promise.all([
      authedCall(photoshootEndpoints.brandKitGet, undefined, { params }),
      authedCall(photoshootEndpoints.packList, undefined, { params }),
    ])
      .then(([kit, packs]) => {
        if (cancelled) return;
        const pack = packs.find((p) => p.id === kit.identityPackId && p.status === 'LOCKED');
        setBrandPersonaId(pack?.personaId ?? null);
        setKitHead({ hijabOnly: kit.hijabOnly, headwear: kit.headwear });
        // The brand colour of the «رنگ برند» background picture.
        if (kit.background.type === 'COLOR') setBrandHex(kit.background.value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [shop.id]);

  // DRESS (ADR 0079): the product's sizes and measurements, for the size the model wears.
  // A detail of another product is never shown (the form checks its id).
  useEffect(() => {
    if (tool !== 'DRESS' || !productId) return;
    let cancelled = false;
    authedCall(catalogEndpoints.get, undefined, { params: { shopId: shop.id, productId } })
      .then((p) => {
        if (!cancelled) setDressDetail(p);
      })
      .catch(() => {
        if (!cancelled) setDressDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [tool, productId, shop.id]);

  // RESTYLE: the approved images of the chosen product.
  useEffect(() => {
    if (tool !== 'RESTYLE' || !productId) return;
    let cancelled = false;
    authedCall(catalogEndpoints.get, undefined, { params: { shopId: shop.id, productId } })
      .then((p) => {
        if (cancelled) return;
        const ok = p.media.filter((m) => m.status === 'APPROVED' || m.status === 'PUBLISHED');
        setImages(ok);
        setMediaId((id) => (ok.some((m) => m.id === id) ? id : (ok[0]?.id ?? '')));
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [tool, productId, shop.id, toast]);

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
  const brandReady = readyPersonas.find((p) => p.id === brandPersonaId);
  // Nothing chosen: the shop's brand model, else «مدل خودکار» (no model is sent and the API builds
  // one for the product, ADR 0063), never the first library model: it may be the other gender.
  const chosenPersona = personaId === AUTO_PERSONA ? '' : personaId || brandReady?.id || '';

  const { hijabOnly, headwear } = head ?? kitHead;
  // ADR 0078: the poses that suit the garment of a DRESS job.
  const dressProduct = products.find((p) => p.id === productId);
  const dressPoses = posesFor(dressProduct ? kindOfCategory(dressProduct.categoryId) : garmentKind);
  const poseGallery = (offered: readonly (typeof STUDIO_POSES)[number][], testId: string) => (
    <div className="flex flex-col gap-2">
      <PoseGallery
        offered={offered}
        value={pose}
        onChange={(v) => {
          setPose(v);
          changed();
        }}
        groupLabel={(g) => label(`studio.poseGroups.${g}`)}
        poseLabel={(v) => label(`studio.poses.${v}`)}
        testId={testId}
      />
      <p className="text-xs text-gray-600">{t('studio.artHint')}</p>
    </div>
  );
  const backdropGrid = (value: Backdrop | '', set: (b: Backdrop) => void, testId: string) => (
    <ArtGrid
      options={BACKDROPS}
      value={value}
      onChange={(b) => {
        set(b);
        changed();
      }}
      art={(b) => <BackdropArt backdrop={b} hex={brandHex ?? undefined} />}
      label={(b) => label(`studio.backgrounds.${b}`)}
      testId={testId}
    />
  );
  // The tools that show a person; a man's new model needs no headscarf.
  const headApplies = tool === 'DRESS' || tool === 'RESTYLE' || tool === 'MODEL_CREATE';
  const hijabApplies = tool !== 'MODEL_CREATE' || desc.gender === 'FEMALE';

  function body(): CreateStudioJobBody {
    if (tool === 'MODEL_CREATE') {
      return {
        tool,
        name: name.trim(),
        description: desc,
        text: text.trim() || null,
        hijabOnly,
        headwear,
      };
    }
    if (tool === 'PRODUCT_SHOT') {
      return {
        tool,
        productId: productId || null,
        colorName: null,
        mediaId: garmentPhoto?.mediaId ?? null,
        background,
      };
    }
    if (tool === 'GARMENT_EXTRACT') {
      return {
        tool,
        productId: productId || null,
        colorName: null,
        mediaId: garmentPhoto?.mediaId ?? null,
        garmentKind: productId ? null : garmentKind,
        style: extractStyle,
      };
    }
    if (tool === 'RESTYLE') {
      return {
        tool,
        productId: productId || null,
        colorName: null,
        mediaId,
        pose: pose || null,
        background: backdrop || null,
        hijabOnly,
        headwear,
      };
    }
    if (tool === 'RACK') {
      return { tool, productIds: rackIds, background: rackBackdrop };
    }
    return {
      tool,
      productId: productId || null,
      colorName: null,
      mediaId: garmentPhoto?.mediaId ?? null,
      garmentKind: productId ? null : garmentKind,
      personaId: chosenPersona || null,
      details: details.trim() || null,
      hijabOnly,
      headwear,
      pose: pose && dressPoses.includes(pose) ? pose : null,
      size: productId && fitSize ? fitSize : null,
      modelSize: fitModelSize || null,
    };
  }

  async function precheck() {
    if ((tool === 'RACK' && rackIds.length < RACK_MIN) || (tool === 'RESTYLE' && !mediaId)) {
      toast.show(t(tool === 'RACK' ? 'studio.rackProducts' : 'studio.sourceImageHint'), 'error');
      return;
    }
    if (PHOTO_TOOLS.includes(tool)) {
      // A refused photo must not fall back to the product's own one without a word.
      const why = garmentPhoto
        ? garmentPhoto.mediaId
          ? null
          : (garmentPhoto.error ?? t('studio.garmentPhoto.wait'))
        : productId
          ? null
          : t('studio.garmentPhoto.missing');
      if (why) {
        toast.show(why, 'error');
        return;
      }
    }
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
      options={values
        // A man's model has no headscarf options.
        .filter(
          (v) =>
            field !== 'hair' ||
            desc.gender === 'FEMALE' ||
            !(HEAD_COVER_HAIR as readonly string[]).includes(v),
        )
        .map((v) => ({ value: v, label: label(`photoshoot.packs.values.${v}`) }))}
      onChange={(e) => {
        // A gender change starts from that gender's default look (a bandana for a woman).
        const next =
          field === 'gender'
            ? {
                ...desc,
                gender: e.target.value as PersonaDescription['gender'],
                hair: defaultModelHair(e.target.value as PersonaDescription['gender']),
              }
            : { ...desc, [field]: e.target.value };
        setDesc(next);
        changed();
      }}
    />
  );

  return (
    <div className="studio-workspace flex min-w-0 flex-col gap-6">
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
        {featureOff ? (
          <p
            role="status"
            className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
            data-testid="feature-off"
          >
            {t('errors.FEATURE_DISABLED')}
          </p>
        ) : (
          <AiUnavailableBanner status={ai} />
        )}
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
                  if (!PHOTO_TOOLS.includes(x)) setGarmentPhoto(null);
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
              <ArtGrid
                options={shape.hair.options.filter(
                  (v) =>
                    desc.gender === 'FEMALE' || !(HEAD_COVER_HAIR as readonly string[]).includes(v),
                )}
                value={desc.hair}
                onChange={(v) => {
                  setDesc({ ...desc, hair: v });
                  changed();
                }}
                art={(v) => <HeadArt look={v} />}
                label={(v) => label(`photoshoot.packs.values.${v}`)}
                testId="studio-model-hair-art"
              />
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
              {PHOTO_TOOLS.includes(tool) ? (
                <GarmentDrop
                  shopId={shop.id}
                  photo={garmentPhoto}
                  hasProduct={productId !== ''}
                  onChange={(next) => {
                    setGarmentPhoto(next);
                    changed();
                  }}
                />
              ) : null}
              {tool === 'RACK' ? (
                <fieldset className="flex flex-col gap-2" data-testid="studio-rack-products">
                  <legend className="text-sm font-medium">{t('studio.rackProducts')}</legend>
                  <CheckList
                    options={products.map((p) => ({ value: p.id, label: p.title }))}
                    value={rackIds}
                    max={RACK_MAX}
                    onChange={(next) => {
                      setRackIds(next);
                      changed();
                    }}
                    testId="studio-rack-product"
                  />
                  <Select
                    label={t('studio.background')}
                    value={rackBackdrop}
                    options={BACKDROPS.map((b) => ({
                      value: b,
                      label: label(`studio.backgrounds.${b}`),
                    }))}
                    onChange={(e) => {
                      setRackBackdrop(e.target.value as Backdrop);
                      changed();
                    }}
                  />
                  {backdropGrid(rackBackdrop, setRackBackdrop, 'studio-rack-backdrop-art')}
                </fieldset>
              ) : (
                <Select
                  label={t('studio.product')}
                  value={productId}
                  options={[
                    { value: '', label: t('studio.noProduct') },
                    ...products.map((p) => ({ value: p.id, label: p.title })),
                  ]}
                  onChange={(e) => {
                    setProductId(e.target.value);
                    setFitSize('');
                    changed();
                  }}
                  data-testid="studio-product"
                />
              )}
              {tool === 'GARMENT_EXTRACT' ? (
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
                    label={t('studio.extractStyle')}
                    value={extractStyle}
                    options={GARMENT_EXTRACT_STYLES.map((v) => ({
                      value: v,
                      label: label(`studio.extractStyles.${v}`),
                    }))}
                    onChange={(e) => {
                      setExtractStyle(e.target.value as GarmentExtractStyle);
                      changed();
                    }}
                    data-testid="studio-extract-style"
                  />
                </>
              ) : null}
              {tool === 'RESTYLE' ? (
                <>
                  <fieldset className="flex flex-col gap-1">
                    <legend className="text-sm font-medium">{t('studio.sourceImage')}</legend>
                    <p className="text-xs text-gray-600">{t('studio.sourceImageHint')}</p>
                    <div className="flex flex-wrap gap-2" data-testid="studio-source-images">
                      {(productId ? images : []).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          aria-pressed={mediaId === m.id}
                          className={
                            mediaId === m.id
                              ? 'rounded-lg ring-2 ring-brand-600'
                              : 'rounded-lg ring-1 ring-gray-200'
                          }
                          onClick={() => {
                            setMediaId(m.id);
                            changed();
                          }}
                        >
                          {m.urls ? (
                            // eslint-disable-next-line @next/next/no-img-element -- signed shop-private URL
                            <img
                              src={m.urls.w400}
                              alt=""
                              className="h-24 w-16 rounded-lg object-cover"
                            />
                          ) : (
                            <span className="block h-24 w-16" />
                          )}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label={t('studio.pose')}
                      value={pose}
                      options={[
                        { value: '', label: t('studio.keepPose') },
                        ...STUDIO_POSES.map((v) => ({
                          value: v,
                          label: label(`studio.poses.${v}`),
                        })),
                      ]}
                      onChange={(e) => {
                        setPose(e.target.value as (typeof STUDIO_POSES)[number] | '');
                        changed();
                      }}
                      data-testid="studio-pose"
                    />
                    <Select
                      label={t('studio.background')}
                      value={backdrop}
                      options={[
                        { value: '', label: t('studio.keepBackground') },
                        ...BACKDROPS.map((b) => ({
                          value: b,
                          label: label(`studio.backgrounds.${b}`),
                        })),
                      ]}
                      onChange={(e) => {
                        setBackdrop(e.target.value as Backdrop | '');
                        changed();
                      }}
                      data-testid="studio-backdrop"
                    />
                  </div>
                  {poseGallery(STUDIO_POSES, 'studio-pose-art')}
                  {backdropGrid(backdrop, setBackdrop, 'studio-backdrop-art')}
                </>
              ) : null}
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
                  <PersonaPicker
                    label={t('studio.persona')}
                    value={chosenPersona || AUTO_PERSONA}
                    personas={readyPersonas}
                    allowAuto
                    onChange={(id) => {
                      setPersonaId(id);
                      changed();
                    }}
                    testId="studio-persona"
                  />
                  {dressDetail && dressDetail.id === productId ? (
                    <SizeFitFields
                      product={dressDetail}
                      garmentKind={kindOfCategory(dressDetail.categoryId)}
                      model={(() => {
                        const p = readyPersonas.find((x) => x.id === chosenPersona);
                        return p ? personaFitModel(p) : autoFitModel(dressDetail);
                      })()}
                      size={fitSize}
                      modelSize={fitModelSize}
                      onChange={(v) => {
                        setFitSize(v.size);
                        setFitModelSize(v.modelSize);
                        changed();
                      }}
                    />
                  ) : null}
                  <Select
                    label={t('studio.pose')}
                    value={pose && dressPoses.includes(pose) ? pose : ''}
                    options={[
                      { value: '', label: t('studio.poseNatural') },
                      ...dressPoses.map((v) => ({ value: v, label: label(`studio.poses.${v}`) })),
                    ]}
                    onChange={(e) => {
                      setPose(e.target.value as (typeof STUDIO_POSES)[number] | '');
                      changed();
                    }}
                    data-testid="studio-dress-pose"
                  />
                  {poseGallery(dressPoses, 'studio-dress-pose-art')}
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
              ) : tool === 'PRODUCT_SHOT' ? (
                <Select
                  label={t('studio.background')}
                  value={background}
                  options={PLAIN.map((b) => ({
                    value: b,
                    label: label(`studio.backgrounds.${b}`),
                  }))}
                  onChange={(e) => {
                    setBackground(e.target.value as Plain);
                    changed();
                  }}
                />
              ) : null}
            </>
          )}

          {headApplies ? (
            <HeadwearFields
              hijabOnly={hijabOnly}
              headwear={headwear}
              showHijab={hijabApplies}
              onChange={(next) => {
                setHead(next);
                changed();
              }}
            />
          ) : null}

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
              disabled={
                !check?.ok ||
                !ai.available ||
                featureOff ||
                (tool === 'RACK' && rackIds.length < RACK_MIN)
              }
              onClick={() => void create()}
              data-testid="studio-create"
            >
              {t('studio.create')}
            </Button>
          </div>
        </section>
      )}

      {readOnly ? null : (
        <StudioBatchSection
          shopId={shop.id}
          products={products}
          personas={readyPersonas}
          defaultPersonaId={chosenPersona}
          headDefault={kitHead}
          onCreated={loadJobs}
        />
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
                wooConnected={wooConnected && switches?.woo !== false}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
