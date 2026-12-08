import { z } from 'zod';
import { MEASUREMENT_KEYS } from './catalog';
import { defineEndpoint, noBody } from './endpoint';

// M4.3 (ADR 0038): a brand's garment digital twin. The GLB (glTF 2.0 binary) export of CLO,
// Browzwear or Style3D, plus the CAD measurement points per size as JSON. The proprietary project
// files are not read. Measurements are stored with source DIGITAL_TWIN and never replace a value
// the seller entered (rule 6).

export const TWIN_MAX_BYTES = 50 * 1024 * 1024;
export const TWIN_TOOLS = ['CLO', 'BROWZWEAR', 'STYLE3D', 'OTHER'] as const;
export type TwinTool = (typeof TWIN_TOOLS)[number];

export const twinMeasurementsSchema = z
  .object({
    tool: z.enum(TWIN_TOOLS),
    unit: z.enum(['cm', 'mm']),
    sizes: z.record(
      z.string().trim().min(1).max(12),
      z.partialRecord(z.enum(MEASUREMENT_KEYS), z.number().positive().max(3000)),
    ),
  })
  .strict();
export type TwinMeasurements = z.infer<typeof twinMeasurementsSchema>;

export interface GlbFacts {
  /** Axis-aligned extent of every mesh position, in cm: [width, height, depth]. */
  bboxCm: [number, number, number];
  vertices: number;
  meshes: number;
  generator: string | null;
}

export class GlbError extends Error {}

const MAGIC_GLTF = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;

const gltfSchema = z.object({
  asset: z.object({ version: z.string(), generator: z.string().max(200).optional() }),
  meshes: z
    .array(
      z.object({
        primitives: z.array(z.object({ attributes: z.record(z.string(), z.number().int()) })),
      }),
    )
    .min(1),
  accessors: z.array(
    z.object({
      count: z.number().int().nonnegative(),
      min: z.array(z.number()).optional(),
      max: z.array(z.number()).optional(),
    }),
  ),
});

/**
 * Reads the GLB header and JSON chunk (no geometry is decoded): glTF 2.0, at least one mesh, and
 * the POSITION min/max that glTF requires. glTF units are metres; node transforms are not applied
 * (the tools export the garment at scale 1).
 */
export function readGlb(bytes: Uint8Array): GlbFacts {
  if (bytes.byteLength < 20) throw new GlbError('too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC_GLTF) throw new GlbError('not a GLB file');
  if (view.getUint32(4, true) !== 2) throw new GlbError('not glTF 2');
  if (view.getUint32(8, true) !== bytes.byteLength) throw new GlbError('length mismatch');
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== CHUNK_JSON || 20 + jsonLength > bytes.byteLength) {
    throw new GlbError('no JSON chunk');
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
  } catch {
    throw new GlbError('invalid JSON chunk');
  }
  const parsed = gltfSchema.safeParse(json);
  if (!parsed.success || !parsed.data.asset.version.startsWith('2.')) {
    throw new GlbError('not a glTF 2 mesh');
  }
  const { meshes, accessors, asset } = parsed.data;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  let vertices = 0;
  for (const mesh of meshes) {
    for (const p of mesh.primitives) {
      const index = p.attributes.POSITION;
      const acc = index === undefined ? undefined : accessors[index];
      if (!acc?.min || !acc.max || acc.min.length !== 3 || acc.max.length !== 3) {
        throw new GlbError('a mesh has no POSITION bounds');
      }
      vertices += acc.count;
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i] ?? Infinity, acc.min[i] ?? Infinity);
        hi[i] = Math.max(hi[i] ?? -Infinity, acc.max[i] ?? -Infinity);
      }
    }
  }
  const cm = (i: number) => Math.round(((hi[i] ?? 0) - (lo[i] ?? 0)) * 1000) / 10;
  return {
    bboxCm: [cm(0), cm(1), cm(2)],
    vertices,
    meshes: meshes.length,
    generator: asset.generator ?? null,
  };
}

/** Values in cm, one decimal, per size and key. */
export function twinValuesCm(
  m: TwinMeasurements,
): { size: string; key: string; valueCm: number }[] {
  const factor = m.unit === 'mm' ? 0.1 : 1;
  return Object.entries(m.sizes).flatMap(([size, keys]) =>
    Object.entries(keys).map(([key, v]) => ({
      size,
      key,
      valueCm: Math.round(v * factor * 10) / 10,
    })),
  );
}

export const garmentTwinViewSchema = z.object({
  tool: z.enum(TWIN_TOOLS),
  bytes: z.number().int(),
  bboxCm: z.tuple([z.number(), z.number(), z.number()]),
  vertices: z.number().int(),
  generator: z.string().nullable(),
  /** Measurements written with source DIGITAL_TWIN. */
  applied: z.number().int(),
  /** Measurements left as they were: the seller's own value wins. */
  kept: z.number().int(),
  /** Values refused: an unknown size, a key outside the category, or out of range. */
  rejected: z
    .array(z.object({ size: z.string(), key: z.string(), reason: z.string() }))
    .default([]),
  /** The CAD length differs from the model's height by more than 15 % (check the export scale). */
  lengthMismatch: z.boolean().default(false),
  /** Signed GET of the GLB, 10 minutes (the panel's 3D preview). */
  url: z.string(),
  createdAt: z.string(),
});
export type GarmentTwinView = z.infer<typeof garmentTwinViewSchema>;

const twinPath = '/v1/shops/:shopId/products/:productId/twin';
export const twinEndpoints = {
  /** multipart: `file` (the GLB) and `measurements` (JSON text of twinMeasurementsSchema). */
  upload: defineEndpoint({
    method: 'POST',
    path: twinPath,
    request: noBody,
    response: garmentTwinViewSchema,
    auth: true,
  }),
  get: defineEndpoint({
    method: 'GET',
    path: twinPath,
    request: noBody,
    response: garmentTwinViewSchema,
    auth: true,
  }),
  remove: defineEndpoint({
    method: 'DELETE',
    path: twinPath,
    request: noBody,
    response: z.undefined(),
    auth: true,
  }),
};
