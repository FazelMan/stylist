# اعتبار (توکن)، کیف کاربر و فروشگاه، و کنسول مرکزی مدیر سیستم

این سند مرجع ماژول `credits` و بخش `/admin/credits` است. در UI واحد اعتبار با نام قابل تنظیم نمایش داده می‌شود (پیش‌فرض «اعتبار»؛ گزینه «توکن») [پیکربندی: `settings.credits.unitNameFa`].

## ۱. اصول

1. **دو نوع صاحب کیف:** فروشگاه (`SHOP`) و کاربر (`USER`). هر فروشگاه و هر کاربر واردشده حداکثر یک کیف دارد که با اولین نیاز ساخته می‌شود.
2. **موجودی همیشه دیده می‌شود:** هر جا کاربر یا فروشنده می‌تواند کاری انجام دهد که اعتبار مصرف می‌کند، موجودی قابل خرج و رزروشده دیده شود.
3. **فقط یک نفر اعتبار دستی می‌دهد یا کم می‌کند:** نقش `SUPER_ADMIN` (مالک پلتفرم). هیچ نقش دیگری، هیچ API عمومی و هیچ فرایند خودکاری جز قوانین تعریف‌شده توسط همین نقش، اعتبار دستی ایجاد نمی‌کند.
4. **Ledger تغییرناپذیر:** هیچ ردیف Ledger ویرایش یا حذف نمی‌شود. اصلاح فقط با ردیف جدید (`REVERSAL` یا `ADMIN_DEDUCT`).
5. **یک حقیقت:** `balance` و `reserved` در `CreditAccount` همیشه برابر جمع Ledger آن کیف هستند (تست Property-based و Job شبانه تطبیق).
6. **رزرو ← کسر بعد از تحویل ← آزادسازی در شکست** (بدون تغییر نسبت به CLAUDE.md قاعده ۵).

## ۲. مدل داده (جایگزین `CreditAccount` و `CreditLedger` در سند 02)

```prisma
enum PlatformRole { USER SUPPORT SUPER_ADMIN }
enum WalletOwner { SHOP USER }
enum LedgerKind {
  PURCHASE PLAN_MONTHLY AUTO_GRANT ADMIN_GRANT ADMIN_DEDUCT
  RESERVE CAPTURE RELEASE EXPIRE REVERSAL
}
enum LotSource { PURCHASE PLAN_MONTHLY AUTO_GRANT ADMIN_GRANT }
enum GrantReason { PROMO COMPENSATION PARTNERSHIP TEST CORRECTION OTHER }
enum BatchStatus { DRAFT PREVIEWED RUNNING DONE FAILED REVERSED }

// در User: فیلد isAdmin حذف و این جایگزین شود
//   platformRole PlatformRole @default(USER)
//   totpSecretEnc String?     // اجباری برای SUPER_ADMIN و SUPPORT

model CreditAccount {
  id           String      @id @default(cuid())
  ownerType    WalletOwner
  shopId       String?     @unique
  userId       String?     @unique
  balance      Int         @default(0)   // قابل خرج (جمع remaining لات‌ها منهای رزرو)
  reserved     Int         @default(0)
  frozen       Boolean     @default(false)
  frozenReason String?
  lowBalanceAt Int         @default(20)  // آستانه هشدار [پیکربندی]
  createdAt    DateTime    @default(now())
  lots         CreditLot[]
  // CHECK: دقیقاً یکی از shopId و userId پر باشد، مطابق ownerType
  // CHECK: balance >= 0 AND reserved >= 0
}

// هر ورود اعتبار یک «لات» است تا انقضا و برگشت دقیق ممکن باشد
model CreditLot {
  id          String    @id @default(cuid())
  accountId   String
  source      LotSource
  amount      Int                  // مقدار اولیه
  remaining   Int                  // باقی‌مانده مصرف‌نشده
  expiresAt   DateTime?            // null = بدون انقضا
  grantId     String?  @unique
  paymentId   String?  @unique
  createdAt   DateTime @default(now())
  account     CreditAccount @relation(fields: [accountId], references: [id])
  @@index([accountId, expiresAt])
}

model CreditLedger {
  id            String     @id @default(cuid())
  accountId     String
  kind          LedgerKind
  amount        Int                  // همیشه مثبت؛ جهت از kind
  lotAllocations Json?               // برای CAPTURE/EXPIRE/REVERSAL: [{lotId, amount}]
  jobId         String?
  paymentId     String?
  grantId       String?
  batchId       String?
  balanceAfter  Int
  reservedAfter Int
  noteFa        String?              // توضیح قابل نمایش به صاحب کیف
  actorUserId   String?              // برای ADMIN_* اجباری
  createdAt     DateTime   @default(now())
  @@index([accountId, createdAt])
  @@index([kind, createdAt])
}
// Migration: TRIGGER که UPDATE و DELETE روی credit_ledger را رد می‌کند.

model AdminGrant {
  id             String      @id @default(cuid())
  accountId      String
  direction      String                // GRANT | DEDUCT
  amount         Int                   // مثبت
  reasonCode     GrantReason
  reasonText     String                // اجباری، حداقل ۵ کاراکتر؛ فقط برای ادمین
  recipientNote  String?               // پیام قابل نمایش به گیرنده
  expiresAt      DateTime?             // فقط برای GRANT
  batchId        String?
  idempotencyKey String      @unique
  actorUserId    String
  reversedAt     DateTime?
  reversedById   String?
  createdAt      DateTime    @default(now())
}

model GrantBatch {
  id            String      @id @default(cuid())
  name          String
  selector      Json                    // فیلتر یا کلید فایل CSV در S3
  amount        Int?                    // مقدار ثابت برای همه، یا null اگر از CSV
  expiresAt     DateTime?
  reasonCode    GrantReason
  reasonText    String
  recipientNote String?
  status        BatchStatus @default(DRAFT)
  previewCount  Int?
  previewTotal  Int?
  doneCount     Int         @default(0)
  actorUserId   String
  createdAt     DateTime    @default(now())
}

model AutoGrantRule {
  id         String      @id @default(cuid())
  trigger    String                     // SHOP_CREATED | USER_SIGNED_UP | SHOP_FIRST_PRODUCT | ...
  ownerType  WalletOwner
  amount     Int
  expiresInDays Int?
  active     Boolean     @default(true)
  updatedBy  String
  updatedAt  DateTime    @updatedAt
}
```

`Payment` و `Subscription` به‌جای `shopId` به `accountId` اشاره کنند تا کاربر هم بتواند اعتبار بخرد.

## ۳. قوانین مصرف

- **ترتیب مصرف لات‌ها:** اول لاتی که زودتر منقضی می‌شود، سپس قدیمی‌ترین؛ لات بدون انقضا آخر. تخصیص در `lotAllocations` ثبت شود.
- **رزرو:** `available = balance - reserved` باید ≥ هزینه کار باشد؛ وگرنه `INSUFFICIENT_CREDITS` با لینک خرید. کیف `frozen` هیچ رزرو جدیدی نمی‌پذیرد (کارهای در حال اجرا تمام می‌شوند).
- **انقضا:** Job ساعتی لات‌های منقضی را با `EXPIRE` صفر می‌کند؛ مقدار رزروشده از لات منقضی تا پایان کار محفوظ است. ۷ روز قبل از انقضا اعلان به صاحب کیف.
- **چه کسی هزینه پرو خریدار را می‌دهد** (`settings.credits.tryonPayer`، قابل Override برای هر فروشگاه توسط SUPER_ADMIN):

| سیاست | رفتار |
| --- | --- |
| `SHOP` (پیش‌فرض MVP) | از کیف فروشگاه؛ خریدار نیاز به ورود ندارد |
| `USER` | از کیف کاربر؛ خریدار باید با OTP وارد شود |
| `SHOP_THEN_USER` | سهمیه رایگان روزانه از کیف فروشگاه برای هر کاربر [پیکربندی]، بعد از آن از کیف کاربر |

- کارهای استودیو، غنی‌سازی و (در فاز ۲ و ۳) استایلیست طبق جدول هزینه در `settings.credits.costs` که فقط SUPER_ADMIN ویرایش می‌کند. تغییر قیمت روی کارهای رزروشده اثر ندارد.

## ۴. نمایش موجودی (همیشه)

| جا | چه چیزی |
| --- | --- |
| هدر پنل فروشنده (همه صفحات) | موجودی قابل خرج، عدد رزرو، نزدیک‌ترین انقضا؛ کلیک ← صفحه اعتبار |
| استودیو، قبل از دکمه ساخت | «این کار X اعتبار مصرف می‌کند؛ موجودی بعد از آن Y» |
| هدر ویترین و صفحه حساب کاربر (بعد از ورود) | موجودی کیف کاربر |
| مرحله پرو (اگر پرداخت با کاربر است) | هزینه و موجودی قبل از ارسال |
| صفحه افزونه ووکامرس در wp-admin | موجودی فروشگاه از API |
| صفحه اعتبار (فروشنده و کاربر) | موجودی، لات‌ها با تاریخ انقضا، تاریخچه Ledger با توضیح فارسی، مصرف به تفکیک نوع کار و روز، خرید بسته |

به‌روزرسانی بلادرنگ: بعد از هر رویداد Ledger، رویداد `credits.changed` از طریق SSE به نشست‌های همان کیف ارسال شود؛ Fallback با Polling هر ۳۰ ثانیه. هشدار موجودی کم زیر `lowBalanceAt`.

## ۵. کنسول مرکزی مدیر سیستم `/admin/credits`

فقط `SUPER_ADMIN` می‌تواند تغییر ایجاد کند. `SUPPORT` فقط مشاهده (بدون دکمه‌های تغییر؛ API هم 403).

### ۵.۱ صفحات

1. **نمای کلی:** کل اعتبار باقی‌مانده نزد همه کیف‌ها (بدهی پلتفرم)، اعطاشده دستی، خریداری‌شده، مصرف‌شده، منقضی‌شده (روز، هفته، ماه)؛ هزینه واقعی ارائه‌دهنده AI به دلار از `GenerationTrace` در برابر اعتبار کسرشده (حاشیه سود)؛ ۲۰ کیف پرمصرف.
2. **جستجوی کیف:** با شماره موبایل، نام یا slug فروشگاه، شناسه کاربر. فیلتر نوع (فروشگاه یا کاربر)، فریزشده، موجودی کم.
3. **صفحه کیف:** موجودی، رزرو، لات‌ها با انقضا، Ledger کامل با فیلتر، کارهای در حال اجرا، مصرف به تفکیک نوع کار، هزینه ارائه‌دهنده برای این کیف، اعطاهای قبلی با دکمه برگشت.
4. **فرم اعطا یا کسر** (روی صفحه کیف و جداگانه):
   - گیرنده: فروشگاه یا کاربر (جستجوی زنده)
   - نوع: اعطا یا کسر
   - مقدار (عدد صحیح مثبت؛ ارقام فارسی و انگلیسی پذیرفته)
   - دلیل کددار + توضیح (اجباری)
   - تاریخ انقضا (اختیاری، فقط اعطا)
   - پیام به گیرنده (اختیاری) + ارسال اعلان درون‌برنامه و پیامک (انتخابی)
   - **پنجره تأیید:** نام گیرنده، موجودی فعلی ← موجودی بعدی. برای مقدار بالاتر از `settings.credits.confirmTypingAbove` [پیکربندی، پیش‌فرض ۱۰۰۰] باید مقدار دوباره تایپ شود (جلوگیری از اشتباه تایپی، نه سقف).
   - کسر: هرگز `available` را منفی نمی‌کند؛ اگر مقدار بیشتر از قابل خرج است، خطا با نمایش حداکثر مجاز.
5. **اعطای گروهی:** انتخاب گیرنده‌ها با فیلتر (همه فروشگاه‌ها، پلن، تاریخ ثبت‌نام، فعال در N روز اخیر، همه کاربران) یا بارگذاری CSV (`phone|shopSlug,amount`). ابتدا **پیش‌نمایش** (تعداد، مجموع، ردیف‌های نامعتبر)، سپس اجرا به‌صورت Job در دسته‌های ۵۰۰تایی با کلید Idempotency هر ردیف `batchId:accountId`؛ قابل ادامه بعد از قطعی بدون اعطای تکراری. برگشت گروهی فقط مقدار مصرف‌نشده را برمی‌گرداند.
6. **برگشت (Reverse) اعطا:** `REVERSAL` به اندازه `min(remaining لات آن اعطا، مقدار)`؛ مقدار مصرف‌شده برنمی‌گردد و در پنجره تأیید نشان داده می‌شود.
7. **فریز و رفع فریز کیف** با دلیل.
8. **قوانین اعطای خودکار:** اعتبار خوش‌آمد فروشگاه و کاربر جدید، اعتبار ماهانه پلن‌ها؛ فعال و غیرفعال و ویرایش.
9. **قیمت‌گذاری:** هزینه هر نوع کار، سیاست پرداخت پرو، آستانه‌ها، نام واحد.
10. **خروجی:** CSV از Ledger با فیلتر (برای حسابداری).

### ۵.۲ API (همه زیر `/v1/admin/credits`، Guard: `SUPER_ADMIN` برای تغییر، `SUPPORT|SUPER_ADMIN` برای خواندن)

| متد و مسیر | توضیح |
| --- | --- |
| `GET /overview?from&to` | آمار کلی |
| `GET /accounts?q&ownerType&frozen&lowBalance&cursor` | جستجو |
| `GET /accounts/:id`، `GET /accounts/:id/ledger`، `GET /accounts/:id/usage` | جزئیات |
| `POST /grants` `{shopId?, userId?, direction, amount, reasonCode, reasonText, expiresAt?, recipientNote?, notify}` + هدر `Idempotency-Key` | اعطا یا کسر؛ اگر کیف وجود ندارد ساخته شود |
| `POST /grants/:id/reverse` `{reasonText}` | برگشت |
| `POST /batches`، `POST /batches/:id/preview`، `POST /batches/:id/execute`، `POST /batches/:id/reverse`، `GET /batches/:id` | گروهی |
| `POST /accounts/:id/freeze`، `POST /accounts/:id/unfreeze` | فریز |
| `GET/PUT /pricing`، `GET/PUT /auto-grants` | تنظیمات |
| `GET /export?from&to&kind` | CSV |

API کاربر: `GET /v1/me/credits`، `GET /v1/me/credits/ledger`، `POST /v1/me/payments`. API فروشگاه بدون تغییر (`/v1/shops/:shopId/credits...`).

## ۶. امنیت نقش SUPER_ADMIN

- ساخت فقط با CLI روی سرور: `pnpm --filter api cli admin:set-role --phone <E.164> --role SUPER_ADMIN`. هیچ UI یا API نقش `SUPER_ADMIN` نمی‌دهد؛ UI ادمین فقط می‌تواند `SUPPORT` بدهد یا بگیرد و آن هم فقط توسط SUPER_ADMIN.
- ورود: OTP + **TOTP اجباری**. نشست ادمین جدا از نشست عادی، انقضای بی‌فعالیتی ۳۰ دقیقه.
- برای هر `POST` تغییردهنده در `/v1/admin/credits`، اگر آخرین تأیید TOTP بیش از ۱۰ دقیقه پیش بوده، تأیید مجدد (Step-up) لازم است.
- فهرست IP مجاز برای `/admin` [پیکربندی، اختیاری].
- هر اقدام در `AuditLog` (قبل و بعد، IP، User-Agent) و ردیف Ledger با `actorUserId`. گزارش روزانه اعطاها و کسرها به خود SUPER_ADMIN (اعلان درون‌برنامه، و پیامک اختیاری).
- Rate limit کنسول: ۶۰ تغییر در دقیقه (محافظ اسکریپت یا نشست ربوده‌شده) [پیکربندی].

## ۷. تست‌ها (اضافه به `packages/test-critical`)

1. کاربر `USER` و `SUPPORT` روی همه `POST /v1/admin/credits/*` پاسخ 403 می‌گیرند؛ `SUPER_ADMIN` بدون Step-up تازه هم 403 با کد `STEP_UP_REQUIRED`.
2. اعطا با همان `Idempotency-Key` دو بار ← یک لات و یک ردیف Ledger.
3. کسر بیشتر از `available` رد می‌شود؛ کسر هرگز رزرو کارهای در حال اجرا را نمی‌شکند.
4. برگشت اعطای نیمه‌مصرف‌شده فقط باقی‌مانده را برمی‌گرداند.
5. ترتیب مصرف لات‌ها (اول زودانقضا) و انقضا با رزرو فعال درست است.
6. `UPDATE` یا `DELETE` روی `credit_ledger` در DB خطا می‌دهد.
7. اجرای گروهی که وسط کار قطع شود، با اجرای مجدد هیچ اعطای تکراری نمی‌سازد.
8. ناوردایی: برای هر کیف، جمع Ledger = `balance` و `reserved` (Property-based روی دنباله تصادفی عملیات همزمان).
9. پرو با سیاست `USER` بدون ورود رد می‌شود؛ با `SHOP_THEN_USER` بعد از سهمیه از کیف کاربر کسر می‌شود.
10. کیف فریزشده رزرو جدید نمی‌پذیرد.
