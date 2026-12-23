import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

/**
 * Feature registry and per-shop / per-user switches (ADR 0074). The registry states how ready each
 * feature is; a feature that is not READY is off unless the designated super admin turns it on,
 * globally or for one shop or user. `enforced` says whether the API checks the switch today:
 * the console never shows a switch that would change nothing as if it worked.
 */
export const featureReadiness = z.enum(['READY', 'BETA', 'NOT_READY']);
export type FeatureReadiness = z.infer<typeof featureReadiness>;

export const featureTarget = z.enum(['SHOP', 'USER']);
export type FeatureTarget = z.infer<typeof featureTarget>;

export const FEATURE_KEYS = [
  'studio.dress',
  'studio.restyle',
  'studio.rack',
  'studio.tools',
  'photoshoot',
  'tryon',
  'woo',
  'storefrontReports',
  'publicSearch',
  'stylist',
  'styleMemory',
  'visualSearch',
  'voiceSearch',
] as const;
export const featureKey = z.enum(FEATURE_KEYS);
export type FeatureKey = z.infer<typeof featureKey>;

export interface FeatureInfo {
  key: FeatureKey;
  title: string;
  /** Who it can be switched for besides the global value. */
  targets: readonly FeatureTarget[];
  readiness: FeatureReadiness;
  /** True when the API refuses the feature while it is off. */
  enforced: boolean;
  /** What works today, in Persian. */
  detail: string;
  /** What is still missing before READY, in Persian. */
  missing: readonly string[];
}

/**
 * ADR 0074, ADR 0082, ADR 0084: DRESS, RESTYLE and RACK have their own switches; every other studio
 * tool shares `studio.tools`.
 */
export function studioFeature(
  tool: string,
): 'studio.dress' | 'studio.restyle' | 'studio.rack' | 'studio.tools' {
  if (tool === 'DRESS') return 'studio.dress';
  if (tool === 'RESTYLE') return 'studio.restyle';
  if (tool === 'RACK') return 'studio.rack';
  return 'studio.tools';
}

export const FEATURES: readonly FeatureInfo[] = [
  {
    key: 'studio.dress',
    title: 'لباس روی مدل (استودیو)',
    targets: ['SHOP'],
    readiness: 'BETA',
    enforced: true,
    detail:
      'فروشنده عکس لباس و مدل (کتابخانه، مدل برند یا مدل خودش) را می‌دهد و تصویر لباس روی مدل می‌گیرد. مسیر: nano-banana-3، یک تلاش دیگر nano، سپس gpt-image-2.6-flare؛ کنترل کیفیت خودکار چهره، رنگ و ایمنی؛ تصویر فقط بعد از تأیید فروشنده منتشر می‌شود. اعتبار فقط بعد از تحویل موفق کم می‌شود.',
    missing: [
      'داوری انسانی دو نفره روی خروجی‌های استودیو انجام نشده است',
      'طرح، لوگو و دوخت با کنترل خودکار سنجیده نمی‌شوند',
      'APINEX گاهی درخواست nano را با مدل دیگری جواب می‌دهد (ADR 0073)',
    ],
  },
  {
    key: 'studio.restyle',
    title: 'تغییر ژست و پس‌زمینه (استودیو)',
    targets: ['SHOP'],
    readiness: 'BETA',
    enforced: true,
    detail:
      'فروشنده عکس مدلِ لباس‌پوشیده را می‌دهد و همان مدل با همان لباس را در ژست یا پس‌زمینهٔ دیگر می‌گیرد. مسیر: دو تلاش gpt-image-2.6-flare، سپس nano-banana-3؛ کنترل کیفیت خودکار چهره، رنگ و ایمنی؛ تصویر فقط بعد از تأیید فروشنده منتشر می‌شود. اعتبار فقط بعد از تحویل موفق کم می‌شود.',
    missing: [
      'سنجش مسیر تازه (flare با روش JSON) کامل نشده است',
      'داوری انسانی دو نفره روی خروجی‌ها انجام نشده است',
      'طرح، لوگو و دوخت با کنترل خودکار سنجیده نمی‌شوند',
    ],
  },
  {
    key: 'studio.rack',
    title: 'چیدمان روی رگال (استودیو)',
    targets: ['SHOP'],
    readiness: 'NOT_READY',
    enforced: true,
    detail:
      'فروشنده ۲ تا ۵ محصول را انتخاب می‌کند و عکس آن‌ها را کنار هم روی یک رگال می‌گیرد. تصویر فقط بعد از تأیید فروشنده منتشر می‌شود. اعتبار فقط بعد از تحویل موفق کم می‌شود.',
    missing: [
      'در سنجش ۲۲ دسامبر ۲۰۲۶ هر ۵ پاسخ APInex لباس‌های دیگری نشان داد',
      'کنترل خودکار رنگ و شکل چند لباس را با عکس اصلی مقایسه نمی‌کند؛ فروشنده باید عکس را ببیند',
      'داوری انسانی دو نفره روی خروجی‌ها انجام نشده است',
    ],
  },
  {
    key: 'studio.tools',
    title: 'ابزارهای دیگر استودیو',
    targets: ['SHOP'],
    readiness: 'NOT_READY',
    enforced: true,
    detail:
      'عکس محصول، ساخت مدل، جداسازی لباس و کارهای دسته‌ای این ابزارها. کد و تست با سرویس آزمایشی کامل است.',
    missing: [
      'مسیر مدل‌ها روی grok-imagine-2 است که در سنجش‌ها اغلب مرجع را نادیده گرفت',
      'worker سرور این کارها را برنمی‌دارد',
    ],
  },
  {
    key: 'photoshoot',
    title: 'عکاسی مجازی دسته‌ای',
    targets: ['SHOP'],
    readiness: 'NOT_READY',
    enforced: true,
    detail:
      'مجموعهٔ عکس برند با مدل ثابت و نماهای مختلف، تأیید و انتشار گروهی. اول باید مدل برند ساخته و قفل شود و مشخصات بافت و سایز تن مدل برای هر محصول ثبت باشد.',
    missing: [
      'سنجش با تماس واقعی و پایلوت Holiday انجام نشده است',
      'داوری انسانی دو نفره روی خروجی‌ها انجام نشده است',
    ],
  },
  {
    key: 'tryon',
    title: 'پرو مجازی خریدار',
    targets: ['SHOP', 'USER'],
    readiness: 'NOT_READY',
    enforced: true,
    detail:
      'خریدار عکس خودش را می‌دهد و لباس را روی خودش می‌بیند. فعلاً فقط در اتاق آزمایش مالک اجرا می‌شود.',
    missing: [
      'معیار «تمام‌شده» ADR 0072 برقرار نیست (آخرین سنجش ۱۷ از ۲۴ خودکار، بدون داوری انسانی)',
      'worker سرور کار پروی عمومی را برنمی‌دارد',
    ],
  },
  {
    key: 'woo',
    title: 'افزونهٔ ووکامرس',
    targets: ['SHOP'],
    readiness: 'BETA',
    enforced: true,
    detail: 'اتصال سایت ووکامرس فروشنده، همگام‌سازی محصول و متاباکس عکاسی.',
    missing: ['روی هیچ سایت واقعی نصب و آزموده نشده است'],
  },
  {
    key: 'storefrontReports',
    title: 'گزارش‌های ویترین',
    targets: ['SHOP'],
    readiness: 'READY',
    enforced: false,
    detail: 'گزارش بازدید و سفارش ویترین برای فروشنده. بدون AI.',
    missing: [],
  },
  {
    key: 'publicSearch',
    title: 'جستجوی عمومی',
    targets: [],
    readiness: 'READY',
    enforced: true,
    detail: 'جستجو و صفحه‌های کشف محصول در سایت. فقط کلید سراسری دارد.',
    missing: [],
  },
  {
    key: 'stylist',
    title: 'استایلیست',
    targets: ['USER'],
    readiness: 'READY',
    enforced: false,
    detail: 'پیشنهاد ست از محصولات فروشگاه‌ها با درخواست متنی خریدار. در سایت فعال است.',
    missing: ['کلید هنوز به API متصل نیست؛ فقط وضعیت نمایش داده می‌شود'],
  },
  {
    key: 'styleMemory',
    title: 'دفتر سلیقه',
    targets: ['USER'],
    readiness: 'BETA',
    enforced: false,
    detail: 'ذخیرهٔ سلیقه، نمونهٔ لباس و تحلیل رایگان عکس نمونه برای خریدار.',
    missing: [
      'دقت تحلیل عکس نمونه اندازه‌گیری نشده است',
      'کلید هنوز به API متصل نیست؛ فقط وضعیت نمایش داده می‌شود',
    ],
  },
  {
    key: 'visualSearch',
    title: 'جستجوی تصویری',
    targets: [],
    readiness: 'READY',
    enforced: false,
    detail: 'جستجوی محصول مشابه با عکس، با مدل محلی و بدون سرویس خارجی.',
    missing: ['همراه جستجوی عمومی خاموش می‌شود؛ کلید جدا هنوز متصل نیست'],
  },
  {
    key: 'voiceSearch',
    title: 'جستجوی صوتی',
    targets: [],
    readiness: 'BETA',
    enforced: true,
    detail:
      'خریدار به فارسی یا انگلیسی حرف می‌زند، متن همان لحظه در کادر نوشته می‌شود و با زدن دکمه جستجو می‌شود. مدل محلی روی سرور خودمان، بدون سرویس خارجی؛ صدا ذخیره نمی‌شود. فقط کلید سراسری دارد.',
    missing: ['دقت با صدای واقعی خریداران اندازه‌گیری نشده است؛ فقط با صدای ساختگی سنجیده شده'],
  },
];

export const featureInfo = (key: FeatureKey): FeatureInfo => {
  const info = FEATURES.find((f) => f.key === key);
  if (!info) throw new Error(`unknown feature ${key}`);
  return info;
};

/** Default before any console change: only READY features are on. */
export const featureDefault = (key: FeatureKey): boolean => featureInfo(key).readiness === 'READY';

const switches = z.partialRecord(featureKey, z.boolean());
/** Stored in the `features.v2` setting; only validated console changes write it. */
export const featureStateSchema = z.object({
  global: switches.default({}),
  shops: z.record(z.string(), switches).default({}),
  users: z.record(z.string(), switches).default({}),
});
export type FeatureState = z.infer<typeof featureStateSchema>;

/** User switch, then shop switch, then the global value, then the registry default. */
export function resolveFeature(
  state: FeatureState,
  key: FeatureKey,
  scope: { shopId?: string | null; userId?: string | null } = {},
): boolean {
  const user = scope.userId ? state.users[scope.userId]?.[key] : undefined;
  if (user !== undefined) return user;
  const shop = scope.shopId ? state.shops[scope.shopId]?.[key] : undefined;
  if (shop !== undefined) return shop;
  return state.global[key] ?? featureDefault(key);
}

export const featureChangeBody = z
  .object({
    feature: featureKey,
    target: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('GLOBAL') }).strict(),
      z.object({ kind: z.literal('SHOP'), id: z.string().min(1).max(64) }).strict(),
      z.object({ kind: z.literal('USER'), id: z.string().min(1).max(64) }).strict(),
    ]),
    /** null removes a shop or user switch (the global value applies again). */
    enabled: z.boolean().nullable(),
  })
  .strict()
  .refine((b) => b.target.kind !== 'GLOBAL' || b.enabled !== null, {
    path: ['enabled'],
    error: 'the global value cannot be removed',
  });
export type FeatureChangeBody = z.infer<typeof featureChangeBody>;

const featureView = z.object({
  key: featureKey,
  title: z.string(),
  targets: z.array(featureTarget),
  readiness: featureReadiness,
  enforced: z.boolean(),
  detail: z.string(),
  missing: z.array(z.string()),
  defaultOn: z.boolean(),
  globalOn: z.boolean(),
  globalSet: z.boolean(),
});

export const adminFeaturesViewSchema = z.object({
  features: z.array(featureView),
  shops: z.array(
    z.object({ id: z.string(), name: z.string(), switches: switches, effective: switches }),
  ),
  users: z.array(
    z.object({ id: z.string(), phone: z.string(), name: z.string().nullable(), switches }),
  ),
  /** Whether the signed-in admin may change switches (SUPER_ADMIN and the allowed phones). */
  canEdit: z.boolean(),
});
export type AdminFeaturesView = z.infer<typeof adminFeaturesViewSchema>;

/** What one shop can use, for the dashboard. */
export const shopFeaturesSchema = z.object({ features: switches });
export type ShopFeatures = z.infer<typeof shopFeaturesSchema>;

export const featureEndpoints = {
  adminView: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/features',
    request: noBody,
    response: adminFeaturesViewSchema,
    auth: true,
  }),
  adminChange: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/features',
    request: featureChangeBody,
    response: adminFeaturesViewSchema,
    auth: true,
  }),
  shop: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/features',
    request: noBody,
    response: shopFeaturesSchema,
    auth: true,
  }),
} as const;
