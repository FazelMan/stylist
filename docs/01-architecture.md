# معماری سیستم

## ۱. ساختار مونورپو

```
/
├─ CLAUDE.md
├─ docs/
│  └─ adr/                      # تصمیم‌های معماری
├─ apps/
│  ├─ web/                      # Next.js: ویترین (/s/...)، پنل (/dashboard)، ادمین (/admin)
│  ├─ api/                      # NestJS: API اصلی
│  ├─ ai-worker/                # Python: Model Router، QC، پردازش تصویر
│  └─ wp-plugin/                # PHP: افزونه WooCommerce
├─ packages/
│  ├─ contracts/                # Zod schemas + Types مشترک فرانت و بک (منبع حقیقت قرارداد API)
│  ├─ db/                       # Prisma schema، migrations، seed
│  ├─ ui/                       # کامپوننت‌های مشترک RTL
│  ├─ i18n/                     # fa.json
│  ├─ config/                   # eslint، tsconfig، tailwind preset
│  └─ test-critical/            # تست‌های قوانین حساس
├─ tools/
│  └─ benchmark/                # ابزار بنچمارک فاز ۰ (Python)
└─ infra/
   ├─ docker-compose.yml        # postgres، redis، minio (Fake SMS داخل API است)
   └─ deploy/                   # Dockerfileها و راهنمای استقرار
```

## ۲. نمای کلی

```mermaid
flowchart LR
  subgraph Clients
    SF[ویترین /s/*]
    DB[پنل /dashboard]
    AD[ادمین /admin]
    WP[افزونه WooCommerce + ویجت JS]
  end
  API[NestJS API]
  PG[(PostgreSQL)]
  RD[(Redis)]
  S3[(Object Storage)]
  W[ai-worker Python]
  EXT[ارائه‌دهندگان AI خارجی]
  SF --> API
  DB --> API
  AD --> API
  WP --> API
  API --> PG
  API --> RD
  API --> S3
  W -->|poll jobs| PG
  W --> S3
  W --> EXT
```

## ۳. ماژول‌های API

| ماژول | مسئولیت |
| --- | --- |
| `auth` | OTP، نشست، توکن، نقش‌ها |
| `shops` | فروشگاه، اعضا، تنظیمات، کانال‌های پیام‌رسان |
| `catalog` | محصول، Variant، دسته، ویژگی، ابعاد، Provenance |
| `media` | آپلود، Signed URL، پردازش اولیه، نسخه‌ها |
| `studio` | ساخت کار استودیو، تأیید، رد، انتشار |
| `tryon` | آپلود عکس خریدار، کار پرو، سقف و Rate limit |
| `jobs` | جدول کار مشترک، وضعیت، Polling |
| `credits` | حساب، رزرو، کسر، آزادسازی، Ledger |
| `billing` | پلن، اشتراک، پرداخت درگاه |
| `storefront` | داده عمومی ویترین، SEO، OrderIntent |
| `integrations/woocommerce` | اتصال، همگام‌سازی، Webhook، Push تصویر |
| `admin` | مدیریت، تنظیمات، Feature flag، کنسول مرکزی اعتبار (`/admin/credits`) |
| `audit` | لاگ ممیزی |

## ۴. جریان کار ناهمگام (Job)

1. API رکورد `jobs` با `status=QUEUED` می‌سازد و **در همان تراکنش** اعتبار را رزرو می‌کند.
2. ai-worker با `SELECT ... FOR UPDATE SKIP LOCKED` کار برمی‌دارد، `status=RUNNING`، `lockedUntil=now()+10m`.
3. Worker پیش‌پردازش ← Model Router ← Aggregator (OpenRouter یا APInex) ← مدل ← ذخیره خروجی در S3 ← QC.
4. نتیجه: `SUCCEEDED` (QC پاس) یا `NEEDS_REVIEW` (QC مرزی؛ فقط استودیو) یا `FAILED`.
5. API (Listener روی `LISTEN/NOTIFY` یا Poll هر ۲ ثانیه) کسر یا آزادسازی اعتبار را انجام می‌دهد.
6. کلاینت با `GET /jobs/:id` (Poll با Backoff) یا SSE وضعیت را می‌گیرد.
7. کار با `lockedUntil` منقضی ← برگشت به صف (حداکثر `maxAttempts=3` [پیکربندی]).

## ۵. ADRهای اولیه (در `docs/adr/` با همین شماره ساخته شوند)

| # | تصمیم | دلیل |
| --- | --- | --- |
| 0001 | Modular Monolith (NestJS) + Worker جدا | تیم کوچک، هزینه DevOps کم؛ مرز ماژول برای جداسازی بعدی |
| 0002 | TypeScript برای هسته، Python فقط برای تصویر و AI | هم‌زبانی با Next.js و Typeهای مشترک؛ اکوسیستم CV در Python |
| 0003 | صف روی PostgreSQL (SKIP LOCKED) | مشترک بین دو زبان، بدون زیرساخت اضافه؛ تا چند ده هزار کار در روز کافی |
| 0004 | Prisma | Migration امن، Type-safe |
| 0005 | همه AI پشت Model Router در ai-worker | جلوگیری از Vendor lock-in؛ Fallback |
| 0010 | فقط مدل‌های عمومی از طریق OpenRouter و APInex؛ بدون API تخصصی پوشاک | تصمیم مالک محصول؛ یک قرارداد HTTP برای همه مدل‌ها؛ ریسک وفاداری لباس با QC و بنچمارک مدیریت می‌شود |
| 0011 | OpenRouter و APInex بدون محدودیت نوع داده (شامل عکس خریدار با رضایت)؛ `allows_personal_images` فقط کلید قطع اضطراری | تصمیم مالک محصول؛ انتخاب مسیر فقط با کیفیت، هزینه و پایداری |
| 0012 | کیف اعتبار برای فروشگاه و کاربر + کنسول مرکزی اعتبار فقط برای SUPER_ADMIN | کنترل کامل مالک پلتفرم؛ Ledger تغییرناپذیر |
| 0006 | پول به ریال BigInt | دقت و سازگاری با درگاه‌ها |
| 0007 | بدون وابستگی زمان‌اجرا به CDN خارجی در ویترین | قطع اینترنت بین‌الملل |
| 0008 | اعتبار: رزرو ← کسر بعد از تحویل | اعتماد فروشنده |
| 0009 | ویترین مسیرمحور `/s/{slug}` در MVP؛ زیردامنه و دامنه اختصاصی در فاز ۲ | سادگی SSL و DNS |

## ۶. منابع زیرساخت MVP

| محیط | مشخصات |
| --- | --- |
| Production (شروع) | ۸ vCPU، ۳۲GB RAM، ۵۰۰GB NVMe + Object Storage جدا |
| Production (حداقل) | ۴ vCPU، ۱۶GB RAM |
| Staging | ۲ vCPU، ۴GB RAM |
| AI relay (اختیاری، خارج از ایران) | ۲ vCPU، ۲GB؛ فقط پراکسی خروجی ai-worker |

بک‌آپ روزانه Postgres به مقصد جدا؛ نگهداری ۱۴ روز. برآوردها مهندسی‌اند؛ قبل از خرید، تست بار M1.12 انجام شود.

## ۷. محیط توسعه

`docker compose up` باید Postgres، Redis و MinIO را بالا بیاورد (Fake SMS سرویس جدا ندارد: `FakeSmsProvider` داخل API کد را لاگ می‌کند). روی لپ‌تاپ مالک، Docker Desktop نصب نیست و موتور کانتینر **Kiri** است که با Docker CLI و Compose سازگار است: یک بار `docker context use kiri` و بعد همان دستورهای `docker compose`. فایل Compose فقط از قابلیت‌های استاندارد استفاده کند (بدون وابستگی به ویژگی خاص Docker Desktop). `pnpm dev` همه اپ‌های TS را اجرا کند. ai-worker با `uv run` و `FAKE_PROVIDER=1` بدون اینترنت کار کند.
