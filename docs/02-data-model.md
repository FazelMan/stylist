# مدل داده و استاندارد داده پوشاک

## ۱. اصول

1. سلسله‌مراتب: `Shop ← Product ← Variant (رنگ × سایز)`. تصاویر به Product و اختیاری به رنگ متصل‌اند.
2. هر ویژگی و هر اندازه: مقدار + `source` + `confidence` + `verifiedAt`.
3. اولویت منبع هنگام تعارض: `MERCHANT_MEASURED > MERCHANT_DECLARED > SIZE_CHART > AI_EXTRACTED > UNKNOWN`. مقدار با اولویت پایین‌تر هرگز جایگزین بالاتر نمی‌شود.
4. نام فیلدهای پایه هم‌راستا با Google Merchant (`item_group_id`، `gtin`، `size_system`، `age_group`، `gender`) و Schema.org `Product`/`Offer` تا خروجی فید در فاز ۲ مستقیم باشد.
5. پول: `BigInt` ریال.
6. Tenant (ADR 0013): هر جدولی که داده یک فروشگاه را نگه می‌دارد ستون `shopId` (NOT NULL) دارد. هر والد Tenant کلید `@@unique([id, shopId])` دارد و رابطه هر فرزند با والد Tenant کلید خارجی ترکیبی است: `fields: [parentId, shopId]`، `references: [id, shopId]`.

## ۲. Taxonomy اولیه پوشاک (Seed)

| کد | نام | garmentKind | پرو خریدار مجاز؟ | اندازه‌های کلیدی (cm) |
| --- | --- | --- | --- | --- |
| `top.tshirt` | تیشرت | TOP | بله | length, chest_flat, shoulder, sleeve_length |
| `top.shirt` | پیراهن | TOP | بله | length, chest_flat, shoulder, sleeve_length |
| `top.blouse` | بلوز | TOP | بله | length, chest_flat, shoulder, sleeve_length |
| `top.crop` | نیم‌تنه | TOP | بله | length, chest_flat, shoulder, hem_flat |
| `top.sweatshirt` | سویشرت و هودی | TOP | بله | length, chest_flat, shoulder, sleeve_length |
| `top.knit` | بافت | TOP | بله | length, chest_flat, shoulder, sleeve_length |
| `outer.jacket` | کت و کاپشن | OUTERWEAR | بله | length, chest_flat, shoulder, sleeve_length |
| `outer.manteau` | مانتو | OUTERWEAR | بله | length, chest_flat, shoulder, sleeve_length |
| `outer.coat` | پالتو | OUTERWEAR | بله | length, chest_flat, shoulder, sleeve_length |
| `bottom.trousers` | شلوار | BOTTOM | بله | waist_flat, hip_flat, inseam, leg_opening_flat, rise |
| `bottom.jeans` | شلوار جین | BOTTOM | بله | waist_flat, hip_flat, inseam, leg_opening_flat, rise |
| `bottom.skirt` | دامن | BOTTOM | بله | waist_flat, hip_flat, length, hem_flat |
| `bottom.shorts` | شلوارک | BOTTOM | بله | waist_flat, hip_flat, inseam, leg_opening_flat |
| `one.dress` | پیراهن زنانه یک‌تکه | ONE_PIECE | بله | length, chest_flat, waist_flat, hip_flat |
| `one.jumpsuit` | سرهمی | ONE_PIECE | بله | length, chest_flat, waist_flat, inseam |
| `set.full` | ست | FULL_SET | بله | به تفکیک قطعه |
| `restricted.underwear` | لباس زیر | OTHER | **خیر** | — |
| `restricted.swimwear` | مایو | OTHER | **خیر** | — |
| `restricted.sleepwear` | لباس خواب | OTHER | **خیر** | — |
| `kids.*` | همه دسته‌های کودک | — | **خیر** (فقط استودیو با مدل مصنوعی) | مثل بزرگسال |
| `acc.*` | کیف، کفش، کلاه، شال، اکسسوری | ACCESSORY | خیر (MVP) | — |

ویژگی‌های ساخت‌یافته (Enum، قابل استخراج با AI): `fit` (SLIM, REGULAR, RELAXED, OVERSIZED)، `length_class` (CROPPED, REGULAR, LONGLINE, MIDI, MAXI)، `leg_shape` (SKINNY, SLIM, STRAIGHT, WIDE, FLARED, BAGGY)، `neckline`، `sleeve_type`، `pattern` (SOLID, STRIPED, CHECKED, FLORAL, PRINT, LOGO)، `closure`، `pockets`، `material` (متن + درصد)، `stretch` (NONE, LOW, MEDIUM, HIGH)، `sheerness`، `season`، `occasion[]`، `style_tags[]`.

همه اندازه‌ها «تخت» (Flat) اندازه‌گیری می‌شوند؛ در پنل برای هر کلید یک تصویر راهنمای متر کشیدن نمایش داده شود.

## ۳. Prisma Schema (MVP)

```prisma
enum ShopRole { OWNER EDITOR VIEWER }
enum ShopStatus { DRAFT ACTIVE SUSPENDED }
enum Messenger { WHATSAPP TELEGRAM BALE EITAA RUBIKA PHONE INSTAGRAM }
enum Gender { FEMALE MALE UNISEX }
enum AgeGroup { ADULT TEEN KIDS }
enum ProductStatus { DRAFT ACTIVE ARCHIVED }
enum ProductSource { NATIVE WOOCOMMERCE }
enum GarmentKind { TOP BOTTOM ONE_PIECE OUTERWEAR FULL_SET ACCESSORY OTHER }
enum DataSource { MERCHANT_MEASURED MERCHANT_DECLARED SIZE_CHART AI_EXTRACTED USER_FEEDBACK UNKNOWN }
enum MediaKind { ORIGINAL GENERATED }
enum MediaStatus { PENDING APPROVED REJECTED PUBLISHED }
enum PersonaSource { SYNTHETIC UPLOADED_CONSENTED }
enum JobType { STUDIO_DRESS STUDIO_PRODUCT_SHOT STUDIO_MODEL_CREATE CONSUMER_TRYON ENRICH_ATTRIBUTES PHOTOSHOOT_SHOT IDENTITY_PACK_CREATE }
enum ShotType { FRONT_FULL BACK_FULL THREE_QUARTER HALF_BODY DETAIL_CLOSEUP }
enum GarmentPhotoRole { FRONT BACK DETAIL COLOR_REFERENCE }
enum JobStatus { QUEUED RUNNING NEEDS_REVIEW SUCCEEDED FAILED CANCELED }
enum PhotoshootBatchStatus { DRAFT CHECKED RUNNING REVIEW DONE }
// LedgerKind، PlatformRole، WalletOwner، LotSource، GrantReason، BatchStatus: سند 07
enum PaymentStatus { PENDING PAID FAILED REFUNDED }
enum ConnStatus { PENDING ACTIVE ERROR DISCONNECTED }

model User {
  id         String   @id @default(cuid())
  phone      String   @unique            // E.164
  name       String?
  platformRole PlatformRole @default(USER)   // USER | SUPPORT | SUPER_ADMIN (سند 07)
  totpSecretEnc String?
  credit     CreditAccount?
  createdAt  DateTime @default(now())
  members    ShopMember[]
}

model Shop {
  id            String     @id @default(cuid())
  slug          String     @unique        // [a-z0-9-]{3,40}
  name          String
  logoKey       String?
  brandColor    String?                   // #RRGGBB
  bio           String?
  city          String?
  status        ShopStatus @default(DRAFT)
  tryOnEnabled  Boolean    @default(false)
  tryOnMonthlyCap Int      @default(200)  // [پیکربندی] تعداد پرو خریدار در ماه
  showAiBadgeOnProductPhotos Boolean @default(false)  // سند 08 بخش ۵
  createdAt     DateTime   @default(now())
  members       ShopMember[]
  channels      MessengerChannel[]
  products      Product[]
  credit        CreditAccount?
}

model ShopMember {
  shopId String
  userId String
  role   ShopRole
  shop   Shop @relation(fields: [shopId], references: [id])
  user   User @relation(fields: [userId], references: [id])
  @@id([shopId, userId])
}

model MessengerChannel {
  id       String    @id @default(cuid())
  shopId   String
  type     Messenger
  value    String              // شماره یا شناسه یا URL
  enabled  Boolean   @default(true)
  position Int       @default(0)
  shop     Shop      @relation(fields: [shopId], references: [id])
}

model Category {
  id                    String      @id   // مثل "bottom.trousers"
  nameFa                String
  parentId              String?
  garmentKind           GarmentKind
  consumerTryOnAllowed  Boolean
  measurementKeys       String[]
}

model Product {
  id          String        @id @default(cuid())
  shopId      String
  title       String
  description String?
  categoryId  String
  gender      Gender
  ageGroup    AgeGroup      @default(ADULT)
  status      ProductStatus @default(DRAFT)
  source      ProductSource @default(NATIVE)
  externalId  String?                       // id در ووکامرس
  modelHeightCm Int?                        // قد مدل عکس اصلی
  modelWearsSize String?
  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @updatedAt
  shop        Shop          @relation(fields: [shopId], references: [id])
  variants    Variant[]
  attributes  ProductAttribute[]
  measurements GarmentMeasurement[]
  media       Media[]
  @@unique([id, shopId])                    // ADR 0013
  @@unique([shopId, source, externalId])
  @@index([shopId, status])
}

model ProductAttribute {
  id         String     @id @default(cuid())
  productId  String
  shopId     String                 // ADR 0013
  key        String                 // fit, length_class, ...
  value      Json
  source     DataSource
  confidence Float                  // 0..1
  verifiedAt DateTime?
  product    Product    @relation(fields: [productId, shopId], references: [id, shopId], onDelete: Cascade)
  @@unique([productId, key])
}

model Variant {
  id          String  @id @default(cuid())
  productId   String
  shopId      String              // ADR 0013
  sku         String?
  colorName   String
  colorHex    String?
  size        String              // "M"، "38"، "FREE"
  sizeSystem  String  @default("ALPHA") // ALPHA | EU | IR | FREE
  priceRial   BigInt
  compareAtRial BigInt?
  stock       Int?                // null = نامشخص
  isAvailable Boolean @default(true)
  externalId  String?
  product     Product @relation(fields: [productId, shopId], references: [id, shopId], onDelete: Cascade)
  @@unique([id, shopId])
  @@index([productId])
}

model GarmentMeasurement {
  id         String     @id @default(cuid())
  productId  String
  shopId     String                 // ADR 0013
  size       String
  key        String                 // از Category.measurementKeys
  valueCm    Decimal    @db.Decimal(6,1)
  source     DataSource
  confidence Float
  product    Product    @relation(fields: [productId, shopId], references: [id, shopId], onDelete: Cascade)
  @@unique([productId, size, key])
}

model Media {
  id          String      @id @default(cuid())
  shopId      String
  productId   String?
  colorName   String?
  kind        MediaKind
  status      MediaStatus @default(PENDING)
  storageKey  String
  width       Int
  height      Int
  bytes       Int
  sha256      String
  aiGenerated Boolean     @default(false)
  jobId       String?
  position    Int         @default(0)
  createdAt   DateTime    @default(now())
  product     Product?    @relation(fields: [productId, shopId], references: [id, shopId], onDelete: Cascade)
  @@unique([id, shopId])
  @@index([productId, status])
}

model ModelPersona {
  id          String        @id @default(cuid())
  shopId      String?                    // null = کتابخانه عمومی
  name        String
  imageKey    String
  gender      Gender
  heightCm    Int?
  description String?
  source      PersonaSource
  consentKey  String?                    // فایل رضایت‌نامه برای UPLOADED_CONSENTED
  consentExpiresAt DateTime?
  createdAt   DateTime      @default(now())
}

// عکاسی مجازی (سند 08)
model IdentityPack {
  id           String   @id @default(cuid())
  shopId       String
  personaId    String                     // ModelPersona پایه
  name         String
  kind         PersonaSource              // SYNTHETIC | UPLOADED_CONSENTED
  refImageKeys String[]                   // ۶ تا ۸ تصویر مرجع قفل‌شده
  heightCm     Int
  sizeLabel    String?                    // سایز معمول تن مدل
  consentKey   String?                    // اجباری برای REAL_CONSENTED
  consentExpiresAt DateTime?
  lockedAt     DateTime?
  createdAt    DateTime @default(now())
  @@unique([id, shopId])
}

model BrandKit {
  id             String   @id @default(cuid())
  shopId         String   @unique
  styleRefKeys   String[]                 // ۳ تا ۵ عکس فعلی سایت برند
  background     Json                     // {type: COLOR|SCENE, value}
  lighting       String                   // SOFT_STUDIO | DAYLIGHT
  aspectRatio    String                   // "4:5" | "2:3" | ...
  outputWidthPx  Int      @default(2000)
  headroomPct    Int      @default(8)
  grainLevel     Int      @default(2)     // ۰ تا ۵
  shotList       Json                     // per category: [ShotType + pose]
  updatedAt      DateTime @updatedAt
}

model GarmentPhoto {
  id         String           @id @default(cuid())
  shopId     String
  productId  String
  colorName  String?
  role       GarmentPhotoRole
  mediaId    String
  colorTarget String?                    // HEX یا Pantone برای COLOR_REFERENCE
  @@index([productId, role])
}

model PhotoshootBatch {
  id             String   @id @default(cuid())
  shopId         String
  identityPackId String
  productIds     String[]
  shotTypes      ShotType[]
  status         PhotoshootBatchStatus @default(DRAFT)
  preflight      Json?                    // مشکلات ورودی قبل از مصرف اعتبار
  createdBy      String
  createdAt      DateTime @default(now())
  @@unique([id, shopId])
}

model Job {
  id              String    @id @default(cuid())
  shopId          String
  type            JobType
  status          JobStatus @default(QUEUED)
  input           Json                       // Zod: JobInput[type]
  provider        String?
  providerModel   String?
  providerJobId   String?
  costCredits     Int
  attempts        Int       @default(0)
  maxAttempts     Int       @default(3)
  lockedUntil     DateTime?
  qc              Json?                      // نتایج QC
  outputKeys      String[]
  errorCode       String?
  idempotencyKey  String?
  createdByUserId String?
  shopperSessionId String?
  photoshootBatchId String?                  // PhotoshootBatch، برای PHOTOSHOOT_SHOT
  createdAt       DateTime  @default(now())
  startedAt       DateTime?
  finishedAt      DateTime?
  @@unique([shopId, idempotencyKey])
  @@index([status, createdAt])
}

// CreditAccount، CreditLot، CreditLedger، AdminGrant، GrantBatch، AutoGrantRule:
// تعریف کامل در docs/07-credits-admin.md بخش ۲ (کیف برای فروشگاه و کاربر). همان‌جا را کپی کنید.

model Plan {
  code           String  @id          // FREE, STARTER, PRO
  nameFa         String
  priceRialMonthly BigInt
  monthlyCredits Int
  discountPct    Int     @default(0)  // تخفیف روی هزینه ابزارها
  features       Json
  active         Boolean @default(true)
}

model Subscription {
  id        String   @id @default(cuid())
  accountId String                     // کیف فروشگاه یا کاربر
  planCode  String
  startsAt  DateTime
  endsAt    DateTime
  status    String                     // ACTIVE | EXPIRED | CANCELED
}

model Payment {
  id         String        @id @default(cuid())
  accountId  String                     // کیف فروشگاه یا کاربر
  amountRial BigInt
  credits    Int
  planCode   String?
  gateway    String
  authority  String?       @unique
  refId      String?
  status     PaymentStatus @default(PENDING)
  createdAt  DateTime      @default(now())
  paidAt     DateTime?
}

model ShopperSession {
  id         String   @id @default(cuid())   // کوکی امضاشده
  createdAt  DateTime @default(now())
  ipHash     String
}

model ShopperPhoto {
  id         String    @id @default(cuid())
  sessionId  String
  shopId     String                         // فروشگاهی که عکس برای پرو در آن آپلود شد
  storageKey String                         // bucket: shopper-private
  consentAt  DateTime
  expiresAt  DateTime
  deletedAt  DateTime?
  @@index([expiresAt])
}

model OrderIntent {
  id         String    @id @default(cuid())
  shopId     String
  productId  String
  variantId  String?
  channel    Messenger
  sessionId  String?
  afterTryOn Boolean   @default(false)
  createdAt  DateTime  @default(now())
  @@index([shopId, createdAt])
}

model WooConnection {
  id               String     @id @default(cuid())
  shopId           String     @unique
  siteUrl          String
  consumerKeyEnc   String
  consumerSecretEnc String
  webhookSecretEnc String
  status           ConnStatus @default(PENDING)
  pluginVersion    String?
  lastSyncAt       DateTime?
  lastError        String?
}

model SyncRun {
  id           String   @id @default(cuid())
  connectionId String
  type         String                     // FULL | INCREMENTAL
  status       String                     // RUNNING | OK | FAILED
  counts       Json
  startedAt    DateTime @default(now())
  finishedAt   DateTime?
}

model WebhookEvent {
  id           String   @id @default(cuid())
  connectionId String
  deliveryId   String
  topic        String
  resourceId   String
  resourceModifiedAt DateTime?
  status       String                     // RECEIVED | PROCESSED | SKIPPED_STALE | FAILED
  receivedAt   DateTime @default(now())
  @@unique([connectionId, deliveryId])
}

// Feedback، GenerationTrace، EvalLabel، EvalCase، EvalRun، AnalyticsEvent:
// تعریف کامل در docs/06-evaluation-observability.md بخش ۵

model AbuseReport {
  id        String   @id @default(cuid())
  targetType String
  targetId  String
  reason    String
  status    String   @default("OPEN")
  createdAt DateTime @default(now())
}

model AuditLog {
  id          String   @id @default(cuid())
  actorUserId String?
  shopId      String?
  action      String
  targetType  String
  targetId    String
  meta        Json?
  createdAt   DateTime @default(now())
  @@index([shopId, createdAt])
}

model Setting {
  key   String @id
  value Json
}

// کاتالوگ مدل‌های Aggregatorها؛ پر شده توسط tools/models-sync (سند 03 بخش ۱.۵)
model ModelCatalog {
  id              String   @id @default(cuid())
  provider        String   // openrouter | apinex | local_gpu
  modelId         String   // مثل google/gemini-3.1-flash-image
  outputModality  String   // TEXT | IMAGE
  supportsImageIn Boolean
  supportsMask    Boolean  @default(false)
  maxRefImages    Int?
  params          Json     // پارامترهای پشتیبانی‌شده (aspect_ratio، resolution، ...)
  pricing         Json     // ساختار قیمت همان‌طور که Provider برمی‌گرداند
  status          String   // ACTIVE | DEPRECATED | REMOVED
  lastSeenAt      DateTime
  @@unique([provider, modelId])
}
```

## ۴. قواعد کلیدی داده

- **نشان «اندازه تأییدشده»:** محصولی که برای همه سایزهای فعالش همه `measurementKeys` دسته را با `source ∈ {MERCHANT_MEASURED, MERCHANT_DECLARED}` دارد.
- **Variant قابل نمایش:** `isAvailable=true` و (`stock` null یا > ۰).
- **امتیاز سلامت داده محصول (۰ تا ۱۰۰):** عنوان (۱۰)، توضیح (۱۰)، دسته دقیق (۱۰)، ≥ ۲ تصویر اصلی (۱۵)، رنگ برای هر تصویر (۵)، ویژگی‌های اصلی تأییدشده (۱۵)، ابعاد کامل (۳۵). [پیکربندی]
- **محصول کودک:** `categoryId` با `kids.` شروع شود **یا** `ageGroup=KIDS`؛ در هر دو حالت پرو خریدار ممنوع و فقط Persona مصنوعی کودک مجاز است.
- حذف محصول = `ARCHIVED` (حذف نرم)؛ تصاویر تولیدی تا ۹۰ روز بعد نگه داشته می‌شوند.
