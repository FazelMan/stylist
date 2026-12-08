import { type PublicProduct, toCsv } from '@stylist/contracts';

/*
 * Public product feeds of a shop (M2.7, ADR 0026): Google Merchant (RSS 2.0 with `g:`), a JSON
 * for price aggregators (Torob-like) and CSV. One item per variant; variants of a product share
 * its id as item_group_id. Prices in rial (IRR) from the BigInt digit strings, never a float.
 * Measurements and attributes go out as product_detail, so our own parser reads them back.
 */

export interface ExportShop {
  slug: string;
  name: string;
  /** Public storefront base, without a trailing slash. */
  siteUrl: string;
}

export interface ExportItem {
  id: string;
  itemGroupId: string;
  title: string;
  description: string;
  link: string;
  imageLink: string | null;
  additionalImageLinks: string[];
  priceRial: string;
  salePriceRial: string | null;
  available: boolean;
  color: string;
  size: string;
  gender: string;
  ageGroup: string;
  brand: string;
  mpn: string | null;
  productType: string;
  details: { section: string; name: string; value: string }[];
}

const GENDER: Record<string, string> = { FEMALE: 'female', MALE: 'male', UNISEX: 'unisex' };

function attributeText(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((v) =>
        typeof v === 'object' && v !== null && 'name' in v
          ? `${String((v as { name: unknown }).name)}${
              (v as { pct?: unknown }).pct ? ` ${String((v as { pct: unknown }).pct)}%` : ''
            }`
          : String(v),
      )
      .join('، ');
  }
  return String(value);
}

/** The variants of the shop's public products as feed items. */
export function exportItems(shop: ExportShop, products: readonly PublicProduct[]): ExportItem[] {
  const out: ExportItem[] = [];
  for (const p of products) {
    const link = `${shop.siteUrl}/s/${shop.slug}/p/${p.id}`;
    const attrs = p.attributes.map((a) => ({
      section: 'ویژگی‌ها',
      name: a.key,
      value: attributeText(a.value),
    }));
    for (const v of p.variants) {
      const ofColor = p.images.filter((i) => i.colorName === v.colorName);
      const images = (ofColor.length > 0 ? ofColor : p.images).map((i) => i.w1200);
      const sale = v.compareAtRial !== null && BigInt(v.compareAtRial) > BigInt(v.priceRial);
      out.push({
        id: v.id,
        itemGroupId: p.id,
        title: p.title,
        description: p.description ?? p.title,
        link,
        imageLink: images[0] ?? null,
        additionalImageLinks: images.slice(1, 10),
        priceRial: sale ? (v.compareAtRial ?? v.priceRial) : v.priceRial,
        salePriceRial: sale ? v.priceRial : null,
        available: v.available,
        color: v.colorName,
        size: v.size,
        gender: GENDER[p.gender] ?? 'unisex',
        ageGroup: 'adult',
        brand: shop.name,
        mpn: null,
        productType: p.categoryName,
        details: [
          ...p.measurements
            .filter((m) => m.size === v.size)
            .map((m) => ({ section: 'ابعاد (سانتی‌متر)', name: m.key, value: String(m.valueCm) })),
          ...attrs,
        ],
      });
    }
  }
  return out;
}

const xmlEscape = (s: string): string =>
  s
    // XML 1.0 forbids C0 control characters other than tab, newline and carriage return.
    // eslint-disable-next-line no-control-regex -- removing exactly those characters
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const tag = (name: string, value: string | null) =>
  value === null || value === '' ? '' : `<g:${name}>${xmlEscape(value)}</g:${name}>`;

export function googleXml(shop: ExportShop, items: readonly ExportItem[]): string {
  const lines = items.map((i) =>
    [
      '<item>',
      tag('id', i.id),
      tag('item_group_id', i.itemGroupId),
      `<title>${xmlEscape(i.title)}</title>`,
      `<description>${xmlEscape(i.description)}</description>`,
      `<link>${xmlEscape(i.link)}</link>`,
      tag('image_link', i.imageLink),
      ...i.additionalImageLinks.map((u) => tag('additional_image_link', u)),
      tag('price', `${i.priceRial} IRR`),
      tag('sale_price', i.salePriceRial === null ? null : `${i.salePriceRial} IRR`),
      tag('availability', i.available ? 'in_stock' : 'out_of_stock'),
      tag('condition', 'new'),
      tag('brand', i.brand),
      tag('identifier_exists', 'no'),
      tag('color', i.color),
      tag('size', i.size),
      tag('gender', i.gender),
      tag('age_group', i.ageGroup),
      tag('product_type', i.productType),
      ...i.details.map(
        (d) =>
          `<g:product_detail>${tag('section_name', d.section)}${tag('attribute_name', d.name)}${tag(
            'attribute_value',
            d.value,
          )}</g:product_detail>`,
      ),
      '</item>',
    ].join(''),
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '<channel>',
    `<title>${xmlEscape(shop.name)}</title>`,
    `<link>${xmlEscape(`${shop.siteUrl}/s/${shop.slug}`)}</link>`,
    `<description>${xmlEscape(shop.name)}</description>`,
    ...lines,
    '</channel>',
    '</rss>',
    '',
  ].join('\n');
}

/** Torob-like aggregators: one object per variant, rial with an explicit currency. */
export function aggregatorJson(shop: ExportShop, items: readonly ExportItem[]): string {
  return JSON.stringify({
    shop: { name: shop.name, url: `${shop.siteUrl}/s/${shop.slug}` },
    currency: 'IRR',
    count: items.length,
    products: items.map((i) => ({
      page_unique: i.id,
      page_url: i.link,
      item_group_id: i.itemGroupId,
      title: i.title,
      subtitle: `${i.color} - ${i.size}`,
      price: i.salePriceRial ?? i.priceRial,
      old_price: i.salePriceRial === null ? null : i.priceRial,
      availability: i.available ? 'instock' : 'outofstock',
      image_link: i.imageLink,
      image_links: i.additionalImageLinks,
      category_name: i.productType,
      color: i.color,
      size: i.size,
      gender: i.gender,
      brand: i.brand,
      spec: Object.fromEntries(i.details.map((d) => [d.name, d.value])),
    })),
  });
}

export function feedCsv(items: readonly ExportItem[]): string {
  const header = [
    'id',
    'item_group_id',
    'title',
    'description',
    'link',
    'image_link',
    'additional_image_link',
    'price',
    'sale_price',
    'availability',
    'color',
    'size',
    'gender',
    'age_group',
    'brand',
    'product_type',
    'product_detail',
  ];
  const rows = items.map((i) => [
    i.id,
    i.itemGroupId,
    i.title,
    i.description,
    i.link,
    i.imageLink ?? '',
    i.additionalImageLinks.join(','),
    `${i.priceRial} IRR`,
    i.salePriceRial === null ? '' : `${i.salePriceRial} IRR`,
    i.available ? 'in_stock' : 'out_of_stock',
    i.color,
    i.size,
    i.gender,
    i.ageGroup,
    i.brand,
    i.productType,
    i.details
      .map((d) => `${d.section}:${d.name}:${d.value}`.replace(/,/g, '،'))
      .join(','),
  ]);
  return toCsv([header, ...rows]);
}
