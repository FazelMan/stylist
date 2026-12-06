import { z } from 'zod';

/*
 * The parts of the WooCommerce REST API v3 responses we read (CLAUDE.md: every external response
 * is validated). Unknown fields pass through untouched.
 */

const meta = z.array(z.object({ key: z.string(), value: z.unknown() }).loose()).default([]);
const money = z
  .union([z.string(), z.number()])
  .transform((v) => String(v))
  .default('');

export const wooAttributeSchema = z
  .object({
    id: z.number().default(0),
    name: z.string().default(''),
    slug: z.string().optional(),
    options: z.array(z.string()).default([]),
    variation: z.boolean().optional(),
  })
  .loose();

export const wooImageSchema = z.object({ id: z.number(), src: z.string() }).loose();

export const wooProductSchema = z
  .object({
    id: z.number(),
    name: z.string().default(''),
    status: z.string().default('publish'),
    type: z.string().default('simple'),
    description: z.string().nullable().default(''),
    short_description: z.string().nullable().default(''),
    date_modified_gmt: z.string().nullable().default(null),
    sku: z.string().nullable().default(''),
    price: money,
    regular_price: money,
    sale_price: money,
    stock_quantity: z.number().nullable().optional(),
    stock_status: z.string().default('instock'),
    categories: z.array(z.object({ id: z.number(), name: z.string() }).loose()).default([]),
    images: z.array(wooImageSchema).default([]),
    attributes: z.array(wooAttributeSchema).default([]),
    variations: z.array(z.number()).default([]),
    meta_data: meta,
  })
  .loose();
export type WooProduct = z.infer<typeof wooProductSchema>;

export const wooVariationSchema = z
  .object({
    id: z.number(),
    status: z.string().default('publish'),
    sku: z.string().nullable().default(''),
    price: money,
    regular_price: money,
    sale_price: money,
    stock_quantity: z.number().nullable().optional(),
    stock_status: z.string().default('instock'),
    attributes: z
      .array(
        z
          .object({
            id: z.number().default(0),
            name: z.string().default(''),
            slug: z.string().optional(),
            option: z.string().default(''),
          })
          .loose(),
      )
      .default([]),
    image: wooImageSchema.nullable().optional(),
    meta_data: meta,
  })
  .loose();
export type WooVariation = z.infer<typeof wooVariationSchema>;

export const wooCategorySchema = z
  .object({ id: z.number(), name: z.string(), parent: z.number().default(0) })
  .loose();
export type WooCategory = z.infer<typeof wooCategorySchema>;

export const wooSettingSchema = z.object({ id: z.string(), value: z.unknown() }).loose();
