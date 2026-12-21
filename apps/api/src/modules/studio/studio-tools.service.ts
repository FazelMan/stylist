import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { FeaturesService } from '../../infra/features.service';
import {
  type AiJobInput,
  type AiJobType,
  type ApproveStudioJobBody,
  type CreateStudioJobBody,
  type FeedbackReason,
  PHOTO_GOOD_PX,
  PHOTO_MIN_PX,
  type ProductView,
  type RegenerateStudioJobBody,
  type RejectStudioJobBody,
  SHOP_PERSONA_LIMIT,
  STUDIO_JOB_TOOL,
  STUDIO_TOOL_JOB,
  type StudioBackground,
  type StudioIssue,
  type StudioJobMeta,
  type StudioJobView,
  type StudioPrecheck,
  type StudioScene,
  aiJobInputSchema,
  modelCreateJobInputSchema,
  FULL_COVER_HEADWEAR,
  defaultModelHair,
  posesFor,
  type Headwear,
  type PersonaDescription,
  effectiveHeadwear,
  type GarmentKind,
  type ModelBodySize,
  modelFit,
  normalizeSize,
  type PublishStudioToWooBody,
} from '@stylist/contracts';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { CategoriesService, ProductsService } from '../catalog';
import { CreditsService } from '../credits';
import { FeedbackService } from '../feedback';
import { type BatchJob, type FinishedJob, JobsService, jobErrorMessage } from '../jobs';
import {
  EXTERNAL_PENDING,
  GeneratedMediaService,
  StudioMediaService,
  type StudioMediaRow,
} from '../media';
import { BrandKitService } from './brand-kit.service';
import { GarmentSpecService } from './garment-spec.service';
import { PersonaService } from './persona.service';
import { merchantValue } from './preflight.service';

export const STUDIO_TOOL_TYPES: readonly AiJobType[] = [
  'STUDIO_DRESS',
  'STUDIO_MODEL_CREATE',
  'STUDIO_PRODUCT_SHOT',
  'STUDIO_GARMENT_EXTRACT',
  'STUDIO_RESTYLE',
  'STUDIO_RACK',
];
const PRODUCING = new Set(['SUCCEEDED', 'NEEDS_REVIEW']);
/** Reject reasons that give part of the cost back when QC was borderline (business rule). */
const REFUND_REASONS: readonly FeedbackReason[] = ['SHAPE_CHANGED', 'COLOR_WRONG'];
const BACKGROUND_HEX = { WHITE: '#FFFFFF', GRAY: '#EDEDED' } as const;
const HEX = /^#[0-9A-F]{6}$/;

export interface Plan {
  issues: StudioIssue[];
  cost: number;
  available: number;
  type: AiJobType;
  /** null when an ERROR blocks the job. */
  input: unknown;
}

const isError = (i: StudioIssue) => i.severity === 'ERROR';

/**
 * Who an automatic model is (ADR 0063). Imported products often carry no gender (all 217 of
 * Holiday's are UNISEX) while the title says it: «بلوز مردانه A050». A piece for both, or one
 * that says nothing, is shown on a woman.
 */
export function autoGender(
  product: Pick<ProductView, 'gender' | 'title'> | null,
): 'FEMALE' | 'MALE' {
  if (product === null) return 'FEMALE';
  if (product.gender === 'MALE' || product.gender === 'FEMALE') return product.gender;
  return product.title.includes('مردانه') && !product.title.includes('زنانه') ? 'MALE' : 'FEMALE';
}

/**
 * The model a DRESS job gets when the shop chose none and has no brand persona (ADR 0063):
 * an adult of the product's gender (autoGender), of average build, at the height
 * the shop's own photos were taken on, hair covered when the headwear covers it. A woman with
 * no other choice wears the bandana, the default look of a new model (owner request 2026-12-20).
 */
/** A woman's hair under a partial covering: the bandana unless another one was chosen. */
function womanHair(headwear: Headwear | null): PersonaDescription['hair'] {
  if (headwear === null || headwear === 'BANDANA') return defaultModelHair('FEMALE');
  return headwear === 'LOOSE_SHAWL' ? 'LOOSE_SHAWL' : 'LONG_STRAIGHT';
}

/** ADR 0079: the build of an automatic model of the chosen body size. */
function shapeOfSize(size: ModelBodySize | null): PersonaDescription['bodyShape'] {
  if (size === 'XS' || size === 'S') return 'SLIM';
  if (size === 'XL' || size === '2XL' || size === '3XL') return 'PLUS';
  return 'AVERAGE';
}

export function autoPersona(
  gender: 'FEMALE' | 'MALE',
  modelHeightCm: number | null,
  headwear: Headwear | null,
  bodySize: ModelBodySize | null = null,
): PersonaDescription {
  const fallback = gender === 'MALE' ? 180 : 168;
  const height =
    modelHeightCm !== null && modelHeightCm >= 150 && modelHeightCm <= 200
      ? Math.round(modelHeightCm)
      : fallback;
  const covered = headwear !== null && FULL_COVER_HEADWEAR.includes(headwear);
  return {
    gender,
    ageBand: '26_35',
    heightCm: height,
    bodyShape: shapeOfSize(bodySize),
    skinTone: 'MEDIUM',
    hair: covered ? 'COVERED' : gender === 'MALE' ? 'SHORT' : womanHair(headwear),
  };
}
const longSide = (r: { width: number; height: number }) => Math.max(r.width, r.height);
const usable = (r: StudioMediaRow | undefined): r is StudioMediaRow =>
  r !== undefined && r.kind === 'ORIGINAL' && (r.status === 'APPROVED' || r.status === 'PUBLISHED');

export function metaOf(type: string, input: unknown): StudioJobMeta | null {
  if (type === 'STUDIO_MODEL_CREATE') {
    const parsed = modelCreateJobInputSchema.safeParse(input);
    return parsed.success
      ? {
          productId: null,
          colorName: null,
          personaId: parsed.data.personaId,
          noReferenceAngle: false,
          regenerateOf: parsed.data.regenerateOf,
          batchId: null,
          productIds: [],
        }
      : null;
  }
  const parsed = aiJobInputSchema.safeParse(input);
  return parsed.success ? parsed.data.studio : null;
}

/** Business rule: SHAPE_CHANGED or COLOR_WRONG on a job whose QC had a borderline check. */
export function refundable(
  reason: FeedbackReason,
  checks: readonly { verdict: string }[],
): boolean {
  return REFUND_REASONS.includes(reason) && checks.some((c) => c.verdict === 'BORDERLINE');
}

/**
 * Simple studio tools (docs/phases/phase-1-mvp.md M1.7 ب): dress a garment on a model, make a
 * shop model, a studio product photo. Input checks run before any credit is used; at most
 * `studio.maxConcurrentJobsPerShop` jobs wait or run per shop; approve publishes to the product
 * gallery; a reject needs a coded reason and may give part of the cost back.
 */
@Injectable()
export class StudioToolsService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(GarmentSpecService) private readonly specs: GarmentSpecService,
    @Inject(StudioMediaService) private readonly media: StudioMediaService,
    @Inject(GeneratedMediaService) private readonly generated: GeneratedMediaService,
    @Inject(BrandKitService) private readonly brandKits: BrandKitService,
    @Inject(PersonaService) private readonly personas: PersonaService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
  ) {}

  onModuleInit(): void {
    this.jobs.onJobFinished(async (job) => {
      if (STUDIO_TOOL_TYPES.includes(job.type as AiJobType)) await this.onFinished(job);
    });
  }

  /** Outputs become media rows; a new model passed by QC is the persona's image at once. */
  async onFinished(job: FinishedJob): Promise<void> {
    if (!PRODUCING.has(job.status)) return;
    await this.generated.createGenerated(job);
    if (job.type !== 'STUDIO_MODEL_CREATE' || job.status !== 'SUCCEEDED') return;
    await this.prisma.forShop(job.shopId, async (tx) => {
      const row = await this.jobs.batchJob(tx, job.shopId, job.id);
      const input = modelCreateJobInputSchema.safeParse(row?.input);
      const output = (await this.media.outputsOf(tx, job.shopId, [job.id])).get(job.id)?.[0];
      if (!input.success || !output) return;
      await this.media.setStatus(tx, job.shopId, [output.id], 'APPROVED');
      await this.personas.setImage(tx, job.shopId, input.data.personaId, output.storageKey);
    });
  }

  // ---------- precheck and create ----------

  precheck(shopId: string, body: CreateStudioJobBody): Promise<StudioPrecheck> {
    return this.prisma.forShop(shopId, async (tx) => {
      const plan = await this.plan(tx, shopId, body);
      return {
        ok: !plan.issues.some(isError),
        issues: plan.issues,
        cost: plan.cost,
        available: plan.available,
      };
    });
  }

  async create(
    shopId: string,
    userId: string,
    body: CreateStudioJobBody,
    idempotencyKey: string | undefined,
  ): Promise<StudioJobView> {
    // ADR 0074: refused before any credit or job while the shop's switch is off.
    await this.features.assertEnabled(studioFeature(body.tool), { shopId });
    const jobId = await this.prisma.forShop(shopId, async (tx) => {
      // Serialise this shop's creates: the concurrency cap and the balance see each other.
      await this.credits.lockWallet(tx, await this.credits.accountFor({ shopId }, tx));
      const plan = await this.plan(tx, shopId, body);
      this.throwFor(plan.issues);
      let input = plan.input;
      if (body.tool === 'MODEL_CREATE') {
        const personaId = await this.personas.createSynthetic(
          tx,
          shopId,
          body.name,
          body.description,
        );
        input = { personaId, description: body.description, text: body.text };
      }
      const created = await this.jobs.createAiJob(tx, shopId, {
        type: plan.type,
        input,
        userId,
        idempotencyKey: idempotencyKey ? `studio:${idempotencyKey}` : undefined,
      });
      return created.id;
    });
    return this.get(shopId, jobId);
  }

  /** Single studio jobs waiting or running reached `studio.maxConcurrentJobsPerShop`. */
  private async atCap(tx: TenantTx, shopId: string): Promise<boolean> {
    const max = await this.settings.get(
      'studio.maxConcurrentJobsPerShop',
      z.number().int().min(1).max(50),
      3,
      tx,
    );
    // Batch jobs (priority < 0) have their own limit (ADR 0024).
    return (await this.jobs.countActive(tx, shopId, STUDIO_TOOL_TYPES, 'exclude')) >= max;
  }

  throwFor(issues: StudioIssue[]): void {
    const errors = issues.filter(isError);
    if (errors.length === 0) return;
    const codes = errors.map((i) => i.code);
    if (codes.includes('TOO_MANY_RUNNING')) throw new DomainError('STUDIO_TOO_MANY_RUNNING');
    if (codes.includes('CREDITS_INSUFFICIENT') && codes.length === 1) {
      throw new DomainError('CREDITS_INSUFFICIENT');
    }
    if (codes.includes('PERSONA_LIMIT')) throw new DomainError('PERSONA_LIMIT');
    throw new DomainError('STUDIO_INPUT_INVALID', { issues: codes });
  }

  /**
   * Issues, cost and job input of one studio job. `batch` (M2.5): the single-job cap and the
   * balance are checked for the whole batch instead (StudioBatchService).
   */
  async plan(
    tx: TenantTx,
    shopId: string,
    body: CreateStudioJobBody,
    opts: { batch?: boolean } = {},
  ): Promise<Plan> {
    const issues: StudioIssue[] = [];
    const issue = (code: StudioIssue['code'], severity: StudioIssue['severity'] = 'ERROR') =>
      issues.push({ code, severity });
    const type = STUDIO_TOOL_JOB[body.tool];

    if (!opts.batch && (await this.atCap(tx, shopId))) issue('TOO_MANY_RUNNING');
    const cost = await this.jobs.shopCost(tx, shopId, type);
    const wallet = await this.credits.get(await this.credits.accountFor({ shopId }, tx), tx);
    const available = Math.max(0, wallet.balance - wallet.reserved);
    if (!opts.batch && (cost > available || wallet.frozen)) issue('CREDITS_INSUFFICIENT');

    let input: unknown;
    if (body.tool === 'MODEL_CREATE') {
      if ((await tx.modelPersona.count({ where: { shopId } })) >= SHOP_PERSONA_LIMIT) {
        issue('PERSONA_LIMIT');
      }
      input = {
        personaId: 'pending',
        description: body.description,
        text: body.text,
        headwear: await this.headwear(tx, shopId, body, body.description.gender),
      };
    } else {
      input = await this.garmentJob(tx, shopId, body, issue);
    }
    return { issues, cost, available, type, input: issues.some(isError) ? null : input };
  }

  /** The product of a job (null = a free image) or an issue when it does not exist. */
  private async productOf(
    tx: TenantTx,
    shopId: string,
    productId: string | null,
  ): Promise<ProductView | null | 'missing'> {
    if (productId === null) return null;
    const product = await this.products.view(tx, shopId, productId).catch((err: unknown) => {
      if (err instanceof DomainError && err.code === 'PRODUCT_NOT_FOUND') return null;
      throw err;
    });
    return product ?? 'missing';
  }

  /** The garment image: the one chosen, else the product's front photo of that colour. */
  private async garmentImage(
    tx: TenantTx,
    shopId: string,
    product: ProductView | null,
    colorName: string | null,
    mediaId: string | null,
    issue: (code: StudioIssue['code'], severity?: StudioIssue['severity']) => void,
  ): Promise<{ image: StudioMediaRow; noReferenceAngle: boolean } | null> {
    let image: StudioMediaRow | undefined;
    let noReferenceAngle = false;
    const photos = product ? await this.specs.photosOf(tx, shopId, product.id) : [];
    if (mediaId !== null) {
      image = (await this.media.rows(tx, shopId, [mediaId]))[0];
      if (image && !usable(image)) {
        issue('IMAGE_NOT_READY');
        return null;
      }
      const role = photos.find((p) => p.mediaId === mediaId)?.role;
      noReferenceAngle = role === 'BACK' || role === 'DETAIL';
    } else if (product) {
      const fronts = photos.filter((p) => p.role === 'FRONT' && p.usable);
      const front =
        fronts.find((p) => p.colorName === colorName) ??
        fronts.find((p) => p.colorName === null) ??
        fronts[0];
      const candidates = front
        ? [front.mediaId]
        : product.media
            .filter((m) => m.status === 'APPROVED' || m.status === 'PUBLISHED')
            .sort(
              (a, b) =>
                Number(b.colorName === colorName) - Number(a.colorName === colorName) ||
                a.position - b.position,
            )
            .map((m) => m.id);
      const rows = await this.media.rows(tx, shopId, candidates);
      const byId = new Map(rows.map((r) => [r.id, r]));
      image = candidates.map((id) => byId.get(id)).find(usable);
    }
    if (!image) {
      issue('IMAGE_MISSING');
      return null;
    }
    if (longSide(image) < PHOTO_MIN_PX) issue('IMAGE_TOO_SMALL');
    else if (longSide(image) < PHOTO_GOOD_PX) issue('IMAGE_SMALL', 'WARNING');
    return { image, noReferenceAngle };
  }

  /**
   * «پوشش سر» and «فقط تصاویر با حجاب» (owner request 2026-12-08): the job's choices, else the
   * brand kit's. Hijab-only forces a full cover; a man is never given a headscarf.
   */
  private async headwear(
    tx: TenantTx,
    shopId: string,
    body: { hijabOnly?: boolean | null; headwear?: Headwear | null },
    gender: 'FEMALE' | 'MALE' | null,
  ): Promise<Headwear | null> {
    const kit = await this.brandKits.headDefaults(tx, shopId);
    const choice = body.headwear ?? kit.headwear;
    if (gender === 'MALE') {
      return choice !== null && FULL_COVER_HEADWEAR.includes(choice) ? null : choice;
    }
    return effectiveHeadwear(choice, body.hijabOnly ?? kit.hijabOnly);
  }

  /** A plain background (WHITE, GRAY, BRAND) as a colour, or null with an issue. */
  private async plainBackground(
    tx: TenantTx,
    shopId: string,
    kind: 'WHITE' | 'GRAY' | 'BRAND',
    issue: (code: StudioIssue['code'], severity?: StudioIssue['severity']) => void,
  ): Promise<StudioBackground | null> {
    if (kind !== 'BRAND') return { kind, hex: BACKGROUND_HEX[kind] };
    const kit = await this.brandKits.getIn(tx, shopId);
    const hex = kit.background.value.toUpperCase();
    if (kit.background.type !== 'COLOR' || !HEX.test(hex)) {
      issue('BRAND_COLOR_MISSING');
      return null;
    }
    return { kind: 'BRAND', hex };
  }

  /** Every tool but MODEL_CREATE: product, image, persona and background → job input. */
  private async garmentJob(
    tx: TenantTx,
    shopId: string,
    body: Exclude<CreateStudioJobBody, { tool: 'MODEL_CREATE' }>,
    issue: (code: StudioIssue['code'], severity?: StudioIssue['severity']) => void,
  ): Promise<AiJobInput | null> {
    if (body.tool === 'RACK') return this.rackJob(tx, shopId, body, issue);
    const found = await this.productOf(tx, shopId, body.productId);
    if (found === 'missing') {
      issue('PRODUCT_NOT_FOUND');
      return null;
    }
    const product = found;
    const category = product ? await this.categories.get(product.categoryId) : null;
    const colors = product ? [...new Set(product.variants.map((v) => v.colorName))] : [];
    const colorName =
      body.colorName !== null && colors.includes(body.colorName)
        ? body.colorName
        : (colors[0] ?? null);

    const picked = await this.garmentImage(tx, shopId, product, colorName, body.mediaId, issue);
    if (!picked) return null;
    const { image, noReferenceAngle } = picked;

    const kids =
      product !== null && (product.ageGroup === 'KIDS' || product.categoryId.startsWith('kids'));
    let garmentKind = category?.garmentKind ?? null;
    if ((body.tool === 'DRESS' || body.tool === 'GARMENT_EXTRACT') && !product) {
      garmentKind = body.garmentKind;
    }

    const structured: AiJobInput['structured'] = {
      category: product?.categoryId ?? (garmentKind ?? 'garment').toLowerCase(),
      lengthClass: product ? merchantValue(product, 'length_class') : null,
      fit: product ? merchantValue(product, 'fit') : null,
      legShape: product ? merchantValue(product, 'leg_shape') : null,
      lengthCm: null,
      modelHeightCm: product?.modelHeightCm ?? null,
      // The studio keeps its own geometry (photoshoot); the try-on plan is M3.2's.
      garmentKind: null,
      inseamCm: null,
      sleeveCm: null,
      legOpeningCm: null,
      wornFit: null,
    };
    const meta: StudioJobMeta = {
      productId: product?.id ?? null,
      colorName,
      personaId: null,
      noReferenceAngle,
      regenerateOf: null,
      batchId: null,
      productIds: [],
    };
    const refs: AiJobInput['refs'] = [];
    let persona: AiJobInput['persona'] = null;
    // The chosen model's gender (DRESS): a man is never given a headscarf.
    let personaGender: 'FEMALE' | 'MALE' | null = null;
    let background: StudioBackground | null = null;
    let edit: AiJobInput['edit'] = null;
    let imageRole: 'GARMENT' | 'PERSONA' = 'GARMENT';

    switch (body.tool) {
      case 'DRESS': {
        if (!product && body.garmentKind === null) issue('GARMENT_KIND_REQUIRED');
        // A kids' product only on a synthetic kids' model; the library has none yet (Q212).
        if (kids) issue('KIDS_PERSONA_REQUIRED');
        // ADR 0078: a pose from the library, only one that suits the garment kind.
        if (body.pose !== null) {
          if (!posesFor(garmentKind).includes(body.pose)) issue('POSE_NOT_FOR_GARMENT');
          edit = { pose: body.pose, scene: null, extractStyle: null };
        }
        // No model chosen: the shop's «Persona برند» (M2.5, ADR 0024).
        const personaId = body.personaId ?? (await this.brandKits.brandPersonaId(tx, shopId));
        if (personaId === null) {
          // No model at all: a fictional model fitted to the product, so a shop that gives only
          // the garment still gets it worn (owner request 2026-12-15, ADR 0063).
          issue('BRAND_PERSONA_MISSING', 'WARNING');
          const gender = autoGender(product);
          const head = await this.headwear(tx, shopId, body, gender);
          persona = autoPersona(gender, product?.modelHeightCm ?? null, head, body.modelSize);
          personaGender = gender;
          structured.modelHeightCm = persona.heightCm;
          this.fitToModel(product, category, garmentKind, body, structured, issue, {
            gender,
            heightCm: persona.heightCm,
            bodyShape: persona.bodyShape,
          });
          break;
        }
        const p = await this.personas.forJob(tx, shopId, personaId, { libraryPhoto: true });
        if (!p) issue('PERSONA_NOT_FOUND');
        else if (p.consentExpired) issue('PERSONA_CONSENT_EXPIRED');
        else if (!p.ready) issue('PERSONA_NOT_READY');
        if (p?.imageMediaId) refs.push({ mediaId: p.imageMediaId, role: 'PERSONA' });
        else persona = p?.description ?? null;
        personaGender = p?.gender ?? null;
        meta.personaId = personaId;
        if (p?.heightCm) structured.modelHeightCm = p.heightCm;
        this.fitToModel(product, category, garmentKind, body, structured, issue, {
          gender: p?.gender ?? 'FEMALE',
          heightCm: structured.modelHeightCm,
          bodyShape: p?.description?.bodyShape ?? null,
        });
        break;
      }
      case 'PRODUCT_SHOT':
        background = await this.plainBackground(tx, shopId, body.background, issue);
        break;
      case 'GARMENT_EXTRACT':
        // Only the garment, no person: kids' products are fine (M2.5).
        if (!product && body.garmentKind === null) issue('GARMENT_KIND_REQUIRED');
        background = { kind: 'WHITE', hex: BACKGROUND_HEX.WHITE };
        edit = { pose: null, scene: null, extractStyle: body.style };
        break;
      case 'RESTYLE': {
        // The image shows a model wearing the garment: it is both the face and the garment
        // reference, so face QC compares the output with it (ADR 0024).
        if (kids) issue('KIDS_PERSONA_REQUIRED');
        if (body.pose === null && body.background === null) issue('NOTHING_TO_CHANGE');
        imageRole = 'PERSONA';
        let scene: StudioScene | null = null;
        if (
          body.background === 'WHITE' ||
          body.background === 'GRAY' ||
          body.background === 'BRAND'
        ) {
          background = await this.plainBackground(tx, shopId, body.background, issue);
        } else if (body.background !== null) {
          scene = body.background;
        }
        edit = { pose: body.pose, scene, extractStyle: null };
        break;
      }
    }
    refs.push({ mediaId: image.id, role: imageRole });
    return {
      refs,
      structured,
      details: body.tool === 'DRESS' ? body.details : null,
      persona,
      background,
      edit,
      studio: meta,
      tryon: null,
      // Only the tools that show a person (owner request 2026-12-08).
      headwear:
        body.tool === 'DRESS' || body.tool === 'RESTYLE'
          ? await this.headwear(tx, shopId, body, personaGender)
          : null,
      layers: null,
      startFrom: null,
    };
  }

  /**
   * ADR 0079 «پوشاندن بر اساس سایز تن مدل»: the size the model wears (the chosen one, else
   * «مدل سایز … پوشیده», else the size that suits the model), its lengths for the geometry plan
   * and how it sits on the model's body. The worker turns these into the fit sentence.
   */
  private fitToModel(
    product: ProductView | null,
    category: { measurementKeys: readonly string[] } | null,
    garmentKind: GarmentKind | null,
    body: { size: string | null; modelSize: ModelBodySize | null },
    structured: AiJobInput['structured'],
    issue: (code: StudioIssue['code'], severity?: StudioIssue['severity']) => void,
    model: {
      gender: 'FEMALE' | 'MALE';
      heightCm: number | null;
      bodyShape: PersonaDescription['bodyShape'] | null;
    },
  ): void {
    if (!product) return;
    const sizes = [...new Set(product.variants.map((v) => v.size))];
    if (body.size !== null && !sizes.includes(normalizeSize(body.size))) {
      issue('SIZE_NOT_IN_PRODUCT');
      return;
    }
    const fit = modelFit({
      product: { ...product, sizes },
      garmentKind,
      size: body.size,
      modelWearsSize: product.modelWearsSize,
      model: { ...model, bodySize: body.modelSize },
    });
    if (fit.wornSize === null) return;
    structured.garmentKind = garmentKind;
    structured.lengthCm = fit.lengths.lengthCm;
    structured.inseamCm = fit.lengths.inseamCm;
    structured.sleeveCm = fit.lengths.sleeveCm;
    structured.legOpeningCm = fit.lengths.legOpeningCm;
    structured.wornFit = {
      size: fit.wornSize,
      modelSize: fit.modelSize,
      step: fit.step,
      ease: fit.ease,
    };
    const have = new Set(
      product.measurements.filter((m) => m.size === fit.wornSize).map((m) => m.key),
    );
    if ((category?.measurementKeys ?? []).some((k) => !have.has(k)))
      issue('MEASUREMENTS_MISSING', 'WARNING');
  }

  /** RACK: the front photo of each product, hung on one rack (M2.5). */
  private async rackJob(
    tx: TenantTx,
    shopId: string,
    body: Extract<CreateStudioJobBody, { tool: 'RACK' }>,
    issue: (code: StudioIssue['code'], severity?: StudioIssue['severity']) => void,
  ): Promise<AiJobInput | null> {
    const refs: AiJobInput['refs'] = [];
    for (const productId of body.productIds) {
      const product = await this.productOf(tx, shopId, productId);
      if (product === null || product === 'missing') {
        issue('PRODUCT_NOT_FOUND');
        return null;
      }
      const color = product.variants.find((v) => v.isAvailable)?.colorName ?? null;
      const picked = await this.garmentImage(tx, shopId, product, color, null, issue);
      if (!picked) return null;
      refs.push({ mediaId: picked.image.id, role: 'GARMENT' });
    }
    let background: StudioBackground | null = null;
    let scene: StudioScene | null = null;
    if (body.background === 'WHITE' || body.background === 'GRAY' || body.background === 'BRAND') {
      background = await this.plainBackground(tx, shopId, body.background, issue);
    } else {
      scene = body.background;
    }
    return {
      refs,
      structured: {
        category: 'rack',
        lengthClass: null,
        fit: null,
        legShape: null,
        lengthCm: null,
        modelHeightCm: null,
        garmentKind: null,
        inseamCm: null,
        sleeveCm: null,
        legOpeningCm: null,
        wornFit: null,
      },
      details: null,
      persona: null,
      background,
      edit: { pose: null, scene, extractStyle: null },
      studio: {
        productId: body.productIds[0] ?? null,
        colorName: null,
        personaId: null,
        noReferenceAngle: false,
        regenerateOf: null,
        batchId: null,
        productIds: body.productIds,
      },
      tryon: null,
      headwear: null, // a rack shows no person
      layers: null,
      startFrom: null,
    };
  }

  // ---------- read ----------

  async list(shopId: string, status: string | undefined): Promise<StudioJobView[]> {
    const parsed = z
      .enum(['QUEUED', 'RUNNING', 'NEEDS_REVIEW', 'SUCCEEDED', 'FAILED', 'CANCELED'])
      .optional()
      .safeParse(status || undefined);
    if (!parsed.success) throw new DomainError('VALIDATION_FAILED');
    return this.prisma.forShop(shopId, async (tx) => {
      const jobs = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, {
        status: parsed.data,
      });
      return this.views(tx, shopId, jobs);
    });
  }

  get(shopId: string, jobId: string): Promise<StudioJobView> {
    return this.prisma.forShop(shopId, async (tx) => this.viewOne(tx, shopId, jobId));
  }

  private async viewOne(tx: TenantTx, shopId: string, jobId: string): Promise<StudioJobView> {
    const jobs = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, { ids: [jobId] });
    if (jobs.length === 0) throw new DomainError('STUDIO_JOB_NOT_FOUND');
    const [view] = await this.views(tx, shopId, jobs);
    if (!view) throw new DomainError('STUDIO_JOB_NOT_FOUND');
    return view;
  }

  async views(tx: TenantTx, shopId: string, jobs: BatchJob[]): Promise<StudioJobView[]> {
    const ids = jobs.map((j) => j.id);
    const outputs = await this.media.outputsOf(tx, shopId, ids);
    const refunds = await this.credits.refunds(tx, ids);
    const metas = new Map(jobs.map((j) => [j.id, metaOf(j.type, j.input)]));
    const regenerated = new Set(
      [...metas.values()].flatMap((m) => (m?.regenerateOf ? [m.regenerateOf] : [])),
    );
    const titles = new Map<string, string | null>();
    const views: StudioJobView[] = [];
    for (const job of jobs) {
      const meta = metas.get(job.id) ?? null;
      const out = outputs.get(job.id)?.[0];
      let productTitle: string | null = null;
      if (meta?.productId) {
        if (!titles.has(meta.productId)) {
          const p = await this.products.view(tx, shopId, meta.productId).catch(() => null);
          titles.set(meta.productId, p?.title ?? null);
        }
        productTitle = titles.get(meta.productId) ?? null;
      }
      const input = aiJobInputSchema.safeParse(job.input);
      const garment = input.success
        ? input.data.refs.find((r) => r.role === 'GARMENT')?.mediaId
        : undefined;
      const refRow = garment ? (await this.media.rows(tx, shopId, [garment]))[0] : undefined;
      const decision: StudioJobView['decision'] = regenerated.has(job.id)
        ? 'REGENERATED'
        : out?.status === 'APPROVED' || out?.status === 'PUBLISHED'
          ? 'APPROVED'
          : out?.status === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING';
      views.push({
        id: job.id,
        tool: STUDIO_JOB_TOOL[job.type as AiJobType] ?? 'DRESS',
        status: job.status,
        errorCode: job.errorCode,
        errorMessage: jobErrorMessage(job.errorCode),
        costCredits: job.costCredits,
        refundedCredits: refunds.get(job.id) ?? 0,
        productId: meta?.productId ?? null,
        productTitle,
        colorName: meta?.colorName ?? null,
        personaId: meta?.personaId ?? null,
        referenceUrl: refRow ? await this.media.imageUrl(refRow) : null,
        output: out
          ? { mediaId: out.id, url: await this.media.imageUrl(out), status: out.status }
          : null,
        qc: job.checks.map((c) => ({ check: c.check, verdict: c.verdict })),
        warnings: meta?.noReferenceAngle ? ['NO_REFERENCE_ANGLE'] : [],
        decision,
        wornSize: input.success ? (input.data.structured.wornFit?.size ?? null) : null,
        modelSize: input.success ? (input.data.structured.wornFit?.modelSize ?? null) : null,
        wooImageId:
          out?.externalId && !out.externalId.startsWith(EXTERNAL_PENDING) ? out.externalId : null,
        createdAt: job.createdAt.toISOString(),
        finishedAt: job.finishedAt?.toISOString() ?? null,
      });
    }
    return views;
  }

  // ---------- decisions ----------

  private async finished(tx: TenantTx, shopId: string, jobId: string) {
    const [job] = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, { ids: [jobId] });
    if (!job) throw new DomainError('STUDIO_JOB_NOT_FOUND');
    const output = (await this.media.outputsOf(tx, shopId, [jobId])).get(jobId)?.[0];
    if (!PRODUCING.has(job.status) || !output) throw new DomainError('STUDIO_NOT_READY');
    return { job, output, meta: metaOf(job.type, job.input) };
  }

  /** Approve: a new model becomes the persona image; other outputs join the product gallery. */
  async approve(
    shopId: string,
    userId: string,
    jobId: string,
    body: ApproveStudioJobBody,
  ): Promise<StudioJobView> {
    const productId = await this.prisma.forShop(shopId, async (tx) => {
      await this.jobs.lockForUpdate(tx, shopId, jobId);
      const { job, output, meta } = await this.finished(tx, shopId, jobId);
      if (output.status === 'APPROVED' || output.status === 'PUBLISHED') {
        return meta?.productId ?? null; // repeat: already decided
      }
      if (output.status === 'REJECTED') throw new DomainError('STUDIO_NOT_READY');
      if (job.type === 'STUDIO_MODEL_CREATE') {
        await this.media.setStatus(tx, shopId, [output.id], 'APPROVED');
        if (meta?.personaId) {
          await this.personas.setImage(tx, shopId, meta.personaId, output.storageKey);
        }
        return null;
      }
      const target = body.productId ?? meta?.productId ?? null;
      if (!target) throw new DomainError('STUDIO_PRODUCT_REQUIRED');
      await this.products.lockForUpdate(tx, shopId, target);
      const colors = await this.products.colorNames(tx, shopId, target);
      const wanted = body.colorName ?? meta?.colorName ?? null;
      await this.media.importToProduct(tx, output, {
        productId: target,
        colorName: wanted !== null && colors.has(wanted) ? wanted : null,
        position: await this.media.nextPosition(tx, shopId, target),
        userId,
      });
      await this.media.markPublished(tx, shopId, [output.id]);
      await this.products.touch(tx, shopId, target);
      return target;
    });
    await this.feedback.record({
      actor: 'MERCHANT',
      target: 'STUDIO_RESULT',
      shopId,
      jobId,
      productId,
      rating: 5,
      meta: { decision: 'ACCEPTED', userId },
    });
    return this.get(shopId, jobId);
  }

  /**
   * Reject with a coded reason (docs/06 §3). Credits come back only for SHAPE_CHANGED or
   * COLOR_WRONG when a QC check was borderline: `studio.rejectRefundPercent` (50 %), once.
   */
  async reject(
    shopId: string,
    userId: string,
    jobId: string,
    body: RejectStudioJobBody,
  ): Promise<StudioJobView> {
    const outcome = await this.prisma.forShop(shopId, async (tx) => {
      await this.jobs.lockForUpdate(tx, shopId, jobId);
      const { job, output, meta } = await this.finished(tx, shopId, jobId);
      if (output.status === 'PUBLISHED') throw new DomainError('STUDIO_NOT_READY');
      if (output.status === 'REJECTED')
        return { refunded: 0, productId: meta?.productId ?? null, repeat: true };
      await this.media.setStatus(tx, shopId, [output.id], 'REJECTED');
      let refunded = 0;
      if (refundable(body.reason, job.checks)) {
        const percent = await this.settings.get(
          'studio.rejectRefundPercent',
          z.number().int().min(0).max(100),
          50,
          tx,
        );
        refunded = await this.credits.refundJob(jobId, percent, tx);
      }
      if (job.type === 'STUDIO_MODEL_CREATE' && meta?.personaId) {
        // The rejected model is not kept (unless an identity pack already uses it).
        await this.personas.removeIn(tx, shopId, meta.personaId).catch((err: unknown) => {
          if (!(err instanceof DomainError && err.code === 'PERSONA_IN_USE')) throw err;
        });
      }
      return { refunded, productId: meta?.productId ?? null, repeat: false };
    });
    if (!outcome.repeat) {
      await this.feedback.record({
        actor: 'MERCHANT',
        target: 'STUDIO_RESULT',
        shopId,
        jobId,
        productId: outcome.productId,
        rating: 1,
        reasons: [body.reason],
        comment: body.comment,
        meta: { decision: 'REJECTED', userId, refunded: outcome.refunded },
      });
    }
    return this.get(shopId, jobId);
  }

  // ---------- ADR 0079: to the shop's own WooCommerce gallery ----------

  /**
   * An approved image of a studio job and the product whose external gallery gets it (the
   * WooCommerce module pushes it). A new model's image is not a product image.
   */
  async forExternal(
    shopId: string,
    jobId: string,
    body: PublishStudioToWooBody,
  ): Promise<{ productId: string; mediaId: string; url: string; externalId: string | null }> {
    return this.prisma.forShop(shopId, async (tx) => {
      const { job, output, meta } = await this.finished(tx, shopId, jobId);
      if (
        job.type === 'STUDIO_MODEL_CREATE' ||
        (output.status !== 'APPROVED' && output.status !== 'PUBLISHED')
      )
        throw new DomainError('STUDIO_NOT_APPROVED');
      const productId = body.productId ?? meta?.productId ?? null;
      if (!productId) throw new DomainError('STUDIO_PRODUCT_REQUIRED');
      if (!(await this.products.view(tx, shopId, productId).catch(() => null)))
        throw new DomainError('PRODUCT_NOT_FOUND');
      return {
        productId,
        mediaId: output.id,
        url: await this.media.imageUrl(output),
        externalId: output.externalId,
      };
    });
  }

  /** One push at a time per image: false when it is already there or being sent. */
  claimExternal(shopId: string, mediaId: string): Promise<boolean> {
    return this.prisma.forShop(shopId, (tx) => this.media.claimExternal(tx, shopId, mediaId));
  }

  settleExternal(shopId: string, mediaId: string, externalId: string | null): Promise<void> {
    return this.prisma.forShop(shopId, (tx) =>
      this.media.settleExternal(tx, shopId, mediaId, externalId),
    );
  }

  /** Same input again at the normal cost; an implicit negative signal (docs/06 §3). */
  async regenerate(
    shopId: string,
    userId: string,
    jobId: string,
    body: RegenerateStudioJobBody,
    idempotencyKey: string | undefined,
  ): Promise<StudioJobView> {
    const { newJobId, productId } = await this.prisma.forShop(shopId, async (tx) => {
      await this.credits.lockWallet(tx, await this.credits.accountFor({ shopId }, tx));
      const [job] = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, { ids: [jobId] });
      if (!job || !['SUCCEEDED', 'NEEDS_REVIEW', 'FAILED'].includes(job.status)) {
        throw new DomainError('STUDIO_NOT_READY');
      }
      const type = job.type as AiJobType;
      const issues: StudioIssue[] = [];
      if (await this.atCap(tx, shopId))
        issues.push({ code: 'TOO_MANY_RUNNING', severity: 'ERROR' });
      this.throwFor(issues);
      const meta = metaOf(type, job.input);
      const input =
        type === 'STUDIO_MODEL_CREATE'
          ? { ...(job.input as object), regenerateOf: jobId }
          : {
              ...(job.input as object),
              // A regeneration is a single job (normal priority), outside any batch (ADR 0024).
              studio: meta ? { ...meta, regenerateOf: jobId, batchId: null } : null,
            };
      const created = await this.jobs.createAiJob(tx, shopId, {
        type,
        input,
        userId,
        idempotencyKey: idempotencyKey ? `studio.regenerate:${idempotencyKey}` : undefined,
      });
      const outputs = (await this.media.outputsOf(tx, shopId, [jobId])).get(jobId) ?? [];
      await this.media.setStatus(
        tx,
        shopId,
        outputs.filter((o) => o.status === 'PENDING').map((o) => o.id),
        'REJECTED',
      );
      return { newJobId: created.id, productId: meta?.productId ?? null };
    });
    await this.feedback.record({
      actor: 'MERCHANT',
      target: 'STUDIO_RESULT',
      shopId,
      jobId,
      productId,
      rating: 1,
      reasons: body.reason ? [body.reason] : [],
      comment: body.comment,
      meta: { decision: 'REGENERATED', userId, newJobId },
    });
    return this.get(shopId, newJobId);
  }
}

/** ADR 0074: DRESS has its own switch (BETA); every other studio tool shares one. */
export function studioFeature(tool: string): 'studio.dress' | 'studio.tools' {
  return tool === 'DRESS' ? 'studio.dress' : 'studio.tools';
}
