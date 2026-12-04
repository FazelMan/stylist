# ارزیابی، بازخورد و Observability

**هدف:** هر خروجی AI، هر نظر خریدار و فروشنده، و هر رفتار کسب‌وکاری طوری ذخیره شود که بتوان پرسید «چرا این خروجی بد بود؟ کدام مدل، کدام پرامپت، کدام دسته؟» و سیستم را با شواهد بهتر کرد، نه با حدس.

## ۱. سه لایه

| لایه | سؤالی که جواب می‌دهد | ابزار |
| --- | --- | --- |
| Observability سیستم | سیستم سالم است؟ کجا کند یا خراب است؟ | OpenTelemetry (trace در API و worker)، Prometheus، Grafana، Loki (لاگ)، Sentry خودمیزبان |
| ردیابی و ارزیابی AI | هر خروجی با چه ورودی و تنظیماتی ساخته شد و چقدر خوب بود؟ | `Job` + `GenerationTrace` + `Feedback` + `EvalLabel` + `EvalRun` در Postgres؛ تماس‌های LLM هم در همان `GenerationTrace` (MVP). Langfuse فقط از فاز ۲ و روی سرور جدا (بخش ۱۱) |
| تحلیل محصول و کسب‌وکار | فروشنده و خریدار چه می‌کنند و کجا رها می‌کنند؟ | جدول `AnalyticsEvent` (پارتیشن ماهانه در Postgres)؛ انتقال به ClickHouse وقتی > ۵۰ میلیون رویداد |

همه خودمیزبان؛ هیچ SaaS خارجی (قطع اینترنت، حریم خصوصی).

## ۲. ردیابی کامل هر خروجی AI (Generation Trace)

هر کار AI باید بعداً بازسازی‌پذیر و قابل مقایسه باشد. برای هر تلاش (Attempt) ثبت شود:

- نسخه‌ها: `routerConfigVersion`، `promptVersion`، `qcConfigVersion`، `adapter`، `providerModel`، نسخه کد worker (git sha)
- ورودی‌ها: شناسه و `sha256` تصاویر ورودی، ورودی ساخت‌یافته (دسته، ویژگی‌ها، ابعاد)، متن «جزئیات مهم» فروشنده
- نتیجه هر بررسی QC: امتیاز، آستانه، حکم
- زمان: در صف، اجرا، ارائه‌دهنده؛ هزینه واقعی ارائه‌دهنده
- خروجی: کلید فایل (تا زمان نگهداری مجاز)، حکم نهایی، دلیل Fallback

**قاعده:** بدون Trace کامل، کار `SUCCEEDED` نمی‌شود.

## ۳. نقاط جمع‌آوری بازخورد

| منبع | سیگنال صریح | سیگنال ضمنی |
| --- | --- | --- |
| خریدار — نتیجه پرو | امتیاز ۱ تا ۴ + دلیل‌های چندانتخابی (فرم یا طول عوض شد، رنگ اشتباه، چهره عوض شد، جزئیات و لوگو، کیفیت تصویر، کند بود) + نظر متنی اختیاری (حداکثر ۵۰۰ نویسه) | دانلود، کلیک سفارش بعد از پرو، پرو دوباره همان محصول (احتمال نارضایتی)، حذف فوری عکس |
| خریدار — بعد از سفارش | «سایز مناسب بود؟» (کوچک، مناسب، بزرگ، کوتاه، بلند) از لینک داخل پیام سفارش | — |
| فروشنده — استودیو | تأیید؛ رد با دلیل اجباری از همان لیست + نظر متنی | ساخت دوباره، حذف تصویر منتشرشده در ۷ روز اول (سیگنال منفی)، جایگزینی با تصویر دیگر |
| فروشنده — ویژگی‌های AI | تأیید یا اصلاح هر ویژگی (اصلاح = برچسب درست رایگان) | — |
| فروشنده — عمومی | NPS ماهانه در پنل (یک سؤال + متن)، تیکت پشتیبانی با برچسب موضوع | ریزش، کاهش مصرف، عدم تمدید |
| ادمین | برچسب‌گذاری انسانی در `/admin/review` | — |
| خریدار و فروشنده | گزارش تخلف | — |

دلیل‌ها **کد ثابت** دارند (`SHAPE_CHANGED`، `LENGTH_CHANGED`، `COLOR_WRONG`، `FACE_CHANGED`، `DETAIL_LOST`، `TEXTURE_SCALE` (مقیاس بافت اشتباه)، `LOOKS_AI` (غیرطبیعی یا مصنوعی به نظر می‌رسد)، `HANDS_WRONG`، `IDENTITY_DRIFT` (چهره مدل برند عوض شده)، `LOW_QUALITY`، `SLOW`، `OTHER`) تا قابل شمارش باشند؛ متن آزاد فقط مکمل است.

## ۴. حریم خصوصی در بازخورد

- نظر متنی قبل از ذخیره از شماره تلفن، ایمیل و آدرس پاک‌سازی شود (Regex + لیست الگو).
- **عکس خریدار و خروجی پرو بعد از ۳۰ روز حذف می‌شود، حتی اگر بازخورد داده باشد.** فقط با گزینه جداگانه و صریح «اجازه می‌دهم این نتیجه برای بهبود کیفیت نگه داشته شود (حداکثر ۱ سال)» نگه داشته شود. بدون این اجازه، فقط Trace متنی و امتیازهای QC می‌ماند.
- خروجی‌های استودیو (مدل مصنوعی یا مدل با رضایت‌نامه) داده فروشنده‌اند؛ استفاده برای ارزیابی داخلی طبق قرارداد فروشنده، و برای آموزش مدل فقط با بند صریح قرارداد.
- `AnalyticsEvent` شناسه کاربر را فقط به‌صورت شناسه داخلی یا شناسه نشست دارد؛ هیچ تلفن یا IP خام.

## ۵. مدل داده (افزوده به سند `02`)

```prisma
enum FeedbackActor { SHOPPER MERCHANT ADMIN }

model GenerationTrace {
  id                   String   @id @default(cuid())
  jobId                String
  attempt              Int
  adapter              String
  providerModel        String
  routerConfigVersion  String
  promptVersion        String?
  qcConfigVersion      String
  workerVersion        String
  inputHashes          String[]
  structuredInput      Json
  qcResults            Json          // [{check, score, threshold, verdict}]
  finalVerdict         String        // PASS | BORDERLINE | FAIL
  fallbackReason       String?
  queueMs              Int
  runMs                Int
  providerMs           Int?
  providerCost         Decimal?  @db.Decimal(10,4)
  providerCostUnit     String?
  outputKey            String?
  experimentKey        String?       // اگر در آزمایش A/B بود
  createdAt            DateTime @default(now())
  @@index([jobId])
  @@index([adapter, createdAt])
  @@index([promptVersion, createdAt])
}

model Feedback {
  id           String        @id @default(cuid())
  actor        FeedbackActor
  shopId       String?
  jobId        String?
  productId    String?
  target       String        // TRYON_RESULT | STUDIO_RESULT | ATTRIBUTE | SIZE_FIT | STYLIST | NPS | GENERAL
  rating       Int?
  reasons      String[]
  comment      String?       // پاک‌سازی‌شده
  retainConsent Boolean      @default(false)
  meta         Json?         // مثلاً {size:"M", fit:"SMALL"}
  createdAt    DateTime      @default(now())
  @@index([target, createdAt])
  @@index([jobId])
}

model EvalLabel {
  id          String   @id @default(cuid())
  jobId       String
  reviewerId  String
  answers     Json      // {colorOk, shapeOk, lengthOk, detailsOk, faceOk, publishable}
  createdAt   DateTime @default(now())
  @@unique([jobId, reviewerId])
}

model EvalCase {
  id          String   @id @default(cuid())
  source      String   // GOLDEN | FROM_FEEDBACK | FROM_REJECT
  jobId       String?
  manifest    Json     // ورودی‌ها، ابعاد، برچسب‌های مورد انتظار
  tags        String[] // HARD_CASE, WIDE_LEG, CROP_ON_MALE, BLACK, STRIPES, ...
  active      Boolean  @default(true)
  createdAt   DateTime @default(now())
}

model EvalRun {
  id            String   @id @default(cuid())
  configSnapshot Json    // router + prompt + qc versions
  caseCount     Int
  metrics       Json     // نرخ قبول کل و به تفکیک tag، هزینه، زمان
  passedGate    Boolean
  reportKey     String
  createdAt     DateTime @default(now())
}

model AnalyticsEvent {
  id         BigInt   @id @default(autoincrement())
  name       String           // storefront.product_view, tryon.started, order_intent.clicked, studio.job_created, ...
  shopId     String?
  userId     String?
  sessionId  String?
  props      Json
  createdAt  DateTime @default(now())
  @@index([name, createdAt])
  @@index([shopId, createdAt])
}
```

مدل `Feedback` فقط همین تعریف است (سند `02` تعریف جداگانه‌ای ندارد).

## ۶. رویدادهای تحلیلی (حداقل MVP)

| حوزه | رویدادها |
| --- | --- |
| فروشنده | `shop.created`، `shop.onboarding_step`، `product.created`، `product.measurements_completed`، `woo.connected`، `woo.sync_failed`، `credits.purchased`، `plan.changed` |
| استودیو | `studio.job_created`، `studio.job_finished`، `studio.approved`، `studio.rejected`، `studio.published`، `studio.published_removed` |
| ویترین | `storefront.shop_view`، `storefront.product_view`، `storefront.size_table_opened`، `order_intent.clicked` (با کانال) |
| پرو | `tryon.opened`، `tryon.photo_rejected` (دلیل)، `tryon.started`، `tryon.delivered`، `tryon.failed`، `tryon.feedback`، `tryon.photo_deleted` |
| پرداخت | `payment.started`، `payment.succeeded`، `payment.failed` |

ارسال رویداد از سمت سرور هر جا ممکن است (قابل‌اعتمادتر از کلاینت). از کلاینت فقط رویدادهای نمایش و تعامل، با Batch و بدون مسدود کردن UI.

## ۷. داشبوردها (Grafana روی Postgres و Prometheus)

1. **کیفیت AI:** نرخ قبول (QC و فروشنده) به تفکیک Adapter، نسخه پرامپت، دسته لباس و tag؛ توزیع دلیل‌های رد؛ امتیاز پرو خریدار؛ Precision و Recall هر بررسی QC در برابر برچسب انسانی.
2. **هزینه:** هزینه هر کار، هر تصویر تأییدشده، هر پرو تحویل‌شده؛ به تفکیک Adapter و فروشگاه.
3. **قیف فروشنده:** ثبت‌نام ← فروشگاه فعال ← اولین محصول ← اولین تصویر منتشرشده ← اولین خرید اعتبار ← تمدید.
4. **قیف خریدار:** بازدید محصول ← باز کردن پرو ← تحویل ← کلیک سفارش؛ مقایسه نرخ کلیک سفارش محصولات با و بدون پرو و با و بدون «اندازه تأییدشده» (همبستگی؛ برای علیت فقط A/B).
5. **سلامت سیستم:** خطا، تأخیر P95، طول صف، نرخ شکست Adapter، همگام‌سازی ووکامرس.
6. **صدای مشتری:** آخرین نظرهای متنی با فیلتر دلیل، دسته و امتیاز؛ NPS روند.

## ۸. حلقه بهبود (هفتگی)

1. **Triage:** داشبورد ۷ و ۶ ← ۵ خوشه پرتکرار خطا (مثلاً «SHAPE_CHANGED در bottom.trousers با adapter X»).
2. **تبدیل به مورد ارزیابی:** هر خطای مهم (با اجازه نگهداری یا از استودیو) ← `EvalCase` با `source=FROM_FEEDBACK` و tag.
3. **تغییر:** پرامپت، آستانه QC، Routing یا قانون پیش‌پردازش؛ همه با نسخه جدید.
4. **دروازه آفلاین:** `EvalRun` روی مجموعه طلایی + EvalCaseهای جدید؛ رد اگر نرخ قبول کلی کم شود یا هر tag دشوار افت کند.
5. **آزمایش آنلاین:** Router ترافیک را درصدی تقسیم می‌کند (مثلاً ۱۰٪ نسخه جدید، با `experimentKey` در Trace)؛ مقایسه نرخ تأیید فروشنده و امتیاز خریدار با فاصله اطمینان؛ حداقل حجم نمونه پیش از تصمیم تعیین شود.
6. **انتشار یا برگشت** و ثبت تصمیم در `docs/adr/` یا Changelog کیفیت.

## ۹. هشدارها

- افت نرخ قبول یک Adapter > ۱۰ واحد درصد نسبت به میانگین ۷ روزه
- جهش یک دلیل رد (مثلاً `FACE_CHANGED`) > ۲ برابر میانگین
- افزایش هزینه هر تصویر تأییدشده > ۲۰٪
- امتیاز میانگین پرو خریدار < ۲.۵ در ۲۴ ساعت
- صف کار > ۱۰۰ یا قدیمی‌ترین کار > ۱۰ دقیقه
- نرخ شکست همگام‌سازی ووکامرس > ۱۰٪

## ۱۰. ارزیابی LLM (غنی‌سازی و استایلیست)

- هر فراخوانی LLM با ورودی، خروجی، نسخه پرامپت، مدل، زمان و هزینه Trace شود (در MVP در `GenerationTrace`).
- اصلاح فروشنده روی ویژگی = برچسب درست؛ دقت هر ویژگی به تفکیک دسته هفتگی محاسبه شود.
- برای استایلیست (فاز ۲ و ۳): مجموعه ثابت درخواست‌ها با داوری استایلیست انسانی + تست خودکار قیود؛ هر تغییر پرامپت یا مدل از همین دروازه رد شود.

## ۱۱. ابزارهای آماده: Langfuse و LiteLLM

| ابزار | تصمیم | دلیل |
| --- | --- | --- |
| **LiteLLM** | **استفاده نشود** | (۱) OpenRouter و APInex خودشان Gateway یکپارچه هستند (یک کلید، یک قرارداد OpenAI-compatible، صدها مدل)؛ LiteLLM یک لایه سوم روی آن‌ها می‌شد. Router خودمان (سه Adapter با httpx) Fallback، تقسیم ترافیک و Trace را با چند صد خط کد انجام می‌دهد. (۲) Gateway همه کلیدهای API را نگه می‌دارد و در ۲۰۲۶ دو بار نسخه آلوده آن روی PyPI منتشر شد (مارس: 1.82.7 و 1.82.8؛ اکتبر: 1.107.0). |
| **Langfuse** | **نه در MVP؛ ارزیابی در فاز ۲** همزمان با استایلیست | نسخه خودمیزبان به ClickHouse (حداقل ۲ CPU و ۸GB) + Redis + S3 + Postgres نیاز دارد که برای سرور MVP سنگین است. در MVP تماس LLM کم است و جدول‌های خودمان کافی‌اند. هسته MIT است، اما سیاست حذف خودکار داده (Retention) در نسخه خودمیزبان لایسنس Enterprise می‌خواهد؛ بدون آن باید TTL خود ClickHouse تنظیم شود. اگر نصب شد: سرور جدا، TTL ۳۰ روزه، و هرگز عکس خریدار در Trace. |

**قاعده زنجیره تأمین (برای هر وابستگی):** نسخه دقیق Pin شود، `uv lock` و `pnpm-lock.yaml` با هش، به‌روزرسانی فقط با PR و بعد از چند روز از انتشار نسخه، `pip-audit` و `pnpm audit` در CI، و هیچ Secret تولید در محیط CI که بسته‌ها را نصب می‌کند.
