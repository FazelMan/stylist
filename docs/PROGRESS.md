# پیشرفت پیاده‌سازی

وضعیت‌ها: TODO، PLANNED، IN_PROGRESS، REVIEW، DONE، BLOCKED. Claude Code این فایل را بعد از هر مرحله به‌روز می‌کند.

## فاز ۰ (موازی با M1.1 تا M1.4)
| کار | وضعیت | یادداشت |
| --- | --- | --- |
| P0.1 ابزار بنچمارک | TODO | |
| P0.2 مجموعه طلایی | TODO | کار انسانی |
| P0.3 اجرای بنچمارک | TODO | نیاز به کلید OpenRouter و APInex |
| P0.4 کالیبراسیون QC | TODO | |
| P0.5 اعتبارسنجی بازار | TODO | کار انسانی |
| P0.6 هزینه و زیرساخت | TODO | |
| P0.7 پایلوت عکاسی مجازی Holiday Tricot | TODO | اولویت بالا |

## فاز ۱ — MVP
| Milestone | وضعیت | یادداشت |
| --- | --- | --- |
| M1.1 زیرساخت پایه | TODO | |
| M1.2 فروشگاه، اعضا، پیام‌رسان | TODO | |
| M1.3 کاتالوگ | TODO | |
| M1.4 ویترین | TODO | |
| M1.5 صف، ai-worker، Model Router | TODO | بعد از دروازه فاز ۰ |
| M1.6 اعتبار و صورتحساب | TODO | سند 07 |
| M1.7 الف عکاسی مجازی | TODO | **اولویت اول AI**، سند 08 |
| M1.10 متاباکس عکاسی مجازی ووکامرس | TODO | بلافاصله بعد از M1.7 الف |
| M1.7 ب ابزارهای ساده استودیو | TODO | |
| M1.8 غنی‌سازی ویژگی | TODO | |
| M1.9 پرو خریدار | TODO | |
| M1.10 بقیه افزونه ووکامرس | TODO | |
| M1.11 پنل ادمین و کنسول اعتبار | TODO | |
| M1.13 ارزیابی و Observability | TODO | |
| M1.12 آماده‌سازی انتشار | TODO | |

## Decisions

تصمیم‌های مالک محصول روی Open questions. شماره‌ها همان شماره‌های Open questions است. ثبت: 2026-12-04.

| # | تصمیم | اثر روی | منبع اختلاف |
| --- | --- | --- | --- |
| Q18 | `shopId` به همه جدول‌های Tenant (از جمله `Variant`، `ProductAttribute`، `GarmentMeasurement`، `GarmentPhoto`، `ShopperPhoto`) اضافه می‌شود. **قید اجباری:** روی `Product`، `Variant` و هر والد Tenant دیگر `@@unique([id, shopId])` گذاشته شود و در همه جدول‌های فرزند کلید خارجی ترکیبی باشد: `fields: [parentId, shopId]`، `references: [id, shopId]`، تا ناسازگاری `shopId` بین والد و فرزند در سطح دیتابیس غیرممکن باشد. **تست اجباری** در `packages/test-critical`: درج `Variant` با `shopId` متفاوت از `Product` باید خطای دیتابیس بدهد. این تست جزو معیار پذیرش M1.1 است و همراه Schema نوشته می‌شود (پیش از M1.1 هنوز Prisma، Postgres و workspace وجود ندارد). جزئیات: `docs/adr/0013-composite-tenant-foreign-keys.md`. | M1.1 (Schema)، M1.3، M1.7، M1.9 | `docs/02-data-model.md:145-184,250-259,341-349` |
| Q2 | Claude فقط `docs/PROGRESS.md` و `docs/adr/` را تغییر می‌دهد. اگر مشخصات اشتباه یا ناقص بود، پیشنهاد تغییر به‌صورت diff در بخش «Spec change proposals» همین فایل نوشته می‌شود و مالک آن را اعمال می‌کند. | همه | `docs/README.md:30`، `docs/05-testing-quality.md:55` |
| Q1 | `jobs` ماژول مستقل API است؛ `feedback` و `analytics` در M1.13 به‌عنوان ماژول جدید با ADR اضافه می‌شوند. | M1.1، M1.5، M1.13 | `CLAUDE.md:35` ↔ `docs/01-architecture.md:67` |
| Q7 | در M1.2 فقط رویداد `SHOP_CREATED` ثبت می‌شود. در M1.6 قانون `AutoGrantRule{trigger: SHOP_CREATED, ownerType: SHOP}` در Seed می‌آید و اعتبار با `LedgerKind=AUTO_GRANT` داده می‌شود. مقدار: T4. | M1.2، M1.6 | `docs/phases/phase-1-mvp.md:47` |
| Q10 | برچسب AI روی عکس محصول در ویترین **فقط** وقتی نمایش داده می‌شود که `showAiBadgeOnProductPhotos` روشن باشد (پیش‌فرض خاموش). خروجی پرو خریدار همیشه برچسب دارد (CLAUDE.md قاعده ۸). | M1.4، M1.7 | `docs/phases/phase-1-mvp.md:116` |
| Q11 | ستون Boolean صریح `Shop.showAiBadgeOnProductPhotos @default(false)`، نه فیلد عمومی `settings`. | M1.1 | `docs/08-virtual-photoshoot.md:103` |
| Q14 | مدل `Feedback` فقط طبق سند 06 بخش ۵ تعریف می‌شود. | M1.5، M1.13 | `docs/06-evaluation-observability.md:140` |
| Q15 | Schema اولیه M1.1 = سند 02 + سند 07. `GenerationTrace` و `Feedback` در M1.5 Migrate می‌شوند؛ بقیه مدل‌های 06 (`EvalLabel`، `EvalCase`، `EvalRun`، `AnalyticsEvent`) در M1.13. | M1.1، M1.5، M1.13 | `docs/phases/phase-1-mvp.md:17,149,378` |
| Q16 | `Job.photoshootBatchId String?` و enum جدا `PhotoshootBatchStatus { DRAFT CHECKED RUNNING REVIEW DONE }` به‌جای رشته. | M1.1 (Schema)، M1.7 | `docs/02-data-model.md:261-297` |
| Q17 | یک enum مشترک `PersonaSource { SYNTHETIC UPLOADED_CONSENTED }` برای `ModelPersona.source` و `IdentityPack.kind`. | M1.1 (Schema)، M1.7 | `docs/02-data-model.md:55,226` |
| Q21 | همه لباس خواب (`restricted.sleepwear`) برای پرو خریدار ممنوع است، نه فقط «لباس خواب باز». | M1.1 (Seed)، M1.9 | `CLAUDE.md:76` ↔ `docs/02-data-model.md:33` |
| Q22 | محصول کودک است اگر `categoryId` با `kids.` شروع شود **یا** `ageGroup=KIDS`؛ هر کدام برقرار بود پرو خریدار رد می‌شود و فقط Persona مصنوعی کودک مجاز است. | M1.3، M1.7، M1.9 | `docs/02-data-model.md:34,128` |
| Q25 | `ShopperPhoto.shopId` اضافه می‌شود (با قید Q18). | M1.1 (Schema)، M1.9 | `docs/02-data-model.md:341-349` |
| Q32 | در JSON-LD، `price` مبلغ **ریالی** است و `priceCurrency=IRR`. نمایش به تومان فقط در UI. | M1.4 | `docs/phases/phase-1-mvp.md:118` |
| Q33 | `FakeSmsProvider` داخل API که کد را لاگ می‌کند؛ سرویس جدا در Compose ندارد. شماره تلفن در لاگ فقط با ۴ رقم آخر، به‌جز در `NODE_ENV=development`. | M1.1 | `docs/01-architecture.md:25` ↔ `docs/phases/phase-1-mvp.md:16` |
| T1 | SMS: فعلاً فقط Interface `SmsProvider` و `FakeSmsProvider`. ارائه‌دهنده واقعی بعداً توسط مالک انتخاب می‌شود. | M1.1 | `docs/phases/phase-1-mvp.md:21` |
| T2 | CI: GitHub Actions. | M1.1 | `docs/phases/phase-1-mvp.md:22` |
| T3 | لینک بله، ایتا و روبیکا: لینک پروفایل (`https://ble.ir/<id>`، `https://eitaa.com/<id>`، `https://rubika.ir/<id>`) بدون متن آماده، با دکمه کپی متن سفارش. | M1.2، M1.4 | `docs/phases/phase-1-mvp.md:55` |
| T4 | اعتبار خوش‌آمد فروشگاه: ۳۰، به‌صورت پیکربندی (مقدار `AutoGrantRule`، قابل تغییر توسط SUPER_ADMIN). | M1.6 | `docs/phases/phase-1-mvp.md:47` |

## Spec change proposals

پیشنهاد تغییر مشخصات به‌صورت diff (تصمیم Q2). مالک اعمال می‌کند؛ Claude فایل‌های `docs/` را تغییر نمی‌دهد.

### SCP-0001 — هم‌راستا کردن مشخصات با بخش Decisions

وضعیت: **اعمال‌شده توسط مالک (2026-12-04).** Patch کامل `spec-patches/0001-decisions.patch` بعد از اعمال حذف شد و در Commit `2353ba3` در تاریخچه Git موجود است (`git show 2353ba3:spec-patches/0001-decisions.patch`). شماره خط‌های زیر مربوط به متن قبل از اعمال Patch است.

- **Q18** — `docs/02-data-model.md:9` (اصل ۶ «Tenant»)، `:141,147,153,159,170-171,176,182,202-203,234,271` (`shopId`، `@@unique([id, shopId])` و رابطه ترکیبی در `Product`، `ProductAttribute`، `Variant`، `GarmentMeasurement`، `Media`، `IdentityPack`، `PhotoshootBatch`)؛ `CLAUDE.md:36`؛ `docs/04-security-privacy.md:14` (لایه سوم)؛ `docs/05-testing-quality.md:20` (تست بحرانی)؛ `docs/phases/phase-1-mvp.md:17,36` (Schema و معیار پذیرش M1.1).
- **Q2** — `CLAUDE.md:85`، `docs/README.md:30`، `docs/05-testing-quality.md:55`: تغییر مشخصات فقط با مالک؛ پیشنهاد به‌صورت diff در «Spec change proposals».
- **Q1** — `CLAUDE.md:35`: افزودن `jobs` به فهرست ماژول‌ها.
- **Q7 و T4** — `docs/phases/phase-1-mvp.md:47`: به‌جای `GRANT` در Seed، رویداد `SHOP_CREATED` و اعتبار خوش‌آمد ۳۰ [پیکربندی] با `AutoGrantRule` و `AUTO_GRANT` در M1.6.
- **Q10** — `docs/phases/phase-1-mvp.md:116`: برچسب AI در گالری ویترین فقط با `showAiBadgeOnProductPhotos`.
- **Q11** — `docs/02-data-model.md:85` (ستون `Shop.showAiBadgeOnProductPhotos`)، `docs/08-virtual-photoshoot.md:103` (`Shop.settings.` ← `Shop.`).
- **Q14** — `docs/06-evaluation-observability.md:140`: حذف ارجاع به «Feedback قبلی سند 02».
- **Q15** — `docs/phases/phase-1-mvp.md:17,149,378`: Schema اولیه = 02 + 07؛ `GenerationTrace` و `Feedback` در M1.5؛ بقیه مدل‌های 06 در M1.13.
- **Q16** — `docs/02-data-model.md:59,267,291`: enum `PhotoshootBatchStatus` و فیلد `Job.photoshootBatchId`.
- **Q17** — `docs/02-data-model.md:226`: `IdentityPack.kind` از نوع `PersonaSource`.
- **Q21** — `CLAUDE.md:76`: «لباس خواب باز» ← «لباس خواب».
- **Q22** — `CLAUDE.md:76`، `docs/02-data-model.md:449`، `docs/05-testing-quality.md:22`: محصول کودک = `kids.*` یا `ageGroup=KIDS`.
- **Q25** — `docs/02-data-model.md:343`: فیلد `ShopperPhoto.shopId`.
- **Q32** — `docs/phases/phase-1-mvp.md:118`: JSON-LD با `price` ریالی و `priceCurrency=IRR`.
- **Q33** — `CLAUDE.md:53`، `docs/01-architecture.md:25,115`، `docs/04-security-privacy.md:60`، `docs/phases/phase-1-mvp.md:16`: Fake SMS داخل API، بدون سرویس Compose؛ استثنای لاگ کامل فقط در `NODE_ENV=development`.
- **T1** — `docs/phases/phase-1-mvp.md:21`: Adapter واقعی SMS بعداً با انتخاب مالک.
- **T2** — `docs/phases/phase-1-mvp.md:22`: CI با GitHub Actions.
- **T3** — `docs/phases/phase-1-mvp.md:55`: فرمت لینک بله، ایتا و روبیکا.

## Open questions (برای مالک محصول)

بازبینی اولیه مشخصات: 2026-12-04. هر مورد یک «پیش‌فرض پیشنهادی» دارد تا کار متوقف نشود؛ تا پاسخ مالک، همان پیش‌فرض (ساده‌ترین گزینه برگشت‌پذیر) پیاده می‌شود. موارد تصمیم‌گرفته به بخش «Decisions» منتقل شده‌اند؛ موارد باقی‌مانده قبل از هر Milestone مرور می‌شوند.

### الف) تناقض‌ها و ابهام‌های بین اسناد

| # | موضوع | محل (فایل:خط) | شرح | پیش‌فرض پیشنهادی | Milestone |
| --- | --- | --- | --- | --- | --- |
| Q3 | ابزار Claude Code | `CLAUDE.md:84-87`، `docs/README.md:25-27` | `.claude/settings.json`، `.claude/skills/milestone` و `.claude/agents/spec-reviewer.md` در ریپو نبودند؛ Hookها ثبت نشده بودند و `/milestone` کار نمی‌کرد. | — | **حل‌شده** (Commit `14b4a33`، فایل‌ها توسط مالک اضافه شد) |
| Q4 | زمان کسر اعتبار در استودیو | `CLAUDE.md:38`، `docs/05-testing-quality.md:18`، `docs/07-credits-admin.md:12` ↔ `docs/phases/phase-1-mvp.md:167` | CLAUDE و 05 «کسر فقط در SUCCEEDED / بعد از تحویل موفق»؛ M1.6 در `NEEDS_REVIEW` هم capture می‌کند. | capture در `NEEDS_REVIEW` استودیو انجام نشود تا فروشنده تأیید کند (یا مهلت N روز بگذرد)؛ با سند 05 سازگار است. | M1.6 |
| Q5 | تعریف «تحویل موفق» | `CLAUDE.md:38`، `docs/03-ai-pipeline.md:105`، `docs/phases/phase-1-mvp.md:303` | 03 می‌گوید «بعد از QC موفق»؛ M1.9 می‌گوید «تولیدشده اما تحویل‌نشده ← کسر نمی‌شود». معیار تحویل (QC، نوشتن در S3، یا اولین GET موفق کلاینت) تعریف نشده. | تحویل = خروجی QC‌پاس در S3 + اولین دریافت موفق توسط کلاینت (پرو) / `SUCCEEDED` (استودیو). | M1.6، M1.9 |
| Q6 | فرمول موجودی | `docs/07-credits-admin.md:36` ↔ `docs/07-credits-admin.md:133` | خط 36: `balance` = جمع remaining لات‌ها **منهای رزرو**؛ خط 133: `available = balance - reserved` (رزرو دو بار کم می‌شود). | `balance` = جمع remaining لات‌ها (شامل رزرو)، `available = balance - reserved`. | M1.6 |
| Q8 | بازگشت خودکار ۵۰٪ و ساخت دوباره رایگان | `docs/phases/phase-1-mvp.md:252`، `docs/08-virtual-photoshoot.md:96` ↔ `docs/07-credits-admin.md:9,19-22` | برای بازگشت بعد از capture هیچ `LedgerKind` تعریف نشده (`REVERSAL` فقط برای اعطا است) و «فقط قوانین SUPER_ADMIN اعتبار خودکار می‌سازند». | `LedgerKind` جدید `REFUND` با `jobId` (ADR)، فعال/غیرفعال از تنظیمات SUPER_ADMIN؛ ساخت دوباره رایگان = رزرو با مبلغ ۰ و شمارنده در Job. | M1.6، M1.7 |
| Q9 | پرداخت‌کننده پرو | `docs/phases/phase-1-mvp.md:289` ↔ `docs/07-credits-admin.md:135-141`، `docs/phases/phase-1-mvp.md:172` | M1.9 فقط کیف فروشنده را فرض می‌کند؛ 07 سه سیاست دارد. | پیاده‌سازی هر سه، پیش‌فرض `SHOP`؛ پنهان کردن دکمه فقط در `SHOP`. | M1.9 |
| Q12 | نسبت ابعاد خروجی | `docs/03-ai-pipeline.md:104` ↔ `docs/08-virtual-photoshoot.md:32,81`، `docs/02-data-model.md:242-243` | 03: همه خروجی‌ها ۲:۳ حداقل ۱۰۲۴×۱۵۳۶؛ 08 و BrandKit: ۴:۵ و ۲۰۰۰×۲۵۰۰. | ۲:۳ پیش‌فرض ابزارهای ساده؛ عکاسی مجازی از BrandKit پیروی کند. | M1.5، M1.7 |
| Q13 | آستانه ΔE در عکاسی مجازی | `docs/03-ai-pipeline.md:160` ↔ `docs/08-virtual-photoshoot.md:63,115` | 03: ≤۱۰ پاس؛ 08: هدف ≤۳ (حداکثر ۵) بعد از اصلاح رنگ. معلوم نیست QC سخت کدام است. | QC قبل از اصلاح رنگ با آستانه 03، بعد از اصلاح رنگ سخت ≤۵ و هدف ≤۳. | M1.7 |
| Q19 | کیف کاربر و Tenant | `CLAUDE.md:36` ↔ `docs/07-credits-admin.md:31-45` | کیف `USER` و ردیف‌های Ledger آن `shopId` ندارند؛ قاعده «هر کوئری shopId» برای آن تعریف نشده. | جدول‌های credits از Tenant extension مستثنا، با Guard مالکیت (`ownerType` + `userId`/`shopId`) و تست بحرانی جدا. | M1.6 |
| Q20 | نوشتن مستقیم worker در جدول‌ها | `CLAUDE.md:35` ↔ `docs/phases/phase-1-mvp.md:146`، `docs/01-architecture.md:78` | worker پایتونی رکورد `Media` و `jobs` را مستقیم می‌نویسد، در حالی که مرز ماژول‌ها فقط دسترسی از طریق Service را مجاز می‌داند. | worker فقط `jobs` و `GenerationTrace` را بنویسد؛ ساخت `Media` در Listener API بعد از `NOTIFY jobs_done`. | M1.5 |
| Q23 | متن رضایت پرو | `docs/04-security-privacy.md:32` ↔ `docs/03-ai-pipeline.md:111` | فهرست متن رضایت در 04 «ارسال به سرویس AI خارج از ایران» را ندارد؛ 03 آن را اجباری می‌داند. | متن رضایت شامل ارسال خارج از کشور هم باشد. | M1.9 |
| Q24 | آموزش مدل با خروجی پرو | `CLAUDE.md:40`، `docs/00-master-plan.md:14`، `docs/04-security-privacy.md:32` ↔ `docs/phases/phase-4-long-term.md:11` | CLAUDE: عکس خریدار «هرگز برای آموزش مدل»؛ فاز ۴: Fine-tune روی خروجی‌های با رضایت retain. | تا فاز ۴ اجرا نمی‌شود؛ رضایت retain در M1.9 فقط «بهبود کیفیت/ارزیابی» بگوید، نه آموزش. | M1.9 |
| Q26 | بسته‌های اعتبار | `docs/phases/phase-1-mvp.md:170,181` ↔ `docs/02-data-model.md:302-333` | `packageId` در API هست ولی مدل بسته اعتبار تعریف نشده. | بسته‌ها در `Setting` با کلید `credits.packages` (قیمت ریالی + مقدار) و فقط SUPER_ADMIN ویرایش. | M1.6 |
| Q27 | تخفیف پلن روی هزینه | `docs/02-data-model.md:307` | `discountPct` چطور روی رزرو و capture اعمال می‌شود و گردکردن چیست؟ | هزینه = `ceil(base × (100-discount)/100)` هنگام رزرو، ثابت تا پایان کار. | M1.6 |
| Q28 | پیش‌نیاز M1.6 و M1.11 | `docs/phases/phase-1-mvp.md:6` ↔ `docs/README.md:29` | هر دو «M1.5 به بعد» را منوط به دروازه فاز ۰ می‌کنند؛ M1.6 (اعتبار/پرداخت) و M1.11 (ادمین) به کیفیت AI وابسته نیستند. | M1.6 و M1.11 بدون انتظار برای دروازه فاز ۰ شروع شوند؛ فقط M1.7 به بعد منتظر بماند. | M1.6 |
| Q29 | دروازه فاز ۰ و پایلوت | `docs/phases/phase-0-validation.md:51,55-59`، `docs/00-master-plan.md:29` | P0.7 دروازه خودش (۶۰٪ و ۶۵٪) را دارد ولی در «دروازه خروج فاز ۰» نیست؛ معلوم نیست برای شروع M1.7 الف لازم است یا نه. | P0.7 پیش‌شرط M1.7 الف است، نه کل M1.5. | M1.5، M1.7 |
| Q30 | حاشیه سود هدف | `docs/08-virtual-photoshoot.md:118` ↔ `docs/00-master-plan.md:30`، `docs/phases/phase-0-validation.md:58` | 08 به «حاشیه هدف سند 00» ارجاع می‌دهد؛ 00 فقط «حاشیه ناخالص مثبت» دارد و فاز ۰ «×۳». | هزینه هر تصویر قبول‌شده × ۳ ≤ قیمت اعتبار معادل (همان فاز ۰). | M1.7 |
| Q31 | نرخ تأیید فاز ۱ | `docs/00-master-plan.md:30` ↔ `docs/08-virtual-photoshoot.md:113` | دروازه فاز ۱ «≥ ۶۰٪»، پایلوت عکاسی «≥ ۷۰٪». | هر دو معتبرند: ۶۰٪ برای کل استودیو، ۷۰٪ برای عکاسی مجازی. | M1.7 |
| Q34 | `tools/models-sync` در ساختار ریپو | `docs/01-architecture.md:22-23` ↔ `docs/03-ai-pipeline.md:117` | ساختار مونورپو فقط `tools/benchmark` دارد. | `tools/models-sync` کنار آن اضافه شود. | M1.5 |
| Q35 | ترتیب متاباکس ووکامرس | `docs/phases/phase-1-mvp.md:8,320` | متاباکس عکاسی مجازی «بلافاصله بعد از M1.7 الف» است، ولی به اتصال ووکامرس (`/wc-auth`، `WooConnection`) که در بقیه M1.10 است نیاز دارد. | حداقل اتصال و احراز هویت افزونه همراه متاباکس ساخته شود؛ همگام‌سازی کامل بعداً. | M1.10 |
| Q36 | لیست مدل‌های مجاز محلی | `CLAUDE.md:78` ↔ `docs/03-ai-pipeline.md:185-193` | CLAUDE می‌گوید «لیست مجاز: سند 03»، ولی همه ردیف‌های آن `[تأیید شود]` است؛ عملاً هیچ مدل محلی مجاز نیست. | هر مدل فقط بعد از ADR لایسنس (کد + وزن) استفاده شود؛ تا آن موقع Stub. | M1.5 |
| Q37 | Hook توقف و خطای پایتون | `scripts/claude-hooks/verify.sh` | تابع `run` همیشه کد ۰ برمی‌گرداند و `fail=1` داخل Subshell بود؛ شکست ruff/pytest هیچ‌وقت Hook را رد نمی‌کرد. | — | **حل‌شده** (Commit `9dc30bb`) |

### ب) موارد [تأیید شود] و تصمیم مالک محصول (به تفکیک Milestone)

| # | Milestone | مورد | محل | پیش‌فرض پیشنهادی تا تصمیم |
| --- | --- | --- | --- | --- |
| T5 | M1.5 | Endpoint تصویر و شناسه مدل‌های APInex | `docs/03-ai-pipeline.md:24,51`، `docs/phases/phase-0-validation.md:44` | مسیرهای APInex فقط متنی (`openai_chat`، `anthropic_messages`) تا تأیید مستندات. |
| T6 | M1.5 | شناسه مدل‌ها (Seedream، FLUX، Gemini Flash متنی، GPT Vision) | `docs/03-ai-pipeline.md:38,44,61,65` | از `routing.yaml` حذف (Comment) تا `models-sync` و بنچمارک تأیید کند؛ فقط مسیرهای صریح سند. |
| T7 | M1.5 | لایسنس مدل‌های محلی (Pose، Parsing، جداسازی پس‌زمینه، Embedding، چهره، OCR، NSFW) | `docs/03-ai-pipeline.md:187-193` | هر مدل با ADR لایسنس؛ پیشنهاد اولیه: MediaPipe Pose (Apache-2.0)، Tesseract (Apache-2.0)، SigLIP (Apache-2.0)؛ InsightFace وزن پیش‌آموخته ممنوع تا تأیید. |
| T8 | M1.5 | ZDR در OpenRouter | `docs/03-ai-pipeline.md:112` | فعال برای `consumer_tryon` اگر مسیر ZDR برای مدل انتخابی وجود داشت. |
| T9 | M1.5 | آستانه شباهت چهره (۰.۶) | `docs/03-ai-pipeline.md:164` | ۰.۶ موقت؛ کالیبره در P0.4. |
| T10 | M1.5 | ADR 0010 و 0011 (تصمیم مالک، گرفته‌شده) | `docs/01-architecture.md:94-95` | فقط ثبت ADR در `docs/adr/`. |
| T11 | M1.7 الف | Upscaler با لایسنس تجاری | `docs/08-virtual-photoshoot.md:81` | Resize با Lanczos (بدون مدل) تا تأیید یک Upscaler. |
| T12 | M1.7 الف | ادامه یا محدود کردن دامنه اگر P0.7 رد شد | `docs/phases/phase-0-validation.md:51` | محدود به بافت ساده و ریب؛ Cable و ژاکارد با برچسب «آزمایشی». |
| T13 | M1.7 الف | قرارداد فروشنده (مسئولیت ادعا، رضایت مدل واقعی) | `docs/08-virtual-photoshoot.md:105` | متن موقت در شرایط استفاده؛ نهایی با مشاور قبل از M1.12. |
| T14 | M1.10 | جریان دقیق `/wc-auth/v1/authorize` | `docs/phases/phase-1-mvp.md:313` | جریان استاندارد مستندات WooCommerce با `return_url` و `callback_url` روی دامنه پلتفرم. |
| T15 | M1.12 | متون حقوقی، نماد اعتماد، برچسب AI | `docs/04-security-privacy.md:67`، `docs/phases/phase-1-mvp.md:365` | Placeholder در صفحات؛ متن نهایی با مشاور. |
| T16 | فاز ۲ (M2.6) | مدل حقوقی پرداخت آنلاین ویترین | `docs/phases/phase-2-discovery.md:58` | خارج از MVP؛ تصمیم قبل از فاز ۲. |
| T17 | فاز ۳ (M3.7) | حقوقی و پرداخت بازارهای منطقه‌ای | `docs/phases/phase-3-intelligence.md:68` | خارج از MVP. |
| T18 | فاز ۴ (M4.1) | استفاده از وزن باز تخصصی پرو (FASHN VTON) | `docs/phases/phase-4-long-term.md:10` | ممنوع طبق ADR 0010 تا تصمیم جدید. |
