import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import {
  type CreatePersonaBody,
  type PersonaDescription,
  type PersonaView,
  SHOP_PERSONA_LIMIT,
  type TryonPersona,
  personaDescriptionSchema,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { JobsService } from '../jobs';
import { StudioMediaService, type StudioMediaRow } from '../media';

const SELECT = {
  id: true,
  shopId: true,
  name: true,
  imageKey: true,
  gender: true,
  heightCm: true,
  description: true,
  source: true,
  consentExpiresAt: true,
  createdAt: true,
} as const;

interface PersonaRow {
  id: string;
  shopId: string | null;
  name: string;
  imageKey: string;
  gender: 'FEMALE' | 'MALE' | 'UNISEX';
  heightCm: number | null;
  description: string | null;
  source: 'SYNTHETIC' | 'UPLOADED_CONSENTED';
  consentExpiresAt: Date | null;
  createdAt: Date;
}

/** A persona as a studio job uses it. */
export interface PersonaForJob {
  id: string;
  public: boolean;
  gender: 'FEMALE' | 'MALE';
  /** The persona's own image as a media row of this shop (null: described in words). */
  imageMediaId: string | null;
  description: PersonaDescription | null;
  heightCm: number | null;
  ready: boolean;
  consentExpired: boolean;
}

/** Library placeholders have no file yet (Q211). */
const hasImage = (key: string) => key !== '' && !key.startsWith('placeholder/');
/**
 * A library persona's photo ships with the API (`library-personas/{id}.webp`), made once from its
 * description on the free route (owner decision 2026-12-08). It is shown in the library and sent
 * as the PERSONA reference of a studio job, so the output shows the model the seller chose.
 */
const LIBRARY_PREFIX = 'library/';
const LIBRARY_DIR = path.join(__dirname, 'library-personas');
const LIBRARY_FILE = /^[a-z0-9-]+\.webp$/;
const libraryFile = (key: string): string | null => {
  const file = key.startsWith(LIBRARY_PREFIX) ? key.slice(LIBRARY_PREFIX.length) : '';
  return LIBRARY_FILE.test(file) ? file : null;
};
const libraryImageUrl = (key: string): string | null => {
  const file = libraryFile(key);
  return file ? `/v1/public/personas/${file}` : null;
};
const usable = (r: StudioMediaRow | undefined) =>
  r !== undefined && (r.status === 'APPROVED' || r.status === 'PUBLISHED');

function parseDescription(raw: string | null): PersonaDescription | null {
  if (!raw) return null;
  try {
    const parsed = personaDescriptionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Persona library of the simple studio tools (M1.7 ب task 3): the platform's synthetic personas
 * (shopId = null, read only) and the shop's own, at most 20 (synthetic from «ساخت مدل
 * اختصاصی», or a real model with a signed consent form).
 */
@Injectable()
export class PersonaService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(StudioMediaService) private readonly media: StudioMediaService,
  ) {}

  async list(shopId: string): Promise<PersonaView[]> {
    const library = await this.prisma
      .unscoped('public persona library (shopId = null) is read by every shop')
      .modelPersona.findMany({
        where: { shopId: null },
        orderBy: [{ gender: 'asc' }, { heightCm: 'asc' }],
        select: SELECT,
      });
    return this.prisma.forShop(shopId, async (tx) => {
      const own = await tx.modelPersona.findMany({
        where: { shopId },
        orderBy: { createdAt: 'desc' },
        select: SELECT,
      });
      const views: PersonaView[] = [];
      for (const row of [...own, ...library]) views.push(await this.viewOf(tx, shopId, row));
      return views;
    });
  }

  /** The public library for «مدل شبیه من» (M1.9): description only, no shop data. */
  async publicLookalikes(): Promise<TryonPersona[]> {
    const rows = await this.prisma
      .unscoped('public persona library (shopId = null) is read by every shop')
      .modelPersona.findMany({
        where: { shopId: null },
        orderBy: [{ gender: 'asc' }, { heightCm: 'asc' }],
        select: SELECT,
      });
    return rows.flatMap((r) => {
      const d = parseDescription(r.description);
      return d
        ? [{ id: r.id, gender: d.gender, heightCm: d.heightCm, bodyShape: d.bodyShape }]
        : [];
    });
  }

  async view(shopId: string, personaId: string): Promise<PersonaView> {
    return this.prisma.forShop(shopId, async (tx) =>
      this.viewOf(tx, shopId, await this.mustFindOwn(tx, shopId, personaId)),
    );
  }

  /** A real model's photo, only with their signed consent form (task 3). */
  async createUploaded(shopId: string, body: CreatePersonaBody): Promise<PersonaView> {
    const expires = new Date(body.consentExpiresAt);
    if (!(expires.getTime() > Date.now())) throw new DomainError('PERSONA_CONSENT_REQUIRED');
    return this.prisma.forShop(shopId, async (tx) => {
      await this.checkLimit(tx, shopId);
      const rows = await this.media.rows(tx, shopId, [body.mediaId, body.consentMediaId]);
      const byId = new Map(rows.map((r) => [r.id, r]));
      const original = (id: string) => {
        const r = byId.get(id);
        return r !== undefined && r.kind === 'ORIGINAL' && !r.aiGenerated && usable(r);
      };
      if (!original(body.consentMediaId)) throw new DomainError('PERSONA_CONSENT_REQUIRED');
      if (!original(body.mediaId)) throw new DomainError('MEDIA_NOT_FOUND');
      const photo = byId.get(body.mediaId);
      const row = await tx.modelPersona.create({
        data: {
          shopId,
          name: body.name,
          imageKey: photo?.storageKey ?? '',
          gender: body.gender,
          heightCm: body.heightCm,
          source: 'UPLOADED_CONSENTED',
          consentKey: byId.get(body.consentMediaId)?.storageKey ?? null,
          consentExpiresAt: expires,
        },
        select: SELECT,
      });
      return this.viewOf(tx, shopId, row);
    });
  }

  /** A synthetic persona whose image a STUDIO_MODEL_CREATE job will make (cost of the tool). */
  async createSynthetic(
    tx: TenantTx,
    shopId: string,
    name: string,
    description: PersonaDescription,
  ): Promise<string> {
    await this.checkLimit(tx, shopId);
    const row = await tx.modelPersona.create({
      data: {
        shopId,
        name,
        imageKey: '',
        gender: description.gender,
        heightCm: description.heightCm,
        // Codes only; the free text stays in the job input.
        description: JSON.stringify(description),
        source: 'SYNTHETIC',
      },
      select: { id: true },
    });
    return row.id;
  }

  /**
   * A fictional model made for the shop outside the studio (operator CLI): its full-length photo
   * is already AI-made and checked by the operator. Never a real person's photo: those need the
   * consent form of `createUploaded`.
   */
  async importSynthetic(
    shopId: string,
    name: string,
    description: PersonaDescription,
    webp: Buffer,
  ): Promise<PersonaView> {
    return this.prisma.forShop(shopId, async (tx) => {
      await this.checkLimit(tx, shopId);
      const media = await this.media.personaImage(tx, shopId, webp);
      if (!media) throw new DomainError('MEDIA_NOT_FOUND');
      const row = await tx.modelPersona.create({
        data: {
          shopId,
          name,
          imageKey: media.storageKey,
          gender: description.gender,
          heightCm: description.heightCm,
          description: JSON.stringify(description),
          source: 'SYNTHETIC',
        },
        select: SELECT,
      });
      return this.viewOf(tx, shopId, row);
    });
  }

  async rename(shopId: string, personaId: string, name: string): Promise<PersonaView> {
    return this.prisma.forShop(shopId, async (tx) => {
      await this.mustFindOwn(tx, shopId, personaId);
      const row = await tx.modelPersona.update({
        where: { id: personaId, shopId },
        data: { name },
        select: SELECT,
      });
      return this.viewOf(tx, shopId, row);
    });
  }

  /** Deletes a shop persona; one an identity pack is built on stays (PERSONA_IN_USE). */
  async remove(shopId: string, personaId: string): Promise<void> {
    await this.prisma.forShop(shopId, async (tx) => {
      await this.mustFindOwn(tx, shopId, personaId);
      await this.removeIn(tx, shopId, personaId);
    });
  }

  async removeIn(tx: TenantTx, shopId: string, personaId: string): Promise<void> {
    const packs = await tx.identityPack.count({ where: { shopId, personaId } });
    if (packs > 0) throw new DomainError('PERSONA_IN_USE');
    await tx.modelPersona.deleteMany({ where: { id: personaId, shopId } });
  }

  /** The persona's image becomes the approved model-create output. */
  async setImage(tx: TenantTx, shopId: string, personaId: string, key: string): Promise<void> {
    await tx.modelPersona.updateMany({ where: { id: personaId, shopId }, data: { imageKey: key } });
  }

  /** The bytes of a library persona's photo (`public-persona-f1.webp`), or null. */
  async libraryImage(file: string): Promise<Buffer | null> {
    if (!LIBRARY_FILE.test(file)) return null;
    try {
      return await readFile(path.join(LIBRARY_DIR, file));
    } catch {
      return null;
    }
  }

  /**
   * A persona of the library or of this shop, as a job uses it. With `libraryPhoto`, a library
   * persona's photo is copied into the shop's media once and becomes the job's PERSONA reference.
   */
  async forJob(
    tx: TenantTx,
    shopId: string,
    personaId: string,
    opts: { libraryPhoto: boolean } = { libraryPhoto: false },
  ): Promise<PersonaForJob | null> {
    const own = await tx.modelPersona.findFirst({
      where: { id: personaId, shopId },
      select: SELECT,
    });
    const row =
      own ??
      (await this.prisma
        .unscoped('public persona library (shopId = null) is read by every shop')
        .modelPersona.findFirst({ where: { id: personaId, shopId: null }, select: SELECT }));
    if (!row) return null;
    const description = parseDescription(row.description);
    let imageMediaId: string | null = null;
    if (row.shopId !== null && hasImage(row.imageKey)) {
      const media = (await this.media.byKeys(tx, shopId, [row.imageKey])).find(usable);
      imageMediaId = media?.id ?? null;
    } else if (row.shopId === null && opts.libraryPhoto) {
      const file = libraryFile(row.imageKey);
      const bytes = file ? await this.libraryImage(file) : null;
      if (file && bytes)
        imageMediaId = (await this.media.libraryCopy(tx, shopId, file, bytes))?.id ?? null;
    }
    const consentExpired =
      row.consentExpiresAt !== null && row.consentExpiresAt.getTime() <= Date.now();
    return {
      id: row.id,
      public: row.shopId === null,
      gender: row.gender === 'MALE' ? 'MALE' : 'FEMALE',
      imageMediaId,
      description,
      heightCm: row.heightCm,
      // A library persona works from its photo or, without one, its description; a shop persona
      // needs its own image.
      ready: row.shopId === null ? description !== null : imageMediaId !== null,
      consentExpired,
    };
  }

  private async checkLimit(tx: TenantTx, shopId: string): Promise<void> {
    if ((await tx.modelPersona.count({ where: { shopId } })) >= SHOP_PERSONA_LIMIT) {
      throw new DomainError('PERSONA_LIMIT');
    }
  }

  private async mustFindOwn(tx: TenantTx, shopId: string, personaId: string): Promise<PersonaRow> {
    const row = await tx.modelPersona.findFirst({
      where: { id: personaId, shopId },
      select: SELECT,
    });
    if (!row) throw new DomainError('PERSONA_NOT_FOUND');
    return row;
  }

  private async viewOf(tx: TenantTx, shopId: string, row: PersonaRow): Promise<PersonaView> {
    const isPublic = row.shopId === null;
    let imageUrl: string | null = isPublic ? libraryImageUrl(row.imageKey) : null;
    let status: PersonaView['status'] = 'READY';
    let jobId: string | null = null;
    if (!isPublic) {
      const media = hasImage(row.imageKey)
        ? (await this.media.byKeys(tx, shopId, [row.imageKey])).find(usable)
        : undefined;
      if (media) imageUrl = await this.media.imageUrl(media);
      else {
        const job = await this.jobs.latestByInput(
          tx,
          shopId,
          'STUDIO_MODEL_CREATE',
          'personaId',
          row.id,
        );
        jobId = job?.id ?? null;
        status =
          job === null || job.status === 'QUEUED' || job.status === 'RUNNING'
            ? 'GENERATING'
            : job.status === 'NEEDS_REVIEW' || job.status === 'SUCCEEDED'
              ? 'AWAITING_APPROVAL'
              : 'FAILED';
      }
      if (row.consentExpiresAt !== null && row.consentExpiresAt.getTime() <= Date.now()) {
        status = 'CONSENT_EXPIRED';
      }
    }
    return {
      id: row.id,
      name: row.name,
      gender: row.gender === 'MALE' ? 'MALE' : 'FEMALE',
      heightCm: row.heightCm,
      source: row.source,
      public: isPublic,
      status,
      imageUrl,
      description: parseDescription(row.description),
      jobId,
      consentExpiresAt: row.consentExpiresAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
