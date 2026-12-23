import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

export const betaModel = z.enum(['nano-banana-3', 'gpt-image-2.6-flare']);
export const betaMode = z.enum(['tryon', 'layers', 'studio', 'shoot']);
export const betaCategory = z.enum(['top.shirt', 'top.tshirt', 'outer.jacket', 'bottom.trousers']);
export const betaOptions = z
  .object({
    mode: betaMode,
    category: betaCategory,
    height: z.number().int().min(130).max(220).nullable(),
    models: z
      .array(betaModel)
      .min(1)
      .max(2)
      .refine((a) => new Set(a).size === a.length),
    consent: z.literal(true),
    fallback: z.boolean().optional(),
  })
  .strict();
const rating = z
  .object({
    index: z.number().int().min(0).max(1),
    value: z.enum(['good', 'face', 'garment', 'pose', 'other']),
  })
  .strict();
const result = z.object({
  model: betaModel,
  status: z.string(),
  cents: z.number(),
  seconds: z.number(),
  face: z.number().nullable(),
  color: z.number().nullable(),
  image: z.string().optional(),
  rating: rating.shape.value.optional(),
  // Fixed codes only (ai_worker.private_beta): the provider code and the refusing QC checks.
  detail: z.string().max(40).optional(),
  // A refused try-on shown to the owner for labelling only; never saved or delivered.
  review_only: z.literal(true).optional(),
  failed: z.array(z.string().max(60)).max(20).optional(),
  checks: z.record(z.string().max(60), z.number().nullable()).optional(),
  // C2PA vendor of each returned edit; 'none' means the file carried no manifest (ADR 0073).
  signers: z
    .array(z.enum(['openai', 'google', 'bytedance', 'unknown', 'none']))
    .max(2)
    .optional(),
});
const reason = z.object({
  stage: z.enum(['input', 'reserve', 'review']),
  error: z.string().max(40),
  detail: z.string().max(40).nullable().optional(),
  tries: z.number().int().min(0).max(10).optional(),
  seconds: z.number().optional(),
  paid: z.boolean().optional(),
});
const state = z.object({
  remaining: z.number(),
  cap: z.number(),
  day: z.string(),
  status: z.string(),
  id: z.string().optional(),
  results: z.array(result).optional(),
  reason: reason.optional(),
  expires: z.number().optional(),
});
export type BetaState = z.infer<typeof state>;
export type BetaOptions = z.infer<typeof betaOptions>;
export const betaFeedback = rating.extend({ id: z.uuid() });
const path = '/v1/admin/private-beta';
const galleryId = z.union([z.literal('portrait'), z.uuid()]);
const gallery = z.array(z.object({ id: galleryId, label: z.string(), image: z.string() }));
export type PrivateGalleryItems = z.infer<typeof gallery>;
export const betaEndpoints = {
  gallery: defineEndpoint({
    method: 'GET',
    path: path + '/gallery',
    auth: true,
    request: noBody,
    response: gallery,
  }),
  openStyle: defineEndpoint({
    method: 'POST',
    path: path + '/open-style',
    auth: true,
    request: z.object({ id: z.uuid() }).strict(),
    response: z.object({ image: z.string() }),
  }),
  keep: defineEndpoint({
    method: 'POST',
    path: path + '/keep',
    auth: true,
    request: z.object({ id: z.uuid(), index: z.number().int().min(0).max(1) }).strict(),
    response: gallery,
  }),
  forget: defineEndpoint({
    method: 'POST',
    path: path + '/forget',
    auth: true,
    request: z.object({ id: galleryId }).strict(),
    response: gallery,
  }),
  access: defineEndpoint({
    method: 'GET',
    path: path + '/access',
    auth: true,
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
  }),
  state: defineEndpoint({ method: 'GET', path, auth: true, request: noBody, response: state }),
  prepare: defineEndpoint({
    method: 'POST',
    path: path + '/prepare',
    auth: true,
    request: betaOptions,
    response: z.object({ id: z.uuid() }),
  }),
  feedback: defineEndpoint({
    method: 'POST',
    path: path + '/feedback',
    auth: true,
    request: betaFeedback,
    response: z.object({ ok: z.boolean() }),
  }),
  clear: defineEndpoint({
    method: 'POST',
    path: path + '/clear',
    auth: true,
    request: z.object({ id: z.uuid() }),
    response: z.object({ ok: z.boolean() }),
  }),
};
