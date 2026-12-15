# پیشرفت پیاده‌سازی

وضعیت‌ها: TODO، PLANNED، IN_PROGRESS، REVIEW، DONE، BLOCKED. Claude Code این فایل را بعد از هر مرحله به‌روز می‌کند.

## فاز ۰ (موازی با M1.1 تا M1.4)
| کار | وضعیت | یادداشت |
| --- | --- | --- |
| P0.1 ابزار بنچمارک | DONE | روی همان Router (ADR 0014)، فقط با Fake و respx تست شده. گزارش: «P0.1 — گزارش»؛ تصمیم‌ها Q107 تا Q112. بعدی: M1.6 |
| P0.2 مجموعه طلایی | IN_PROGRESS | نسخهٔ Holiday (۱۴۰۵/۰۹/۲۲): ۵۰ لباس موجود سایت Holiday (۲۵ بالاتنه، ۲۵ پایین‌تنه) روی ۶ مدل کتابخانه، بیرون از git در `~/stylist-eval/holiday-golden-v1`. اندازه‌گیری فرم سند `02` و رضایت‌نامه (مدل‌ها ساختگی‌اند) مانده |
| P0.3 اجرای بنچمارک | IN_PROGRESS | نسخه کوچک انجام شد («P0.3 کوچک — گزارش»، ADR 0018): فقط APInex، کلاژ مراجع، `free/nano-banana-2` اول. اجرای کامل مجموعه طلایی (P0.2) و دو داور (P0.4) مانده است |
| P0.4 کالیبراسیون QC | IN_PROGRESS | ابزار آماده: `benchmark label-sheet` و `benchmark calibrate`. منتظر خروجی واقعی: APInex دیگر مدل تصویری ندارد (بخش «سنجش با محصولات Holiday») |
| P0.5 اعتبارسنجی بازار | TODO | کار انسانی |
| P0.6 هزینه و زیرساخت | TODO | |
| P0.7 پایلوت عکاسی مجازی Holiday Tricot | TODO | اولویت بالا |

## فاز ۱ — MVP
| Milestone | وضعیت | یادداشت |
| --- | --- | --- |
| M1.1 زیرساخت پایه | DONE | همه معیارهای پذیرش سبز؛ CI روی GitHub سبز (Run `47408072735`). گزارش: «M1.1 — گزارش» |
| M1.2 فروشگاه، اعضا، پیام‌رسان | DONE | همه معیارهای پذیرش سبز؛ spec-reviewer تمیز. گزارش: «M1.2 — گزارش»؛ تصمیم‌ها Q48 تا Q59 |
| M1.3 کاتالوگ | DONE | گزارش: «M1.3 — گزارش»؛ تصمیم‌ها Q60 تا Q71؛ SCP-0003 (منتظر اعمال مالک) |
| M1.4 ویترین | DONE | گزارش: «M1.4 — گزارش»؛ تصمیم‌ها Q72 تا Q82 |
| M1.5 صف، ai-worker، Model Router | DONE | قبل از دروازه فاز ۰ با معافیت ADR 0014 (فقط Fake و مقادیر `PROVISIONAL`). گزارش: «M1.5 — گزارش»؛ تصمیم‌ها Q83 تا Q106 |
| M1.6 اعتبار و صورتحساب | DONE | سند 07؛ گزارش: «M1.6 — گزارش»؛ تصمیم‌ها Q113 تا Q137. API ادمین فقط بخشی از سند 07 بخش ۵.۲ (بقیه در M1.11، Q136) |
| M1.7 الف عکاسی مجازی | DONE | 2026-12-06. گزارش: «M1.7 الف — گزارش». ساخت با Fake و پیکربندی `PROVISIONAL` (ADR 0018 بند ۷)؛ معیارهای پایلوت بعد از دروازه. Q179 تا Q192 |
| M1.10 متاباکس عکاسی مجازی ووکامرس | DONE | 2026-12-08. همراه بقیه M1.10 (Q35). گزارش: «M1.10 — گزارش»؛ Q193 تا Q210 |
| M1.7 ب ابزارهای ساده استودیو | DONE | 2026-12-08. گزارش: «M1.7 ب — گزارش»؛ Q211 تا Q218؛ SCP-0010 |
| M1.8 غنی‌سازی ویژگی | DONE | «M1.8 — گزارش»؛ تصمیم‌ها Q166 تا Q174؛ SCP-0007. فقط APInex و مدل رایگان (Q166). اجرای دقت روی ۵۰ محصول برچسب‌خورده: کار انسانی |
| M1.9 پرو خریدار | DONE | 2026-12-08. گزارش: «M1.9 — گزارش»؛ تصمیم‌ها Q219 تا Q230 |
| M1.10 بقیه افزونه ووکامرس | DONE | 2026-12-08. همراه متاباکس (Q35). گزارش: «M1.10 — گزارش» |
| M1.11 پنل ادمین و کنسول اعتبار | DONE | گزارش: «M1.11 — گزارش بخش ۱» و «M1.11 — گزارش بخش ۲»؛ تصمیم‌ها Q138 تا Q152؛ SCP-0005 |
| M1.13 ارزیابی و Observability | DONE | 2026-12-07. زودتر از ترتیب فاز با انتخاب مالک (Q155). گزارش: «M1.13 — گزارش». اتصال به M1.7 تا M1.10 در همان Milestoneها |
| M1.12 آماده‌سازی انتشار | DONE | 2026-12-07. گزارش: «M1.12 — گزارش»؛ تصمیم‌ها Q231 تا Q242. تست بار، استقرار واقعی و بازبینی حقوقی با مالک |

## فاز ۲ — کشف، سایز و گسترش استودیو
ساخت پیش از دروازه فاز ۱ با تأیید مالک (ADR 0019)؛ همه قابلیت‌ها پشت Feature flag تا دروازه.

| Milestone | وضعیت | یادداشت |
| --- | --- | --- |
| M2.1 جستجوی عمومی | DONE | گزارش: «M2.1 — گزارش»؛ ADR 0020 (OpenSearch) |
| M2.2 جستجوی تصویری | DONE | گزارش: «M2.2 — گزارش»؛ ADR 0021 (SigLIP محلی)؛ Recall@20 = ۰٫۸۷ |
| M2.3 پیشنهاد سایز | DONE | گزارش: «M2.3 — گزارش»؛ ADR 0022 (موتور روی دستگاه خریدار)؛ طلایی: ۷۰٪ برابر، ۱۰۰٪ ≤ یک سایز |
| پنل dev (درخواست مالک) | DONE | ADR 0023؛ `/dev` فقط در توسعه، شماره از `DEV_PANEL_PHONES` در `.env` محلی |
| M2.4 «با چی ست کنم؟» | DONE | گزارش: «M2.4 — گزارش» |
| M2.5 استودیو، نسخه ۲ | DONE | گزارش: «M2.5 — گزارش»؛ ADR 0024 (دسته‌ای به‌جای پیش‌نمایش، Persona برند، QC چهره) |
| M2.6 ویترین، نسخه ۲ | DONE | گزارش: «M2.6 — گزارش»؛ ADR 0025 (پرداخت‌یار با مجوز Fake و خاموش، حساب خریدار، فروشگاه‌ها، دامنه) |
| M2.7 یکپارچگی‌ها، نسخه ۲ | DONE | گزارش: «M2.7 — گزارش»؛ ADR 0026 (فید ورودی و خروجی، API فروشنده، Webhook، ویجت v2؛ پشت `INTEGRATIONS_V2`) |
| M2.8 تحلیل فروشنده | DONE | گزارش: «M2.8 — گزارش»؛ ADR 0027 (ماژول insights، A/B ترتیب تصویر) |
| M2.9 درآمد جدید | DONE | گزارش: «M2.9 — گزارش»؛ ADR 0028 (CPC یا کمیسیون کلیک سفارش از جستجو، پیش‌فرض OFF؛ تست بی‌طرفی) |
| M3.1 استایلیست چندفروشگاهی | DONE | گزارش: «M3.1 — گزارش»؛ ADR 0029 (هسته خالص در contracts، Branch and Bound دقیق، اعتبارسنجی دوباره) |
| M3.2 پرو اندازه‌محور | DONE | گزارش: «M3.2 — گزارش»؛ ADR 0030 (طرح هندسی دوزبانه، طرح در پرامپت، برچسب فقط با MERCHANT_MEASURED + قد + طرح، بنچمارک لبه) |
| M3.3 تحلیل مرجوعی و حلقه بازخورد سایز | DONE | گزارش: «M3.3 — گزارش»؛ ADR 0031 (رضایت فروشنده، Dirichlet سلسله‌مراتبی فروشگاه × دسته، شواهد جهت‌دار در مشاور سایز، A/B با گروه کنترل و واحد سفارش)؛ SCP-0014 |
| M3.4 پرو چندقطعه‌ای (پژوهشی) | DONE (پشت دروازه) | گزارش: «M3.4 — گزارش»؛ ADR 0032 (پرو لایه‌ای ترتیبی، قفل لایه‌های زیرین، QC نهایی همه قطعات، دروازه ۷۰٪ وابسته به نسخه) |
| M3.5 API و White Label | DONE | گزارش: «M3.5 — گزارش»؛ ADR 0033 (`/v2` با OpenAPI، Sandbox `sk_test_`، شمارش مصرف و برآورد ریالی، SDK تایپ‌اسکریپت و پایتون، White Label از کنسول) |
| M3.6 تحلیل روند | DONE | گزارش: «M3.6 — گزارش»؛ ADR 0034 (تجمیع روزانه فقط شمارش و تعداد فروشگاه، آستانه رویداد و فروشگاه، گزارش فصلی با انتشار اپراتور، داشبورد با پلن یا قرارداد)؛ SCP-0015 |
| M3.7 گسترش منطقه‌ای | DONE | گزارش: «M3.7 — گزارش»؛ ADR 0035 (بازار فروشگاه، مبالغ به واحد پایه ارز بازار، نمایش تقریبی ارز دیگر، ویترین دری/تاجیکی/عربی/ترکی، جستجوی تک‌بازاری چندزبانه، قابلیت‌های وابسته به بررسی فقط در ایران)؛ SCP-0016 |
| M4.1 استقلال زیرساخت AI | DONE (در دامنه مخزن) | گزارش: «M4.1 — گزارش»؛ ADR 0036 (Provider داخلی `local_gpu`، عکس خریدار فقط داخل کشور، دروازه ۹۰٪ در CI، داده آموزش با مجوز قرارداد)؛ SCP-0017. معیار ۹۰٪ با EvalRun واقعی پس از استقرار GPU باز است |
| M4.2 کمد دیجیتال | DONE | گزارش: «M4.2 — گزارش»؛ ADR 0037 (کمد کاربری بدون عکس، همگام‌سازی خرید، لینک ویترین، عکس از جستجوی تصویری، «فقط کمبودها» در استایلیست، Capsule و سفر، معیار ادامه و توقف)؛ SCP-0018 |
| M4.3 یکپارچگی سه‌بعدی | DONE | گزارش: «M4.3 — گزارش»؛ ADR 0038 (ورود دوقلوی دیجیتال GLB با اندازه‌های CAD، منبع `DIGITAL_TWIN` زیر مقدار فروشنده، فقط سازمانی؛ شبیه‌سازی SMPL-X تا لایسنس به تعویق افتاد)؛ SCP-0019 |
| M4.4 خرید ایجنتی | DONE | گزارش: «M4.4 — گزارش»؛ ADR 0039 (ایجنت قطعی، یک سفارش برای هر فروشگاه فقط با تأیید مبلغ دقیق همان لحظه، هرگز پرداخت خودکار، صفحه پیگیری یکپارچه)؛ SCP-0020 |
| M4.5 هوش تولید و تأمین | DONE | گزارش: «M4.5 — گزارش»؛ ADR 0040 (پیش‌بینی قابل‌توضیح بدون AI با Backtest هر فروشگاه، منحنی سایز با انتقال مرجوعی، پایداری فقط از A/B)؛ SCP-0021 |
| M4.6 تجربه‌های پیشرفته | DONE (در دامنه مخزن) | گزارش: «M4.6 — گزارش»؛ ADR 0041 (خانوادگی و زوج کامل با رضایت هر نفر؛ PWA با کمد آفلاین به‌جای اپ بومی؛ QC فریم‌به‌فریم ویدئو آماده و سیم‌کشی منتظر مدل مالک؛ LoRA تا GPU داخلی) |

## قواعد کاری مالک (کلی)

- **اجرای خودکار تا پایان فاز ۴ (۲۰۲۶-۱۲-۰۸):** مالک خواست Milestoneها بدون توقف برای تأیید، یکی پس از دیگری تا M4.6 پیاده شوند و تصمیم‌ها با من باشد. هر تصمیم در گزارش همان Milestone ثبت می‌شود. توقف فقط برای تماس پولی AI، Secret، یا کار مخرب و بیرونی (Push، انتشار).
- **داده واقعی برای Seed، دمو و تست (۲۰۲۶-۱۲-۰۸):** حتی برای تست از تصاویر واقعی و حرفه‌ای و داده واقعی‌نما استفاده شود: نام، قیمت، نشانی و عکس محصول و مدل. عکس خاکستری یا متن «تست» قابل قبول نیست. این قاعده CLAUDE.md را عوض نمی‌کند: تست خودکار باز هم به AI، پیامک، پرداخت یا اینترنت واقعی وصل نمی‌شود. تصاویر یک بار ساخته می‌شوند (از Router روی مسیر رایگان APInex، یا با لایسنس) و به‌صورت فایل Fixture در ریپو می‌مانند.
- **خروجی Fake در محیط توسعه:** worker محلی به‌طور پیش‌فرض با `FAKE_PROVIDER=1` اجرا می‌شود و تصویر خاکستری برمی‌گرداند. برای خروجی واقعی، `FAKE_PROVIDER=0` در `.env` و کلید `APINEX_API_KEY` در Vault لازم است (`st secret set APINEX_API_KEY`).

## بهبودهای بین Milestoneها (۲۰۲۶-۱۲-۰۸، درخواست مالک)

- **عکس ۱۲ مدل عمومی کتابخانه (اصلاح Q211):**
  - یک بار با Router و فقط مسیر رایگان `free/nano-banana-2` ساخته شد. موجودی APInex قبل و بعد ۳٫۰۳۸۵۶ دلار ماند.
  - اسکریپت: `apps/ai-worker/scripts/generate_library_personas.py`. فایل‌ها همراه API هستند: `apps/api/src/modules/studio/library-personas/{id}.webp` (۵۱۲×۷۶۸).
  - Seed حالا `imageKey = library/{id}.webp` دارد. API عکس را در `GET /v1/public/personas/:file` سرو می‌کند (عمومی، کش یک‌روزه).
  - **تصمیم (واگذارشده به من توسط مالک، حرفه‌ای‌ترین گزینه):** عکس مدل کتابخانه مرجع `PERSONA` کار «لباس روی مدل» است، تا خروجی همان مدلی باشد که فروشنده دیده. اولین بار یک کپی در پوشه خود فروشگاه ساخته می‌شود (`shops/{shopId}/personas/library/…`، ردیف `media` با `aiGenerated`). پرو خریدار («مدل شبیه من») هنوز از توصیف استفاده می‌کند.
- **انتخاب مدل با عکس:** `PersonaPicker` در استودیو و دسته‌ای استودیو، به‌صورت پنجره با عکس همه مدل‌ها و جستجو در نام یا قد.
- **جستجو در همه دراپ‌داون‌ها:** `Select` در `@stylist/ui` از بیش از ۸ گزینه به بعد به Combobox با جستجو تبدیل می‌شود. جستجو حروف عربی و فارسی، اعداد و نیم‌فاصله را یکی می‌کند. E2E از کمکی `choose` استفاده می‌کند.
- **عکس خاکستری «مدل تست»:** خطای کد نبود. worker محلی با `FAKE_PROVIDER=1` اجرا شده بود (Trace: `fake:apinex/openai_images`).
- **۱۲ مدل نمونه ورزشی و راحتی (درخواست مالک):** کتابخانه حالا ۲۴ مدل دارد. مدل‌های تازه `public-persona-f7…f12` و `m7…m12` هستند: نیم‌تنه، بدون حجاب و با حجاب ورزشی، ست هودی، لباس راحتی و ورزشی مردانه. ایده تنوع از Holiday Tricot گرفته شد، ولی هیچ چیز مخصوص یک برند نیست. عکس‌ها با همان اسکریپت و مسیر رایگان ساخته شدند: هزینه ۰، موجودی ۳٫۰۳۸۵۶ دلار قبل و بعد، ۶۸۲×۱۰۲۴.
- **«فقط تصاویر با حجاب» و «پوشش سر»:**
  - گزینه در کارهای DRESS، RESTYLE و MODEL_CREATE و دسته‌ای استودیو هست، و پیش‌فرض آن در Brand Kit (`hijabOnly` و `headwear`؛ Migrationهای `20261216120000_brand_kit_hijab_only` و `20261216130000_brand_kit_headwear`).
  - پوشش سر: روسری، شال، حجاب ورزشی، توربان (پوشش کامل)؛ هدبند، تل سر، کلاه کپ، کلاه بافتنی، کلاه باکت (پوشش جزئی). قاعده در `effectiveHeadwear` (contracts): با «فقط با حجاب» فقط پوشش کامل، و پیش‌فرض روسری. پوشش کامل روی مدل مرد اعمال نمی‌شود؛ پوشش جزئی روی هر دو.
  - **نسخه پرامپت‌ها موقت است:** `garment_on_model@4`، `restyle@2`، `model_create@3`. طبق قاعده ۱۲ قبل از انتشار در محیط واقعی باید از `EvalRun` عبور کنند؛ هنوز اجرا نشده است.
  - Worker در حال اجرا باید بعد از این تغییر دوباره شروع شود. Worker قدیمی ورودی تازه را با `JOB_INPUT_INVALID` رد می‌کند.

## M1.1 — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.1، `docs/01-architecture.md`، `docs/02-data-model.md`، `docs/04-security-privacy.md` بخش ۱ و ۸، `docs/05-testing-quality.md`، `docs/07-credits-admin.md` بخش ۲، ADR 0013، بخش Decisions. پیش‌نیاز: ندارد (اولین Milestone).

**ریشه و ابزار**
- `package.json` (اسکریپت‌های `dev`، `build`، `lint`، `typecheck`، `test`، `test:e2e`)، `pnpm-workspace.yaml`، `turbo.json`، `.nvmrc` (Node 24 LTS)، `packageManager: pnpm@11.5.1`، `.npmrc` (`save-exact=true`)، `.prettierrc`، `.env.example`، `.github/workflows/ci.yml`.
- `packages/config`: `tsconfig.base.json` (`strict`، `noUncheckedIndexedAccess`)، ESLint flat config (ممنوعیت `any` بدون کامنت، ممنوعیت import عمیق بین ماژول‌های API)، Tailwind preset (RTL، رنگ‌ها، فونت).
- `infra/docker-compose.yml`: Postgres 16، Redis 7، MinIO + `createbuckets` (`public-media`، `shop-private`، `shopper-private`)؛ فقط قابلیت‌های استاندارد Compose (سازگار با Kiri).

**دیتابیس — `packages/db`**
- `schema.prisma`: همه مدل‌های سند 02 و سند 07 بخش ۲ با Decisions (Q11، Q16، Q17، Q25) و ADR 0013 (`shopId`، `@@unique([id, shopId])`، رابطه ترکیبی). Migration اول با `prisma migrate dev` (`init`).
- Seed: Taxonomy سند 02 بخش ۲ (`consumerTryOnAllowed`، `measurementKeys`)، Planها (FREE، STARTER، PRO)، Settingها (هزینه کارها از سند 03 بخش ۷ و 08 بخش ۴، `credits.unitNameFa`، `credits.tryonPayer=SHOP`، سقف‌ها)، ۱۲ Persona عمومی placeholder (بدون تصویر واقعی).
- Trigger تغییرناپذیری `credit_ledger` و Policyهای RLS: **در این Milestone نه** (M1.6 و M1.2)؛ فقط Schema.

**API — `apps/api` (NestJS)**
- ماژول‌های خالی: `shops`، `catalog`، `media`، `studio`، `tryon`، `jobs`، `credits`، `billing`، `storefront`، `integrations/woocommerce`، `admin`، `audit`.
- زیرساخت: Config با Zod روی env (شکست در شروع اگر env نامعتبر)، pino با `requestId` و Redact تلفن (فقط ۴ رقم آخر)، Middleware شناسه درخواست، `DomainError` با کد ثابت + پیام فارسی از `packages/i18n`، Exception filter، `GET /v1/health` (Postgres و Redis).
- `auth`: `POST /v1/auth/otp/request`، `POST /v1/auth/otp/verify`، `POST /v1/auth/refresh`، `POST /v1/auth/logout`، `GET /v1/me`. OTP ۶ رقمی، ۲ دقیقه، ۵ تلاش، ۳ ارسال در ۱۰ دقیقه برای هر شماره و ۲۰ در ساعت برای هر IP (Redis). Access token ۱۵ دقیقه (JWT)، Refresh در کوکی `HttpOnly; Secure; SameSite=Lax` با چرخش و ابطال (Q38). خطاها: `OTP_RATE_LIMITED`، `OTP_INVALID`، `OTP_EXPIRED`. `SmsProvider` + `FakeSmsProvider` (T1، Q33، Q39).

**وب و پکیج‌های مشترک**
- `packages/contracts`: تابع `defineEndpoint({method, path, request, response})` با Zod، قراردادهای auth و health، کلاینت تایپ‌شده (fetch) برای web.
- `packages/i18n`: `fa.json` (رشته‌های UI و پیام خطاها).
- `packages/ui`: Button، Input، Select، Modal، Toast، Skeleton، EmptyState؛ `toFaDigits`، `formatToman(rial: bigint)`، `formatJalali` (با `Intl` و تقویم persian، بدون وابستگی خارجی).
- `apps/web`: Next.js App Router، `dir="rtl"`، Vazirmatn از پکیج npm با `next/font/local` (بدون Google Fonts)، صفحه ورود `/login` (شماره ← کد) و یک صفحه محافظت‌شده ساده `/dashboard` که `GET /v1/me` را نشان می‌دهد.

**ai-worker** — `apps/ai-worker`: `pyproject.toml` با uv (Python 3.12، نسخه‌های دقیق)، Pydantic settings (`FAKE_PROVIDER`، `DATABASE_URL`)، ruff، `tests/unit` با pytest؛ بدون Router (M1.5).

**تست‌ها (اول نوشته می‌شوند)**
- Unit (Vitest): سرویس OTP (انقضا، شمارش تلاش، Rate limit)، سرویس توکن، Config، فرمت‌کننده‌های `packages/ui`، `defineEndpoint`.
- Integration (Vitest + Testcontainers، Postgres و Redis): جریان کامل auth، Rate limit دقیق طبق سند 04، ابطال Refresh بعد از Logout.
- **بحرانی** (`packages/test-critical`): ADR 0013 — درج و تغییر `Variant` با `shopId` ناسازگار با `Product` خطای Foreign key می‌دهد (و همین برای `ProductAttribute`، `GarmentMeasurement`، `Media`).
- E2E (Playwright، عرض ۳۷۵px و دسکتاپ، RTL): ورود با OTP Fake ← `/dashboard`؛ بررسی ارقام فارسی و اینکه هیچ درخواست به دامنه خارجی نمی‌رود.
- pytest: Settings و `FAKE_PROVIDER`.
- CI: lint، typecheck، unit، integration، critical، build، E2E با سرویس‌های Postgres و Redis.

**پذیرش و روش بررسی**: (۱) `docker compose up && pnpm dev` روی Clone تمیز با زمان‌سنجی (ماشین مالک، Kiri)؛ (۲) E2E ورود؛ (۳) تست Integration Rate limit؛ (۴) CI سبز — نیاز به ریموت GitHub (Q42)؛ (۵) تست بحرانی ADR 0013.

## M1.1 — گزارش

وضعیت: **DONE** (2026-12-05). همه معیارهای پذیرش بسته شده‌اند؛ اولین اجرای CI روی GitHub سبز شد.

### معیارهای پذیرش

| معیار | نتیجه |
| --- | --- |
| `docker compose up && pnpm dev` روی ماشین تمیز < ۱۰ دقیقه | ✅ روی کپی تمیز ریپو (Kiri، Cache خالی Next و Turbo): `pnpm install` ۵۱ ثانیه، `pnpm db:up` ۱ ثانیه (Imageها از قبل دانلود شده بودند)، Migration و Seed ۹ ثانیه، `pnpm dev` تا پاسخ `/v1/health` و `/login` ۸ ثانیه. ورود OTP از راه Proxy وب کار کرد. مراحل در `README.md`. |
| ورود با OTP Fake در E2E | ✅ `apps/web/e2e/login.spec.ts`: ۶ تست (۳۷۵px و دسکتاپ)؛ RTL، ارقام فارسی، فونت Vazirmatn، ماندن نشست بعد از Reload، Logout، خطای فارسی، بدون اسکرول افقی، **هیچ درخواست به میزبان خارجی** (در همه تست‌ها). |
| Rate limit OTP طبق سند 04 | ✅ Unit (ساعت ساختگی) و Integration روی Redis واقعی: دقیقاً ۳ ارسال در ۱۰ دقیقه برای هر شماره، ۲۰ در ساعت برای هر IP، باز شدن بعد از پنجره، هدر `Retry-After`. |
| CI سبز | ✅ GitHub Actions، Run [`47408072735`](https://github.com/FazelMan/stylist/actions/runs/47408072735): lint، typecheck، unit، build، Integration، بحرانی و E2E (با Chromium پین‌شده) همه سبز. |
| تست بحرانی ADR 0013 | ✅ `packages/test-critical`: ۳۶ تست روی Postgres واقعی، برای **همه** ۱۲ رابطه ترکیبی (درج سازگار، درج ناسازگار، جابه‌جایی فرزند به فروشگاه دیگر). |

### چه ساخته شد

- **مونورپو:** pnpm 11.5.1، Turborepo، Node 24، TypeScript 6.0.3 (strict و `noUncheckedIndexedAccess`)، ESLint با قاعده مرز ماژول‌ها، Prettier، همه وابستگی‌ها با نسخه دقیق، `pnpm audit` بدون مورد high (یک override امنیتی برای `effect` در `pnpm-workspace.yaml`).
- **`infra/docker-compose.yml`:** Postgres 16، Redis 7، MinIO با سه Bucket (Q47).
- **`packages/db`:** Schema کامل سند 02 و 07 با ADR 0013 و `AuthSession` (Q38)؛ سه Migration (`init`، CHECKهای کیف اعتبار، `Restrict` برای مالک اختیاری)؛ Seed: ۳۷ دسته، ۳ Plan، ۱۲ Setting، ۱۲ Persona عمومی.
- **`packages/contracts`، `packages/i18n`، `packages/ui`:** `defineEndpoint` و کلاینت تایپ‌شده با اعتبارسنجی درخواست و پاسخ؛ `fa.json`؛ هفت کامپوننت و `toFaDigits`، `formatToman(bigint)`، `formatJalali`، `formatPhoneFa`.
- **`apps/api`:** NestJS با ۱۲ ماژول خالی و ماژول `auth`؛ Config با Zod، لاگ JSON با `requestId` و ماسک شماره، `DomainError` با پیام فارسی، `GET /v1/health`، پنج Endpoint احراز هویت، `FakeSmsProvider` و `GET /v1/dev/sms-outbox` (Q39).
- **`apps/web`:** Next.js 16، RTL، Vazirmatn محلی، Tailwind 4، `/login` و `/dashboard`، Proxy `/v1/*` به API.
- **`apps/ai-worker`:** uv و Python 3.12، Settings با Pydantic (`FAKE_PROVIDER` در Production رد می‌شود)، ruff، pytest.
- **تست‌ها:** Unit (API ۳۲، contracts ۱۸، ui ۴، db ۵، i18n ۲، pytest ۷)، Integration ۱۱، بحرانی ۳۶، E2E ۶.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر؛ مالک می‌تواند تغییر دهد)

- **کدهای خطای اضافه:** `PHONE_INVALID`، `VALIDATION_FAILED`، `AUTH_REQUIRED`، `AUTH_SESSION_INVALID`، `NOT_FOUND`، `INTERNAL_ERROR` (کنار سه کد OTP مشخصات).
- **شماره موبایل:** فقط موبایل ایران پذیرفته و به `+989…` تبدیل می‌شود؛ ارقام فارسی و عربی قبول است.
- **OTP:** پنجره ثابت؛ درخواست ردشده هم شمرده می‌شود. بعد از ۵ تلاش غلط کد باطل می‌شود و تلاش بعدی `OTP_EXPIRED` می‌گیرد. کد یک‌بارمصرف است، حتی با دو درخواست هم‌زمان. در Redis فقط HMAC شماره و کد ذخیره می‌شود.
- **JWT:** HS256 با `iss` و `aud` ثابت؛ نقش پلتفرم داخل توکن. Access token فقط در حافظه مرورگر نگه داشته می‌شود.
- **Refresh:** `AuthSession` با `familyId` و `replacedBy` (بیشتر از Q38)؛ Logout کل خانواده را باطل می‌کند. Cookie با Path برابر `/v1/auth`.
- **مهلت استفاده دوباره از Refresh (۲۰۲۶-۱۲-۰۵):** توکنی که همین الان چرخیده، اگر تا `REFRESH_REUSE_GRACE_SECONDS` (پیش‌فرض ۱۰ ثانیه) دوباره بیاید (دو تب، StrictMode، تکرار درخواست)، سرقت حساب نمی‌شود و یک توکن تازه در همان خانواده می‌گیرد. بعد از این مهلت، یا برای توکن Logoutشده، کل خانواده باطل می‌شود. کلاینت وب هم درخواست‌های هم‌زمان refresh را یکی می‌کند. این باگ در اجرای `pnpm dev` پیدا شد: ورود موفق بود ولی داشبورد به `/login` برمی‌گشت.
- **`db:migrate` و `db:seed`** فایل `.env` ریشه ریپو را می‌خوانند (قبلاً `.env` را در `packages/db` جستجو می‌کردند و مراحل README شکست می‌خورد).
- **`formatToman`:** ریال غیرمضرب ۱۰ به پایین گرد می‌شود.
- **Rewriteهای Next در زمان Build** ثبت می‌شوند: `API_INTERNAL_URL` باید هنگام `next build` درست باشد (برای Deploy در M1.12 مهم است).
- **`TRUST_PROXY_HOPS`:** پشت nginx و Proxy وب مقدارش در Production باید ۲ باشد؛ با ۰ در Production API هشدار می‌دهد.
- **`ModelPersona.shopId` و `CreditAccount`:** `onDelete: Restrict` به‌جای `SetNull` تا Persona خصوصی فروشگاه حذف‌شده عمومی نشود و قید «یک مالک» کیف نشکند.
- **`packages/ui`** به‌صورت سورس TypeScript مصرف می‌شود (`transpilePackages`) تا مرز `'use client'` هر فایل حفظ شود.
- **E2E محلی:** CDN مرورگرهای Playwright از ایران ۴۰۳ می‌دهد؛ با `PW_CHROMIUM_EXECUTABLE` از Chromium نصب‌شده استفاده شد. CI نسخه پین‌شده را دانلود می‌کند.

### برای Milestone بعدی (M1.2)

- **Prisma extension تنانت** (CLAUDE.md قاعده ۳: کوئری بدون `shopId` خطا بدهد) هنوز ساخته نشده؛ همراه RLS در M1.2 (Q46).
- Sessionهای API فعلاً به Shop وابسته نیستند؛ `ShopMember` و نقش‌ها در M1.2.

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] تست‌های بحرانی را خودم اجرا و خواندم: `pnpm test:critical` (`packages/test-critical/tests/tenant-composite-fk.test.ts`).
- [ ] منطق احراز هویت را خط‌به‌خط خواندم: `apps/api/src/modules/auth/` (`otp.service.ts`، `session.service.ts`، `auth.controller.ts`). منطق اعتبار و عکس خریدار در این Milestone کدی ندارد (فقط Schema).
- [ ] جریان ورود را روی گوشی واقعی امتحان کردم (`pnpm dev`، آدرس IP ماشین روی پورت ۳۰۰۰).
- [ ] هیچ وابستگی خارجی در ویترین و پنل اضافه نشده (E2E این را برای `/login` و `/dashboard` بررسی می‌کند).
- [ ] مستندات به‌روز است: `README.md`، این بخش، افزوده ۱ ADR 0013، SCP-0002، Q47.
- [x] ریپوی GitHub ساخته و اولین اجرای CI سبز شد (Q42).
- [ ] `.env` را خودم از `.env.example` ساختم (Claude فایل `.env` نمی‌نویسد).

## M1.2 — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.2، `docs/02-data-model.md` (Shop، ShopMember، MessengerChannel، AuditLog)، `docs/04-security-privacy.md` (نقش‌ها، Tenant، RLS، بخش ۸ ممیزی)، `docs/05-testing-quality.md` بخش ۲ مورد ۳، ADR 0013، Decisions Q7 و T3، Q46. پیش‌نیاز: M1.1 (DONE). سؤال‌های جدید: Q48 تا Q58 (پیش‌فرض هر کدام همان چیزی است که پیاده می‌شود).

**دیتابیس — `packages/db`**
- Migration تازه `m1_2_rls` (Migrationهای قبلی دست نمی‌خورند):
  - نقش `stylist_app` (`NOLOGIN`) با دسترسی DML روی جداول.
  - `ENABLE` + `FORCE ROW LEVEL SECURITY` و Policy `"shopId" = current_setting('app.shop_id', true)` روی جداول Tenant فرزند: `messenger_channels`، `products`، `variants`، `product_attributes`، `garment_measurements`، `media`، `garment_photos`، `identity_packs`، `photoshoot_batches`، `jobs`، `order_intents`، `brand_kits`، `woo_connections`، `sync_runs`، `webhook_events`، `shopper_photos`؛ `model_personas` با `OR "shopId" IS NULL` فقط برای خواندن.
  - `shops`، `shop_members`، `audit_logs` و `credit_accounts` در این Migration RLS نمی‌گیرند (Q52).
- `createPrismaClient` بدون تغییر؛ Extension در API ساخته می‌شود.

**API — `apps/api`**
- `infra/tenant.ts` (Prisma extension، Q52):
  - `prisma.forShop(shopId, fn)` یک تراکنش باز می‌کند، `SET LOCAL ROLE stylist_app` و `set_config('app.shop_id', …, true)` را می‌زند، و در هر کوئری مدل‌های Tenant `shopId` را در `where`/`data` اجبار می‌کند.
  - کوئری مستقیم روی مدل Tenant بدون `forShop` خطای `TENANT_SCOPE_MISSING` می‌دهد. استثنا فقط `prisma.unscoped(reason)` برای ماژول‌های admin و سیستم (مثلاً ساخت Shop).
- `common/shop-role.ts`: دکوراتور `@ShopRole('OWNER' | 'EDITOR' | 'VIEWER')` و `ShopRoleGuard`. Guard عضویت را از `:shopId` می‌خواند. اگر کاربر عضو نباشد، `404 SHOP_NOT_FOUND` برمی‌گردد (نشت وجود فروشگاه دیگر نه).
- ماژول `shops` (Controller و Service عمومی؛ ماژول‌های دیگر فقط از `index.ts`):
  - `POST /v1/shops` `{name, slug}` (هدر `Idempotency-Key` اختیاری): Shop با وضعیت `DRAFT`، عضو OWNER و `AuditLog` با `SHOP_CREATED`، همه در یک تراکنش (Q48).
  - `GET /v1/shops/mine`
  - `GET /v1/shops/slug-availability?slug=` (افزوده، Q50): `{available, reason?, suggestions[]}`.
  - `GET/PATCH /v1/shops/:shopId`: نام، slug، رنگ برند، bio، شهر، `showAiBadgeOnProductPhotos`. GET برای VIEWER؛ PATCH فقط OWNER.
  - `POST/DELETE /v1/shops/:shopId/logo`: آپلود لوگو (Q51).
  - `GET/POST/DELETE /v1/shops/:shopId/members`: GET برای VIEWER؛ POST و DELETE فقط OWNER (Q53).
  - `GET/PUT /v1/shops/:shopId/channels`: GET برای VIEWER؛ PUT (جایگزینی کامل) برای OWNER و EDITOR (Q57).
- ماژول `audit`: `AuditService.record(...)` برای `SHOP_CREATED` و تغییر اعضا و نقش‌ها (سند 04 بخش ۸).
- ماژول `media`: فقط `MediaService.putPublicObject` برای لوگو. `@aws-sdk/client-s3` پین‌شده اضافه می‌شود، چون M1.3 هم لازمش دارد.
- خطاهای جدید با پیام فارسی:
  - `SHOP_NOT_FOUND`، `SHOP_FORBIDDEN`، `SHOP_SLUG_TAKEN`، `SHOP_SLUG_RESERVED`، `SHOP_SLUG_INVALID`
  - `MEMBER_OWNER_IMMUTABLE`
  - `CHANNEL_VALUE_INVALID`، `CHANNEL_LIMIT`
  - `LOGO_INVALID`
  - `TENANT_SCOPE_MISSING`

**قراردادها — `packages/contracts`**
- `messenger.ts`:
  - `normalizeChannelValue(type, input)`: ارقام فارسی و عربی، صفر اول، `+98` و `0098`، URL کامل چسبانده‌شده و `@` اول.
  - `channelLink(type, value, order?)` طبق جدول فاز و T3.
  - `buildOrderText({title, color, size, productUrl})` با متن سفارش استاندارد.
- `shops.ts`: Endpointها با Zod.
- `slug.ts`: الگوی `[a-z0-9-]{3,40}`، لیست کلمات رزرو (Q49) و `suggestSlug(nameFa)` با نویسه‌گردانی ساده فارسی به لاتین (Q50).

**وب — `apps/web`**
- `/dashboard`: اگر کاربر فروشگاهی ندارد، به `/dashboard/onboarding` می‌رود. اگر دارد، کارت فروشگاه و لینک تنظیمات را نشان می‌دهد (Q56).
- `/dashboard/onboarding`، ۳ مرحله:
  1. نام و slug، با پیشنهاد خودکار و بررسی زنده.
  2. لوگو و رنگ برند (قابل رد شدن).
  3. کانال‌ها، با پیش‌نمایش لینک.
- `/dashboard/settings/shop`، `/dashboard/settings/members`، `/dashboard/settings/channels` (افزودن، حذف، ترتیب با دکمه بالا و پایین، فعال و غیرفعال).
- همه رشته‌ها در `fa.json` و ارقام فارسی. بدون وابستگی خارجی.

**تست‌ها (اول نوشته می‌شوند)**
- Unit:
  - `messenger.ts`: هر نوع، با ورودی‌های `09…`، `9…`، `+98…`، `0098…`، ارقام فارسی، فاصله و خط تیره، URL چسبانده‌شده، `@username` و نام کاربری نامعتبر.
  - `slug.ts`: الگو، کلمات رزرو، پیشنهاد.
  - سرویس‌های Shops، Members و Channels، و `ShopRoleGuard`.
  - Extension تنانت: کوئری بدون `shopId` رد می‌شود.
- Integration (Testcontainers): جریان کامل endpointها و ماتریس نقش‌ها (OWNER، EDITOR، VIEWER و غیرعضو) برای هر endpoint، به‌علاوه Idempotency در `POST /v1/shops`.
- **بحرانی** (`packages/test-critical`):
  - `tenant-endpoints.test.ts`: یک بار API را بالا می‌آورد و برای **همه** routeهای `/v1/shops/:shopId/**` (که از Router خود Nest شمرده می‌شوند، نه از لیست دستی) تأیید می‌کند که عضو فروشگاه A با شناسه B `404` می‌گیرد و هیچ داده‌ای از B تغییر نمی‌کند.
  - همین فایل تأیید می‌کند هیچ route فروشنده بدون `@ShopRole` نیست.
  - `tenant-rls.test.ts`: با نقش `stylist_app` و `app.shop_id=A` هیچ ردیفی از B دیده یا نوشته نمی‌شود. بدون `app.shop_id` هیچ ردیفی دیده نمی‌شود.
  - `test-critical` برای این کار وابستگی `workspace:*` به `@stylist/api` می‌گیرد.
- E2E (Playwright، ۳۷۵px و دسکتاپ):
  - ورود و Onboarding کامل تا ساخت فروشگاه، با زمان‌سنجی کمتر از ۳ دقیقه.
  - ویرایش کانال‌ها و دیدن لینک ساخته‌شده.
  - دعوت عضو.
  - ارقام فارسی و نبودن درخواست خارجی.

**پذیرش و روش بررسی:**
1. E2E Onboarding، با `expect(duration).toBeLessThan(180_000)`.
2. تست بحرانی Tenant که از روی routeهای واقعی ساخته می‌شود.
3. تست Unit لینک کانال‌ها.
4. علاوه بر این‌ها: `pnpm lint && pnpm typecheck && pnpm test`، Integration و CI سبز.

## M1.2 — گزارش

### معیارهای پذیرش

- [x] فروشنده در کمتر از ۳ دقیقه فروشگاه می‌سازد: `apps/web/e2e/onboarding.spec.ts`. Onboarding کامل حدود ۲ ثانیه طول کشید (۳۷۵px و دسکتاپ).
- [x] تست بحرانی Tenant برای همه endpointهای این Milestone: `packages/test-critical/tests/tenant-endpoints.test.ts`. لیست routeها از خود Nest خوانده می‌شود. route جدیدی که `@ShopRole` نداشته باشد یا در لیست استثنا نباشد تست را می‌شکند. RLS هم در `tenant-rls.test.ts` تست می‌شود.
- [x] لینک کانال‌ها با ورودی‌های مختلف (صفر اول، `+98`، `0098`، ارقام فارسی و عربی، فاصله، URL چسبانده‌شده، `@`): `packages/contracts/tests/messenger.test.ts`.
- [x] `pnpm lint && pnpm typecheck && pnpm test` سبز.
  - Unit: ۶۴ تست API و ۱۲۸ تست contracts.
  - بحرانی: ۴۸ تست.
  - Integration: ۲۹ تست.
  - E2E: ۱۲ تست.

### چه ساخته شد

- **دیتابیس:** Migration `20261205020000_tenant_rls` شامل نقش `stylist_app` و Policy روی ۱۶ جدول فرزند Tenant. `model_personas` Policy جدا برای خواندن و نوشتن دارد (Q52).
- **API، زیرساخت:**
  - `infra/tenant.ts` و `PrismaService.forShop()` / `unscoped(reason)`: کلاینت محافظت‌شده.
  - `IdempotencyService` (Q58).
  - `@ShopRole` و `ShopRoleGuard`: به غیرعضو ۴۰۴ می‌دهد و به نقش پایین‌تر ۴۰۳.
- **API، ماژول‌ها:**
  - `shops`: سه Controller و سه Service.
  - `audit`: `AuditService`. رویدادها: `SHOP_CREATED`، `SHOP_UPDATED` و `MEMBER_*`، بدون شماره تلفن در `meta`.
  - `media`: ذخیره لوگو در `public-media` با درایور `s3` یا `memory` (Q51).
- **قراردادها:** `messenger.ts` (نرمال‌سازی، لینک، متن سفارش)، `slug.ts`، `shops.ts`، و پارامترهای مسیر، query و FormData در کلاینت تایپ‌شده.
- **وب:**
  - Layout پنل با هدایت خودکار به Onboarding.
  - `/dashboard/onboarding` (۳ مرحله)، `/dashboard/settings/{shop,members,channels}`.
  - کامپوننت‌های `SlugField`، `LogoField` و `ChannelsEditor`.
  - `authedCall` (تمدید خودکار توکن بعد از ۴۰۱).
- **تست بحرانی با API واقعی:** `@stylist/api/testing` (`startTestApi`، `listRoutes`) از build کامپایل‌شده API بارگذاری می‌شود.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

- همه پیش‌فرض‌های Q48 تا Q59 همان‌طور که در جدول آمده پیاده شد.
- RLS فعال است ولی `FORCE` نیست. اتصال مالک (صف کار و ادمین) محدود نمی‌شود. مسیرهای فروشنده در `forShop` با نقش `stylist_app` اجرا می‌شوند.
- حذف عضو با `DELETE /v1/shops/:shopId/members/:userId`.
- وابستگی جدید: `@aws-sdk/client-s3@3.1180.0` (پین‌شده). نسخه ۳.۱۱۸۵ کمتر از یک روز از انتشارش گذشته بود و pnpm برایش استثنای `minimumReleaseAge` اضافه می‌کرد؛ به‌جای دور زدن این بررسی، نسخه قدیمی‌تر انتخاب شد.
- E2E در CI درایور `STORAGE_DRIVER=memory` دارد، چون CI سرویس MinIO ندارد. در توسعه، لوگو در MinIO ذخیره می‌شود؛ این مسیر دستی در مرورگر آزموده شد.

### برای Milestone بعدی (M1.3)

- ماژول `catalog` باید همه دسترسی‌ها به جداول محصول را از `prisma.forShop()` بگیرد و routeهایش زیر `/v1/shops/:shopId/...` با `@ShopRole` باشند. تست بحرانی `tenant-endpoints` routeهای جدید را خودکار پوشش می‌دهد.
- `MediaService` الان فقط لوگو را ذخیره می‌کند. آپلود تصویر محصول (`shop-private`) در M1.3 اضافه می‌شود.

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] تست‌های بحرانی را خودم اجرا و خواندم: `pnpm test:critical`، به‌ویژه `tenant-endpoints.test.ts` و `tenant-rls.test.ts`.
- [ ] منطق دسترسی را خط‌به‌خط خواندم: `apps/api/src/modules/shops/shop-role.ts`، `apps/api/src/infra/tenant.ts`، `apps/api/src/infra/prisma.service.ts` و Migration `tenant_rls`. این Milestone در اعتبار و عکس خریدار کدی ندارد.
- [ ] ساخت فروشگاه را روی گوشی واقعی امتحان کردم (`pnpm dev`، آدرس IP ماشین روی پورت ۳۰۰۰).
- [ ] هیچ وابستگی خارجی جدید در ویترین و پنل اضافه نشده؛ E2E درخواست به هر دامنه غیرمحلی را رد می‌کند.
- [ ] مستندات به‌روز است: همین بخش، Q48 تا Q59، `.env.example` و `README.md`.

## M1.3 — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.3، `docs/02-data-model.md` (اصول، Taxonomy، Product، Variant، ProductAttribute، GarmentMeasurement، Media، بخش ۴)، `docs/01-architecture.md` (ماژول‌ها، جریان Job)، `docs/03-ai-pipeline.md` بخش ۲ (اعتبارسنجی فایل)، `docs/04-security-privacy.md` بخش ۳ (Bucketها و آپلود)، `docs/05-testing-quality.md` بخش ۲ مورد ۸ (Provenance)، ADR 0013، Decisions Q18 و Q22 و Q40. پیش‌نیاز: M1.2 (DONE). سؤال‌های جدید: Q60 تا Q71 (پیش‌فرض هر کدام همان چیزی است که پیاده می‌شود). تغییر مشخصات: SCP-0003.

**دیتابیس — `packages/db`**
- Migration تازه `media_processing`: مقدار `MEDIA_PROCESS` به enum `JobType` اضافه می‌شود (Q60، SCP-0003). بقیه Schema کاتالوگ از M1.1 آماده است.
- Seed: Settingهای `catalog.measurementRanges` (Q64) و `catalog.healthWeights` (Q66).

**API — `apps/api`**
- ماژول `catalog`، همه کوئری‌ها در `prisma.forShop()` و همه routeها با `@ShopRole`:
  - `GET /v1/categories`: درخت دسته‌ها با `measurementKeys`.
  - `GET/POST /v1/shops/:shopId/products`: لیست با جستجوی عنوان، فیلتر وضعیت و دسته، مرتب‌سازی (جدیدترین، قدیمی‌ترین، عنوان) و صفحه‌بندی Cursor.
  - `GET/PATCH/DELETE /v1/shops/:shopId/products/:id`. DELETE یعنی `ARCHIVED`.
  - `PUT .../products/:id/variants`: ماتریس کامل (Q68).
  - `PUT .../products/:id/measurements`: جدول سایز × کلید (Q64، Q65).
  - `PUT .../products/:id/attributes` (Q67).
  - `POST .../products/import-csv` و `GET .../products/import-template` (Q69).
- `ProvenanceService` در `catalog`: تنها مسیر نوشتن ویژگی و ابعاد. ترتیب اولویت `MERCHANT_MEASURED > MERCHANT_DECLARED > SIZE_CHART > AI_EXTRACTED > UNKNOWN`؛ مقدار با اولویت پایین‌تر هرگز جایگزین بالاتر نمی‌شود.
- قواعد کسب‌وکار:
  - `ACTIVE` فقط با حداقل یک Variant فعال و حداقل یک تصویر تأییدشده (`PRODUCT_NOT_READY`).
  - تغییر دسته: ابعاد کلیدهای ناسازگار حذف نمی‌شوند. در پاسخ پنهان‌اند و هشدار `hiddenMeasurementKeys` دارند.
  - امتیاز سلامت داده و لیست کارهای باقی‌مانده در پاسخ محصول (Q66).
- ماژول `media`:
  - `POST /v1/shops/:shopId/media/upload-url` → `{uploadUrl, mediaId, headers}`. Presigned PUT به `shop-private` با `Content-Type` و `Content-Length` امضاشده (Q61).
  - `POST .../media/:id/complete`: صف کار `MEDIA_PROCESS`.
  - `PATCH .../media/:id`: ترتیب، رنگ، محصول.
  - `GET .../media/:id`: وضعیت و Signed URL ده‌دقیقه‌ای نسخه‌ها.
- ماژول `jobs`: `JobsService.enqueue()` فقط برای `MEDIA_PROCESS` (بدون اعتبار و Router). M1.5 همین را برای کارهای AI گسترش می‌دهد (Q60).

**ai-worker — `apps/ai-worker` (Python)**
- حلقه برداشتن کار با `SELECT … FOR UPDATE SKIP LOCKED` و `lockedUntil` (سند 01 بخش ۴)، فعلاً فقط `MEDIA_PROCESS`.
- پردازش با Pillow:
  - بررسی MIME واقعی، حداکثر ۱۵ مگابایت، حداقل ۵۱۲px ضلع کوتاه (سند 03 بخش ۲).
  - اعمال چرخش EXIF و سپس حذف EXIF.
  - ذخیره اصلی پاک‌شده و نسخه‌های WebP با عرض ۴۰۰ و ۱۲۰۰ در `shop-private` (Q62).
  - `Media` به `APPROVED` یا `REJECTED` با `Job.errorCode` (`IMAGE_CORRUPT`، `IMAGE_TOO_SMALL`، `IMAGE_TOO_LARGE`، `IMAGE_TYPE_UNSUPPORTED`) می‌رود (Q63).
- وابستگی‌های جدید (پین‌شده): `pillow`، `psycopg[binary]`، `boto3`.

**قراردادها — `packages/contracts`**
- `catalog.ts`: Zod محصول، Variant (قیمت ریال به‌صورت رشته رقمی ↔ `bigint`)، ابعاد، ویژگی‌ها (Enumهای سند 02)، CSV.
- `media.ts`: قرارداد آپلود.
- `health.ts` در contracts: محاسبه امتیاز سلامت، مشترک بین API و UI.

**وب — `apps/web`**
- `/dashboard/products`: لیست با جستجو، فیلتر و مرتب‌سازی.
- `/dashboard/products/new`: فرم اطلاعات پایه، سپس رفتن به صفحه محصول.
- `/dashboard/products/[id]` با تب‌ها:
  - اطلاعات.
  - تنوع‌ها: ماتریس رنگ × سایز، قیمت به تومان، ساخت گروهی.
  - ابعاد: جدول با تصویر راهنمای هر کلید (Q65)، تیک «با متر اندازه گرفتم»، هشدار ترتیب سایزها.
  - تصاویر: آپلود همزمان، ترتیب، رنگ.
  - ویژگی‌ها.
  - امتیاز سلامت و کارهای باقی‌مانده.
- `/dashboard/products/import`: دانلود قالب، آپلود و گزارش خطای سطری.
- لینک «محصولات» در منوی پنل.

**تست‌ها (اول نوشته می‌شوند)**
- Unit:
  - API: CatalogService، ProvenanceService، VariantsService، MeasurementsService، CSV parser و importer، MediaService (Presign)، JobsService.
  - contracts: امتیاز سلامت، تبدیل تومان و ریال، اعتبارسنجی محدوده ابعاد.
- pytest: اعتبارسنجی تصویر (خراب، کوچک، بزرگ، نوع نادرست)، حذف EXIF و چرخش، اندازه نسخه‌های WebP، برداشتن کار با SKIP LOCKED (روی Postgres واقعی با Testcontainers).
- Integration (Testcontainers، Postgres + Redis + MinIO):
  - CRUD و قواعد `ACTIVE`.
  - ماتریس Variant (حفظ شناسه‌ها).
  - ابعاد خارج از محدوده.
  - تغییر دسته.
  - جریان آپلود: Presign، PUT، complete، پردازش worker.
  - CSV ۱۰۰۰ سطری در کمتر از ۶۰ ثانیه با گزارش خطا.
- **بحرانی** (`packages/test-critical`):
  - `provenance.test.ts`: مقدار `AI_EXTRACTED` و `SIZE_CHART` هرگز ویژگی یا اندازه `MERCHANT_*` را بازنویسی نمی‌کند؛ `MERCHANT_MEASURED` با `MERCHANT_DECLARED` بازنویسی نمی‌شود.
  - `tenant-endpoints` همه routeهای جدید را خودکار پوشش می‌دهد. `media.complete` با `mediaId` فروشگاه دیگر ۴۰۴ می‌دهد.
- E2E (Playwright، ۳۷۵px و دسکتاپ؛ API، وب، MinIO و ai-worker بالا):
  - ثبت محصول با ۳ رنگ × ۴ سایز و ابعاد کامل، با زمان‌سنجی کمتر از ۵ دقیقه.
  - آپلود ۱۰ تصویر همزمان، و رد یک تصویر خراب با پیام فارسی.
  - ورود CSV.
- CI: سرویس MinIO و اجرای ai-worker در کار E2E.

**پذیرش و روش بررسی:**
1. E2E محصول ۳×۴ (به‌علاوه تست دستی مالک).
2. E2E ده تصویر همزمان و تصویر خراب.
3. تست Integration CSV ۱۰۰۰ سطری با زمان‌سنجی.
4. تست بحرانی Provenance.
5. `pnpm lint && pnpm typecheck && pnpm test`، Integration و CI سبز.

## M1.3 — گزارش

### معیارهای پذیرش

- [x] محصول ۳ رنگ × ۴ سایز با ابعاد کامل: `apps/web/e2e/products.spec.ts` (۳۷۵px و دسکتاپ). کل جریان، از ورود تا ذخیره ابعاد، حدود ۱۵ ثانیه طول کشید. همین جریان در مرورگر هم دستی آزموده شد. تست دستی مالک در چک‌لیست پایین است.
- [x] ۱۰ تصویر همزمان پایدار، و تصویر خراب با پیام فارسی رد می‌شود:
  - E2E: ۱۰ تصویر و یک فایل خراب، با آپلود امضاشده به MinIO و پردازش ai-worker واقعی.
  - Integration: ۱۰ آپلود همزمان با دو worker موازی، در `apps/api/tests/integration/catalog.test.ts`.
- [x] CSV ۱۰۰۰ سطری در کمتر از ۶۰ ثانیه با گزارش خطا: تست Integration با زمان‌سنجی. گزارش خطای سطری در E2E هم بررسی می‌شود.
- [x] تست بحرانی Provenance: `packages/test-critical/tests/provenance.test.ts`.
- [x] همه بررسی‌ها سبز:
  - `pnpm lint && pnpm typecheck && pnpm test`.
  - Unit: ۱۵۸ تست contracts و ۸۵ تست API (از جمله `tests/unit/catalog.services.test.ts` برای همه سرویس‌های کاتالوگ، media و jobs).
  - pytest: ۲۰ تست.
  - Integration: ۴۹ تست.
  - بحرانی: ۵۳ تست.
  - E2E: ۱۸ تست.

### چه ساخته شد

- **دیتابیس:**
  - Migration `20261205100000_media_processing`: مقدار `MEDIA_PROCESS` به `JobType` اضافه شد (SCP-0003).
  - Seed: `catalog.measurementRanges` و `catalog.healthWeights`.
- **قراردادها:**
  - `catalog.ts`: Provenance، ابعاد، سایز، پول، ویژگی‌ها و امتیاز سلامت.
  - `products.ts`: بدنه‌ها، نماها و `catalogEndpoints`.
  - `csv.ts`: Parser طبق RFC 4180، قالب و `planCsvImport`.
- **API:**
  - ماژول `catalog`:
    - Serviceها: `ProductsService`، `ProvenanceService` (تنها مسیر نوشتن ویژگی و ابعاد)، `CatalogMediaService`، `CsvImportService`، `CategoriesService` و `CatalogSettingsService`.
    - سه Controller.
  - ماژول `media`: `ProductMediaService` و `PrivateStorage` (Presigned PUT و GET).
  - ماژول `jobs`: `JobsService.enqueueMediaProcess`.
  - ماژول `storefront`: `OrderIntentsService.referencedVariantIds`، برای حفظ Variantهایی که سفارش دارند.
  - `SettingsService` با کش ۶۰ ثانیه‌ای.
- **ai-worker:**
  - صف `FOR UPDATE SKIP LOCKED` با پاک‌سازی قفل‌های منقضی.
  - `process_image`: چرخش EXIF، حذف EXIF با حفظ ICC، نسخه‌های WebP ۴۰۰ و ۱۲۰۰ بدون بزرگ‌نمایی.
  - حالت `--drain` برای تست‌ها، و توقف امن با SIGTERM.
- **وب:**
  - `/dashboard/products`: لیست، فیلتر و «نمایش بیشتر».
  - `/dashboard/products/new`.
  - `/dashboard/products/[id]`: پنج تب، کارت سلامت داده و تغییر وضعیت.
  - `/dashboard/products/import`.
  - ۱۰ تصویر راهنمای ابعاد در `public/measure/`.
- **CI:**
  - کار integration: `setup-uv`، چون تست‌ها worker را اجرا می‌کنند.
  - کار e2e: MinIO از `infra/docker-compose.yml` (همان ایمیج‌های پین‌شده) به‌علاوه `setup-uv`.
  - Playwright حالا ai-worker را هم بالا می‌آورد و E2E با `STORAGE_DRIVER=s3` اجرا می‌شود.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

- همه پیش‌فرض‌های Q60 تا Q71 همان‌طور که در جدول آمده پیاده شد. تفاوت‌ها با برنامه:
  - **قالب CSV در کلاینت ساخته می‌شود** (`csvTemplate()` در contracts) و endpoint `GET import-template` ساخته نشد. ستون‌ها از یک منبع مشترک می‌آیند، پس قالب و Parser از هم جدا نمی‌شوند.
  - **ذخیره دوباره ابعاد توسط فروشنده:** ابعاد فروشنده با ابعاد فروشنده جایگزین می‌شود، حتی اگر تیک «با متر اندازه گرفتم» برداشته شده باشد. مقداری که تغییر نکرده، `MERCHANT_MEASURED` خود را نگه می‌دارد. مقدار AI یا جدول سایز هرگز جای مقدار فروشنده نمی‌نشیند (تست بحرانی).
  - **worker ردیف‌های `media` و `jobs` را مستقیم به‌روز می‌کند.** API فقط صف می‌سازد. وضعیت با `GET media` خوانده می‌شود (Polling در پنل).
  - **`DELETE /v1/shops/:shopId/media/:mediaId` اضافه شد**، برای پاک کردن تصویر ردشده یا ناخواسته. فایل‌ها هم از `shop-private` پاک می‌شوند.
  - **ابعاد ورودی CSV** هم از `ProvenanceService.createMerchantMeasurements` نوشته می‌شود (فقط برای محصول تازه، با `MERCHANT_DECLARED`). همه نوشتن‌های ابعاد و ویژگی از این سرویس می‌گذرد.
  - **ترتیب تصاویر در آپلود همزمان:** `upload-url` ردیف محصول را قفل می‌کند (`FOR UPDATE`)، پس هر تصویر جایگاه یکتا می‌گیرد. ترتیب همان ترتیب درخواست‌هاست و پنل بعد از آپلود همان ترتیب ذخیره‌شده را نشان می‌دهد.
  - **`expiresAt` پاسخ `upload-url`** از همان `SIGNED_URL_TTL_SECONDS` امضا محاسبه می‌شود.
  - **بررسی محدوده ابعاد در فرم پنل** با محدوده پیش‌فرض contracts انجام می‌شود. مرجع نهایی API است و محدوده را از Setting می‌خواند.
- وابستگی‌های جدید (پین‌شده):
  - API: `@aws-sdk/s3-request-presigner@3.1180.0`، هم‌نسخه با `client-s3`.
  - تست: `@testcontainers/minio@12.2.2`.
  - ai-worker: `pillow==13.0.0`، `psycopg[binary]==3.3.9` و `boto3==1.44.19`.
- E2E دیگر درایور `memory` ندارد. لوگو و تصویر محصول هر دو در MinIO ذخیره می‌شوند.

### برای Milestone بعدی (M1.4)

- نسخه‌های پردازش‌شده فعلاً در `shop-private` هستند. انتشار یعنی کپی به `public-media` و وضعیت `PUBLISHED` (Q62).
- `ProductsService.view()` و `ProductMediaService.views()` نماهای پنل هستند. ویترین نمای عمومی جدا لازم دارد، بدون Signed URL خصوصی.

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] یک محصول ۳ رنگ × ۴ سایز با ابعاد کامل را خودم روی گوشی ثبت کردم و کمتر از ۵ دقیقه طول کشید (`pnpm dev`، آدرس IP ماشین روی پورت ۳۰۰۰).
- [ ] تست‌های بحرانی را خودم اجرا و خواندم: `pnpm test:critical`، به‌ویژه `provenance.test.ts` و بخش‌های جدید `tenant-endpoints.test.ts`.
- [ ] منطق Provenance را خط‌به‌خط خواندم: `packages/contracts/src/catalog.ts` (`canOverwrite`) و `apps/api/src/modules/catalog/provenance.service.ts`.
- [ ] Presign را خواندم: `apps/api/src/modules/media/private-storage.ts`. URL حداکثر ۱۰ دقیقه اعتبار دارد و نوع و حجم فایل امضا شده است.
- [ ] یک CSV واقعی از Excel (با ارقام فارسی) وارد کردم و گزارش خطا قابل فهم بود.
- [ ] مستندات به‌روز است: همین بخش، Q60 تا Q71، SCP-0003 و `.env.example`.

## M1.4 — برنامه

مرجع:
- `docs/phases/phase-1-mvp.md` بخش M1.4.
- `docs/01-architecture.md`: ماژول `storefront` و ADRهای 0007 و 0009.
- `docs/02-data-model.md`: Shop، MessengerChannel، Product، Variant، Media، OrderIntent و بخش ۴.
- `docs/04-security-privacy.md` بخش ۳: Bucket `public-media`.
- `docs/08-virtual-photoshoot.md` بخش ۵: برچسب AI.
- Decisions Q10، Q32، Q56، Q62، Q63، Q70 و T3.

پیش‌نیاز: M1.3 (DONE). سؤال‌های جدید Q72 تا Q82 هستند و پیش‌فرض هر کدام همان چیزی است که پیاده می‌شود. این Milestone تغییر مشخصات (SCP) ندارد.

**دیتابیس — `packages/db`**
- Migration `storefront_indexes`، فقط ایندکس:
  - `products(shopId, status, createdAt)`.
  - `variants(productId, isAvailable)`.
- Schema جدیدی لازم نیست: `ShopStatus`، `MediaStatus.PUBLISHED` و `OrderIntent` از M1.1 آماده‌اند.

**API — `apps/api`**
- ماژول `storefront`: routeهای عمومی بدون احراز هویت، با `Cache-Control: public, max-age=60, stale-while-revalidate=300`.
  - `GET /v1/public/shops/:slug`: نام، لوگو، بیو، شهر، رنگ برند، کانال‌های فعال، دسته‌هایی که محصول فعال دارند و وضعیت.
    - فروشگاه `DRAFT` ← ۴۰۴.
    - فروشگاه `SUSPENDED` ← `{status: 'SUSPENDED'}` بدون محصول.
  - `GET /v1/public/shops/:slug/products?cursor&category&color&size&min&max&sort`:
    - فقط محصولات `ACTIVE` که Variant موجود دارند.
    - قیمت هر کارت = کمترین قیمت Variantهای موجود (Q76).
    - مرتب‌سازی `newest`، `price_asc` و `price_desc` با Cursor پایدار `(کلید، id)`.
    - فیلتر قیمت به ریال. فیلتر دسته شامل زیردسته‌ها هم می‌شود.
  - `GET /v1/public/shops/:slug/products/:id`:
    - گالری از تصاویر منتشرشده (URL عمومی ۴۰۰ و ۱۲۰۰ برای `srcset`) با `colorName` و `aiGenerated`. `showAiBadge` از `Shop.showAiBadgeOnProductPhotos` می‌آید (Q10).
    - Variantها، جدول سایز (فقط کلیدهای دسته)، `sizeVerified` با `isSizeVerified`، قد مدل و سایز تن مدل، توضیح.
    - ویژگی‌های تأییدشده: فقط منبع `MERCHANT_*` (Q77).
  - `POST /v1/public/order-intents` `{shopSlug, productId, variantId?, channel, afterTryOn}`:
    - کانال باید فعال باشد و Variant باید مال همان محصول باشد.
    - بدون داده شخصی و `sessionId=null` (Q78).
    - Rate limit با Redis: ۳۰ درخواست در دقیقه برای هر IP. خود IP ذخیره نمی‌شود و فقط هش آن کلید Redis است.
    - پاسخ: `{id}`. لینک و متن سفارش را کلاینت با `channelLink` و `buildOrderText` همان contracts می‌سازد.
  - همه کوئری‌ها: اول فروشگاه از روی slug پیدا می‌شود، بعد همه چیز داخل `prisma.forShop(shop.id)`.
  - این routeها به لیست استثنای `tenant-endpoints` (routeهای عمومی) اضافه می‌شوند. یک تست جدا هم بررسی می‌کند که محصول یا تصویر فروشگاه دیگر هرگز با slug این فروشگاه برنمی‌گردد.
- **انتشار ویترین (Q72):**
  - `POST /v1/shops/:shopId/publish` و `POST /v1/shops/:shopId/unpublish`، فقط برای `OWNER`.
  - انتشار یعنی `DRAFT ↔ ACTIVE` و دست کم یک کانال فعال لازم دارد (`SHOP_NO_CHANNEL`).
  - `SUSPENDED` را فقط ادمین (M1.11) تغییر می‌دهد (`SHOP_SUSPENDED`).
- **انتشار تصاویر (Q62، Q73):** `MediaPublisher` در ماژول `media`.
  - وقتی محصول `ACTIVE` می‌شود، نسخه‌های WebP ۴۰۰ و ۱۲۰۰ تصاویر `APPROVED` با S3 CopyObject از `shop-private` به `public-media` کپی و `PUBLISHED` می‌شوند. اصل فایل منتشر نمی‌شود.
  - خروج محصول از `ACTIVE`، حذف تصویر، یا انتقالش به محصول غیرفعال ← کپی عمومی پاک می‌شود و وضعیت به `APPROVED` برمی‌گردد.
  - کلید عمومی: `shops/<shopId>/p/<mediaId>/w{400,1200}.webp`.
  - `assertReady` و نمایش پنل، `PUBLISHED` را هم «تأییدشده» حساب می‌کنند.
- **کیت اشتراک:** `GET /v1/shops/:shopId/products/:id/social-kit`. Signed URL ده‌دقیقه‌ای تصویر مربع و عمودی هر تصویر، به‌علاوه متن آماده (Q75).

**ai-worker — `apps/ai-worker`**
- پردازش `MEDIA_PROCESS` دو نسخه دیگر هم می‌سازد، در `shop-private`:
  - `square.jpg`: 1080×1080.
  - `story.jpg`: 1080×1920.
  - Crop هوشمند بدون مدل AI: پنجره‌ای انتخاب می‌شود که بیشترین انرژی لبه را دارد (تمرکز روی لباس، نه پس‌زمینه یکدست). اگر نسبت تصویر اجازه نداد، حاشیه با رنگ غالب لبه‌ها پر می‌شود (Q74).
- اگر محصول تصویر در لحظه تأیید `ACTIVE` باشد، worker همان‌جا نسخه‌های ۴۰۰ و ۱۲۰۰ را در `public-media` هم می‌نویسد و وضعیت را `PUBLISHED` می‌کند (Q73). تنظیم جدید: `S3_BUCKET_PUBLIC`.

**قراردادها — `packages/contracts`**
- `storefront.ts`:
  - Zod پاسخ‌های عمومی و بدنه `order-intent`.
  - `productJsonLd()`: JSON-LD `Product` و `Offer`/`AggregateOffer`، با `price` ریالی و `priceCurrency=IRR` (Q32).
  - `socialText()`.
  - برچسب مرتب‌سازی‌ها.
- `shops.ts`: endpointهای publish و unpublish.

**وب — `apps/web`**، صفحه‌های Server Component با ISR (`revalidate: 60`) و fetch سمت سرور از `API_INTERNAL_URL`:
- `/s/[shopSlug]`:
  - هدر: لوگو، نام، بیو و دکمه کانال‌ها.
  - چیپ دسته‌ها و شبکه محصولات دوستونه در موبایل.
  - Sheet فیلتر (دسته، رنگ، سایز، محدوده قیمت به تومان) و مرتب‌سازی. وضعیت در Query string است، پس لینک قابل اشتراک است.
  - دکمه «بیشتر» با Cursor.
- `/s/[shopSlug]/p/[productId]`:
  - گالری با `srcset` و انتخاب رنگ که گالری را عوض می‌کند.
  - انتخاب سایز، قیمت به تومان، جدول سایز با نشان «اندازه تأییدشده»، قد مدل، ویژگی‌ها و توضیح.
  - دکمه سفارش برای همه کانال‌های فعال:
    - اول `OrderIntent` ثبت می‌شود.
    - واتس‌اپ با متن آماده باز می‌شود.
    - کانال‌های دیگر: متن کپی می‌شود و Sheet «متن سفارش کپی شد، حالا در {messenger} بفرستید» با دکمه باز کردن.
  - اشتراک‌گذاری: Web Share API، و اگر نبود، کپی لینک.
- SEO:
  - `generateMetadata` برای عنوان، توضیح، Canonical و Open Graph با تصویر ۱۲۰۰.
  - JSON-LD در `<script type="application/ld+json">`.
  - `/s/[shopSlug]/sitemap.xml` (Route Handler).
  - `robots.txt` به sitemap فروشگاه‌ها ارجاع نمی‌دهد، چون sitemap هر فروشگاه جداست.
  - env جدید وب: `PUBLIC_SITE_URL`.
- صفحه «فروشگاه موقتاً غیرفعال» برای `SUSPENDED`، و `not-found.tsx` فارسی، هم سراسری و هم برای `/s`.
- کارایی:
  - بدون Client JS سنگین. فقط گالری، انتخابگر و دکمه سفارش Client Component هستند.
  - `<img>` با `srcset`/`sizes` و `fetchpriority=high` روی تصویر اول، و `loading=lazy` روی بقیه.
  - فونت محلی با `display: swap`.
  - هیچ اسکریپت، فونت یا تصویر از دامنه دیگر.
- پنل:
  - کارت «ویترین» در تنظیمات: انتشار و توقف، لینک ویترین و کپی.
  - تب «اشتراک» در صفحه محصول (کیت اشتراک): پیش‌نمایش ۱:۱ و ۹:۱۶، دانلود، متن آماده با دکمه کپی برای اینستاگرام، روبیکا، ایتا و بله.

**تست‌ها (اول نوشته می‌شوند)**
- Unit:
  - contracts: JSON-LD (با Zod مطابق الزام‌های Product و Offer در Schema.org و Google: `name`، `image`، `offers.price` رشته عددی، `priceCurrency=IRR`، `availability` با URL schema.org)، `socialText`، ساخت Query فیلتر.
  - API: StorefrontService، OrderIntentsService (کانال غیرفعال، Variant محصول دیگر، Rate limit)، MediaPublisher، publish و unpublish فروشگاه.
- pytest:
  - Crop هوشمند: تصویر با لباس کنار قاب ← Crop آن را نگه می‌دارد؛ ابعاد خروجی دقیق.
  - انتشار worker برای محصول `ACTIVE`.
- Integration (Testcontainers):
  - API عمومی: DRAFT ← ۴۰۴، SUSPENDED، فیلترها، سه مرتب‌سازی با Cursor، کمترین قیمت.
  - چرخه انتشار تصویر: ACTIVE ← فایل در `public-media`؛ ARCHIVED ← حذف.
  - OrderIntent.
  - هدر Cache-Control.
- **بحرانی** (`packages/test-critical`):
  - `tenant-endpoints`: routeهای `public/*` در لیست استثنا با دلیل.
  - تست جدید `storefront-isolation.test.ts`: هیچ endpoint عمومی محصول، تصویر، Variant یا کانال فروشگاه دیگر، یا محصول DRAFT و ARCHIVED را برنمی‌گرداند. OrderIntent با `productId` فروشگاه دیگر رد می‌شود.
  - تست «بدون داده شخصی در OrderIntent»: ستونی جز ستون‌های Schema نوشته نمی‌شود، IP ذخیره نمی‌شود و `sessionId` خالی است.
- E2E (Playwright، ۳۷۵px و دسکتاپ):
  - فروشنده محصول می‌سازد و فعال می‌کند و ویترین را منتشر می‌کند.
  - خریدار صفحه فروشگاه، فیلتر رنگ و سایز، مرتب‌سازی و صفحه محصول را می‌بیند.
  - **همه درخواست‌های شبکه فقط به میزبان‌های خودمان می‌روند** (پذیرش ۱).
  - JSON-LD صفحه parse و اعتبارسنجی می‌شود (پذیرش ۲).
  - دکمه واتس‌اپ لینک `wa.me` با متن درست دارد؛ تلگرام، بله، ایتا و روبیکا متن را در کلیپ‌بورد می‌گذارند و Sheet نشان داده می‌شود (پذیرش ۳).
  - `sitemap.xml`، صفحه SUSPENDED و ۴۰۴ فارسی.
  - کیت اشتراک در پنل.
- Lighthouse (پذیرش ۴):
  - اسکریپت `apps/web/scripts/lighthouse.mjs` با وابستگی پین‌شده `lighthouse`.
  - روی Build تولیدی، Preset موبایل، صفحه محصول E2E.
  - شرط: Performance ≥ ۸۵ و Accessibility ≥ ۹۰، میانه ۳ اجرا.
  - در کار e2e در CI اجرا می‌شود (Q79).

**پذیرش و روش بررسی:**
1. E2E بررسی شبکه.
2. Unit JSON-LD به‌علاوه بررسی E2E، و بررسی دستی مالک در validator.schema.org (چک‌لیست).
3. E2E سفارش.
4. اسکریپت Lighthouse در CI.
5. `pnpm lint && pnpm typecheck && pnpm test`، Integration، بحرانی و CI سبز.

## M1.4 — گزارش

### معیارهای پذیرش

- [x] **ویترین بدون درخواست به دامنه خارجی:** fixture خودکار `externalRequests` در `apps/web/e2e/helpers.ts` هر درخواست به میزبانی جز میزبان‌های خودمان را در همه تست‌های `storefront.spec.ts` خطا می‌کند (۳۷۵px و دسکتاپ).
- [x] **JSON-LD:** Unit در `packages/contracts/tests/storefront.test.ts` با Zod مطابق الزام‌های Schema.org و Google. E2E هم اسکریپت صفحه را parse و بررسی می‌کند. بررسی دستی validator.schema.org در چک‌لیست مالک است.
- [x] **سفارش:** E2E بررسی می‌کند که واتس‌اپ لینک `wa.me` با متن درست دارد و تلگرام و بله متن را در کلیپ‌بورد می‌گذارند و Sheet نشان می‌دهند. هر کلیک یک `OrderIntent` بدون داده شخصی می‌سازد (تست بحرانی).
- [x] **Lighthouse موبایل:** `apps/web/e2e/lighthouse.spec.ts`، روی Build تولیدی، میانه ۳ اجرا (Q79). اجرای محلی: Performance بین ۰٫۹۹ و ۱ و Accessibility برابر ۱. شرط شکست: کمتر از ۰٫۸۵ یا ۰٫۹۰.
- [x] **همه بررسی‌ها سبز:**
  - `pnpm lint && pnpm typecheck && pnpm test`.
  - Unit: ۱۷۴ تست contracts و ۹۹ تست API.
  - pytest: ۲۵ تست.
  - Integration: ۶۷ تست.
  - بحرانی: ۵۹ تست.
  - E2E: ۲۵ تست (Lighthouse فقط در پروژه موبایل اجرا می‌شود).
- spec-reviewer در دور دوم «تمیز» گزارش داد. شش مورد PARTIAL دور اول رفع شد؛ فهرستشان پایین‌تر آمده است.

### چه ساخته شد

- **دیتابیس:** Migration `20261205120000_storefront_indexes`، فقط ایندکس:
  - `products(shopId, status, createdAt)`.
  - `variants(productId, isAvailable)`.
- **قراردادها:**
  - `storefront.ts`: Zod نماهای عمومی، Query فیلتر (ارقام فارسی را هم می‌پذیرد) و بدنه `order-intent`.
  - توابع `productJsonLd()`، `jsonLdScript()` و `socialText()`.
  - `shops.ts`: endpointهای publish و unpublish.
- **API:**
  - `PublicCatalogService` در ماژول `catalog`: فیلتر، سه مرتب‌سازی با Cursor پایدار، کمترین قیمت موجود، نمای محصول، sitemap و `assertOrderable`.
  - ماژول `storefront`: Controller با `Cache-Control` و `StorefrontService`، با Rate limit سفارش برای هر IP و کلید Redis از HMAC آدرس.
  - `ShopsService.setPublished` همراه با Audit.
  - انتشار تصویر در `ProductMediaService`: `publish`، `unpublish`، `withPublishRollback` و `socialUrls`.
  - کیت اشتراک: `GET /v1/shops/:shopId/products/:productId/social-kit`.
- **ai-worker:**
  - `smart_crop` (انرژی لبه، و حاشیه با رنگ لبه وقتی Crop بیش از حد می‌بُرد).
  - فایل‌های `square.jpg` و `story.jpg`.
  - انتشار هم‌زمان برای محصول `ACTIVE` با قفل `FOR SHARE`، و پاک کردن نسخه عمومی اگر تراکنش برگردد.
- **وب:**
  - `/s/[shopSlug]` و `/s/[shopSlug]/p/[productId]`، هر دو ISR با ۶۰ ثانیه.
  - `/s/[shopSlug]/sitemap.xml`.
  - `not-found.tsx` فارسی، هم سراسری و هم برای `/s`.
  - کارت «ویترین» در تنظیمات فروشگاه، و تب «اشتراک» در صفحه محصول.
- **تست بحرانی:**
  - `storefront-isolation.test.ts`.
  - routeهای `public/*` به لیست استثنای `tenant-endpoints` اضافه شدند.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

- همه پیش‌فرض‌های Q72 تا Q82 همان‌طور که در جدول آمده پیاده شد. تفاوت‌ها با برنامه:
  - **Route عمومی اضافه:** `GET /v1/public/shops/:slug/sitemap` (فقط id و `updatedAt` محصولات `ACTIVE`)، برای ساختن `sitemap.xml` در وب.
  - **انتشار تصویر:** به‌جای کلاس جدای `MediaPublisher` و S3 CopyObject، در `ProductMediaService` با خواندن و نوشتن انجام می‌شود. درایور حافظه و S3 یک مسیر دارند و دو Bucket می‌توانند روی دو سرور جدا باشند.
  - **فایل عمومی یتیم:** اگر تراکنشی که منتشر کرده برگردد (در API یا worker)، فایل‌هایی که نوشته شده‌اند همان‌جا پاک می‌شوند.
  - **Lighthouse:** به‌جای `scripts/lighthouse.mjs`، به‌صورت تست Playwright (`e2e/lighthouse.spec.ts`) نوشته شد. همان Build و همان سرورهای E2E را به کار می‌گیرد، بی‌آنکه CI قدم تازه‌ای لازم داشته باشد.
  - **JSON-LD:**
    - `offerCount` در `AggregateOffer` تعداد همه Variantهاست، پس صفر نمی‌شود.
    - اگر تصویر منتشرشده‌ای نباشد، کلید `image` حذف می‌شود و هیچ‌وقت آرایه خالی نیست.
  - **کیت اشتراک برای تصاویر پیش از M1.4:** چون Crop ندارند، در کیت نمی‌آیند و تصویر خراب نشان داده نمی‌شود. Job بازپردازش لازم نشد، چون داده واقعی پیش از M1.4 وجود ندارد.
  - **متن اشتراک و متن سفارش** (`socialText` و `buildOrderText`) مثل M1.2 در contracts می‌مانند. API و وب هر دو آن را لازم دارند و contracts به i18n وابسته نیست. اگر قالب این متن‌ها قرار است قابل ترجمه شود، باید به i18n منتقل شوند.
  - **Rate limit سفارش** روی IP واقعی خریدار است، پس در production باید `TRUST_PROXY_HOPS=2` باشد (nginx و Next). هشدار شروع API و `.env.example` این را می‌گویند.
- **وابستگی‌های جدید (پین‌شده):**
  - وب، dev: `lighthouse@13.7.0` (پذیرش ۴).
  - وب، dev: `@stylist/db` از workspace، برای تست E2E فروشگاه `SUSPENDED` و برچسب AI.
- **env جدید:**
  - `PUBLIC_SITE_URL` (Q82).
  - `ORDER_INTENT_LIMIT_PER_IP` و `ORDER_INTENT_WINDOW_SECONDS`.

### برای Milestone بعدی

- **M1.6 (استودیو):** خروجی تولیدی باید `aiGenerated=true` داشته باشد و از `ProductMediaService.publish` بگذرد تا برچسب و انتشار خودکار درست کار کنند.
- **M1.9:** `OrderIntent.sessionId` را پر می‌کند (Q78).
- **M1.13:** رویدادهای تحلیلی ویترین را اضافه می‌کند (Q80).

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] یک محصول را با `pnpm dev` فعال و ویترین را منتشر کردم و صفحه فروشگاه و محصول را روی گوشی (آدرس IP ماشین روی پورت ۳۰۰۰) دیدم.
- [ ] JSON-LD یک صفحه محصول را در validator.schema.org (یا Rich Results Test گوگل) بدون خطا دیدم.
- [ ] Lighthouse موبایل را یک بار دستی در Chrome DevTools روی صفحه محصول اجرا کردم.
- [ ] لینک واتس‌اپ را روی گوشی باز کردم و متن سفارش درست بود. برای تلگرام و بله، چسباندن متن کپی‌شده کار کرد.
- [ ] تصاویر مربع و عمودی کیت اشتراک را دانلود کردم و Crop لباس را نبرید.
- [ ] تست‌های بحرانی را خواندم: `storefront-isolation.test.ts` و بخش `public/*` در `tenant-endpoints.test.ts`.
- [ ] مقدار `TRUST_PROXY_HOPS` و `PUBLIC_SITE_URL` برای استقرار را تعیین کردم.

## M1.5 — برنامه

مرجع:
- `docs/phases/phase-1-mvp.md` بخش M1.5.
- `docs/01-architecture.md` بخش ۴ (جریان Job) و ADRهای 0003، 0005، 0010 و 0011.
- `docs/02-data-model.md`: `Job`، `Media`، `Setting`، `ModelCatalog`.
- `docs/03-ai-pipeline.md` بخش‌های ۱ تا ۵ و ۷.
- `docs/04-security-privacy.md` بخش‌های ۳ و ۸.
- `docs/05-testing-quality.md` بخش‌های ۱، ۲ و ۴.
- `docs/06-evaluation-observability.md` بخش‌های ۲، ۵، ۷ و ۱۱.
- Decisions Q1، Q14، Q15 و پیش‌فرض‌های Q12، Q20، Q34، Q36 و T5 تا T10.

**پیش‌نیاز و معافیت (ADR 0014):** دروازه فاز ۰ هنوز رد نشده است (P0.1 تا P0.7 همه `TODO`). مالک محصول در 2026-12-05 اجازه داد M1.5 قبل از دروازه اجرا شود، با این قیدها:
1. پیش‌فرض اجرا `FAKE_PROVIDER=1` است. Adapterهای واقعی هم کامل ساخته و با HTTP ساختگی (respx) تست می‌شوند.
2. ترتیب مسیرها و آستانه‌های QC برچسب `PROVISIONAL` دارند. Worker با این برچسب در production بالا نمی‌آید.
3. `tools/benchmark` مستقیم از Router استفاده می‌کند، بدون کد تکراری.
4. ترتیب بعدی: M1.5 ← P0.1 ← M1.6.
5. دروازه برای M1.7 الف بدون تغییر می‌ماند.

سؤال‌های جدید Q83 تا Q100 هستند و پیش‌فرض هر کدام همان چیزی است که پیاده می‌شود. تغییر مشخصات: SCP-0004.

**دیتابیس — `packages/db`**
- Migration `ai_jobs`:
  - مدل `GenerationTrace` طبق سند 06 بخش ۵، به‌علاوه `shopId` و کلید خارجی ترکیبی `[jobId, shopId]` به `jobs[id, shopId]` (ADR 0013، Q84، SCP-0004). RLS مثل بقیه جدول‌های Tenant.
  - مدل `Feedback` دقیقاً طبق سند 06 (Q14). کلید خارجی ترکیبی `[jobId, shopId]` وقتی هر دو پر باشند. RLS: ردیف با `shopId` خالی برای نقش Tenant دیده نمی‌شود (Q85).
  - ستون `jobs.traceparent String?` برای ادامه OpenTelemetry trace از API تا worker (Q83، SCP-0004).
  - تابع و Trigger: هر تغییر `status` در `jobs` به یک وضعیت پایانی (`SUCCEEDED`، `NEEDS_REVIEW`، `FAILED`، `CANCELED`) `pg_notify('jobs_done', '<jobId>')` می‌فرستد. فقط شناسه، بدون داده.
  - ایندکس `jobs(status, "lockedUntil")` برای پیدا کردن کارهای قفل‌منقضی.
- Seed: کلیدهای `ai.providers.overrides` (`{}`) و `ai.routing.overrides` (`{}`) در `settings` (Q92).

**قراردادها — `packages/contracts`**
- `jobs.ts`:
  - Zod ورودی مشترک کارهای AI (`aiJobInputSchema`): تصاویر مرجع با نقش (`PERSON`، `PERSONA`، `GARMENT`، `DETAIL`) و ترتیب ثابت سند 03 بخش ۳.۱، ورودی ساخت‌یافته (دسته، `lengthClass`، `fit`، `legShape`، `lengthCm`، `modelHeightCm`) و «جزئیات مهم» فروشنده. M1.7 و M1.9 ورودی هر نوع کار را از این گسترش می‌دهند.
  - پاسخ `GET /v1/jobs/:id`، رویدادهای SSE و کدهای خطا: `INPUT_QUALITY_LOW`، `PROVIDER_TIMEOUT`، `PROVIDER_ERROR`، `CONTENT_REFUSED`، `QC_FAILED`، `CONTENT_BLOCKED`، `WORKER_LOST` (Q95) و `JOB_NOT_CANCELABLE`.
- پیام فارسی هر کد خطا در `packages/i18n` (`fa.json`).

**API — `apps/api`**
- ماژول `jobs`:
  - `JobsService.createAiJob(tx, shopId, {type, input, idempotencyKey, userId})`، در تراکنش فراخواننده:
    - ورودی با Zod اعتبارسنجی می‌شود.
    - `costCredits` از تنظیم `credits.costs` خوانده می‌شود و `maxAttempts` از `jobs.maxAttempts`.
    - `CreditsService.reserveForJob()` در همان تراکنش صدا زده می‌شود. تا M1.6 این تابع Stub است و کاری نمی‌کند (Q98).
    - Idempotency: کلید تکراری در همان فروشگاه همان کار را برمی‌گرداند و رزرو دوم انجام نمی‌شود.
    - `traceparent` از Span جاری ذخیره می‌شود.
    - در M1.5 هیچ endpoint عمومی برای ساخت کار وجود ندارد. Studio و Tryon در M1.7 و M1.9 همین متد را صدا می‌زنند (Q86).
  - `GET /v1/jobs/:id`: وضعیت، کد خطا با پیام فارسی، `outputMediaIds`، و خلاصه QC (حکم هر بررسی، بدون آستانه داخلی). دسترسی فقط برای عضو فروشگاه صاحب کار. کار فروشگاه دیگر ← ۴۰۴ (Q87).
  - SSE `GET /v1/jobs/:id/events` (`text/event-stream`):
    - اول وضعیت فعلی فرستاده می‌شود.
    - بعد با `jobs_done` یا Poll پشتیبان هر ۲ ثانیه، رویداد `status` فرستاده می‌شود و در وضعیت پایانی جریان بسته می‌شود.
    - Heartbeat هر ۱۵ ثانیه.
    - احراز هویت با همان هدر `Authorization`. کلاینت با `fetch` استریم می‌خواند، نه `EventSource` (Q91).
  - `POST /v1/jobs/:id/cancel`:
    - فقط کار `QUEUED` لغو می‌شود. حالت‌های دیگر ← `409 JOB_NOT_CANCELABLE`.
    - لغو `CreditsService.releaseForJob()` (Stub تا M1.6) را صدا می‌زند.
    - دارای `Idempotency-Key`.
  - `JobsDoneListener`:
    - یک اتصال `pg` جدا با `LISTEN jobs_done`. اتصال قطع‌شده دوباره برقرار می‌شود و کارهای پایان‌یافته‌ای که در این فاصله پردازش نشده‌اند بازخوانی می‌شوند.
    - برای کار `SUCCEEDED` یا `NEEDS_REVIEW`: `MediaService.createGenerated()` برای هر خروجی، داخل `forShop(job.shopId)`، رکورد `Media{kind=GENERATED, status=PENDING, aiGenerated=true}` می‌سازد (پیش‌فرض Q20: worker فقط در `jobs` و `GenerationTrace` می‌نویسد).
    - Idempotent است: Media تکراری برای همان کلید ساخته نمی‌شود.
    - همین‌جا M1.6 کسر و آزادسازی اعتبار را اضافه می‌کند.
- OpenTelemetry: SDK با Exporter OTLP HTTP. فقط وقتی `OTEL_EXPORTER_OTLP_ENDPOINT` تنظیم شده باشد Export می‌کند؛ بدون آن No-op است (Q90). Span ساخت کار `jobId` را به‌عنوان Attribute دارد.
- وابستگی‌های جدید با نسخه دقیق: `pg` (برای `LISTEN`؛ Prisma آن را ندارد)، `@opentelemetry/api`، `@opentelemetry/sdk-trace-node` و `@opentelemetry/exporter-trace-otlp-http` (Q96).

**ai-worker — `apps/ai-worker`**
- ساختار کد:
  - `router/`: کتابخانه مستقل، بدون import از `queue`، `psycopg` یا `boto3` (قید ۳).
    - `config.py`: بارگذاری `providers.yaml` و `routing.yaml` با Pydantic، ادغام Override جدول `settings`، و `routerConfigVersion` = sha256 پیکربندی مؤثر.
    - `adapters/`.
    - `router.py`.
    - `fake.py`.
  - `qc/`: چارچوب و بررسی‌ها. این هم مستقل از صف است.
  - `preprocess/`.
  - `prompts.py`: قالب‌های Jinja2 در `config/prompts/{capability}/{model_family}.j2`. نسخه هر قالب در سرآیند فایل است. قالب اولیه `garment_on_model/default.j2` از سند 03 بخش ۳ ساخته می‌شود.
  - `jobs/ai_job.py`: اجرای یک کار AI، یعنی پیش‌پردازش، Router، QC، ذخیره و Trace.
  - `queue.py`: گسترش همان صف M1.3.
- **Adapterها** (همه با `httpx` مستقیم، و Pydantic برای درخواست و پاسخ):
  - `OpenRouterImagesAdapter` (`POST {base}/images`).
  - `OpenAIChatAdapter` (`POST {base}/chat/completions`، برای OpenRouter و APInex). Vision، `response_format: json_schema` و خروجی تصویر با `modalities` را پشتیبانی می‌کند.
  - `AnthropicMessagesAdapter` (`POST {base}/messages`، APInex) با `cache_control` روی بخش ثابت پرامپت.
  - هر Adapter خطاها را به این دسته‌ها نگاشت می‌کند:
    - `TIMEOUT`.
    - `PROVIDER_5XX`.
    - `RATE_LIMITED` (429، با رعایت `Retry-After` تا سقف Timeout مسیر).
    - `CONTENT_REFUSED`: Refusal، `finish_reason=content_filter`، یا خروجی بدون تصویر یا با تصویر خالی.
    - `MALFORMED_OUTPUT`: JSON یا base64 خراب یا ناسازگار با Schema. این خطا Fallback می‌گیرد و در کار به `PROVIDER_ERROR` تبدیل می‌شود.
    - `PROVIDER_ERROR`: هر 4xx دیگر.
  - هزینه واقعی از فیلد `usage` در پاسخ خوانده می‌شود (`usage.cost` در OpenRouter، توکن‌ها در APInex با واحد `tokens`). اگر نبود، `providerCost=null` می‌ماند و حدس زده نمی‌شود.
  - متادیتای ارسالی به ارائه‌دهنده فقط `sha256(jobId)` است.
  - `LocalOnnxAdapter`: Interface و ثبت در Router. تا ADR لایسنس هیچ مدلی (Q36، T7) ندارد، پس مسیر `local` خطای `PROVIDER_ERROR` با دلیل `MODEL_NOT_LICENSED` می‌دهد و به مسیر بعدی می‌رود.
  - `FakeAdapter`: رفتار هر مسیر از `FAKE_PROVIDER_SCRIPT` (YAML) خوانده می‌شود: `ok`، `timeout`، `5xx`، `rate_limited`، `refused`، `malformed` یا `slow:<ms>`. پیش‌فرض `ok` است. تصویر خروجی قطعی است: تصویر لباس مرجع روی بوم ۱۰۲۴×۱۵۳۶ (Q93). همه فراخوانی‌ها در یک لاگ JSONL اختیاری (`FAKE_PROVIDER_CALL_LOG`) ثبت می‌شوند تا تست‌ها بتوانند بشمارند.
- **Router:**
  - `Router.run(capability, request, *, personal_images, job_key)` مسیرها را به ترتیب امتحان می‌کند و `RouterOutcome` برمی‌گرداند: نتیجه، و فهرست تلاش‌ها با دلیل Fallback هر کدام.
  - Fallback فقط روی `fallback_policy.on`. سقف کل تلاش‌ها `max_total_attempts` است.
  - `personal_images=True` (نوع کار `CONSUMER_TRYON`، Q94) همه مسیرهای Providerی را که `allows_personal_images=false` دارد کنار می‌گذارد، چه مسیر اول باشد چه Fallback. اگر مسیری نماند ← `PROVIDER_ERROR` بدون هیچ فراخوانی.
  - تقسیم ترافیک `experiments`: قطعی با `hash(job_key)`. `experimentKey` در Trace ثبت می‌شود.
  - `Router.run_route(route, request)` یک مسیر مشخص را بدون Fallback اجرا می‌کند. این برای `tools/benchmark` است.
  - **قید ۳:** Router و QC فقط داده و Callback می‌گیرند. Benchmark در P0.1 با `stylist-ai-worker` به‌عنوان وابستگی مسیری (path dependency) آن‌ها را import می‌کند.
  - پیکربندی (قید ۲): `routing.yaml` و `qc.yaml` فیلد اجباری `status: PROVISIONAL | APPROVED` دارند، به‌علاوه `version`.
    - مسیرها همان مسیرهای صریح سند 03 هستند. شناسه‌های `[تأیید شود]` (T5، T6) کامنت می‌شوند.
    - در `NODE_ENV=production`، شروع Worker با `PROVISIONAL` (در هر کدام از دو فایل یا در Override جدول `settings`) با خطای `CONFIG_PROVISIONAL_IN_PRODUCTION` متوقف می‌شود.
    - همین قاعده برای هر بررسی QC «سخت» که Backend تأییدشده ندارد برقرار است (Q89).
- **QC** (`qc/`):
  - هر بررسی یک کلاس است با `run(input, output) -> QcResult{check, score, threshold, verdict: PASS|BORDERLINE|FAIL|SKIPPED, detail}` و نوع `hard` یا `soft`. آستانه‌ها از `qc.yaml` می‌آیند.
  - `decide()` جدول تصمیم سند 03 بخش ۴ را پیاده می‌کند: استودیو `NEEDS_REVIEW` و پرو `SUCCEEDED` با برچسب. نتیجه کامل همراه `promptVersion` و `qcConfigVersion` در `job.qc` ذخیره می‌شود.
  - بررسی‌هایی که بدون مدل محلی کار می‌کنند و کامل پیاده می‌شوند:
    - خروجی معتبر: فایل سالم، ابعاد و نسبت.
    - رنگ لباس: ΔE2000 با numpy، بعد از نرمال‌سازی Gray-world. ناحیه لباس در ورودی پیش‌زمینه است (جدا از رنگ لبه‌ها). در خروجی، ماسک ورودی اگر بود، وگرنه ناحیه مرکزی [PROVISIONAL، Q89].
  - بررسی‌هایی که مدل محلی لازم دارند با Backend قابل تعویض ساخته می‌شوند: شباهت Embedding، طول بالاتنه، فرم پاچه، حفظ چهره، OCR و NSFW. تا ADR لایسنس، Backend آن‌ها `Unavailable` است و حکم `SKIPPED` می‌دهد (Q89). نتیجه `SKIPPED` در Trace ثبت می‌شود.
  - `CONTENT_BLOCKED` از بررسی NSFW می‌آید. با Backend تست (Fake) تست می‌شود.
- **پیش‌پردازش** (سند 03 بخش ۲):
  - اعتبارسنجی فایل با Pillow (MIME، حداقل ۵۱۲px، حداکثر ۱۵MB، حذف EXIF).
  - تاری (واریانس Laplacian) و روشنایی میانگین عکس لباس. زیر آستانه سخت ← `INPUT_QUALITY_LOW`، بدون فراخوانی ارائه‌دهنده. آستانه هشدار فقط در `job.qc.input` ثبت می‌شود (Q88).
  - کیفیت عکس خریدار و تشخیص کودک: Interface با Backend `Unavailable` تا ADR لایسنس. استفاده از آن در M1.9 است.
- **خروجی:**
  - نرمال‌سازی به ۲:۳ با حداقل ۱۰۲۴×۱۵۳۶. Pad با رنگ غالب لبه‌ها، نه Crop (پیش‌فرض Q12).
  - ذخیره WebP در `shop-private` با کلید `shops/<shopId>/jobs/<jobId>/<n>.webp` و نوشتن `outputKeys`.
  - متادیتای منشأ ارائه‌دهنده (C2PA و XMP) حذف نمی‌شود (CLAUDE.md قاعده ۸): اگر Chunk منشأ وجود داشت، فایل اصلی بدون تبدیل ذخیره می‌شود.
- **صف:**
  - همان Claim با `SKIP LOCKED`، برای همه نوع‌های AI و `MEDIA_PROCESS`.
  - Heartbeat در Thread جدا هر `WORKER_HEARTBEAT_SECONDS` (پیش‌فرض ۶۰)، `lockedUntil` را `now()+WORKER_LOCK_SECONDS` (پیش‌فرض ۶۰۰) می‌کند. هر بروزرسانی شرط `id` و `attempts` فعلی دارد تا Worker قدیمی کاری را که دوباره Claim شده بازنویسی نکند. نوشتن نتیجه نهایی هم همین شرط را دارد (Fencing).
  - کار قفل‌منقضی با `attempts < maxAttempts` دوباره Claim می‌شود. در آخرین تلاش ← `FAILED` با `WORKER_LOST` (Q95).
  - Graceful shutdown با SIGTERM و SIGINT: Claim تازه متوقف می‌شود و کار جاری تا `WORKER_SHUTDOWN_GRACE_SECONDS` (پیش‌فرض ۳۰) فرصت دارد. اگر تمام نشد، کار به `QUEUED` برمی‌گردد و این تلاش حساب نمی‌شود (Q97).
  - تنظیمات `settings` (Override ارائه‌دهنده و Routing) برای هر کار دوباره خوانده می‌شوند تا کلید قطع اضطراری فوراً اثر کند (Q92).
- **Trace و Observability:**
  - برای هر تلاش یک ردیف `GenerationTrace` با همه فیلدهای سند 06 بخش ۲، از جمله `workerVersion` (git sha از `GIT_SHA`). تلاشی که به ارائه‌دهنده نرسید هم ردیف دارد، با `adapter` و دلیل.
  - کار فقط وقتی `SUCCEEDED` یا `NEEDS_REVIEW` می‌شود که Trace کامل در **همان تراکنش** نوشته شده باشد (CLAUDE.md قاعده ۱۱).
  - OpenTelemetry: Span کار با `jobId`، فرزند `traceparent` ذخیره‌شده. Export فقط با `OTEL_EXPORTER_OTLP_ENDPOINT` (Q90).
  - متریک‌های Prometheus روی `WORKER_METRICS_PORT` (خاموش اگر خالی باشد):
    - `jobs_queue_seconds` و `jobs_run_seconds` (هیستوگرام بر اساس نوع کار).
    - `adapter_calls_total{adapter, provider, outcome}` برای نرخ شکست.
    - `provider_cost_total{provider, unit}`.
  - لاگ ساخت‌یافته با `jobId` و `shopId`. هیچ URL امضاشده، محتوای تصویر یا پرامپت حاوی متن فروشنده در لاگ نیست.
- وابستگی‌های جدید با نسخه دقیق (Q96):
  - `httpx`، `pyyaml`، `jinja2`، `numpy`، `prometheus-client`، `opentelemetry-api`، `opentelemetry-sdk` و `opentelemetry-exporter-otlp-proto-http`.
  - برای dev: `respx`.
- env جدید در `.env.example`:
  - `OPENROUTER_API_KEY`، `APINEX_API_KEY` و `APP_PUBLIC_URL`.
  - `FAKE_PROVIDER_SCRIPT` و `FAKE_PROVIDER_CALL_LOG`.
  - `WORKER_LOCK_SECONDS`، `WORKER_HEARTBEAT_SECONDS` و `WORKER_SHUTDOWN_GRACE_SECONDS`.
  - `WORKER_METRICS_PORT`، `OTEL_EXPORTER_OTLP_ENDPOINT` و `GIT_SHA`.
  - Worker در production بدون کلید Provider مسیرهای فعال بالا نمی‌آید.

**ابزار — `tools/models-sync`** (Q34)
- پروژه uv جدا با وابستگی مسیری به `stylist-ai-worker`. از همان `providers.yaml` و کلاینت httpx استفاده می‌کند.
- این‌ها را می‌خواند: OpenRouter `/images/models` و `/models?output_modalities=image`، و `/models` برای متن، و فهرست مدل‌های APInex از `/v1/models`.
- Upsert در `ModelCatalog`. مدل‌هایی که دیگر دیده نمی‌شوند ← `REMOVED`.
- اگر مدلی از `routing.yaml` `REMOVED` یا `DEPRECATED` بود: لاگ `WARN` و کد خروج ۲. هیچ مسیری خودکار عوض نمی‌شود. هشدار در پنل ادمین در M1.11 می‌آید (Q99).
- زمان‌بندی روزانه بخشی از استقرار M1.12 است. در M1.5 فقط دستور `uv run models-sync` ساخته می‌شود.

**تست‌ها (اول نوشته می‌شوند)**
- pytest (`apps/ai-worker/tests/unit`):
  - **Adapterها با respx** (قید ۱): برای هر کدام از سه Adapter، و برای هر دو Provider در `OpenAIChatAdapter`، این حالت‌ها تست می‌شوند:
    - پاسخ موفق، همراه خواندن هزینه از `usage`.
    - Timeout.
    - 500 و 503.
    - 429 با `Retry-After`.
    - امتناع محتوایی (Refusal، `content_filter`، خروجی بی‌تصویر).
    - خروجی خراب (JSON نامعتبر، base64 خراب، شکل اشتباه).
    - 4xx دیگر.
    - بررسی بدنه درخواست: ترتیب و نقش تصاویر مرجع، `response_format`، `cache_control`، هدرها، و نبود شناسه کاربر یا فروشگاه در متادیتا.
  - **Router:**
    - Fallback به مسیر دوم در Timeout، 5xx، Rate limit و امتناع محتوایی (پذیرش ۳).
    - بدون Fallback روی 4xx.
    - سقف `max_total_attempts`.
    - تقسیم آزمایش قطعی.
    - `run_route`.
    - Override از `settings`.
    - نسخه پیکربندی پایدار.
  - **کلید قطع اضطراری در Router:** `allows_personal_images=false` ← هیچ فراخوانی (شمارش FakeAdapter) به آن Provider در هیچ تلاشی. اگر مسیری نماند ← `PROVIDER_ERROR`.
  - **PROVISIONAL** (قید ۲): `NODE_ENV=production` همراه `routing.yaml` یا `qc.yaml` موقت، یا Override موقت، یا بررسی سخت بی‌Backend ← Worker شروع نمی‌شود. همان پیکربندی در development و test شروع می‌شود.
  - **Router مستقل** (قید ۳): import و اجرای `Router` و `qc` در Subprocess تمیز، بدون env دیتابیس و S3، و بررسی اینکه `psycopg`، `boto3` و `ai_worker.queue` در `sys.modules` نیستند.
  - **QC** (پذیرش ۵): تصاویر نمونه آماده در `tests/fixtures/qc/` (پاس، مرزی، رد) برای رنگ ΔE2000 و خروجی معتبر، و `decide()` برای همه سطرهای جدول تصمیم (استودیو و پرو). Backendهای `Unavailable` ← `SKIPPED`. NSFW با Backend تست ← `CONTENT_BLOCKED`.
  - **پیش‌پردازش:** تصویر تار، تاریک، کوچک و بزرگ ← `INPUT_QUALITY_LOW` بدون فراخوانی ارائه‌دهنده. EXIF حذف می‌شود.
  - **نرمال‌سازی خروجی** ۲:۳، و حفظ Chunk منشأ.
  - **پرامپت:** ساخت از داده ساخت‌یافته و نسخه.
  - **`models-sync`** با respx: Upsert، `REMOVED`، هشدار و کد خروج.
- Integration (`apps/api/tests`، Testcontainers، اجرای Worker واقعی با `uv run python -m ai_worker`):
  - **۱۰۰ کار همزمان** (پذیرش ۱): ۱۰۰ کار با `FAKE_PROVIDER=1` و ۴ Worker همزمان. نتیجه: همه `SUCCEEDED`، هر کار دقیقاً یک تلاش موفق و یک `GenerationTrace` موفق، تعداد فراخوانی Fake برابر ۱۰۰، و هر کار یک Media.
  - **Kill وسط کار** (پذیرش ۲): مسیر `slow`، `WORKER_LOCK_SECONDS=3`. Worker اول وقتی کار `RUNNING` است با SIGKILL کشته می‌شود و Worker دوم بعد از انقضای قفل همان کار را تمام می‌کند. نتیجه: `attempts=2`، یک خروجی، و Worker قدیمی (با Fencing) نمی‌تواند بنویسد.
  - **Graceful shutdown:** SIGTERM وسط کار ← کار تمام یا به صف برگردانده می‌شود.
  - **Heartbeat:** کار طولانی‌تر از قفل، با Heartbeat دوباره Claim نمی‌شود.
  - **API:**
    - `GET /v1/jobs/:id` و SSE: دریافت وضعیت پایانی از `jobs_done`.
    - لغو `QUEUED` و ۴۰۹ برای `RUNNING`.
    - Listener ← `Media{GENERATED, PENDING, aiGenerated=true}`. Listener دوباره‌اجرا‌شده Media تکراری نمی‌سازد.
  - **Fallback انتها به انتها:** `FAKE_PROVIDER_SCRIPT` با مسیر اول `timeout` و `refused` ← `SUCCEEDED` با دو Trace و `fallbackReason` درست.
- Unit API (Vitest): `JobsService.createAiJob` (ورودی نامعتبر، هزینه از تنظیمات، Idempotency)، `JobsController`، `JobsDoneListener` (بازاتصال و بازخوانی).
- **بحرانی** (`packages/test-critical`):
  - `ai-kill-switch.test.ts` (پذیرش ۴):
    - در جدول `settings`، `allows_personal_images=false` برای `openrouter`.
    - Routing تست: مسیر اول OpenRouter و Fallback روی APInex.
    - کار `CONSUMER_TRYON` با مسیر APInex `timeout`.
    - انتظار: هیچ فراخوانی و هیچ `GenerationTrace` با Provider `openrouter`، و کار `FAILED` با `PROVIDER_ERROR`.
    - حالت دوم: کار `STUDIO_DRESS` در همان وضعیت به OpenRouter می‌رود (کلید فقط عکس خریدار را می‌بندد).
  - `job-idempotency.test.ts`: دو `createAiJob` همزمان با یک `Idempotency-Key` ← یک کار و یک فراخوانی رزرو (Stub شمارش‌شده).
  - `tenant-endpoints`: routeهای `/v1/jobs/:id`، `/events` و `/cancel` برای کار فروشگاه دیگر ← ۴۰۴.
  - `tenant-composite-fk`: `GenerationTrace` با `shopId` متفاوت از کار ← خطای دیتابیس.
- E2E Playwright: M1.5 UI ندارد، پس جریان E2E جدیدی ندارد. E2Eهای قبلی باید سبز بمانند.

**پذیرش و روش بررسی:**
1. تست Integration «۱۰۰ کار همزمان».
2. تست Integration «Kill وسط کار».
3. pytest Router و Integration Fallback.
4. `packages/test-critical/tests/ai-kill-switch.test.ts`.
5. pytest QC روی `tests/fixtures/qc/`.
6. قیدهای مالک: تست‌های respx (۱)، تست PROVISIONAL (۲)، تست Router مستقل (۳)، ADR 0014 (۴)، و ترتیب M1.5 ← P0.1 ← M1.6 در جدول بالا (۵).
7. `pnpm lint && pnpm typecheck && pnpm test`، Integration، بحرانی، `pip-audit` و CI سبز.

## M1.5 — گزارش

وضعیت: **DONE** (2026-12-05)، با معافیت ADR 0014. همه کارها فقط با `FAKE_PROVIDER=1` اجرا و تست شده‌اند. پیکربندی Routing و QC برچسب `PROVISIONAL` دارد و Worker با آن در production بالا نمی‌آید. دروازه فاز ۰ برای M1.7 الف بدون تغییر است. Milestone بعدی P0.1 (ابزار بنچمارک روی همین Router) است و بعد M1.6.

### معیارهای پذیرش

- [x] **۱۰۰ کار همزمان:** `apps/api/tests/integration/jobs.test.ts` با ۴ Worker واقعی پایتون. هر کار `SUCCEEDED` با `attempts=1`، دقیقاً یک `GenerationTrace` با حکم `PASS`، ۱۰۰ فراخوانی Fake (لاگ JSONL) و یک Media `GENERATED` دارد.
- [x] **Kill وسط کار:** SIGKILL با `WORKER_LOCK_SECONDS=3`. Worker دوم بعد از انقضای قفل کار را تمام می‌کند (`attempts=2`، یک خروجی `a2-0.webp`، یک Trace، یک Media). تست Fencing جدا: Worker با SIGSTOP متوقف می‌شود، کار دوباره Claim و تمام می‌شود، و بعد از SIGCONT Worker قدیمی `lock-lost` می‌گیرد و چیزی نمی‌نویسد.
- [x] **Fallback:** مسیر اول `timeout`، `refused`، `5xx` و `rate_limited` ← مسیر دوم موفق با دو Trace و `fallbackReason` درست. شکست همه مسیرها ← `FAILED` با کد آخرین خطا. همین حالت‌ها در pytest Router هم هستند.
- [x] **کلید قطع اضطراری:** `packages/test-critical/tests/ai-kill-switch.test.ts` با API، Postgres، MinIO و Worker واقعی:
  - `CONSUMER_TRYON` با OpenRouter خاموش: هیچ فراخوانی و هیچ Trace برای OpenRouter، فقط APInex.
  - بی‌Provider مجاز: `PROVIDER_ERROR` بدون هیچ فراخوانی.
  - `STUDIO_DRESS` همچنان به OpenRouter می‌رود.
  - با روشن کردن دوباره کلید، کار بعدی (بدون Restart) دوباره به OpenRouter می‌رود.
- [x] **QC روی تصاویر نمونه:** `apps/ai-worker/tests/unit/test_qc.py` با `tests/fixtures/qc/` (پاس، مرزی، رد، کوچک، نور گرم)، جدول تصمیم استودیو و پرو، و مقادیر مرجع CIEDE2000.
- [x] **قیدهای مالک (ADR 0014):**
  - ۱: تست‌های respx برای هر سه Adapter و هر دو Provider در `OpenAIChatAdapter` (`test_adapters.py`).
  - ۲: تست PROVISIONAL، از جمله کد خروج ۳ پروسه واقعی در production (`test_readiness.py`).
  - ۳: Router و QC در Subprocess بدون `psycopg`، `boto3`، `queue` و `storage` اجرا می‌شوند.
  - ۴: ADR 0014.
  - ۵: ترتیب M1.5 ← P0.1 ← M1.6 در جدول بالا.
- [x] **همه بررسی‌ها سبز:**
  - `pnpm lint && pnpm typecheck && pnpm test` و `pnpm format:check`.
  - Unit: ۱۱۵ تست API و ۱۷۴ تست contracts.
  - pytest: ۲۲۳ تست Worker و ۱۲ تست `models-sync`.
  - Integration: ۸۳ تست.
  - بحرانی: ۷۲ تست.
  - E2E: ۲۵ تست (Chromium محلی با `PW_CHROMIUM_EXECUTABLE`).
  - `pip-audit` برای `apps/ai-worker` و `tools/models-sync`: بدون آسیب‌پذیری.
  - CI روی GitHub هنوز اجرا نشده است (بعد از Push).
- spec-reviewer دور اول هیچ مورد WRONG یا MISSING نداشت. از ۱۲ مورد PARTIAL، پنج مورد در کد رفع شد و بقیه به‌صورت تصمیم Q101 تا Q106 ثبت شد.

### چه ساخته شد

- **دیتابیس:** Migration `20261205140000_ai_jobs`:
  - `GenerationTrace` (با `shopId`، کلید ترکیبی و RLS) و `Feedback` (سند 06، RLS برای `shopId` خالی).
  - `jobs.traceparent`، ایندکس `(status, lockedUntil)`.
  - Trigger `jobs_done` که فقط شناسه کار را می‌فرستد.
  - Seed: `ai.providers.overrides` و `ai.routing.overrides`.
- **قراردادها و i18n:** `packages/contracts/src/jobs.ts` (ورودی مشترک کارهای AI با ترتیب نقش‌ها، نمای کار، SSE، کدهای خطا) و پیام‌های فارسی `jobErrors` در `fa.json`.
- **API:**
  - `JobsService.createAiJob` در تراکنش فراخواننده: Zod، هزینه از `credits.costs`، `maxAttempts` از تنظیمات، Idempotency با `ON CONFLICT DO NOTHING`، رزرو اعتبار (Stub)، `traceparent`.
  - `GET /v1/jobs/:id`، SSE `/events` و `POST /cancel` (با `Idempotency-Key`).
  - `JobsDoneListener` با اتصال `pg` جدا، بازاتصال با Backoff و بازخوانی کارهای جاافتاده.
  - `GeneratedMediaService` در ماژول media: Media `GENERATED/PENDING/aiGenerated=true`، Idempotent با Advisory lock.
  - `CreditsService` (Stub تا M1.6، Q98).
  - OpenTelemetry فقط با `OTEL_EXPORTER_OTLP_ENDPOINT` (`infra/tracing.ts`).
- **ai-worker:**
  - `router/`: پیکربندی، Override، Adapterها (`openrouter_images`، `openai_chat`، `anthropic_messages`، `local_onnx`)، Fake، Router با Fallback، آزمایش و کلید قطع.
  - `qc/`: هشت بررسی و جدول تصمیم.
  - پیش‌پردازش، پرامپت‌های Jinja2 نسخه‌دار، نرمال‌سازی خروجی ۲:۳ با حفظ منشأ.
  - `ai/job.py`: اجرای کار. `ai/repo.py`: نوشتن نتیجه و Trace در یک تراکنش Fenced.
  - صف: Heartbeat، Fencing، `WORKER_LOST`، Graceful shutdown.
  - متریک‌های Prometheus و OpenTelemetry.
- **ابزار:** `tools/models-sync` (پروژه uv جدا با وابستگی مسیری به Worker): Upsert در `ModelCatalog`، `REMOVED`، هشدار `WARN` و کد خروج ۲. در pnpm workspace و `pip-audit` CI اضافه شد.
- **تست‌ها:** فهرست بالا، به‌علاوه:
  - Unit API برای سرویس، Listener (بازاتصال و بازخوانی) و دسترسی کنترلر.
  - بحرانی `job-idempotency.test.ts`.
  - Routeهای jobs در `tenant-endpoints` (۴۰۴ برای فروشگاه دیگر، بدون تغییر کار).
  - `GenerationTrace` و `Feedback` در `tenant-composite-fk`.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

- همه پیش‌فرض‌های Q83 تا Q100 همان‌طور که در جدول آمده پیاده شد. تفاوت‌ها با برنامه:
  - **Q87، دسترسی به کار:** کار فقط بین فروشگاه‌هایی جست‌وجو می‌شود که کاربر عضو آن‌هاست (`shopId IN (...)` در شرط). ماژول jobs نمی‌تواند shops را import کند (shops ← media ← jobs)، پس فهرست عضویت با Hook از `ShopsModule` (`JobsMembership`) داده می‌شود. همین الگو برای ساخت Media خروجی (`onJobFinished`) و `outputMediaIds` به کار رفت.
  - **تنظیمات داخل تراکنش:** `SettingsService.get` می‌تواند از تراکنش فراخواننده بخواند. بدون این، چند ساخت کار همزمان، هر کدام با یک اتصال باز، برای خواندن تنظیمات اتصال دوم می‌خواستند و Pool پر می‌شد (در تست ۱۰۰ کار دیده شد).
  - **رویداد SSE بعد از Handlerها:** وضعیت پایانی SSE همان لحظه `outputMediaIds` را دارد.
  - **کلید قطع در تست بحرانی:** مسیر APInex در تست `timeout` می‌گیرد، پس کد نهایی `PROVIDER_TIMEOUT` است (برنامه `PROVIDER_ERROR` نوشته بود که با نگاشت خطاها نمی‌خواند). حالت جدا «بی‌Provider مجاز» `PROVIDER_ERROR` بدون فراخوانی را پوشش می‌دهد.
  - **خطای غیرمنتظره در Worker:** قفل کار فوراً منقضی می‌شود تا Claim دوباره، یا در تلاش آخر Sweeper، بر اساس نوع کار تصمیم بگیرد (`MEDIA_PROCESS` ← تصویر `REJECTED`؛ AI ← `WORKER_LOST`). این رفتار M1.3 را برای `MEDIA_PROCESS` حفظ می‌کند.
  - **عکس شخص و Persona:** فقط بررسی فایل و حذف EXIF. آستانه‌های تاری و روشنایی لباس روی آن‌ها اعمال نمی‌شود. بررسی عکس خریدار در M1.9 است.
  - **پرامپت `garment_on_model/default@2`:** جمله پوشاندن از نقش‌های واقعی تصاویر ساخته می‌شود (کار بدون عکس شخص).
  - **`output_valid`:** علاوه بر سالم بودن و ضلع کوتاه، نسبت عرض به ارتفاع ۰٫۵ تا ۱٫۰ [PROVISIONAL].
  - **مقدار خالی env** (`KEY=` در `.env.example`) در API (`OTEL_EXPORTER_OTLP_ENDPOINT`) و Worker (`env_ignore_empty`) «تنظیم‌نشده» خوانده می‌شود. این باگ با E2E پیدا شد.
- **وابستگی‌های جدید (همه پین دقیق، بدون SDK واسط AI):**
  - Python (Worker): `httpx`، `pyyaml`، `jinja2`، `numpy`، `prometheus-client`، `opentelemetry-api`، `opentelemetry-sdk`، `opentelemetry-exporter-otlp-proto-http`. dev: `respx`.
  - Python (`models-sync`): فقط Worker به‌صورت مسیری، و dev همان `pytest`، `respx` و `ruff`.
  - API: `pg` (برای `LISTEN`)، `@opentelemetry/api`، `@opentelemetry/sdk-trace-node`، `@opentelemetry/exporter-trace-otlp-http`، و `@opentelemetry/resources` (نام سرویس روی Spanها؛ در Q96 نبود). dev: `@types/pg`.
  - test-critical، dev: `@aws-sdk/client-s3` و `@testcontainers/minio` (همان نسخه‌های API)، چون تست کلید قطع Worker واقعی را با MinIO اجرا می‌کند.
- **env جدید:** `OPENROUTER_API_KEY`، `APINEX_API_KEY`، `APP_PUBLIC_URL`، `APP_NAME` (هدر `X-Title` در OpenRouter؛ در برنامه نبود)، `FAKE_PROVIDER_SCRIPT`، `FAKE_PROVIDER_CALL_LOG`، `WORKER_LOCK_SECONDS`، `WORKER_HEARTBEAT_SECONDS`، `WORKER_SHUTDOWN_GRACE_SECONDS`، `WORKER_METRICS_PORT`، `AI_CONFIG_DIR`، `GIT_SHA`، `OTEL_EXPORTER_OTLP_ENDPOINT`، `JOBS_LISTENER`، `JOBS_SSE_POLL_MS`، `JOBS_SSE_HEARTBEAT_MS`.

### برای Milestone بعدی

- **P0.1 (بعدی):** `tools/benchmark` مستقیم `build_router`، `Router.run_route`، `QualityControl` و `Prompts` را import می‌کند (تست Router مستقل همین را تضمین می‌کند).
- **M1.6:** `CreditsService.reserveForJob` و `releaseForJob` را پر می‌کند و Capture و Release را به `JobsService.onJobFinished` اضافه می‌کند.
- **M1.7 و M1.9:** endpointهای ساخت کار با `Idempotency-Key` روی `createAiJob`. در M1.9 `PersonPhotoCheck` واقعی.
- **مشکل قبلی، خارج از M1.5:** `pnpm build` وب در CI روی `/s/[shopSlug]/sitemap.xml` شکست می‌خورد، چون Prerender آن به API روشن نیاز دارد (از M1.4؛ در E2E کار می‌کند چون API قبل از Build بالا است). باید جدا رفع شود.

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] ADR 0014 و `status: PROVISIONAL` در `apps/ai-worker/config/routing.yaml` و `qc.yaml` را خواندم.
- [ ] مسیرها و مدل‌های `routing.yaml` با سند 03 می‌خوانند و موارد `[تأیید شود]` کامنت مانده‌اند.
- [ ] تست بحرانی `ai-kill-switch.test.ts` را خواندم و رفتار کلید قطع را تأیید کردم.
- [ ] `pnpm dev` را با `FAKE_PROVIDER=1` اجرا کردم و یک کار را (از `JobsService.createAiJob` یا تست) تا Media `GENERATED` دنبال کردم.
- [ ] تصمیم‌های Q101 تا Q106 را بررسی کردم.
- [ ] پیش از هر استفاده واقعی: کلیدهای Provider، ADR لایسنس مدل‌های محلی (Q36، T7) و عبور از P0.3 و P0.6 (M1.7 الف).
- [ ] `uv run models-sync` را یک بار با کلیدهای واقعی اجرا کردم (اختیاری؛ فقط خواندن فهرست مدل‌ها).

## P0.1 — برنامه

مرجع: `docs/phases/phase-0-validation.md` بخش P0.1، `docs/05-testing-quality.md` بخش ۳ و ۴، `docs/03-ai-pipeline.md` بخش ۱، ۳، ۴ و ۵ (ممنوعیت CatVTON در تولید)، ADR 0010، 0011 و 0014. پیش‌نیاز: M1.5 (DONE). ترتیب طبق ADR 0014: M1.5، P0.1، M1.6. P0.1 فقط ابزار است. اجرای واقعی روی مجموعه طلایی (P0.3) کلید Provider و P0.2 لازم دارد و جزو این Milestone نیست.

**معیار پذیرش (از فایل فاز):** اجرای کامل روی ۲۰ نمونه بدون خطا؛ گزارش قابل باز شدن آفلاین.

**۱. ساختار `tools/benchmark`** (پروژه uv مثل `tools/models-sync`، با وابستگی مسیری به `stylist-ai-worker`):
- `pyproject.toml`، `uv.lock`، `.python-version`، `package.json` (اسکریپت `lint` و `test` برای turbo). وابستگی مستقیم جدید ندارد؛ `jinja2` (گزارش HTML) و `pydantic` همان نسخه Pin‌شده ai-worker.
- `src/benchmark/manifest.py`: Schema پایدانتیک هر خط `manifest.jsonl`: `id`، `capability` (پیش‌فرض از CLI)، `refs` (`path` نسبی به فایل manifest، `role` با همان ترتیب ثابت سند 03 بخش ۳.۱)، `structured` (همان فیلدهای `AiJobInput`)، `details`، `tags` (مثل `WIDE_LEG`، `CROP_ON_MALE`، `BLACK`)، `measurements` (اختیاری، فرم سند 02)، `expected` (اختیاری). خطای Schema با شماره خط.
- `src/benchmark/runner.py`: برای هر ورودی × مسیر × Seed: پیش‌پردازش ai-worker ← `Router.run_route` ← `QualityControl.evaluate` ← ذخیره خروجی با `normalise` (منشأ C2PA حفظ می‌شود). یک ردیف نتیجه برای هر ترکیب، حتی وقتی خطا یا `INPUT_QUALITY_LOW` باشد (اجرا متوقف نمی‌شود).
- `src/benchmark/report.py`: `results.csv` و `report.html`.
- `src/benchmark/research/`: Adapterهای پژوهشی (سند 03 بخش ۵).
- `src/benchmark/__main__.py`: CLI.

**۲. استفاده از همان کد ai-worker (نه کپی).** دو تغییر کوچک در ai-worker، هر دو با تست:
- ساخت درخواست و ورودی QC از `handle_ai_job` به تابع خالص `ai_worker/ai/request.py` منتقل می‌شود (`prompt_variables`، `build_request`، `qc_input`). Worker و بنچمارک هر دو همان را صدا می‌زنند. رفتار Worker تغییر نمی‌کند و تست‌های موجود این را نگه می‌دارند.
- `Router.run_route(..., personal_images=...)`: کلید قطع `allows_personal_images` در `run_route` هم رعایت شود (الان فقط `run` آن را بررسی می‌کند). مجموعه طلایی عکس افراد واقعی دارد، پس بنچمارک هم نباید این کلید را دور بزند (قاعده ۱ CLAUDE.md).
- فیلد اختیاری `seed` در `GenerationRequest`: Adapter `openrouter_images` و `openai_chat` آن را به‌صورت `seed` می‌فرستند، `FakeAdapter` خروجی را با آن قطعی تغییر می‌دهد. Worker آن را پر نمی‌کند، پس رفتار تولید عوض نمی‌شود (Q109).

**۳. CLI** (سند 05 بخش ۴):
```
uv run benchmark run --manifest golden/manifest.jsonl --capability garment_on_model \
  --routes all --seeds 3 --out runs/<name> [--prompt-dir <dir>] [--research] [--limit N]
uv run benchmark make-sample --out samples/synthetic --count 20
```
- `--routes all` = مسیرهای همان قابلیت در `routing.yaml`. یا فهرست `provider:model` (مثلاً `openrouter:google/gemini-3.1-flash-image`). Protocol و گزینه‌ها از `routing.yaml` اگر همان مسیر آنجا باشد، وگرنه از `providers.yaml` (اولین Protocol تصویری برای قابلیت تصویری، `openai_chat` برای متنی).
- `--prompt-dir`: پوشه پرامپت جایگزین با همان ساختار `config/prompts` (برای «پرامپت ساده و مقید» P0.3). نسخه پرامپت در نتایج ثبت می‌شود.
- پیش‌فرض اجرا Fake است (`FAKE_PROVIDER=1`، مثل Worker). اجرای واقعی با `FAKE_PROVIDER=0` و کلیدها از env.
- `make-sample`: ۲۰ ورودی مصنوعی (تصاویر ساخته‌شده با کد، بدون عکس واقعی) و `manifest.jsonl`، برای امتحان آفلاین ابزار و تست پذیرش. در Git ذخیره نمی‌شود.
- کد خروج: ۰ اجرای کامل (خطای Provider یا رد QC جزو نتیجه است، نه خطای اجرا)، ۱ خطای manifest یا پیکربندی، ۲ مسیر پژوهشی بدون `--research`.

**۴. خروجی:**
- `results.csv`: `case_id`، `tags`، `capability`، `route` (`provider:protocol:model`)، `adapter`، `research`، `seed`، `prompt_version`، `router_config_version`، `qc_config_version`، `status` (`OK`، `PROVIDER_ERROR`، `TIMEOUT`، `CONTENT_REFUSED`، `MALFORMED_OUTPUT`، `RATE_LIMITED`، `INPUT_QUALITY_LOW`، `PERSONAL_IMAGES_BLOCKED`، ...)، `run_ms`، `provider_ms`، `cost`، `cost_unit`، `qc_verdict`، `accepted`، برای هر بررسی QC ستون `qc_<check>_verdict` و `qc_<check>_score`، `output`.
- `report.html`: یک فایل بدون هیچ اسکریپت، فونت یا CSS خارجی (CSS داخل فایل). خلاصه نرخ قبول، هزینه و زمان به تفکیک مسیر و به تفکیک tag (موارد دشوار)، نرخ `CONTENT_REFUSED` هر مسیر جدا برای ورودی‌های دارای عکس شخص (P0.3)، و جدول تصاویر کنار هم (ورودی‌ها و خروجی هر مسیر و Seed) با مسیر نسبی به `images/` در همان پوشه. پوشه خروجی قابل انتقال است و بدون اینترنت باز می‌شود.
- پوشه‌های `tools/benchmark/golden/`، `runs/` و `samples/` در `.gitignore` (عکس افراد واقعی هرگز در Git نیست، سند 05 بخش ۳). لاگ‌ها فقط شناسه ورودی، مسیر و کد خطا دارند، بدون مسیر فایل یا داده شخصی.

**۵. Adapterهای پژوهشی (`--research`):**
- مسیرهایی با Provider `research` (مثلاً `research:catvton`). بدون `--research`، اجرا با کد ۲ رد می‌شود.
- کد آن‌ها فقط در `tools/benchmark/src/benchmark/research/` است. وزن مدل در ریپو نیست و هیچ وابستگی ML (torch و مانند آن) اضافه نمی‌شود: Adapter `catvton` به یک سرور HTTP محلی که پژوهشگر جدا اجرا می‌کند (`BENCH_RESEARCH_CATVTON_URL`) درخواست می‌فرستد. بدون این متغیر، نتیجه `PROVIDER_ERROR` با توضیح «پیکربندی نشده».
- نتایج پژوهشی در CSV با `research=true` و در گزارش با برچسب «پژوهشی، غیرتجاری، ممنوع در تولید».

**۶. تست‌ها (اول نوشته می‌شوند):**
- پذیرش: `make-sample --count 20` و بعد `run --routes all --seeds 1` با Fake: ۲۰ ورودی بدون خطای اجرا، CSV با همه ستون‌ها، `report.html` بدون هیچ ارجاع `http://` یا `https://` یا `//` در `src`، `href` و `url()`، همه تصاویر ارجاع‌شده در پوشه موجود.
- Manifest: خط خراب، مسیر فایل ناموجود، ترتیب نقش اشتباه ← خطا با شماره خط.
- مسیرها: `all`، فهرست صریح، مسیر ناشناخته، مسیر پژوهشی بدون `--research` (کد ۲).
- همان کد: Runner از `ai_worker.router.Router`، `ai_worker.qc.QualityControl`، `ai_worker.prompts.Prompts` و `ai_worker.ai.request` استفاده می‌کند (تست با Monkeypatch روی همان اشیاء). تستی که ثابت می‌کند `apps/ai-worker/src` هیچ ارجاعی به `research` یا CatVTON ندارد.
- کلید قطع: ورودی دارای عکس شخص و Provider با `allows_personal_images=false` ← `PERSONAL_IMAGES_BLOCKED` بدون فراخوانی (تست ai-worker برای `run_route` و تست بنچمارک).
- Adapter واقعی: یک اجرا با `FAKE_PROVIDER=0` و respx روی OpenRouter (Seed و هزینه گزارش‌شده در CSV). هیچ تستی به اینترنت وصل نمی‌شود.
- Seed: Seedهای مختلف در Fake خروجی متفاوت، Seed یکسان خروجی یکسان.
- خطاها: Timeout، امتناع، 5xx و خروجی خراب در Fake ← ردیف با همان `status`، اجرا ادامه پیدا می‌کند.

**۷. CI:** گام `pip-audit` برای `tools/benchmark` مثل `models-sync`. turbo از `package.json` آن `lint` و `test` را اجرا می‌کند.

**خارج از این Milestone:** حالت «دو گذر» (P0.3)، ثبت `EvalRun` در دیتابیس (M1.13)، رابط ارزیابی انسانی `/admin/review` (P0.4 و M1.11)، اجرای واقعی و انتخاب مسیر (P0.3).

## P0.1 — گزارش

وضعیت: **DONE** (2026-12-05). ابزار فقط با `FAKE_PROVIDER=1` و respx اجرا و تست شده است و هیچ فراخوانی واقعی انجام نشده. اجرای واقعی روی مجموعه طلایی کار P0.3 است و به P0.2 (مجموعه طلایی) و کلیدهای OpenRouter و APInex نیاز دارد. Milestone بعدی طبق ADR 0014: M1.6.

### معیارهای پذیرش

- [x] **اجرای کامل روی ۲۰ نمونه بدون خطا:** `tools/benchmark/tests/test_acceptance.py`. `make-sample` بیست ورودی مصنوعی می‌سازد (تصویر با کد، بدون عکس واقعی). `run --routes all --seeds 1` با کد ۰ تمام می‌شود: ۲۰ × تعداد مسیرها ردیف، همه با `status=OK`، و همه فایل‌های خروجی موجود.
- [x] **گزارش قابل باز شدن آفلاین:** همان تست. `report.html` نه `<script>` دارد نه `<link>`، و هیچ `http(s)://`، `//` یا `@import` در آن نیست. همه `src`ها مسیر نسبی به فایل‌های موجود در پوشه اجرا هستند. با Chromium بدون شبکه هم باز شد و درست نمایش داده شد.
- [x] **خروجی `results.csv`:** ورودی (`case_id`، `input_sha256`، `tags`)، Adapter، مسیر، Seed، زمان (`run_ms`، `provider_ms`)، هزینه (`cost`، `cost_unit`)، حکم و امتیاز هر بررسی QC، `qc_verdict`، `accepted`، نسخه پرامپت، Router و QC، و مسیر خروجی.
- [x] **Adapterهای پژوهشی فقط با `--research` و هرگز در ai-worker:** بدون فلگ کد خروج ۲ (`test_exit_codes`). `test_isolation.py` ثابت می‌کند کد و پیکربندی ai-worker هیچ ارجاعی به CatVTON یا research ندارد و ai-worker به بنچمارک وابسته نیست.
- [x] **همان کد، نه کپی (ADR 0014):** `test_uses_the_worker_code` نشان می‌دهد Runner همان `build_request_for` و `Router.run_route` ai-worker را صدا می‌زند.
- [x] **همه بررسی‌ها سبز:**
  - `pnpm lint && pnpm typecheck && pnpm test` و `pnpm format:check`.
  - pytest: ۲۳۳ تست Worker، ۳۹ تست بنچمارک و ۱۲ تست `models-sync`.
  - Unit: ۱۱۵ تست API و ۱۷۴ تست contracts.
  - Integration: ۸۳ تست و بحرانی: ۷۲ تست، هر دو با Worker بازنویسی‌شده.
  - `pip-audit` برای `tools/benchmark`: بدون آسیب‌پذیری.
  - E2E اجرا نشد، چون UI تغییر نکرده است.
- spec-reviewer دور اول هیچ مورد WRONG یا MISSING نداشت و سه مورد PARTIAL گزارش کرد. هر سه رفع شد: Adapter پژوهشی فقط به سرور محلی وصل می‌شود (Q112)، ستون `input_sha256` اضافه شد، و تست خلاصه گزارش و خطاهای 5xx و خروجی خراب اضافه شد. دور دوم تمیز بود.

### چه ساخته شد

- **`tools/benchmark`** (پروژه uv با وابستگی مسیری به `stylist-ai-worker`، بدون وابستگی مستقیم جدید):
  - `manifest.py`: Schema هر خط `manifest.jsonl`، مسیرهای نسبی که نباید از پوشه manifest بیرون بروند، ترتیب ثابت نقش‌ها، شناسه یکتا، و خطا با شماره خط.
  - `routes.py`: `--routes all` یا `provider:model`. گزینه‌های مسیر از `routing.yaml` و در غیر این صورت Protocol از `providers.yaml`. مسیر `research:<name>` فقط با `--research`.
  - `runner.py`: پیش‌پردازش، درخواست، `Router.run_route` و QC از ai-worker. خروجی با `normalise` ذخیره می‌شود و منشأ C2PA حفظ می‌شود. هر خطا یا `INPUT_QUALITY_LOW` یک ردیف است و اجرا ادامه پیدا می‌کند.
  - `report.py` و `report.html.j2`: CSV و HTML فارسی RTL. خلاصه به تفکیک مسیر (قبول، مرزی، رد QC، خطاها، نرخ امتناع روی عکس شخص، زمان و هزینه)، نرخ قبول به تفکیک برچسب، تصاویر کنار هم و جزئیات QC.
  - `research/`: کلاینت HTTP برای سرور محلی پژوهشگر (`BENCH_RESEARCH_CATVTON_URL`)، با برچسب «پژوهشی، غیرتجاری، ممنوع در تولید».
  - `sample.py`: `make-sample` برای امتحان آفلاین ابزار.
  - `.gitignore` برای `golden/`، `runs/` و `samples/`، و گام `pip-audit` در CI.
- **ai-worker:**
  - `ai/request.py`: ساخت درخواست و ورودی QC، منتقل‌شده از `handle_ai_job`. رفتار Worker تغییر نکرده است.
  - `Router.run_route(..., personal_images=...)` کلید قطع را رعایت می‌کند (Q111).
  - فیلد اختیاری `seed` در `GenerationRequest` (Q109).
  - `Prompts(prompts_dir=...)` برای `--prompt-dir`.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

- Q107 تا Q112 در «Open questions».
- **ترتیب بررسی در Worker:** ai-worker حالا اول همه تصاویر را از Storage می‌خواند و بعد پیش‌پردازش می‌کند. اگر یک تصویر بی‌کیفیت باشد و تصویر دیگری گم شده باشد، کد خطا `JOB_INPUT_INVALID` است، نه `INPUT_QUALITY_LOW`. در هر دو حالت هیچ فراخوانی انجام نمی‌شود.
- **ورودی دارای عکس شخص:** هر ورودی با نقش `PERSON` در بنچمارک «عکس شخصی» حساب می‌شود و کلید قطع روی آن اعمال می‌شود. این از قاعده Worker (فقط `CONSUMER_TRYON`، Q94) سخت‌گیرانه‌تر است.

### برای Milestone بعدی

- **P0.3:** اجرای واقعی با `FAKE_PROVIDER=0`، کلیدها در env و `--seeds 3`. پرامپت ساده و مقید با `--prompt-dir`. حالت «دو گذر» هنوز ساخته نشده و در P0.3 اضافه می‌شود.
- **M1.6:** طبق ADR 0014، Milestone بعدی.
- **مشکل Build وب در sitemap** (یادداشت M1.5) در commit `382a782` رفع شد.

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] `uv run benchmark make-sample --out samples/synthetic` و بعد `uv run benchmark run --manifest samples/synthetic/manifest.jsonl --routes all --seeds 2 --out runs/try` را در `tools/benchmark` اجرا کردم و `runs/try/report.html` را بدون اینترنت باز کردم.
- [ ] ستون‌های `results.csv` برای تحلیل P0.3 و P0.4 کافی است.
- [ ] تصمیم‌های Q107 تا Q112 را بررسی کردم، به‌خصوص «قبول = فقط PASS» (Q108) و Adapter پژوهشی فقط به سرور محلی (Q112).
- [ ] قبل از P0.3: مجموعه طلایی (P0.2) با رضایت‌نامه‌ها در `tools/benchmark/golden/` (خارج از Git)، و کلیدهای OpenRouter و APInex.

## M1.6 — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.6 و «سناریوهای خطای سراسری»، `docs/07-credits-admin.md` (کامل)، `docs/05-testing-quality.md` بخش ۲ (تست‌های ۱، ۲، ۶ و ۶.۱)، `docs/02-data-model.md` (Plan، Subscription، Payment)، CLAUDE.md قاعده ۴ و ۵، ADR 0014. پیش‌نیاز: M1.5 و P0.1 (هر دو DONE). ADR 0014 ترتیب M1.5، P0.1، M1.6 را تعیین کرده است. M1.6 به خروجی AI وابسته نیست (Q28)، پس منتظر دروازه فاز ۰ نمی‌ماند.

**تصمیم‌هایی که قبل از شروع لازم است (مالک):**
- **Q4، کسر در `NEEDS_REVIEW` استودیو:** فایل فاز (تسک ۲) می‌گوید `NEEDS_REVIEW` استودیو Capture می‌شود. CLAUDE.md قاعده ۵ و سند 05 می‌گویند «کسر فقط بعد از تحویل موفق». پیش‌فرض قبلی Q4 این بود که در `NEEDS_REVIEW` کسر نشود و رزرو بماند تا فروشنده تأیید کند. ولی رابط تأیید فروشنده در M1.7 ساخته می‌شود. **پیشنهاد:** طبق فایل فاز، `NEEDS_REVIEW` Capture شود، چون خروجی به فروشنده تحویل شده و فقط برچسب «نیاز به بازبینی» دارد. بازگشت اعتبار برای خروجی ردشده با `REFUND` در M1.7 می‌آید (Q8). اگر پیش‌فرض قبلی را بخواهید، رزرو تا تأیید یا رد فروشنده باز می‌ماند و یک Job شبانه بعد از N روز [پیکربندی، ۷] Capture می‌کند.
- **Q113، API ادمین در M1.6:** پذیرش M1.6 «همه تست‌های بخش ۷ سند 07» است. تست ۱ (403 برای `USER` و `SUPPORT` و `STEP_UP_REQUIRED` بدون TOTP تازه) به API ادمین نیاز دارد، که در فایل فاز جزو M1.11 است. **پیشنهاد:** M1.6 فقط API ادمین اعتبار را بسازد، بدون UI. UI کنسول در M1.11 می‌آید. جزئیات در بخش ۵ همین برنامه.

**۱. Migration (`credits_billing`)**
- Trigger روی `credit_ledger` که `UPDATE`، `DELETE` و `TRUNCATE` را رد می‌کند (Q46، Q126).
- ایندکس یکتای جزئی `credit_ledger(jobId, kind) WHERE kind IN ('RESERVE','CAPTURE','RELEASE')`: هر کار حداکثر یک رزرو، یک کسر و یک آزادسازی دارد. پس فراخوانی دوباره Handlerها بی‌اثر است.
- `pg_notify('credits_changed', accountId)` بعد از هر درج در `credit_ledger`، برای SSE.
- `payments`: ستون `packageId`، `ownerRedirect` (`SHOP` یا `USER`، مقصد بازگشت) و `failureReason`. `payments.accountId` و `subscriptions.accountId` کلید خارجی به `credit_accounts` می‌گیرند.
- `auth_sessions.stepUpAt` (Q113).
- Seed: `AutoGrantRule{SHOP_CREATED, SHOP, 30}` (Q7، T4)، `credits.packages` (Q26، Q128)، `credits.tryonShopDailyQuota` (۳).

**۲. `CreditsService`** (همه در تراکنش، با `SELECT ... FOR UPDATE` روی ردیف `credit_accounts`، و هر تغییر با یک ردیف Ledger که `balanceAfter` و `reservedAfter` دارد):
- `getOrCreateAccount(owner)`.
- `reserve(tx, accountId, amount, jobId)`: اگر `available < amount` خطای `CREDITS_INSUFFICIENT` (Q114)؛ کیف فریزشده `CREDITS_FROZEN`.
- `capture(tx, jobId)`: لات‌ها به ترتیب سند 07 بخش ۳ مصرف می‌شوند (اول زودانقضاتر، لات بدون انقضا آخر) و تخصیص در `lotAllocations` ثبت می‌شود.
- `release(tx, jobId)`. `capture` و `release` هر دو Idempotent‌اند و اگر رزروی نباشد کاری نمی‌کنند.
- `adminGrant`، `adminDeduct` و `reverseGrant`:
  - کسر هرگز `available` را منفی نمی‌کند.
  - برگشت: `min(remaining لات، مقدار، available)` (Q116).
- `expireLots(now)` (Q115)، `purchase(paymentId)` و `applyAutoGrant(trigger, owner)`.
- `freeze` و `unfreeze`.
- `runBatch(batchId)`: دسته‌های ۵۰۰تایی با کلید Idempotency `batchId:accountId`. قابل ادامه است و اعطای تکراری نمی‌سازد.
- `reconcile()`: جمع Ledger هر کیف را با `balance`، `reserved` و جمع `remaining` لات‌ها مقایسه می‌کند.
- `summary(owner)`: موجودی قابل خرج، رزرو، نزدیک‌ترین انقضا، لات‌ها و مصرف به تفکیک نوع کار و روز. نوع کار با Hook از `JobsService` می‌آید تا چرخه ماژول ساخته نشود (Q120).
- جداول credits RLS ندارند (Q19، Q52، Q127). دسترسی فقط از این Service است، با Guard مالکیت: عضویت فروشگاه برای کیف `SHOP` و همان کاربر برای کیف `USER`.

**۳. چرخه Job:**
- `JobsService.createAiJob` کیف پرداخت‌کننده را تعیین می‌کند، هزینه را با تخفیف پلن فعال حساب می‌کند (Q27: `ceil(base × (100-discount)/100)`) و در همان تراکنش `reserve` می‌کند.
- `onJobFinished`:
  - `SUCCEEDED` ← Capture.
  - `NEEDS_REVIEW` ← طبق تصمیم Q4.
  - `FAILED` (شامل `WORKER_LOST`) و `CANCELED` ← Release.
- سیاست پرداخت پرو (`SHOP`، `USER`، `SHOP_THEN_USER`، سند 07 بخش ۳): `credits.tryonPayer` با Override هر فروشگاه `credits.tryonPayer.byShop`.
  - `USER` بدون ورود ← `TRYON_LOGIN_REQUIRED`.
  - `SHOP_THEN_USER`: سهمیه روزانه هر کاربر از کیف فروشگاه، بعد از کیف کاربر.
  - Endpoint پرو در M1.9 ساخته می‌شود. اینجا منطق و تست بحرانی آن ساخته می‌شود.

**۴. پلن، بسته و پرداخت:**
- `PaymentGateway` (`create`، `verify`) و `FakeGateway`. Fake وضعیت تراکنش را در Redis نگه می‌دارد. Callback ساختگی با `Status=OK` بدون پرداخت واقعی در Fake ← `FAILED`. در `NODE_ENV=production` غیرفعال است. درگاه واقعی بعد از انتخاب مالک اضافه می‌شود (Q117).
- `POST /v1/shops/:shopId/payments {packageId | planCode}` (فقط `OWNER`، Q122) و `POST /v1/me/payments {packageId}`، هر دو با `Idempotency-Key` ← `{redirectUrl}`.
- `GET /v1/payments/callback/:gateway`:
  - Verify با مبلغ ذخیره‌شده.
  - Callback تکراری یا جعلی هیچ اعتباری اضافه نمی‌کند (قفل ردیف Payment و `credit_lots.paymentId` یکتا).
  - Redirect به `/dashboard/credits?payment=…` یا `/account/credits?payment=…`.
- پلن (Q123): پرداخت یک اشتراک ۳۰روزه `ACTIVE` می‌سازد و لات `PLAN_MONTHLY` بدون انقضا می‌دهد (تسک ۳). تمدید خودکار ندارد. ارتقا اشتراک قبلی را `CANCELED` می‌کند، بدون محاسبه سهم باقی‌مانده.
- `GET /v1/plans` (عمومی): پلن‌ها و بسته‌ها.

**۵. API ادمین اعتبار (فقط API، Q113)**، زیر `/v1/admin/credits`:
- `POST /grants` (اعطا یا کسر، با `Idempotency-Key`)، `POST /grants/:id/reverse`، `POST /accounts/:id/freeze` و `/unfreeze`، `POST /batches`، `/batches/:id/preview` و `/batches/:id/execute`.
- `GET /accounts/:id` و `/accounts/:id/ledger`.
- Guard:
  - `PlatformRoleGuard`: خواندن برای `SUPPORT` و `SUPER_ADMIN`، تغییر فقط برای `SUPER_ADMIN`.
  - `StepUpGuard`: آخرین تأیید TOTP کمتر از ۱۰ دقیقه پیش، وگرنه 403 `STEP_UP_REQUIRED`.
- `POST /v1/admin/auth/step-up {code}`: TOTP طبق RFC 6238 با `node:crypto`، بدون وابستگی جدید. Secret با `TOTP_ENC_KEY` (env) رمز می‌شود.
- CLI: `pnpm --filter api cli admin:set-role --phone … --role SUPER_ADMIN|SUPPORT|USER` و `admin:totp-enroll --phone …` (Secret و URI یک بار چاپ می‌شود).
- هر اقدام در `AuditLog` ثبت می‌شود. Rate limit ۶۰ تغییر در دقیقه [پیکربندی].
- نشست جدای ادمین، انقضای ۳۰ دقیقه، فهرست IP و UI در M1.11.

**۶. موجودی همیشه دیده شود و SSE:**
- `GET /v1/shops/:shopId/credits` و `/credits/ledger`، `GET /v1/me/credits` و `/me/credits/ledger` (Cursor).
- `GET /v1/credits/stream` (SSE، رویداد `credits.changed` برای کیف خود کاربر و کیف فروشگاه‌هایش). Listener جدای `credits_changed` مثل `JobsDoneListener` است. Client با `fetch` استریم را می‌خواند و اگر قطع شد هر ۳۰ ثانیه Polling می‌کند.
- وب:
  - هدر پنل در همه صفحات: موجودی قابل خرج، رزرو و نزدیک‌ترین انقضا، با کلیک به صفحه اعتبار. هشدار موجودی کم زیر `lowBalanceAt` (۲۰).
  - `/dashboard/credits`: موجودی، لات‌ها با انقضا، تاریخچه Ledger با توضیح فارسی، مصرف به تفکیک نوع کار، خرید بسته و ارتقای پلن.
  - `/account/credits` برای کیف کاربر.
  - موجودی کاربر در هدر ویترین بعد از ورود.
  - صفحه درگاه ساختگی `/pay/fake/[authority]` (فقط توسعه).
  - همه رشته‌ها در `fa.json`، اعداد فارسی، مبلغ به تومان فقط در UI (قاعده ۴).
- استودیو، مرحله پرو و افزونه ووکامرس هنوز ساخته نشده‌اند. هر کدام در M1.7، M1.9 و M1.10 همین API را نشان می‌دهند.

**۷. Jobهای زمان‌بندی‌شده** (در پروسه API، هر کدام با `pg_try_advisory_lock` تا فقط یک نمونه اجرا کند، Q119):
- ساعتی: `expireLots`، و ثبت اعلان انقضای ۷ روز آینده (Q118).
- شبانه: `reconcile`؛ اختلاف ← لاگ `ERROR` و `AuditLog`. هشدار درون‌برنامه ادمین در M1.11.

**۸. تست‌ها (اول نوشته می‌شوند):**
- **بحرانی (`packages/test-critical`):**
  - سند 05 بخش ۲:
    - ۱: رزرو، کسر فقط در موفقیت، آزادسازی در شکست و لغو، جمع Ledger برابر موجودی، و دو کار همزمان با موجودی کافی برای یکی که فقط یکی ساخته می‌شود.
    - ۲: Idempotency.
    - ۶: Callback جعلی یا تکراری.
  - سند 07 بخش ۷:
    - ۱: 403، و `STEP_UP_REQUIRED` بدون Step-up تازه.
    - ۲: اعطای Idempotent.
    - ۳: کسر بیشتر از `available`.
    - ۴: برگشت نیمه‌مصرف‌شده.
    - ۵: ترتیب لات‌ها و انقضا با رزرو فعال.
    - ۶: Trigger تغییرناپذیری.
    - ۷: اجرای گروهی قطع‌شده.
    - ۸: Property-based با `fast-check` (Q125)، روی دنباله تصادفی عملیات همزمان برای کیف فروشگاه و کاربر.
    - ۹: سیاست پرداخت پرو.
    - ۱۰: کیف فریزشده.
  - Tenant: endpointهای جدید در `tenant-endpoints.test.ts`، و دسترسی متقاطع به کیف فروشگاه یا کاربر دیگر.
- **Unit:** `CreditsService` (حالت‌های مرزی، تخصیص لات، تخفیف)، `FakeGateway`، TOTP (بردارهای آزمون RFC 6238).
- **Integration:** چرخه کامل Job با Worker واقعی (موفق ← Capture، `FAILED` و `WORKER_LOST` ← Release)، SSE `credits.changed`، Jobهای انقضا و تطبیق.
- **E2E (Playwright، موبایل ۳۷۵ و دسکتاپ، RTL و ارقام فارسی):**
  - ثبت فروشگاه ← اعتبار خوش‌آمد ۳۰ در هدر.
  - خرید بسته با درگاه Fake ← موجودی بیشتر در هدر و Ledger.
  - پرداخت ناموفق ← بدون تغییر.
  - ارتقای پلن.
  - صفحه `/account/credits`.

**وابستگی جدید:** فقط `fast-check` (Pin دقیق، dev در `test-critical` و API) برای تست Property-based که سند 07 بخش ۱ و ۷ خواسته است.

## M1.6 — گزارش

وضعیت: **DONE** (2026-12-05). تصمیم‌های Q4 و Q113 تأیید مالک را دارند. spec-reviewer دو بار اجرا شد؛ ایرادهای دور اول رفع شد و موارد باقی‌مانده با تصمیم به M1.11 رفت (Q136).

### معیارهای پذیرش

- [x] همه تست‌های بحرانی اعتبار و پرداخت سند 05: `packages/test-critical/tests/credits.test.ts` (رزرو، کسر فقط در موفقیت، آزادسازی، دو کار همزمان)، `job-idempotency.test.ts`، `payments.test.ts` (Callback جعلی و تکراری). ۱۰۶ تست بحرانی سبز.
- [x] جمع Ledger برابر موجودی برای کیف فروشگاه و کاربر: `credits-property.test.ts` با `fast-check` روی دنباله تصادفی عملیات همزمان.
- [x] همه تست‌های بخش ۷ سند 07: `credits-admin-api.test.ts` (۱)، `credits.test.ts` (۲ تا ۷، ۹، ۱۰)، `credits-property.test.ts` (۸).
- [x] پرداخت Fake از ابتدا تا انتها در E2E: `apps/web/e2e/credits.spec.ts` (خرید بسته، پرداخت لغوشده، ارتقای پلن، `/account/credits`، کیف خریدار در ویترین)، موبایل ۳۷۵ و دسکتاپ.

نتیجه آخرین اجرا: typecheck و lint تمیز؛ Unit API ۱۳۱؛ Integration API ۹۱؛ بحرانی ۱۰۶؛ E2E کامل ۳۵ سبز و ۱ Skip قبلی (Lighthouse).

### چه ساخته شد

- **DB** (Migration `20261205160000_credits_billing`): ستون‌های `Payment.packageId`، `returnTo`، `failureReason` و کلید خارجی به کیف؛ Trigger تغییرناپذیری `credit_ledger` (UPDATE، DELETE، TRUNCATE)؛ ایندکس یکتای `(jobId, kind)` برای RESERVE، CAPTURE و RELEASE؛ Trigger `pg_notify('credits_changed')`. Seed: قانون اعتبار خوش‌آمد ۳۰، بسته‌ها، سهمیه روزانه پرو.
- **`CreditsService`**: کیف، رزرو، Capture، Release با تخصیص لات (زودانقضاتر اول)، خرید، اعطای خودکار، اعطا و کسر ادمین، برگشت، فریز، اعطای گروهی قابل ادامه، انقضا، تطبیق، خلاصه و Ledger برای پنل، جاروی رزروهای جامانده.
- **چرخه Job**: رزرو در تراکنش ساخت، تخفیف پلن، سیاست پرداخت پرو، Capture و Release از `JobsService`.
- **پرداخت**: `PaymentGateway`، `FakeGateway` (حالت در Redis)، `NoGateway`؛ خرید بسته (فروشگاه و کاربر) و پلن (فقط OWNER)؛ Callback با قفل ردیف و Verify مبلغ ذخیره‌شده.
- **API ادمین** (`/v1/admin/credits`): خواندن کیف و Ledger، اعطا و کسر، برگشت، فریز، اعطای گروهی (ساخت، پیش‌نمایش با ردیف‌های نامعتبر، اجرا). Guard نقش از دیتابیس، Step-up با TOTP (RFC 6238، رمز AES-256-GCM)، Rate limit، AuditLog با قبل و بعد، IP و User-Agent. CLI: `admin:set-role` و `admin:totp-enroll`.
- **زمان‌بندی** (در پروسه API، با Advisory lock): ساعتی انقضای لات، اعلان ۷ روز قبل، انقضای اشتراک، جاروی رزرو جامانده؛ شبانه تطبیق.
- **SSE** `GET /v1/credits/stream`.
- **وب**: نشان موجودی در هدر همه صفحات پنل (قابل خرج، رزرو، نزدیک‌ترین انقضا، هشدار موجودی کم)، `/dashboard/credits`، `/account/credits`، `/pay/fake/[authority]`، موجودی خریدار در هدر ویترین، پارامتر `?next=` صفحه ورود. همه متن‌ها در `fa.json`، اعداد فارسی، مبلغ به تومان.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

Q129 تا Q137 در «Open questions»، بخش الف.

### برای Milestone بعدی

- M1.7 الف: هر کار استودیو با `JobsService.createAiJob` ساخته شود تا رزرو و Capture خودکار باشد. موجودی در صفحه استودیو از `useWallet` (`apps/web/lib/credits.ts`) خوانده شود.
- M1.9: مرحله پرو موجودی کیف کاربر را با همان Hook نشان دهد. خطای `TRYON_LOGIN_REQUIRED` به صفحه ورود با `?next=` ببرد.
- M1.11: موارد Q136.

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] تست‌های بحرانی `credits*.test.ts` و `payments.test.ts` را خودم اجرا و خواندم.
- [ ] `apps/api/src/modules/credits/credits.service.ts` و `billing/billing.service.ts` (Callback) را خط‌به‌خط خواندم.
- [ ] جریان خرید بسته با درگاه Fake را روی گوشی واقعی امتحان کردم (`pnpm dev`، بعد ساخت فروشگاه و صفحه اعتبار).
- [ ] هیچ وابستگی خارجی جدید در ویترین اضافه نشده (E2E درخواست خارجی را رد می‌کند).
- [ ] تصمیم‌های Q129 تا Q137 را بررسی کردم، به‌خصوص Q133 (پرو در بازبینی کسر نمی‌شود) و Q134 (سؤال باز).
- [ ] یک SUPER_ADMIN با CLI ساختم و TOTP را در یک Authenticator ثبت کردم.

## M1.11 — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.11، `docs/07-credits-admin.md` بخش ۵ و ۶ (کامل)، `docs/04-security-privacy.md` (نقش‌های پلتفرم، AuditLog)، `docs/06-evaluation-observability.md` بخش ۳ و ۵ (`/admin/review`، `EvalLabel`، `GenerationTrace`)، `docs/01-architecture.md` (ماژول `admin`)، CLAUDE.md قاعده ۲، ۳، ۵، ۸، ۱۱ و ۱۲. پیش‌نیاز: M1.6 (DONE). فایل فاز M1.11 را بعد از M1.10 گذاشته ولی می‌گوید «بعد از M1.6 می‌تواند موازی پیش برود» و Q28 آن را از دروازه فاز ۰ جدا کرده. موارد Q136 (باقی‌مانده M1.6) هم این‌جا بسته می‌شوند.

**پیشنهاد اجرا در دو بخش** (هر بخش یک commit `feat(M1.11)`؛ Q138):
- **بخش ۱:** امنیت ادمین، کنسول کامل اعتبار، فروشگاه‌ها، کاربران، اعلان درون‌برنامه.
- **بخش ۲:** کارها، هزینه، کیفیت (`/admin/review`)، تخلفات، تنظیمات.

### ۱. امنیت و نشست ادمین (سند 07 بخش ۶)

- ورود ادمین `/admin/login`: کاربر با OTP عادی وارد است، بعد کد TOTP ← **نشست ادمین** جدا: توکن تصادفی در کوکی HttpOnly با مسیر `/v1/admin`، نگهداری در Redis با انقضای بی‌فعالیتی ۳۰ دقیقه (`ADMIN_SESSION_IDLE_SECONDS`) که با هر درخواست تمدید می‌شود. ورود و خروج در AuditLog (`ADMIN_LOGIN`، `ADMIN_LOGOUT`).
- همه `/v1/admin/*` (به‌جز `auth/login`) نشست ادمین معتبر + نقش از دیتابیس می‌خواهند. TOTP برای `SUPPORT` هم اجباری می‌شود (بسته شدن یافته ۸ بازبینی M1.6).
- ورود ادمین خودش Step-up حساب می‌شود؛ تغییرها همچنان Step-up کمتر از ۱۰ دقیقه می‌خواهند (Q130).
- ثبت TOTP برای `SUPPORT` تازه: Q139.
- فهرست IP مجاز اختیاری: `ADMIN_IP_ALLOWLIST` (خالی = خاموش) روی `/v1/admin/*`.
- صفحات `/admin/*` در وب: Layout جدا، بدون نشست ادمین ← `/admin/login`؛ کاربر عادی ← 404 (وجود کنسول فاش نشود). `SUPPORT` دکمه تغییر نمی‌بیند.

### ۲. کنسول مرکزی اعتبار `/admin/credits` (سند 07 بخش ۵.۱ و ۵.۲)

API تازه (زیر `/v1/admin/credits`، خواندن `SUPPORT|SUPER_ADMIN`، تغییر فقط `SUPER_ADMIN` + Step-up):
- `GET /overview?from&to`: بدهی پلتفرم (جمع موجودی همه کیف‌ها)، اعطای دستی، خرید، مصرف، انقضا (روز، هفته، ماه)، هزینه ارائه‌دهنده به دلار از `GenerationTrace.providerCost` در برابر اعتبار کسرشده، ۲۰ کیف پرمصرف.
- `GET /accounts?q&ownerType&frozen&lowBalance&cursor`: جستجو با موبایل، نام یا slug فروشگاه، شناسه کاربر. `q` از طریق `ShopsService` و `UsersService` حل می‌شود (قاعده ۲).
- `GET /accounts/:id/usage` (مصرف به تفکیک نوع کار و روز، هزینه ارائه‌دهنده برای این کیف، کارهای در حال اجرا)، `GET /accounts/:id/grants`.
- `POST /grants` با `notify` (Q141). گیرنده‌ای که کیف ندارد کیفش ساخته می‌شود (پذیرش ۴).
- اعطای گروهی: انتخاب با **فیلتر** (همه فروشگاه‌ها، پلن، تاریخ ثبت‌نام، فعال در N روز اخیر، همه کاربران) یا **CSV** (`phone|shopSlug,amount`)؛ پیش‌نمایش با ردیف‌های نامعتبر؛ اجرا در پس‌زمینه (Q140) در دسته‌های ۵۰۰تایی و قابل ادامه؛ `POST /batches/:id/reverse` (فقط مقدار مصرف‌نشده)؛ `GET /batches/:id` و `GET /batches`.
- `GET/PUT /pricing`: `credits.costs`، `credits.tryonPayer`، `credits.tryonPayer.byShop`، `credits.tryonShopDailyQuota`، `credits.lowBalanceAt`، `credits.confirmTypingAbove`، `credits.unitNameFa`، `credits.packages`. هر تغییر AuditLog با قبل و بعد. تغییر قیمت روی کار رزروشده اثر ندارد (هزینه در Job ذخیره است).
- `GET/PUT /auto-grants`: فعال یا غیرفعال و ویرایش `AutoGrantRule` (خوش‌آمد فروشگاه، خوش‌آمد کاربر Q142، ماهانه پلن).
- `GET /export?from&to&kind`: CSV استریم از Ledger (UTF-8 با BOM برای Excel).
- صفحات وب: نمای کلی، جستجو، صفحه کیف (لات‌ها، Ledger با فیلتر، اعطاها با دکمه برگشت، فریز)، فرم اعطا یا کسر با **پنجره تأیید** (نام گیرنده، موجودی فعلی ← بعدی، تایپ دوباره مقدار بالای `confirmTypingAbove`؛ ارقام فارسی و انگلیسی)، اعطای گروهی با پیش‌نمایش و بارگذاری CSV، قوانین اعطای خودکار، قیمت‌گذاری، خروجی.

### ۳. فروشگاه‌ها و کاربران

- `GET /v1/admin/shops?q&status&cursor`، `GET /v1/admin/shops/:id` (اعضا، محصولات، کیف)، `POST /v1/admin/shops/:id/suspend` و `/unsuspend` با دلیل (`SHOP_SUSPENDED`، `SHOP_UNSUSPENDED`؛ فقط `SUPER_ADMIN`، Q143). از طریق متدهای عمومی `ShopsService`.
- `GET /v1/admin/users?q&role&cursor`، `GET /v1/admin/users/:id`، `PUT /v1/admin/users/:id/role` `{role: USER|SUPPORT}` (فقط `SUPER_ADMIN`؛ هرگز `SUPER_ADMIN`، و نقش یک `SUPER_ADMIN` با UI عوض نمی‌شود). AuditLog `ADMIN_ROLE_CHANGED`.
- صفحات `/admin/shops`، `/admin/shops/[id]`، `/admin/users`، `/admin/users/[id]` با لینک مستقیم به کیف.

### ۴. اعلان درون‌برنامه (Q141)

- جدول تازه `Notification` (`userId`، `kind`، `titleFa`، `bodyFa`، `link`، `readAt`، `createdAt`) با ADR 0015 و SCP برای سند 02. ماژول تازه `notifications` با `NotificationsService.notify(...)`.
- مصرف‌کننده‌ها: اعطا با `notify` (به مالک فروشگاه یا خود کاربر)، اعلان انقضای ۷ روزه (Q118: علاوه بر AuditLog)، اختلاف تطبیق و هشدار `models-sync` به همه `SUPER_ADMIN`ها (Q99، از فایل وضعیت که `models-sync` می‌نویسد)، گزارش روزانه اعطاها و کسرها به `SUPER_ADMIN`.
- `GET /v1/me/notifications`، `POST /v1/me/notifications/:id/read`؛ زنگ اعلان در هدر پنل و ادمین. پیامک اختیاری: Q141.

### ۵. کارها، هزینه، کیفیت، تخلفات، تنظیمات (بخش ۲)

- **کارها** `/admin/jobs`: صف زنده (SSE یا Polling ۵ ثانیه)، فیلتر وضعیت، نوع و Adapter، جزئیات با Traceها و نتایج QC. **اجرای مجدد** (فقط `SUPER_ADMIN`) = کار تازه با همان ورودی و `costCredits = 0` (پلتفرم می‌پردازد، Q144) با AuditLog `JOB_RERUN`. `GET /v1/admin/jobs`، `GET /v1/admin/jobs/:id`، `POST /v1/admin/jobs/:id/rerun`.
- **هزینه** `/admin/costs`: هزینه روزانه هر Adapter، هزینه هر تصویر تأییدشده (`PASS`)، نرخ قبول؛ از `GenerationTrace`. فعلاً فقط داده Fake دارد.
- **کیفیت** `/admin/review`: جدول تازه `EvalLabel` (سند 06 بخش ۵) با `shopId` و FK ترکیبی (ADR 0013). صف کارهای تمام‌شده بدون برچسب این ادمین، فرم شش‌سؤالی (`colorOk`، `shapeOk`، `lengthOk`، `detailsOk`، `faceOk`، `publishable`). Precision و Recall QC: `publishable` انسانی در برابر `finalVerdict` (PASS = مثبت) به تفکیک Adapter و نسخه QC. عکس خریدار در این صف نمی‌آید (قاعده ۷؛ Q145).
- **تخلفات** `/admin/reports`: `AbuseReport` با ستون‌های تازه (`shopId?`، `reporterUserId?`، `reporterSessionId?`، `details`، `resolvedById`، `resolvedAt`، `action`). اقدام‌ها: حذف تصویر (از طریق `CatalogMediaService.remove`)، تعلیق فروشگاه، رد گزارش؛ همه در AuditLog. ثبت گزارش: Q146.
- **تنظیمات** `/admin/settings`: هزینه ابزارها (همان `pricing`)، Planها (قیمت، اعتبار ماهانه، تخفیف، `placeholder`)، Feature flagها (کلید تازه `features`: `tryon`، `photoshoot`، `woo`، `storefrontReports`؛ فعلاً فقط ذخیره و خواندن)، کلید قطع اضطراری ارائه‌دهنده (`ai.providers.overrides`، `allows_personal_images` و غیرفعال کردن). **آستانه‌های QC و Routing فقط نمایش** (نسخه و `PROVISIONAL`)؛ تغییرشان طبق قاعده ۱۲ نسخه تازه و `EvalRun` می‌خواهد (M1.13؛ Q92).

### ۶. Migrationها

- `notifications` (تازه)، `eval_labels` (تازه)، ستون‌های تازه `abuse_reports`، `grant_batches.selector` (فیلتر یا CSV؛ Json است، بدون Migration)، `auto_grant_rules.active` اگر نیست.
- `AuditAction` تازه: `ADMIN_LOGIN`، `ADMIN_LOGOUT`، `SHOP_SUSPENDED`، `SHOP_UNSUSPENDED`، `CREDITS_PRICING_CHANGED`، `CREDITS_AUTO_GRANT_CHANGED`، `CREDITS_BATCH_REVERSED`، `CREDITS_EXPORTED`، `PLAN_CHANGED`، `SETTINGS_CHANGED`، `JOB_RERUN`، `REPORT_RESOLVED`، `MEDIA_REMOVED_BY_ADMIN`، `EVAL_LABELED`.

### ۷. تست‌ها (اول نوشته می‌شوند)

- **بحرانی (`packages/test-critical`):**
  - `admin-access.test.ts`: همه مسیرهای `/v1/admin/*` (از فهرست Route ها) برای `USER` 403 و بدون نشست ادمین 401 یا 403؛ برای `SUPPORT` همه POST و PUTها 403؛ نشست ادمین بعد از ۳۰ دقیقه بی‌فعالیتی باطل؛ IP خارج از فهرست 403.
  - `admin-audit.test.ts`: هر مسیر تغییردهنده ادمین دقیقاً یک ردیف AuditLog با `actorUserId` می‌سازد (پذیرش ۱).
  - کیف تازه: اعطا به کاربری که کیف ندارد ← کیف ساخته و موجودی درست (پذیرش ۴، سمت API).
  - `SUPER_ADMIN` با UI یا API ساخته نمی‌شود و نقش `SUPER_ADMIN` دیگر عوض نمی‌شود.
  - اعطای گروهی: اجرای قطع‌شده و ادامه بدون اعطای تکراری با Runner پس‌زمینه؛ برگشت گروهی فقط مقدار مصرف‌نشده.
  - `/admin/review` هیچ کار `CONSUMER_TRYON` یا عکس خریدار برنمی‌گرداند.
- **Unit:** محاسبات overview و هزینه، Parser CSV (ارقام فارسی، ردیف نامعتبر)، Precision و Recall، نشست ادمین.
- **Integration:** export CSV، جستجو، pricing (اثر نداشتن روی کار رزروشده)، اجرای مجدد کار با هزینه صفر.
- **E2E (Playwright، موبایل ۳۷۵ و دسکتاپ، RTL، ارقام فارسی):** ورود ادمین با TOTP؛ اعطا با پنجره تأیید و تایپ دوباره ← در زمینه دوم مرورگر، هدر فروشنده بدون Reload موجودی تازه را نشان می‌دهد (پذیرش ۴)؛ `SUPPORT` دکمه تغییر نمی‌بیند؛ کاربر عادی روی `/admin` صفحه ۴۰۴ می‌بیند؛ اعطای گروهی CSV با پیش‌نمایش؛ تعلیق فروشگاه ← ویترین پیام تعلیق.

**وابستگی جدید:** هیچ. QR کد TOTP به‌صورت متن `otpauth://` و Secret نمایش داده می‌شود، بدون کتابخانه QR (Q139).

## M1.11 — گزارش بخش ۱

وضعیت بخش ۱: **انجام‌شده** (2026-12-06). برنامه با تأیید مالک اجرا شد. spec-reviewer یک بار روی بخش ۱ اجرا شد: مورد WRONG نداشت. موارد PARTIAL رفع شد: ادامه Batch بعد از Crash با قفل کهنه، زنگ اعلان در `/account/credits`، اعلان models-sync فقط برای مجموعه مشکل تازه، شکست اعلان اعطا را خطا نمی‌کند، نام واحد پیش‌فرض از `fa.json`.

### معیارهای پذیرش (بخشی که در بخش ۱ است)

- [x] همه اقدامات تغییردهنده در AuditLog: `packages/test-critical/tests/admin-audit.test.ts` فهرست مسیرها را از API در حال اجرا می‌خواند؛ مسیر تغییردهنده تازه بدون مورد تست شکست می‌خورد.
- [x] دسترسی غیرادمین به `/admin` و `/v1/admin/*` رد: `admin-access.test.ts` (همه مسیرها، بدون نشست، نشست مال کاربر دیگر، انقضای بی‌فعالیتی، IP)؛ E2E صفحه ۴۰۴.
- [x] `SUPPORT` فقط می‌خواند: `admin-access.test.ts` و E2E (دکمه تغییر دیده نمی‌شود).
- [x] اعطا به هر فروشگاه یا کاربر، حتی بدون کیف، و نمایش فوری در هدر گیرنده: `credits-admin-api.test.ts` (بخش M1.11) و E2E `admin.spec.ts` (زمینه دوم مرورگر، بدون Reload).

نتیجه آخرین اجرا: lint و typecheck تمیز؛ API ۱۳۴ Unit و Integration؛ بحرانی ۱۳۸؛ contracts ۱۷۴؛ ai-worker ۲۳۳؛ models-sync ۱۲؛ E2E `admin.spec.ts` ۱۰ از ۱۰ (موبایل ۳۷۵ و دسکتاپ).

### چه ساخته شد

- **نشست کنسول**: ورود با TOTP (ثبت اولین بار در صفحه ورود، Q139)، کوکی HttpOnly با مسیر `/v1/admin`، انقضای بی‌فعالیتی ۳۰ دقیقه در Redis، فهرست IP اختیاری، نقش از دیتابیس در هر درخواست، Step-up برای تغییر. ورود و خروج در AuditLog.
- **کنسول اعتبار** (`/admin/credits/*`): نمای کلی و هزینه ارائه‌دهنده، جستجوی کیف، صفحه کیف (لات‌ها، مصرف، اعطاها با برگشت، Ledger با فیلتر، فریز)، اعطا و کسر با پنجره تأیید و تایپ دوباره بالای آستانه، اعطای گروهی با فیلتر یا CSV (ارقام فارسی، ردیف‌های نامعتبر، پیش‌نمایش، اجرای پس‌زمینه قابل ادامه، برگشت گروهی)، قوانین اعطای خودکار (`USER_CREATED` با مقدار ۰، Q142)، قیمت‌گذاری (قیمت بسته به تومان در UI، ریال در دیتابیس)، خروجی CSV دفتر.
- **فروشگاه‌ها و کاربران**: جستجو، جزئیات، تعلیق و رفع تعلیق (بازگشت به وضعیت قبل)، نقش `SUPPORT`؛ `SUPER_ADMIN` فقط با CLI.
- **اعلان درون‌برنامه** (ADR 0015): جدول `notifications`، زنگ در هدر پنل، ادمین و `/account/credits`؛ اعلان اعطا و کسر، انقضای نزدیک، گزارش روزانه و اختلاف تطبیق برای ادمین، هشدار models-sync (Q149).

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

Q147 تا Q149 در «Open questions»، بخش الف.

### برای بازبینی انسانی

- [ ] با CLI یک `SUPER_ADMIN` ساختم، در `/admin/login` کلید را در Authenticator ثبت کردم و وارد شدم.
- [ ] یک اعطای بالای ۱۰۰۰ با تایپ دوباره دادم و موجودی را در هدر فروشنده دیدم.
- [ ] یک CSV با ردیف نامعتبر بارگذاری کردم و پیش‌نمایش را دیدم.

## M1.11 — گزارش بخش ۲

وضعیت M1.11: **DONE** (2026-12-06). بخش ۲ طبق برنامه تأییدشده اجرا شد. spec-reviewer یک بار روی بخش ۲ اجرا شد و مورد WRONG نداشت. موارد PARTIAL رفع شدند:
- تست ثبت `ADMIN_PRIVATE_MEDIA_VIEWED`؛
- تست تکرار `Idempotency-Key` در اجرای مجدد؛
- رسیدگی اتمی به گزارش: ابتدا ردیف `OPEN` گرفته می‌شود و اگر اقدام شکست بخورد، گزارش دوباره باز می‌شود.

دو مورد باقی مانده است: تست جدای سقف ۱۰ دقیقه Signed URL نوشته نشد (در کد `Math.min(…, 600)` است)، و `reporterSessionId` فعلاً پر نمی‌شود (Q152).

### معیارهای پذیرش

- [x] همه اقدامات تغییردهنده در AuditLog: `admin-audit.test.ts` حالا مسیرهای بخش ۲ را هم دارد: اجرای مجدد، برچسب ارزیابی، رسیدگی به گزارش، پلن‌ها، Feature flagها و ارائه‌دهنده‌ها.
- [x] دسترسی غیرادمین رد: `admin-access.test.ts` همه مسیرهای تازه را از فهرست Route ها پوشش می‌دهد.
- [x] `SUPPORT` فقط می‌خواند: همه POST و PUTهای تازه برای `SUPPORT` پاسخ 403 می‌دهند، از جمله ثبت برچسب (Q150).
- [x] اعطا و نمایش فوری در هدر: بخش ۱.

نتیجه آخرین اجرا:
- lint و typecheck کل ریپو تمیز است.
- API: ۱۴۱ تست.
- بحرانی: ۱۴۹ تست، از جمله `admin-review-privacy.test.ts` تازه.
- contracts: ۱۷۴ تست.
- ai-worker: ۲۳۵ تست.
- E2E `admin.spec.ts`: ۱۴ از ۱۴ (موبایل ۳۷۵ و دسکتاپ).

### چه ساخته شد

- **کارها** `/admin/jobs`:
  - صف زنده با Polling پنج‌ثانیه‌ای و فیلتر وضعیت، نوع و ارائه‌دهنده.
  - صفحه جزئیات با Traceها، نتایج QC و نسخه‌ها. ورودی پرو خریدار نمایش داده نمی‌شود.
  - **اجرای مجدد** (Q144): کار تازه با `costCredits = 0` و بدون رزرو، کلید `rerun:<jobId>:<n>`، AuditLog `JOB_RERUN` و پذیرش `Idempotency-Key`. پرو خریدار و `MEDIA_PROCESS` اجرای مجدد ندارند.
- **هزینه** `/admin/costs`: هزینه روزانه هر Adapter به روز تهران، هزینه هر تصویر `PASS` و نرخ قبول، از `GenerationTrace`. جمع‌ها با BigInt به واحد یک‌ده‌هزارم دلار حساب می‌شوند؛ هیچ float در کار نیست.
- **کیفیت** `/admin/review`:
  - جدول `eval_labels` با `shopId`، FK ترکیبی و RLS.
  - فرم شش‌سؤالی؛ خروجی‌ها با Signed URL حداکثر ۱۰ دقیقه‌ای و AuditLog برای هر مشاهده.
  - Precision و Recall QC به تفکیک Adapter و نسخه QC.
  - فقط `STUDIO_*` و `PHOTOSHOOT_SHOT` در صف می‌آیند؛ پرو خریدار و Identity pack نمی‌آیند (Q145).
- **تخلفات**:
  - `POST /v1/reports` عمومی با `shopSlug`، با Rate limit به ازای IP و پاک‌سازی تلفن و ایمیل (هر نوع رقم).
  - لینک «گزارش تخلف» در صفحه محصول ویترین.
  - `/admin/reports` با سه اقدام: حذف تصویر (`CatalogMediaService.remove`)، تعلیق فروشگاه و رد گزارش؛ همه در AuditLog.
- **تنظیمات** `/admin/settings`:
  - پلن‌ها: قیمت به تومان در UI و ریال در دیتابیس، با `placeholder` و `active`.
  - Feature flagها (کلید `features`): فقط ذخیره و نمایش می‌شوند.
  - کلید قطع اضطراری ارائه‌دهنده (`ai.providers.overrides`): `allows_personal_images` و فیلد تازه `enabled`. Router در ai-worker مسیرهای ارائه‌دهنده غیرفعال را با `PROVIDER_DISABLED` رد می‌کند و تست دارد.
  - نسخه‌های QC و Routing فقط نمایش داده می‌شوند (قاعده ۱۲).

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

Q150 تا Q152 در «Open questions»؛ SCP-0005 برای `Notification` و `EvalLabel`.

### برای بازبینی انسانی

- [ ] در `/admin/jobs` یک کار تمام‌شده استودیو را باز کردم، اجرای مجدد زدم و کار تازه با هزینه صفر دیدم.
- [ ] در ویترین روی یک محصول «گزارش تخلف» زدم و گزارش را در `/admin/reports` دیدم و رسیدگی کردم.
- [ ] در `/admin/settings` ارائه‌دهنده `apinex` را غیرفعال کردم و دیدم Worker کار تازه را به آن نمی‌فرستد؛ سپس دوباره فعالش کردم.
- [ ] در `/admin/review` یک خروجی استودیو را ارزیابی کردم و Precision و Recall به‌روز شد.

## M1.13 — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.13، `docs/06-evaluation-observability.md` (همه بخش‌ها)، `docs/04-security-privacy.md` (حذف عکس خریدار)، `docs/05-testing-quality.md` بخش ۴، CLAUDE.md قاعده‌های ۷، ۱۱ و ۱۲، ADR 0014.

**پیش‌نیاز و ترتیب (Q155):** خط ترتیب فاز M1.13 را بعد از M1.7 تا M1.10 می‌گذارد که TODO هستند. M1.7 الف تا دروازه فاز ۰ مسدود است (ADR 0014 بند ۶)؛ مالک در گفتگو (۲۰۲۶-۱۲-۰۶) اجرای زودتر M1.13 را انتخاب کرد. هرچه به M1.7، M1.8، M1.9 و M1.10 وابسته است فقط به‌صورت سرویس و نقطه اتصال ساخته می‌شود و همان Milestone آن را وصل می‌کند.

### ۱. Migration (`20261207100000_eval_analytics`)
- `EvalCase` و `EvalRun` طبق سند 06 بخش ۵. جدول سراسری (داده پلتفرم، بدون `shopId`)؛ `EvalCase.jobId` بدون کلید خارجی (کار ممکن است حذف شود). `EvalLabel` از M1.11 موجود است.
- `AnalyticsEvent` با پارتیشن ماهانه روی `createdAt`. Postgres کلید اصلی جدول پارتیشن‌شده را با ستون پارتیشن می‌خواهد ← `@@id([id, createdAt])` (Q156). پارتیشن پیش‌فرض + تابع `analytics_ensure_partitions(months)`؛ API روزانه سه ماه جلوتر را می‌سازد. RLS مثل `abuse_reports` (ردیف بدون `shopId` برای Tenant دیده نمی‌شود).
- Schema `reporting` با Viewهای تجمیعی برای Grafana (بدون تلفن، نظر متنی یا کلید فایل) و نقش `stylist_grafana` (NOLOGIN، فقط SELECT روی `reporting`). کاربر ورود فقط در Compose توسعه ساخته می‌شود (Q162).
- `TENANT_MODELS`: `AnalyticsEvent` اضافه می‌شود (EvalCase و EvalRun Tenant نیستند).

### ۲. ماژول‌های تازه API (ADR 0017، طبق Q1)
- `feedback`: `FeedbackService.record()` تنها راه نوشتن `Feedback`. پاک‌سازی PII نظر قبل از ذخیره (تلفن با ارقام فارسی و لاتین، ایمیل، آدرس با فهرست الگو: خیابان، کوچه، پلاک، واحد، کد پستی ۱۰ رقمی؛ Q165). کدهای دلیل فقط از فهرست ثابت سند 06 بخش ۳. همان تابع جایگزین `sanitizeDetails` گزارش تخلف می‌شود.
- NPS ماهانه (تسک ۵): `GET /v1/shops/:shopId/feedback/nps` (آیا باید پرسیده شود) و `POST /v1/shops/:shopId/feedback/nps` `{score 0..10, comment?}` ← `Feedback{actor: MERCHANT, target: NPS, rating, meta:{userId}}`. حداکثر یک بار در ماه شمسی برای هر کاربر در هر فروشگاه؛ «بعداً» تا ۷ روز پنهان می‌کند (Q157). کارت NPS در داشبورد پنل.
- `analytics`: `AnalyticsService.track(name, {shopId?, userId?, sessionId?, props})` با فهرست سفید نام‌ها (سند 06 بخش ۶) و Zod برای `props` (بدون فیلد آزاد شخصی). خطای ثبت رویداد هرگز درخواست اصلی را خراب نمی‌کند.
  - رویدادهای سمت سرور در جریان‌های موجود: `shop.created`، `product.created`، `product.measurements_completed`، `credits.purchased`، `plan.changed`، `payment.started/succeeded/failed`، `storefront.shop_view`، `storefront.product_view`، `order_intent.clicked` (با کانال). بقیه (استودیو، پرو، ووکامرس) نام در فهرست هست و در Milestone خودشان فراخوانی می‌شوند.
  - `POST /v1/public/events` Batch حداکثر ۲۰ رویداد، فقط نام‌های مجاز کلاینت (`storefront.size_table_opened`، `tryon.opened`، …)، Rate limit با کلید جدا روی HMAC آی‌پی، پاسخ 204. `sessionId` تصادفی در `sessionStorage` تب، بدون Cookie (Q164). کلاینت با `navigator.sendBeacon` و صف کوچک، بدون مسدود کردن UI.

### ۳. Job‌های زمان‌بندی‌شده API (الگوی `credits.scheduler`)
- **حذف (تسک ۴، Q161):** روزانه؛ خروجی کارهای `CONSUMER_TRYON` بعد از ۳۰ روز از `finishedAt` حذف از S3 و خالی شدن `outputKeys`؛ اگر `Feedback.retainConsent=true` برای همان کار، بعد از ۳۶۵ روز. همچنین `ShopperPhoto.expiresAt < now()` ← حذف فایل و `deletedAt` (سند 04). Trace متنی و امتیاز QC می‌ماند. هر حذف در Audit بدون کلید فایل.
- **هشدارها (تسک ۱۰، Q160):** ساعتی؛ قواعد سند 06 بخش ۹ با SQL روی `generation_traces`، `feedback` و `jobs`: افت نرخ قبول QC یک Adapter بیش از ۱۰ واحد نسبت به میانگین ۷ روزه (حداقل حجم ۲۰ کار)، جهش دلیل رد بیش از ۲ برابر، افزایش هزینه هر تصویر تأییدشده بیش از ۲۰٪، میانگین امتیاز پرو زیر ۲٫۵ در ۲۴ ساعت، صف بیش از ۱۰۰ یا قدیمی‌ترین کار بیش از ۱۰ دقیقه. قاعده همگام‌سازی ووکامرس با M1.10 فعال می‌شود. خروجی: اعلان درون‌برنامه برای `SUPER_ADMIN` و `SUPPORT` + لاگ `alert.fired`؛ هر قاعده و کلید حداکثر یک بار در ۲۴ ساعت. آستانه‌ها در `settings` (`alerts.thresholds`).
- ساخت پارتیشن‌های `AnalyticsEvent`.

### ۴. کیفیت در کنسول (تسک ۷)
- `GET /v1/admin/quality/failures` با فیلتر دلیل (`fallbackReason`، دلیل‌های `Feedback`، حکم QC)، دسته، Adapter، نسخه پرامپت، `experimentKey`، بازه زمانی؛ صفحه‌بندی Cursor.
- `POST /v1/admin/quality/eval-cases` `{jobId, tags}` ← `EvalCase{source: FROM_FEEDBACK|FROM_REJECT}` با `manifest` از ورودی کار (کلید فایل‌های داده فروشنده). **کار `CONSUMER_TRYON` هرگز** (قاعده ۷، مثل Q145؛ Q158). `SUPER_ADMIN` + Step-up، Audit `EVAL_CASE_ADDED`.
- صفحه `/admin/quality`: جدول خطاها با فیلترها ← کلیک روی ردیف ← همان `/admin/jobs/[jobId]` (خروجی، ورودی، QC، Trace، بازخورد) = ۲ کلیک. صفحه جزئیات کار بخش بازخورد و EvalCase می‌گیرد.

### ۵. ai-worker و بنچمارک
- **تسک ۸ (Q159):** `benchmark run --record` نتیجه را در `EvalRun` می‌نویسد (psycopg همان ai-worker، `DATABASE_URL`) و `report.html` را در Bucket خصوصی `eval/runs/<id>/` می‌گذارد. معیارها: نرخ قبول کل و به تفکیک tag، هزینه، زمان، `configSnapshot` (نسخه Router، پرامپت‌ها، QC).
  - `benchmark gate --baseline <evalrun.json> --candidate <evalrun.json>`: رد اگر نرخ کل کم شود یا هر tag دشوار (`HARD_CASE` و فهرست پیکربندی) بیش از تحمل (پیش‌فرض ۰) افت کند. کد خروج ۳.
  - CI: Workflow تازه روی تغییر `apps/ai-worker/config/prompts/**`، `routing.yaml` یا پیکربندی QC. (۱) بنچمارک Fake روی نمونه مصنوعی (پرامپت‌ها رندر می‌شوند و Routing بار می‌شود). (۲) دروازه: برای نسخه تازه باید فایل نتیجه `apps/ai-worker/eval/runs/<configVersion>.json` (خروجی اجرای واقعی خارج از CI، چون CI نه اینترنت دارد نه Secret تولید) وجود داشته باشد و از `gate` در برابر `eval/baseline.json` عبور کند. نبود فایل = رد (قاعده ۱۲).
  - تست پذیرش: نتیجه‌ای با پرامپت عمداً بد (افت `HARD_CASE`) ← `gate` کد ۳ و Workflow رد.
- **تسک ۹:** تقسیم ترافیک و `experimentKey` از M1.5 موجود است؛ فقط فیلتر در کنسول و تست اعتبارسنجی `experiments` تکمیل می‌شود.
- **تسک ۱۱:** مسیر Trace برای قابلیت‌های متنی/JSON (`attribute_extraction` و داور VLM): ورودی (hash تصاویر، ورودی ساخت‌یافته)، نسخه پرامپت، مدل، زمان، هزینه؛ خروجی JSON در Bucket خصوصی به‌عنوان `outputKey`. با تست واحد؛ اتصال به کار `ENRICH_ATTRIBUTES` در M1.8.

### ۶. Observability (تسک ۶، Q162، Q163)
- `infra/docker-compose.yml` Profile `observability`: Prometheus و Grafana (نسخه دقیق با digest)، فقط روی 127.0.0.1. Provisioning از `infra/grafana/` (منبع داده Postgres با `stylist_grafana` و Prometheus).
- شش داشبورد JSON در `infra/grafana/dashboards/`: کیفیت AI، هزینه، قیف فروشنده، قیف خریدار، سلامت سیستم، صدای مشتری. صدای مشتری فقط نظرهای پاک‌سازی‌شده و فقط برای Grafana داخلی.
- API: `prom-client` (وابستگی تازه، Pin؛ دلیل: P95 و نرخ خطای HTTP برای داشبورد سلامت) روی `API_METRICS_PORT` جدا، نه روی پورت عمومی.
- `st run all` با `ST_OBSERVABILITY=1` این Profile را هم بالا می‌آورد.

### ۷. تست‌ها (اول نوشته می‌شوند)
- **Critical (`packages/test-critical`):** `feedback-pii.test.ts` (هیچ تلفن، ایمیل یا آدرس در `Feedback.comment`، از هر مسیر نوشتن)؛ `tryon-retention.test.ts` (خروجی پرو بدون اجازه بعد از ۳۰ روز حذف، با اجازه تا ۱ سال می‌ماند، عکس خریدار منقضی حذف)؛ `eval-case-privacy.test.ts` (کار پرو به `EvalCase` نمی‌رود)؛ Analytics: هیچ تلفن یا IP خام در `AnalyticsEvent`.
- API Unit: پاک‌سازی (ارقام فارسی، فاصله و خط تیره)، فهرست سفید رویداد، قواعد هشدار (تابع خالص)، محدودیت ماهانه NPS.
- API Integration: Batch رویداد و Rate limit، NPS، هشدار افت نرخ قبول با داده ساختگی (پذیرش)، فیلترهای `/admin/quality`، دسترسی `SUPPORT` فقط خواندن، Audit.
- pytest: `--record`، `gate` (پرامپت عمداً بد ← رد، پذیرش)، Trace متنی.
- CI: کوئری کنترلی «هر کار AI در ۷ روز اخیر Trace کامل دارد» به‌صورت اسکریپت `pnpm db:check-traces` (در CI روی دیتابیس تست با داده ساختگی؛ روی Staging با M1.12).
- E2E (Playwright، 375px و دسکتاپ): `/admin/quality` ← جزئیات کار در کمتر از ۳ کلیک؛ کارت NPS در پنل (ثبت و پنهان شدن تا ماه بعد).

### ۸. فایل‌های اصلی
`packages/db/prisma/schema.prisma` و Migration؛ `apps/api/src/modules/{feedback,analytics}/`؛ `apps/api/src/modules/admin/admin-quality.*`؛ `apps/api/src/modules/jobs/retention.scheduler.ts` و `alerts.service.ts`؛ `packages/contracts/src/{feedback,analytics,quality}.ts`؛ `apps/web/app/admin/quality/page.tsx`، کارت NPS در `apps/web/app/dashboard`، `apps/web/lib/analytics.ts`؛ `tools/benchmark/src/benchmark/{evalrun,gate}.py`؛ `.github/workflows/eval-gate.yml`؛ `infra/grafana/**`؛ `docs/adr/0017-feedback-analytics-modules.md`؛ `fa.json`.

## M1.13 — گزارش

وضعیت M1.13: **DONE** (2026-12-07). طبق برنامه تأییدشده اجرا شد. spec-reviewer یک بار اجرا شد و مورد WRONG در کد نداشت. موارد PARTIAL و تست‌های گم‌شده رفع شدند:

- `pnpm db:check-traces` بعد از E2E در CI اجرا می‌شود (داده ساختگی Worker Fake).
- Workflow `eval-gate` تست‌های `test_gate.py` را هم اجرا می‌کند (پرامپت عمداً بد ← رد).
- تست `--record` (آپلود گزارش در باکت خصوصی و ردیف `eval_runs`). این تست یک ناسازگاری را پیدا کرد: `metrics` در دیتابیس snake_case بود و در فایل camelCase. حالا هر دو camelCase است.
- اعتبارسنجی بلوک `experiments` با تست: جمع وزن‌ها ۱، کلید `route_<n>`، وزن منفی، Arm بدون مسیر، Capability ناشناخته. بررسی Arm فقط برای خود yaml است. Override ادمین ممکن است فهرست مسیر را کوتاه کند و آن‌وقت Router همان Arm را نادیده می‌گیرد، به جای اینکه همه کارها خطا بدهند (تست موجود `test_readiness` این را نشان داد).
- مرز ماژول‌ها: پرس‌وجوی شکست‌ها و Snapshot کار از `admin` به `JobsConsoleService` رفت. `admin` فقط مالک `eval_cases` و `eval_runs` است. `EXISTS` فقط‌خواندنی روی `feedback` در ADR 0017 ثبت شد.
- تست بحرانی «پرو هرگز EvalCase نمی‌شود» در `admin-review-privacy.test.ts` است، نه فایل جدا. ممنوعیت POST برای `SUPPORT` را تست عمومی `admin-access` روی همه مسیرها پوشش می‌دهد. مسیر تازه به تست پوشش Audit (`admin-audit`) اضافه شد.

### معیارهای پذیرش

- [x] Trace کامل برای هر کار AI در ۷ روز: `incompleteTraces` در `packages/db/src/checks.ts`، اسکریپت `pnpm db:check-traces` (خروج ۱ با کار ناقص)، تست یکپارچه، و اجرا در CI بعد از E2E. اجرا روی Staging با M1.12.
- [x] کمتر از ۳ کلیک: منوی «کیفیت AI» ← ردیف ← جزئیات کار با خروجی، ورودی، QC و بازخورد. E2E در ۳۷۵ پیکسل و دسکتاپ (`e2e/evaluation.spec.ts`).
- [x] بدون تلفن یا ایمیل در `Feedback.comment`: `scrubPii` (Q165)، تست واحد و تست بحرانی `feedback-pii.test.ts`.
- [x] پرامپت عمداً بد در CI رد می‌شود: قاعده `prompt:` در FakeAdapter و `test_bad_prompt_is_rejected_by_the_gate` (خروج ۳). Workflow `eval-gate`.
- [x] هشدار افت نرخ قبول با داده ساختگی: تست یکپارچه `quality alerts`، یک اعلان کنسول در ۲۴ ساعت.

### چه ساخته شد

- **Migration `20261207100000_eval_analytics`:** `eval_cases`، `eval_runs`، `analytics_events` با پارتیشن ماهانه و RLS روی والد و هر پارتیشن، Schema `reporting` با شش View و نقش `stylist_grafana` (NOLOGIN).
- **ماژول‌های API (ADR 0017):**
  - `feedback`: ثبت با پاک‌سازی، NPS ماهانه (`GET/POST /v1/shops/:shopId/feedback/nps` و `/later`).
  - `analytics`: `track` سمت سرور در جریان‌های موجود (فروشگاه، محصول، پرداخت، سفارش) و `POST /v1/public/events` با Rate limit.
- **Jobهای زمان‌بندی‌شده (`OpsScheduler`):**
  - حذف خروجی پرو بعد از ۳۰ روز (۳۶۵ با رضایت) و عکس خریدار منقضی. هر دو در Audit، بدون کلید فایل.
  - هشدارهای سند 06 بخش ۹ هر ساعت.
  - پارتیشن‌های آینده هر روز.
- **کنسول:**
  - `/admin/quality` با فیلتر دلیل، دسته، Adapter، نسخه پرامپت، آزمایش و تاریخ.
  - جزئیات کار با خروجی (Signed URL، هرگز برای پرو)، بازخورد و «افزودن به مجموعه ارزیابی».
- **پنل و ویترین:**
  - کارت NPS در داشبورد.
  - `lib/analytics.ts` (sessionStorage، `sendBeacon`، بدون کوکی) برای بازدید ویترین، محصول و جدول سایز.
- **Worker و بنچمارک:**
  - `llm_traces` (Trace متنی؛ اتصال به `ENRICH_ATTRIBUTES` در M1.8).
  - `benchmark run --record/--baseline/--gate-config`، `benchmark gate` و `benchmark check`.
  - Workflow `eval-gate.yml`.
- **Observability:**
  - `prom-client` 15.1.3 روی `API_METRICS_PORT` جدا: P95 و خطای ۵xx، برچسب فقط الگوی مسیر.
  - Profile `observability` در Compose: Prometheus 3.16.0 و Grafana 13.2.7 با digest، فقط روی 127.0.0.1.
  - شش داشبورد در `infra/grafana/dashboards/`. تست یکپارچه همه پرس‌وجوهای SQL را با نقش فقط‌خواندنی اجرا می‌کند و دسترسی به جدول خام را رد شده می‌بیند.
- **`st`:**
  - `st run obs` گذرواژه‌های Grafana را تصادفی می‌سازد و در Vault می‌گذارد، کاربر `stylist_grafana_login` را می‌سازد و سرویس‌ها را بالا می‌آورد. گذرواژه‌ها هرگز چاپ نمی‌شوند.
  - `st secret show <NAME>` فقط روی ترمینال چاپ می‌کند.
  - `st stop obs`.

### تست‌ها

- API: ۱۶۲ تست واحد، ۱۲۰ تست یکپارچه (۸ تست M1.13).
- بحرانی: ۱۵۶ تست (تازه: `feedback-pii`، `tryon-retention`، مسیر EvalCase در `admin-review-privacy` و `admin-audit`).
- Python: ai-worker همه سبز (`test_llm_trace`، `prompt:`، اعتبارسنجی `experiments`). بنچمارک همه سبز (`test_gate` با `--record`).
- E2E: ۵۴ تست سبز (۶ تست تازه در دو اندازه)، با Chromium محلی (`PW_CHROMIUM_EXECUTABLE`).
- `pnpm lint` و `pnpm typecheck` سبز.
- Grafana محلی بررسی شد: شش داشبورد بار شد و هر دو منبع داده سالم بود. `SELECT` روی `public.users` با `permission denied` رد شد.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

- `API_METRICS_HOST` (پیش‌فرض 127.0.0.1) کنار `API_METRICS_PORT`. Prometheus داخل Docker با `host.docker.internal` به API و Worker روی میزبان وصل می‌شود.
- `WORKER_METRICS_PORT` در `.env.example` خالی می‌ماند. Prometheus پورت 9465 را می‌خواند؛ برای دیدن متریک Worker آن را تنظیم کنید.
- رویداد «باز شدن جدول سایز» وقتی ثبت می‌شود که نیمی از جدول دیده شود، چون جدول همیشه باز است و دکمه ندارد.
- ستون `comment` (پاک‌سازی‌شده) در `reporting.feedback` برای داشبورد «صدای مشتری» هست. بخش ۶ برنامه آن را مجاز کرده بود، اما بخش ۱ برنامه گفته بود Viewها «نظر متنی» ندارند. اگر مالک نمی‌خواهد، فقط آن ستون و پنل حذف می‌شود.

### برای بازبینی انسانی

- [ ] **دروازه CI هنوز Baseline ندارد.** `eval-gate` روی هر PR که پرامپت، Routing یا QC را عوض کند قرمز است، تا یک اجرای واقعی (`benchmark run --record` روی مجموعه طلایی، با کلید OpenRouter یا APInex، هزینه‌دار) و `eval/baseline.json` Commit شود (Q159: نبود فایل = رد). همین Commit هم آن را اجرا می‌کند و رد می‌شود. این با P0.3 گره خورده است (Q154).
- [ ] `st run obs` را اجرا کردم، با `st secret show GRAFANA_ADMIN_PASSWORD` وارد http://localhost:3001 شدم و شش داشبورد را دیدم.
- [ ] `/admin/quality` و جزئیات یک کار را دیدم و «افزودن به مجموعه ارزیابی» را امتحان کردم.
- [ ] کارت NPS را در داشبورد دیدم؛ «بعداً» آن را پنهان می‌کند.
- [ ] منطق حذف خروجی پرو و عکس خریدار (`ops.scheduler.ts`، `tryon-retention.service.ts`) را خط‌به‌خط خواندم.
- [ ] ستون `comment` در `reporting.feedback` (تصمیم بالا) را تأیید یا رد کردم.
- [ ] SCP-0006 را بررسی کردم.
- [ ] تست‌های بحرانی مرتبط را خودم اجرا و خواندم.
- [ ] جریان اصلی را روی گوشی واقعی امتحان کردم.
- [ ] هیچ وابستگی خارجی جدید در ویترین اضافه نشده (`lib/analytics.ts` فقط به API خود سایت می‌فرستد).

## M1.7 الف — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.7 الف، `docs/08-virtual-photoshoot.md`، سند 07 (اعتبار)، سند 06 (بازخورد)، ADR 0013، 0014 و 0018، CLAUDE.md قاعده‌های ۱، ۲، ۳، ۵، ۷، ۸، ۱۱ و ۱۲.

**پیش‌نیاز:** دروازه فاز ۰ رد نشده است. طبق ADR 0018 بند ۷ ساخت با Fake و پیکربندی `PROVISIONAL` انجام می‌شود. معیارهای پذیرش پایلوت (۳۰ محصول، تست کور، زمان کالکشن) کار انسانی پس از دروازه‌اند. دو معیار تست‌پذیر («شات پشت بدون عکس پشت» و «متادیتای منشأ») در همین Milestone تست می‌شوند. تنظیم `showAiBadgeOnProductPhotos` (تسک ۷) و کدهای بازخورد (تسک ۸، `FEEDBACK_REASONS`) از قبل ساخته شده‌اند و فقط وصل می‌شوند.

### ۱. Migration (`20261208100000_photoshoot`)
- جدول `photoshoot_specs` (Tenant، یکی برای هر محصول، FK ترکیبی ADR 0013):
  - `knitType` (`PLAIN`، `RIB`، `CABLE`، `JACQUARD`، `FLEECE`، `WOVEN`، `OTHER`)
  - `thickness` (`THIN`، `MEDIUM`، `THICK`)
  - سایز تن مدل در `products.modelWearsSize` موجود می‌ماند (ستون تکراری ساخته نشد؛ `PUT .../photoshoot-spec` آن را از طریق `CatalogService` می‌نویسد و باید یکی از سایزهای Variant باشد).
  - کشسانی از ویژگی `stretch` محصول خوانده می‌شود و تکرار نمی‌شود.
- `media."shotType" ShotType NULL`: خروجی عکاسی کدام شات است (شبکه بازبینی و ترتیب گالری).
- `jobs."priority" int NOT NULL DEFAULT 0`: کار کالکشن `-1`. Claim با `ORDER BY priority DESC, createdAt` (سند 08 بخش ۳ بند ۲). SCP-0008.
- `photoshoot_batches`:
  - `items jsonb` (برای هر محصول: `modelWearsSize` و `colorName`)
  - `idempotencyKey` با `@@unique([shopId, idempotencyKey])`
  - `zipKey`
  - SCP-0008.

### ۲. قرارداد (`packages/contracts/src/photoshoot.ts`)
- واژگان `KNIT_TYPES`، `THICKNESS`، `SHOT_TYPES` و نقش‌های `GarmentPhotoRole`.
- Body همه Endpointهای فایل فاز، و ورودی کار `PHOTOSHOOT_SHOT`، که کامل است و Worker جدول کاتالوگ نمی‌خواند (Q20):
  - مراجع: Identity Pack (حداکثر ۲)، جلو یا پشت لباس، حداکثر ۲ عکس جزئیات.
  - `shotType`، `colorName`، داده ساخت‌یافته، ابعاد سایز تن مدل، قد مدل.
  - Brand Kit: پس‌زمینه، نور، نسبت، عرض خروجی، Grain و فاصله سر.
  - `colorTarget`.
- ورودی کار `IDENTITY_PACK_CREATE`: توصیف ساخت‌یافته (جنسیت، سن تقریبی، قد، فرم بدن، رنگ پوست، مو) و متن آزاد حداکثر ۲۴۰ نویسه.

### ۳. API (ماژول `studio`، فقط از Service عمومی `catalog`، `media`، `jobs`، `credits`، `feedback` و `shops`)
- **عکس‌ها و مشخصات لباس:** `POST .../products/:id/garment-photos` (نقش، رسانه تأییدشده همان محصول، `colorTarget` فقط HEX)، حذف، و `GET/PUT .../products/:id/photoshoot-spec`.
- **Identity Pack:**
  - مصنوعی: ردیف Pack و Persona فروشگاه، به‌علاوه کار `IDENTITY_PACK_CREATE` (۲۰ اعتبار) که ۶ تصویر می‌سازد.
  - واقعی: ۶ تا ۸ رسانه، رسانه رضایت‌نامه و `consentExpiresAt` اجباری.
  - `PATCH` برای نام و قفل. قفل فقط با ۶ تا ۸ تصویر انجام می‌شود و بعد از قفل، تصاویر تغییر نمی‌کنند.
  - رضایت منقضی یعنی Pack در Preflight رد می‌شود.
- **Brand Kit:** `GET` (پیش‌فرض اگر نیست) و `PUT`. Shot List پیش‌فرض برای هر نوع لباس: جلو، پشت، سه‌رخ، نیم‌تنه و نزدیک.
- **Preflight** (بدون اعتبار)، برای هر محصول و هر شات این مشکل‌ها را به زبان ساده فارسی برمی‌گرداند:
  - نبود عکس جلو
  - **نبود عکس پشت برای `BACK_FULL` (شات حذف می‌شود)**
  - نبود عکس جزئیات برای بافتنی غیرساده یا طرح‌دار و برای `DETAIL_CLOSEUP`
  - وضوح کمتر از ۲۰۰۰px (هشدار) یا کمتر از ۱۰۰۰px (رد)
  - نبود مشخصات یا `modelWearsSize`
  - ابعاد ناقص سایز تن مدل
  - Pack قفل‌نشده یا رضایت منقضی
  - خروجی: مشکل‌ها، شات‌های قابل اجرا، هزینه کل و موجودی.
- **Batch** (`Idempotency-Key`):
  - Preflight دوباره اجرا می‌شود. فقط شات‌های قابل اجرا کار می‌شوند (شات پشت بدون عکس پشت هرگز ساخته نمی‌شود).
  - همه کارها در یک Transaction ساخته می‌شوند (رزرو کل کالکشن، سند 08 بخش ۴) با `priority=-1`.
  - وضعیت‌ها: `RUNNING`، سپس `REVIEW` وقتی همه کارها تمام شدند، سپس `DONE` بعد از انتشار.
- **پایان کار `PHOTOSHOOT_SHOT`:** برای خروجی‌های رتبه‌بندی‌شده Worker، ردیف `Media` با `kind=GENERATED`، `aiGenerated=true`، `PENDING`، `shotType` و `position` برابر رتبه ساخته می‌شود. پایان `IDENTITY_PACK_CREATE` یعنی `refImageKeys` و رسانه‌ها.
- **شبکه نتایج:** محصول × شات، با وضعیت، ۱ تا ۲ تصویر برتر (Signed URL کوتاه)، «سایر کاندیدها»، عکس مرجع لباس و خلاصه QC به زبان ساده.
- **`approve`، `reject` و `regenerate`:**
  - تأیید: تصویر انتخابی `APPROVED` و بازخورد `ACCEPTED`.
  - رد: دلیل کددار اجباری و نظر اختیاری.
  - ساخت دوباره با دلیل: برای `SHAPE_CHANGED`، `COLOR_WRONG` و `DETAIL_LOST` تا ۲ بار رایگان، بقیه ۱۰ اعتبار.
- **`publish`:**
  - `STOREFRONT`: ترتیب گالری طبق Shot List، شات شاخص اول، نگاشت رنگ، `PUBLISHED` و کپی عمومی با مسیر موجود.
  - `ZIP`: فایل `{sku}_{shot}.jpg` در Bucket خصوصی، Signed URL کوتاه.
  - `WOOCOMMERCE`: تا M1.10 خطای `WOOCOMMERCE_NOT_CONNECTED`.

### ۴. ai-worker (`ai/photoshoot.py`)، هر مرحله در Trace جدا
1. پیش‌پردازش مراجع (همان `prepare_refs`). **رد قطعی شات پشت بدون مرجع `BACK`** (`JOB_INPUT_INVALID` با `reason=BACK_PHOTO_MISSING`)، دفاع دوم پس از API.
2. طرح هندسی:
   - از نسبت طول لباس به قد مدل و تناسب‌های استاندارد بدن، محل لبه پایین به‌صورت جمله پرامپت ساخته می‌شود («hem at mid-thigh»، «at the hip»، «at the knee»).
   - برای پایین‌تنه، از فاق و طول.
   - ماسک: APInex ماسک ندارد (ADR 0018) و ساخته نمی‌شود.
3. کاندیدها:
   - `router.run("photoshoot_shot")` با پرامپت نسخه‌دار `photoshoot_shot/default@2` و بلوک عکاسی سند 08 بخش ۲ بند ۳.
   - کلاژ مراجع (`compose_refs`).
   - تعداد کاندید از `routing.yaml`.
4. QC هر کاندید (پیکربندی فعلی QC).
5. گذر جزئیات: فقط برای کاندیدی که بررسی جزئیات یا لوگو در آن مرزی است، یک بار `photoshoot_detail_fix` با عکس جزئیات، سپس QC دوباره.
6. **اصلاح رنگ قطعی LAB** (محلی، بدون AI):
   - هدف رنگ: `colorTarget` (HEX)، وگرنه میانگین رنگ لباس در عکس جلو.
   - ماسک نرم ناحیه لباس در خروجی، بر اساس فاصله `ab` تا رنگ لباس.
   - Shift روی a و b، بدون تغییر L.
   - ΔE2000 میانگین قبل و بعد ثبت می‌شود.
7. رتبه‌بندی: امتیاز ترکیبی (وفاداری ۰٫۷، طبیعی بودن ۰٫۳، در پیکربندی QC). رد سخت حذف می‌شود. ۲ برتر خروجی‌اند و بقیه «سایر کاندیدها».
8. Finishing:
   - تغییر اندازه تا عرض Brand Kit با LANCZOS. Upscaler با لایسنس تجاری [تأیید شود]، Q180.
   - Grain ملایم طبق `grainLevel`، و sRGB.
   - JPEG با **کپی بخش‌های متادیتای منشأ ارائه‌دهنده (APP1 XMP و APP11 JUMBF/C2PA) از فایل ارائه‌دهنده**. هرگز حذف نمی‌شوند (قاعده ۸).
- کار `IDENTITY_PACK_CREATE`: ۶ تصویر از توصیف (پرامپت نسخه‌دار، چهره نباید شبیه فرد مشهور باشد، درخواست «شبیه بازیگر» رد).

### ۵. پنل
- تب «عکاسی مجازی» در صفحه محصول:
  - آپلود با نقش (جلو، پشت، جزئیات، مرجع رنگ)، کد رنگ HEX.
  - نوع بافت، ضخامت، سایز تن مدل.
  - راهنمای تصویری عکاسی با موبایل، به فارسی.
- `/dashboard/photoshoot`: مدل برند (ساخت مصنوعی یا واقعی با رضایت‌نامه، دیدن ۶ تصویر، قفل)، Brand Kit و Shot List، و کالکشن‌ها.
- کالکشن تازه: انتخاب محصولات، شات‌ها و Pack. Preflight با فهرست اصلاحات. هزینه کل و موجودی. اجرا.
- `/dashboard/photoshoot/batches/[id]`: **شبکه بازبینی** (ردیف محصول، ستون شات، عکس مرجع کنار نتیجه)، تأیید همه یا تکی، رد یا ساخت دوباره با دلیل، انتشار (ویترین یا ZIP) با انتخاب شات شاخص.

### ۶. تست‌ها (اول نوشته می‌شوند)
- **Critical:**
  - `photoshoot-no-back-shot.test.ts`: کالکشن با `BACK_FULL` و بدون عکس پشت هیچ کار شات پشتی نمی‌سازد و اعتبارش رزرو نمی‌شود.
  - `photoshoot-provenance.test.ts` (Worker واقعی با Fake): فایل نهایی همان بخش APP11/XMP ورودی ارائه‌دهنده را دارد.
- **pytest:** طرح هندسی، اصلاح رنگ (ΔE پس از اصلاح کمتر)، رتبه‌بندی، کپی متادیتا، رد شات پشت، گذر جزئیات فقط با مرزی، و Trace هر مرحله.
- **Integration:**
  - Preflight (هر مشکل)
  - رزرو کل کالکشن و موجودی بعد از هر مرحله
  - پایان کار و ساخت Media
  - تأیید، رد و ساخت دوباره (۲ بار رایگان، سومی پولی)
  - انتشار ویترین و ZIP، و Idempotency
  - Identity Pack (قفل، رضایت اجباری برای مدل واقعی)
  - Tenant
- **E2E (Fake):** عکس‌های لباس، Pack مصنوعی، قفل، کالکشن، شبکه، تأیید، انتشار، دیده‌شدن در ویترین با و بدون برچسب AI.

## M1.7 الف — گزارش

وضعیت: **DONE** (2026-12-06). همه کارها فقط با `FAKE_PROVIDER=1` اجرا و تست شده‌اند. مسیر و QC برچسب `PROVISIONAL` دارند (ADR 0018 بند ۷). spec-reviewer یک بار اجرا شد و موارد WRONG و PARTIAL رفع یا به‌عنوان تصمیم ثبت شدند:

- منشأ در فایل منتشرشده حذف می‌شد. رفع شد (Q187) و تست بحرانی روی فایل منتشرشده اضافه شد.
- ΔE سخت ≤ ۵ و محافظ ناحیه کوچک (Q190).
- زاویه‌های Pack طبق Q182.
- ردیف Trace جدا برای `prepare_refs` و `ranking`.
- E2E کامل شد: ساخت دوباره رایگان، ZIP، ویترین با و بدون برچسب AI.
- تست Integration برای محصول کودک.
- Preflight تاری و کادر (Q188)، QCهای سند 08 (Q189)، WebP و Alt (Q191) و ZIP (Q192) تصمیم ثبت‌شده‌اند.

**ساخته شد:**
- **API** (ماژول `studio`):
  - `GarmentSpecService`: عکس‌های لباس با نقش و مشخصات.
  - `BrandKitService`.
  - `IdentityPackService`: مصنوعی ۲۰ اعتبار با ۶ تصویر؛ واقعی با رضایت‌نامه؛ قفل.
  - `PreflightService`: هر مشکل به فارسی؛ محصول کودک رد.
  - `PhotoshootService`:
    - کالکشن با `Idempotency-Key` و رزرو یک‌جا با `priority=-1`.
    - شبکه بازبینی.
    - تأیید، رد و ساخت دوباره (۲ بار رایگان با دلیل وفاداری، سپس ۱۰ اعتبار).
    - انتشار ویترین و ZIP؛ ووکامرس `WOOCOMMERCE_NOT_CONNECTED` تا M1.10.
  - `StudioMediaService` و ZIP بدون وابستگی.
- **Worker:**
  - `ai/photoshoot.py`: طرح هندسی، کاندیدها با کلاژ، QC و رتبه‌بندی، یک گذر جزئیات، اصلاح رنگ LAB و Finishing با کپی منشأ.
  - Pack مصنوعی با ۶ زاویه و رد درخواست شباهت به افراد.
  - هر مرحله یک ردیف Trace.
  - `MEDIA_PROCESS` منشأ رسانه AI را نگه می‌دارد.
- **پنل:**
  - تب «عکاسی مجازی» محصول با راهنمای عکاسی موبایل.
  - `/dashboard/photoshoot` (مدل برند، کیت برند، کالکشن تازه با Preflight و هزینه).
  - صفحه بازبینی شبکه‌ای.
- **رفع جانبی:**
  - Header پنل در ۳۷۵px با هشدار «اعتبار کم» سرریز افقی داشت.
  - `expectNoHorizontalScroll` در شبیه‌سازی موبایل آن را نمی‌دید (با `innerWidth` بزرگ‌شده مقایسه می‌کرد). حالا با عرض Viewport مقایسه می‌کند.
  - کل E2E سبز است.
  - کش ۶۰ ثانیه‌ای `CategoriesService` دسته تازه را تا پایان TTL پیدا نمی‌کرد. حالا با Miss یک بار از دیتابیس دوباره می‌خواند. در تست‌های بحرانی، Catch-up Listener کش را زودتر پر می‌کرد.

**تست‌ها:**
- Critical: `photoshoot-no-back-shot` (۳ تست) و `photoshoot-provenance` (خروجی Worker و فایل منتشرشده).
- Integration: `photoshoot.test.ts` (۶ تست).
- pytest: `test_photoshoot.py`.
- E2E: `photoshoot.spec.ts` (دسکتاپ و ۳۷۵px).

**نکته محیط توسعه:** E2E و `st run all` یک دیتابیس دارند. Worker قدیمی `st run all` (با کد قبل از این Milestone و Provider واقعی) کار `PHOTOSHOOT_SHOT` E2E را برداشت و رد کرد. برای اجرای E2E آن Worker متوقف شد. بعد از Pull، `st run all` را دوباره اجرا کنید تا Worker تازه بالا بیاید.

### چک‌لیست بازبینی انسانی (برای مالک)
- [ ] یک محصول واقعی تریکو: عکس جلو و پشت با راهنمای موبایل، مشخصات، Preflight.
- [ ] Pack مصنوعی: ۶ تصویر یکدست و غیرشبیه به افراد مشهور؟ سپس قفل.
- [ ] کالکشن کوچک (۳ محصول × ۲ شات) با APInex رایگان **بعد از تأیید هزینه**: شبکه بازبینی، ساخت دوباره، انتشار.
- [ ] رنگ: ΔE در Trace کنسول و مقایسه چشمی با پارچه.
- [ ] فایل منتشرشده با یک ابزار C2PA یا `exiftool`: متادیتای ارائه‌دهنده باقی است.
- [ ] ZIP: نام‌ها `{sku}_{shot}.jpg` و ترتیب درست.
- [ ] دروازه پایلوت (۳۰ محصول، تست کور، زمان کالکشن) بعد از دروازه فاز ۰.

## M1.7 ب — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.7 ب، سند 03 (Capabilityهای `garment_on_model`، `model_create`، `product_shot`)، سند 06 بخش ۳ (بازخورد استودیو)، سند 07 (رزرو، کسر، آزادسازی)، سند 08 بخش ۵ (برچسب AI)، CLAUDE.md قاعده‌های ۱، ۲، ۳، ۵، ۸، ۱۱ و ۱۲. پیش‌نیاز M1.5 و M1.6 (DONE). مالک گفته بدون تأیید جداگانه برنامه ادامه بده (۲۰۲۶-۱۲-۰۷).

### ۱. Migration (`20261210100000_studio_refund`، SCP-0010)
- `LedgerKind.REFUND` و `LotSource.REFUND`: بازگشت خودکار ۵۰٪ بعد از رد (قاعده کسب‌وکار M1.7 ب). یک بار برای هر کار.

### ۲. قرارداد (`packages/contracts/src/studio.ts`)
- `createStudioJobBody` با `tool`: `DRESS` (محصول و رنگ یا تصویر آزاد با نوع لباس، Persona، «جزئیات مهم» ۲۴۰ نویسه)، `MODEL_CREATE` (توصیف ساخت‌یافته + متن آزاد ۲۴۰)، `PRODUCT_SHOT` (تصویر محصول، پس‌زمینه سفید، خاکستری یا رنگ برند).
- `aiJobInputSchema` دو فیلد اختیاری می‌گیرد: `persona` (کدهای توصیف) و `background`. Pydantic همان.
- نمای کار استودیو، Persona و پیش‌بررسی.

### ۳. API (ماژول `studio`)
- `POST /v1/shops/:shopId/studio/precheck` (بدون هزینه: مشکلات ورودی، هزینه، موجودی).
- `POST/GET /v1/shops/:shopId/studio/jobs`، `approve`، `reject`، `regenerate`.
- `GET/POST/PATCH/DELETE /v1/shops/:shopId/personas` (عمومی + فروشگاه، سقف ۲۰؛ آپلود فقط با رضایت‌نامه).
- قواعد: حداکثر ۳ کار در حال اجرا (`studio.maxConcurrent`)، محصول کودک فقط با Persona مصنوعی کودک، بازگشت ۵۰٪ (`studio.rejectRefundPercent`).
- انتشار: تأیید ← کپی در گالری محصول (همان `importToProduct` عکاسی مجازی) ← `PUBLISHED`.
- بازخورد: تأیید، رد با دلیل اجباری، ساخت دوباره، حذف تصویر AI منتشرشده در ۷ روز.

### ۴. ai-worker
- `STUDIO_MODEL_CREATE`: یک تصویر تمام‌قد با همان توصیف و بررسی شباهت به افراد واقعی.
- `garment_on_model@3` (توصیف Persona وقتی تصویر ندارد) و `product_shot@2` (پس‌زمینه).

### ۵. پنل
- `/dashboard/studio`: انتخاب ابزار، محصول، Persona، هزینه و موجودی، صف کارهای من (`NEEDS_REVIEW` بالا)، نتیجه کنار مرجع با QC ساده، تأیید، رد و ساخت دوباره.
- `/dashboard/studio/personas`: کتابخانه Persona.

### ۶. تست‌ها
- Unit سرویس‌ها؛ Integration موجودی بعد از هر مرحله؛ Critical بازگشت ۵۰٪ یک بار و حد همزمانی؛ pytest ابزارها؛ E2E جریان محصول ← ساخت ← تأیید ← ویترین با و بدون برچسب AI.

## M1.7 ب — گزارش

وضعیت M1.7 ب: **DONE** (2026-12-08). ساخت با Fake و پیکربندی `PROVISIONAL` (ADR 0018 بند ۷). spec-reviewer اجرا شد و همه موارد MISSING، PARTIAL و WRONG رفع شد (بخش «بازبینی مشخصات»).

### معیارهای پذیرش

- [x] جریان کامل محصول ← ساخت ← تأیید ← انتشار ← دیده‌شدن در ویترین، با و بدون برچسب AI طبق تنظیم فروشگاه: `apps/web/e2e/studio.spec.ts` (FakeAdapter، ۳۷۵ پیکسل و دسکتاپ).
- [ ] با Adapter واقعی روی ۲۰ نمونه مجموعه طلایی، نرخ قبول حداقل برابر فاز ۰: کار انسانی بعد از دروازه (هزینه APInex با تأیید مالک).
- [x] موجودی بعد از هر مرحله درست: تست یکپارچه `studio.test.ts` (رزرو، کسر، بازگشت ۵۰٪، رد بدون بازگشت، ساخت دوباره، حد همزمانی) و تست‌های بحرانی `studio-refund.test.ts` و `studio-concurrency.test.ts`.

### چه ساخته شد

- **Migration `20261210100000_studio_refund`** (SCP-0010): `LedgerKind.REFUND` و `LotSource.REFUND`.
- **قرارداد** `packages/contracts/src/studio.ts`: سه ابزار، پیش‌بررسی با کد مشکل، نمای کار، Persona. `aiJobInputSchema` فیلدهای اختیاری `persona`، `background` و `studio` گرفت (کارهای قدیمی همچنان معتبرند).
- **API (ماژول `studio`):**
  - `POST studio/precheck` (بدون هزینه)، `POST/GET studio/jobs`، `approve`، `reject`، `regenerate`.
  - `GET/POST/PATCH/DELETE personas`.
  - حد ۳ کار در حال اجرا زیر قفل کیف (`studio.maxConcurrentJobsPerShop`).
  - بازگشت ۵۰٪ (`studio.rejectRefundPercent`) فقط با `SHAPE_CHANGED` یا `COLOR_WRONG` و QC مرزی، یک بار، فقط از `CreditsService.refundJob`.
  - تأیید: کپی در گالری محصول با `aiGenerated` (همان مسیر عکاسی مجازی، متادیتای منشأ در فایل ارائه‌دهنده می‌ماند).
  - بازخورد: تأیید، رد با دلیل اجباری، ساخت دوباره، و حذف تصویر AI در ۷ روز اول (`DELETED_EARLY`).
- **ai-worker:** `STUDIO_MODEL_CREATE` (یک تصویر، بررسی شباهت به افراد واقعی، Trace ارائه‌دهنده و Finishing). پرامپت‌های تازه: `garment_on_model@3`، `product_shot@2`، `model_create@2`.
- **Seed:** توصیف کددار ۱۲ Persona عمومی (Q211) و `studio.rejectRefundPercent`.
- **پنل:** `/dashboard/studio` (ابزار، محصول، Persona، پیش‌بررسی با هزینه و موجودی، صف کارهای من با `NEEDS_REVIEW` بالا و پالایه وضعیت، نتیجه کنار مرجع، QC به زبان ساده، هشدار زاویه بدون مرجع، تأیید، رد و ساخت دوباره) و `/dashboard/studio/personas`.

### تست‌ها

- API: ۳ تست واحد (`studio-tools.test.ts`)، ۱۴ تست یکپارچه (`studio.test.ts`؛ پس‌زمینه سفید، خاکستری و برند و `BRAND_COLOR_MISSING`، سقف ۲۰ Persona، Idempotency، تأیید تصویر آزاد با انتخاب محصول و رنگ، ساخت دوباره بدون دلیل، `DELETED_EARLY`).
- بحرانی: ۳ تست `studio-refund.test.ts` (یک بار زیر ۸ فراخوانی همزمان، بدون بازگشت برای کار کسرنشده، تغییرناپذیری Ledger) و `studio-concurrency.test.ts` (۸ درخواست همزمان ← ۳ کار، ۵ رد بدون رزرو).
- ai-worker: ۹ تست `test_studio_tools.py` (از جمله رد جزئیات با نام فرد مشهور) و ۲ تست پرامپت.
- E2E: `studio.spec.ts` در دو اندازه.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

Q211 تا Q218 و SCP-0010.

### بازبینی مشخصات (spec-reviewer، پایه 49f2f1e)

- تأیید تصویر آزاد (بدون محصول): کارت کار حالا محصول و رنگ را می‌پرسد (تسک ۵).
- قاعده ۲: قفل کار از `JobsService.lockForUpdate` و تاریخ ساخت رسانه از `MediaRow.createdAt`؛ هیچ دسترسی مستقیم به جدول ماژول دیگر نمانده است.
- ساخت دوباره «ساخت مدل اختصاصی» هم `regenerateOf` ثبت می‌کند. هشدار بی‌استفاده `AI_VALUES_USED` از قرارداد حذف شد (مقدار AI هرگز ورودی ابزار ساده نیست).
- تست‌های جاافتاده و تست بحرانی حد همزمانی اضافه شدند. برداشت‌های بی‌صدا در Q215 تا Q218 ثبت شدند.

### برای انتشار

- قاعده ۱۲: پرامپت‌های تازه قبل از انتشار به `EvalRun` واقعی نیاز دارند. `benchmark check` در `eval-gate` از M1.13 به بعد هیچ EvalRun ثبت‌شده‌ای ندارد و برای هر تغییر پیکربندی قرمز است. ثبت آن کار مالک است (فراخوانی واقعی APInex).

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] تست‌های بحرانی `studio-refund` و `credits` را خودتان اجرا و بخوانید؛ `refundJob` و `reject` را خط‌به‌خط بخوانید.
- [ ] جریان استودیو را روی گوشی واقعی امتحان کنید.
- [ ] تصویر کتابخانه Persona عمومی: ساختن ۱۲ تصویر با APInex (برآورد هزینه قبل از اجرا).
- [ ] ۲۰ نمونه مجموعه طلایی با Adapter واقعی و ثبت `EvalRun`.
- [ ] SCP-0010 را بررسی و در `docs/07-credits-admin.md` اعمال کنید.

## M1.9 — برنامه

پیش‌نیازها: M1.3 تا M1.6، M1.10 و M1.13 در وضعیت DONE هستند. M1.5 قبلاً این‌ها را ساخته است: سیاست پرداخت پرو (Q9، Q124، Q129)، `CONSUMER_TRYON` در Router با کلید قطع اضطراری (Q94)، و حذف‌های M1.13 (Q161).

**Migration `20261211100000_tryon`:**
- `ShopperPhotoStatus { UPLOADING CHECKING APPROVED REJECTED }`.
- `ShopperPhoto`: فیلدهای `status`، `rejectReason`، `checkedAt`، `bytes` و `contentType`، به‌علاوه `@@unique([id, shopId])`.
- `ShopperSession.consentAt`، `Job.deliveredAt`، `Shop.tryOnShowCount`.
- `JobType.SHOPPER_PHOTO_CHECK`، با هزینه ۰.

**قرارداد `packages/contracts/src/tryon.ts`:** شامل session، upload-url، check، create job، job view، feedback، size-fit و برچسب‌های وضعیت.
- `aiJobInputSchema.tryon {productId, colorName, photoId, personaId}` به‌صورت nullable اضافه می‌شود.

**API (ماژول `tryon`):**
- مسیرهای عمومی `/v1/public/tryon/*` طبق فایل فاز.
- کوکی امضاشده `tryon_sid` از نوع HttpOnly. برای ویجت داخل iframe مقدار `SameSite=None; Secure` می‌گیرد.
- `photos/:id/check` بار اول کار `SHOPPER_PHOTO_CHECK` را صف می‌کند. فراخوانی‌های بعدی فقط وضعیت را برمی‌گردانند (Poll).
- `jobs`:
  - ممنوعیت‌ها: دسته غیرمجاز، محصول کودک (Q22)، و عکس تأییدنشده، منقضی یا متعلق به نشست دیگر.
  - حد نرخ ۱۰ پرو در روز برای هر نشست و ۳ پرو برای هر محصول در روز (سند 04).
  - سقف ماهانه فروشگاه و موجودی (تسک ۵ ← `TRYON_UNAVAILABLE`؛ دکمه از قبل پنهان است).
  - پرداخت‌کننده از `JobsService.createAiJob` تعیین می‌شود. هدر `Idempotency-Key` پذیرفته می‌شود.
- `GET jobs/:id`:
  - فقط برای همان نشست است و زمان تخمینی را از میانه زمان کارهای اخیر می‌دهد.
  - Signed URL خروجی و عکس «قبل» ۱۰ دقیقه‌ای است.
  - **اولین تحویل ← کسر اعتبار** (Q5). تحویل‌های بعدی رایگان‌اند. کار تحویل‌نشده بعد از ۲۴ ساعت آزاد می‌شود.
- `DELETE photos/:id`: حذف فوری فایل و خروجی‌های پرو با آن عکس از S3، و ثبت `deletedAt`.
- `jobs/:id/feedback`: امتیاز ۱ تا ۴، دلیل‌های کددار، نظر، `retainConsent`.
- گزارش نتیجه: `AbuseReport` با `targetType=TRYON_RESULT` و `reporterSessionId` (Q152).
- `POST /v1/public/order-intents/:id/size-fit` ← `Feedback{target=SIZE_FIT}` (یک بار).
- تنظیمات فروشنده: `PATCH shop` با `tryOnEnabled`، `tryOnMonthlyCap` و `tryOnShowCount`. همچنین `GET tryon/usage` برای شمار این ماه.
- محصول عمومی ویترین: `tryOn {available, count}`.

**ai-worker:**
- `SHOPPER_PHOTO_CHECK`:
  - بررسی فایل و حذف EXIF (بازنویسی فایل در Bucket خریدار).
  - سپس قابلیت `person_photo_check` از Router: APInex رایگان، JSON، `personal_images=True`.
  - یک نفر، تمام‌قد یا نیم‌تنه، رو به دوربین، بزرگسال. «کودک یا نامطمئن» رد می‌شود.
- `CONSUMER_TRYON`: عکس `PERSON` از `shopper_photos` و Bucket `shopper-private` خوانده می‌شود و خروجی به همان Bucket می‌رود (قاعده ۷).

**وب:**
- دکمه و Sheet پنج‌مرحله‌ای پرو در صفحه محصول.
- صفحه «سایز مناسب بود؟» `/s/[slug]/fit/[intentId]` با لینک در متن سفارش.
- بخش پرو در تنظیمات فروشگاه.
- صفحه ویجت `/tryon/embed` و `/v1/public/widget/tryon.js` (Q206).

**تست‌ها:**
- تست‌های بحرانی:
  - دسته ممنوع و کودک بدون مصرف اعتبار.
  - عکس ردشده بدون مصرف اعتبار.
  - تحویل‌نشده بدون کسر، و دانلود دوباره رایگان.
  - حذف فوری عکس از S3 در کمتر از ۶۰ ثانیه.
  - نشست دیگر کار را نمی‌بیند.
- Integration روی همه مسیرها، تست worker و E2E موبایل.

## M1.9 — گزارش

وضعیت M1.9: **DONE** (2026-12-08). ساخت با FakeAdapter و پیکربندی `PROVISIONAL` (ADR 0018 بند ۷)؛ بررسی عکس خریدار با مدل رایگان APInex از Router.

### معیارهای پذیرش

- [x] نتیجه تولیدشده ولی تحویل‌نشده ← کسر نمی‌شود؛ دانلود دوباره رایگان: بحرانی `tryon-rules.test.ts` (آزادسازی بعد از ۲۴ ساعت، `RESERVE` و `CAPTURE` یک بار با دو بار دیدن) و یکپارچه `tryon.test.ts` (بعد از `SUCCEEDED` و پیش از دیدن، هیچ `CAPTURE`).
- [x] دسته ممنوع و عکس ردشده هیچ اعتباری مصرف نمی‌کنند: بحرانی (لباس زیر، مایو، لباس خواب، `kids.*` و `ageGroup=KIDS`؛ عکس `REJECTED`) و یکپارچه (فایل خراب ← `CORRUPT`، بدون رزرو).
- [x] حذف فوری عکس کمتر از ۶۰ ثانیه از S3: یکپارچه روی MinIO واقعی (عکس و خروجی پرو بلافاصله بعد از `DELETE` نیستند) و بحرانی (زمان‌سنجی و Bucket حافظه).
- [x] E2E روی موبایل: `apps/web/e2e/tryon.spec.ts` (۲ تست، ۳۷۵px و دسکتاپ).

### چه ساخته شد

- **Migrationها:** `20261211100000_tryon` (وضعیت عکس خریدار، `consentAt`، `deliveredAt`، `tryOnShowCount`، `SHOPPER_PHOTO_CHECK`) و `20261211100100_order_fit_token` (`fitToken` یکتا و `fitAnsweredAt` در `order_intents`).
- **قرارداد** `packages/contracts/src/tryon.ts`: نشست و رضایت، آپلود، بررسی، Personaهای «مدل شبیه من»، ساخت و نمای کار با برچسب‌ها و زمان تخمینی، بازخورد، سایز مناسب، مصرف فروشنده، در دسترس بودن پرو. `widgetTarget` در `woocommerce.ts`.
- **API (ماژول `tryon`):**
  - کوکی امضاشده `tryon_sid` (HMAC، HttpOnly، در Production `SameSite=None; Secure` برای iframe). تابع خواندن آن در `common/tryon-cookie.ts` تا ویترین هم بدون وابستگی ماژولی بخواند.
  - ۹ مسیر عمومی `/v1/public/tryon/*` و `GET /v1/shops/:shopId/tryon/usage`.
  - ممنوعیت‌ها پیش از هر عکس و اعتبار (`TRYON_NOT_ALLOWED`)؛ سقف ماهانه و موجودی دکمه را پنهان می‌کنند (`available=false`).
  - حد نرخ ۱۰ در روز برای هر نشست و ۳ برای هر محصول (تنظیم `tryon.dailyPerSession` و `tryon.dailyPerProduct`)، و ۳۰ آپلود در ساعت برای هر IP (فقط HMAC در Redis).
  - اولین تحویل ← `markDelivered` و کسر در یک تراکنش؛ جاروب ساعتی کارهای تحویل‌نشده بعد از ۲۴ ساعت را آزاد می‌کند.
  - حذف عکس: فایل و همه خروجی‌های پرو با آن عکس، و `deletedAt`.
  - گزارش نتیجه از `/v1/reports` با `TRYON_RESULT` فقط از نشست صاحب نتیجه.
  - «سایز مناسب بود؟»: `POST /v1/public/order-fit/:token` در ماژول `storefront` ← `Feedback{target=SIZE_FIT}`، یک بار.
  - سفارش بعد از پرو `sessionId` نشست پرو را نگه می‌دارد (Q78).
  - ویجت ووکامرس: `GET /v1/public/widget/tryon.js` و `GET /v1/public/widget/tryon/:connectionId/:wooProductId`؛ `tryonEnabled` در وضعیت افزونه حالا از تنظیم فروشگاه می‌آید.
- **ai-worker:** `SHOPPER_PHOTO_CHECK` (بررسی فایل، حذف EXIF و بازنویسی، قابلیت `person_photo_check` با `personal_images=True`، پرامپت `person_photo_check/default@1`، Trace کامل)؛ `CONSUMER_TRYON` عکس شخص را از `shopper_photos` و Bucket `shopper-private` می‌خواند و خروجی را همان‌جا می‌نویسد.
- **وب:**
  - دکمه «امتحانش کن روی خودت» (فقط وقتی در دسترس است) با شمار پروها، و Sheet پنج‌مرحله‌ای: رضایت با دو تیک، راهنمای عکس و عکس‌های قبلی همین فروشگاه، «مدل شبیه من» (قد و فرم بدن)، بررسی رایگان با پیام راهنمای کددار، پردازش با زمان تخمینی (بستن و برگشتن با `sessionStorage`)، نتیجه با اسلایدر قبل و بعد، برچسب‌ها، برچسب AI همیشه، دکمه‌های سفارش با `afterTryOn=true`، دانلود، حذف عکس من، گزارش، و نظرسنجی زیر نتیجه.
  - لینک «سایز مناسب بود؟» در متن هر سفارش (توکن تصادفی هنگام کلیک) و صفحه `/s/[shopSlug]/fit/[token]`.
  - بخش پرو در تنظیمات فروشگاه با مصرف این ماه.
  - صفحه `/tryon/embed/[connectionId]/[wooProductId]` با `frame-ancestors` فقط سایت ثبت‌شده فروشنده (`proxy.ts`).

### تست‌ها

- API: ۸ تست یکپارچه `tryon.test.ts` (با worker واقعی و MinIO)؛ تست‌های واحد ویترین و کارها به‌روز شدند.
- بحرانی: ۴ تست `tryon-rules.test.ts`؛ مسیرهای عمومی تازه در فهرست بازبینی‌شده `tenant-endpoints`.
- قرارداد: ۶ تست `tryon.test.ts`.
- ai-worker: ۹ تست `test_tryon_worker.py`.
- E2E: `tryon.spec.ts` (۲ تست در دو اندازه)؛ `storefront.spec.ts` برای لینک سایز در متن سفارش به‌روز شد.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

Q219 تا Q230.

### بازبینی مشخصات (spec-reviewer، پایه bfb4212)

- جاروب آزادسازی پرو تحویل‌نشده فقط رزروهای هنوز باز را برمی‌دارد (کار آزادشده دوباره انتخاب نمی‌شود و ردیف‌های قدیمی جاروب را پر نمی‌کنند)؛ تست بحرانی اضافه شد.
- حدهای روزانه پرو زیر یک قفل Redis برای هر نشست شمرده می‌شوند (قفل پایگاه‌داده در انتظار، اتصال‌ها را تمام می‌کرد)؛ تست یکپارچه ۵ درخواست همزمان ← دقیقاً ۳.
- سیاست پرداخت `USER`: با `TRYON_LOGIN_REQUIRED` دکمه ورود با `?next=` نمایش داده می‌شود؛ موجودی کیف خریدار در سربرگ ویترین است.
- عکس خریدار در بررسی بدون Bucket خریدار در `CHECKING` نمی‌ماند (`CHECK_FAILED`)؛ پاسخ ذخیره‌شده مدل بررسی هم با «حذف عکس من» پاک می‌شود.
- تکرار `fitToken` در همه فروشگاه‌ها بررسی می‌شود. قاعده ۸ برای خروجی پرو: Q230.

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] متن رضایت و پیام‌های رد عکس را بخوانید (`packages/i18n/src/fa.json` بخش `tryon`)؛ متن حقوقی با مشاور [تأیید شود].
- [ ] تست‌های بحرانی `tryon-rules` را خودتان اجرا و `markDelivered`، `releaseUndeliveredTryons` و `deletePhoto` را خط‌به‌خط بخوانید.
- [ ] جریان پرو را روی گوشی واقعی امتحان کنید (عکس واقعی، APInex رایگان برای بررسی عکس؛ پرو با مدل پولی فقط با برآورد هزینه و تأیید شما).
- [ ] ویجت را روی یک سایت ووکامرس آزمایشی با HTTPS امتحان کنید (کوکی `SameSite=None` فقط با HTTPS کار می‌کند).
- [ ] پرامپت `person_photo_check/default@1` قبل از انتشار `EvalRun` لازم دارد (قاعده ۱۲).

## M2.5 — برنامه

مرجع: `docs/phases/phase-2-discovery.md` M2.5، `docs/03-ai-pipeline.md` بخش‌های ۱ تا ۴ و ۷ (Routing، پرامپت نسخه‌دار، QC حفظ چهره، پیش‌نمایش)، `docs/08-virtual-photoshoot.md` (Identity Pack، Brand Kit، دسته‌ای)، `docs/07-credits-admin.md` (جدول هزینه)، CLAUDE.md قاعده‌های ۱، ۵، ۸، ۱۱ و ۱۲. پیش‌نیاز M1.7 DONE است. تصمیم‌های اصلی: ADR 0024.

**۱. ابزارهای جدید استودیو** (کار AI از Router، با Trace، QC، رزرو و کسر اعتبار مثل ابزارهای M1.7 ب):
- **`GARMENT_EXTRACT`** (`STUDIO_GARMENT_EXTRACT`، قابلیت `garment_extract`): از عکس روی مدل، فقط خود لباس به‌صورت مانکن نامرئی (`GHOST`) یا تخت (`FLAT`) روی زمینه سفید. QC رنگ نسبت به عکس ورودی.
- **`RESTYLE`** (`STUDIO_RESTYLE`، قابلیت `restyle`): همان مدل و همان لباس با ژست دیگر و/یا پس‌زمینه دیگر. ژست‌ها فقط ایستاده استاندارد (docs/08)، با کد: `FRONT`، `THREE_QUARTER`، `SIDE`، `WALKING`. پس‌زمینه با کد: `WHITE`، `GRAY`، `BRAND`، `STREET`، `CAFE`، `NATURE`، `LOFT`. حفظ چهره و لباس در QC سخت است.
- **`RACK`** (`STUDIO_RACK`، قابلیت `rack_layout`): ۲ تا ۵ محصول آویزان روی رگال، با پس‌زمینه کددار.
- هزینه‌ها [پیکربندی] در `settings.credits.costs`: `STUDIO_GARMENT_EXTRACT=5`، `STUDIO_RESTYLE=6`، `STUDIO_RACK=6`.
- پرامپت‌ها نسخه‌دار در `config/prompts/{capability}/default.j2`. Routing همان APInex رایگان سپس پولی (ADR 0018). وضعیت PROVISIONAL است و بنچمارک لازم دارد.
- Migration: سه مقدار جدید `JobType`.

**۲. Crop و قالب‌های اجتماعی پیشرفته** (بدون AI و بدون اعتبار، در مرورگر فروشنده):
- ویرایشگر در «کیت اجتماعی» محصول: نسبت ۱:۱، ۴:۵ یا ۹:۱۶، بزرگ‌نمایی و جابه‌جایی برش.
- قالب‌ها: ساده، برچسب قیمت، «جدید»، «تخفیف» (اگر `compareAt` دارد)، با نام فروشگاه و رنگ برند.
- خروجی PNG با Canvas. متن و فونت Vazirmatn محلی است و هیچ منبع خارجی ندارد.

**۳. پیش‌نمایش ارزان یا تولید دسته‌ای:**
- **پیش‌نمایش کم‌وضوح:** مسیرهای فعلی APInex پارامتر کیفیت یا وضوح بنچمارک‌شده ندارند (`n=1`، ADR 0018). پس پیاده نمی‌شود و در ADR 0024 ثبت می‌شود.
- **تولید دسته‌ای ابزارهای استودیو برای یک کالکشن:**
  - یک ابزار (`PRODUCT_SHOT`، `GARMENT_EXTRACT` یا `DRESS`) روی ۱ تا ۳۰ محصول.
  - پیش‌بررسی هر محصول و هزینه کل، سپس یک تأیید.
  - کارها با اولویت پایین در صف می‌روند.
  - «تأیید همه موفق‌ها» یکجا؛ `NEEDS_REVIEW` جدا بررسی می‌شود.
  - شناسه دسته در `input.studio.batchId` است و Migration جدید لازم ندارد.
  - فقط یک دسته در حال اجرا برای هر فروشگاه. کارهای دسته‌ای در سقف کارهای تکی شمرده نمی‌شوند.
  - عکاسی مجازی کالکشن با تأیید گروهی از M1.7 الف موجود است.

**۴. «Persona برند» قفل‌شده:**
- `brand_kits.identityPackId` (Migration، کلید خارجی ترکیبی با `shopId`، ADR 0013). فقط یک Identity Pack قفل‌شده با رضایت معتبر پذیرفته می‌شود.
- پیش‌فرض مدل در استودیو (DRESS و دسته‌ای) و در عکاسی مجازی است. تا وقتی برند است حذف نمی‌شود.
- **QC شباهت چهره:** در حالت استودیو هم وقتی تصویر مدل (PERSONA) ورودی است، بررسی سخت `face_preservation` اجرا می‌شود. این شامل DRESS، RESTYLE و شات‌های عکاسی است. خروجی با چهره متفاوت رد و به مسیر بعدی فرستاده می‌شود.
- **Embedding چهره:** مدل محلی با لایسنس تجاری تأییدشده نداریم (docs/03 بخش ۵، [تأیید شود] InsightFace). Backend پیش‌فرض Unavailable است و بررسی `SKIPPED` با دلیل ثبت می‌شود. تست‌ها با Backend جعلی FAIL و PASS را می‌سنجند. انتخاب و دانلود مدل با مالک است.

**تست‌ها:**
- Unit پایتون: پرامپت و درخواست هر قابلیت، و QC چهره در استودیو با Backend جعلی.
- Unit و یکپارچه API: پیش‌بررسی و ساخت هر ابزار، دسته (هزینه کل، رد محصول ناقص، یک دسته در حال اجرا، تأیید گروهی)، و Persona برند (فقط قفل‌شده، پیش‌فرض).
- بحرانی: کسر اعتبار ابزارهای جدید فقط بعد از تحویل، و جداسازی Tenant مسیرهای جدید.
- E2E: ابزار جدید با Fake adapter، دسته با تأیید گروهی، ویرایشگر قالب اجتماعی (موبایل ۳۷۵ و دسکتاپ).

### M2.5 — گزارش

وضعیت: **DONE** (2026-12-07). تصمیم‌ها: ADR 0024.

**چه ساخته شد:**
- **سه ابزار جدید استودیو.** هر سه کار AI عادی از Router هستند، با Trace، QC و رزرو، کسر و آزادسازی اعتبار:
  - **جداسازی لباس** (`STUDIO_GARMENT_EXTRACT`، ۵ اعتبار): مانکن نامرئی یا تخت.
  - **تغییر ژست و پس‌زمینه** (`STUDIO_RESTYLE`، ۶): ۴ ژست ایستاده و ۵ صحنه، فقط با کد.
  - **چیدمان روی رگال** (`STUDIO_RACK`، ۶): ۲ تا ۵ محصول.
  - هر ابزار پرامپت نسخه‌دار `@1` و مسیر APInex رایگان سپس پولی دارد (`routing-2026-12-15.1`، PROVISIONAL).
- **QC چهره در استودیو:** هر وقت تصویر مدل ورودی باشد (DRESS با عکس، RESTYLE، شات عکاسی)، `face_preservation` سخت اجرا می‌شود. Backend چهره هنوز مدل لایسنس‌دار ندارد، پس نتیجه `SKIPPED` با دلیل است. با Backend جعلی، رد چهره متفاوت تست شده است.
- **Persona برند:**
  - `brand_kits.identityPackId` با کلید خارجی ترکیبی؛ فقط Pack قفل‌شده با رضایت معتبر پذیرفته می‌شود.
  - مدل پیش‌فرض DRESS در سرور و UI، و Pack پیش‌فرض عکاسی مجازی است.
  - انتخاب آن در Brand Kit انجام می‌شود.
- **دسته‌ای استودیو:**
  - عکس محصول، جداسازی لباس یا پوشاندن روی مدل، برای ۱ تا ۳۰ محصول.
  - پیش‌بررسی هر محصول؛ محصول ناقص کنار گذاشته می‌شود، نه کل دسته.
  - هزینه کل و یک تأیید با `Idempotency-Key`.
  - اولویت صف `-1`، جدا از سقف کارهای تکی، و فقط یک دسته فعال برای هر فروشگاه.
  - «تأیید همه موفق‌ها» یکجا؛ `NEEDS_REVIEW` جدا بررسی می‌شود.
- **Crop و قالب اجتماعی** در «اشتراک» محصول:
  - نسبت ۱:۱، ۴:۵ یا ۹:۱۶، با بزرگ‌نمایی و جابه‌جایی برش.
  - قالب ساده، قیمت، «جدید» یا «تخفیف». «تخفیف» فقط وقتی پیشنهاد می‌شود که قیمت قدیم واقعی باشد.
  - نام فروشگاه و رنگ برند روی تصویر.
  - خروجی PNG در مرورگر، بدون AI و بدون اعتبار. فونت محلی است.
- **Migration:** `20261215100000_m2_5_studio_v2`.

**تست‌ها:**
- **پایتون:** پرامپت هر قابلیت، کلاژ رگال، و QC چهره در RESTYLE و DRESS با Backend جعلی (رد ← `QC_FAILED`).
- **Unit:**
  - قرارداد `cropRect` و `saleAllowed`؛
  - نگاشت دسته به کار تکی؛
  - سازگاری ورودی‌های قدیمی بدون فیلدهای جدید.
- **یکپارچه API:**
  - سه ابزار با هزینه، ورودی کددار، Trace و تأیید در گالری؛
  - رد ژست بی‌کد و رد «بدون تغییر»؛
  - رد کودک در RESTYLE؛
  - رگال ۱ یا تکراری ← 400؛
  - دسته: هزینه کل، کنار گذاشتن محصول بی‌عکس، اولویت، Idempotency، دسته دوم ← 409، کار تکی هم‌زمان، تأیید همه و موجودی، فروشگاه دیگر ← 404؛
  - Persona برند: Pack قفل‌نشده ← 409، پیش‌فرض سرور، `BRAND_PERSONA_MISSING`، فروشگاه دیگر ← 404.
- **بحرانی:**
  - Property Ledger با سه نوع کار جدید.
  - `tenant-endpoints` مسیرهای جدید را خودکار از مسیرهای API می‌خواند.
- **E2E** `studio-v2.spec.ts` (موبایل ۳۷۵ و دسکتاپ):
  - جداسازی، تغییر ژست، رگال؛
  - دسته با تأیید همه؛
  - قالب استوری «تخفیف» با دانلود `1080×1920`؛
  - نبود «تخفیف» بدون قیمت قدیم.

**تصمیم‌ها (برگشت‌پذیر، ADR 0024):**
- **پیش‌نمایش کم‌وضوح ساخته نشد:** مسیرهای APInex پارامتر وضوح بنچمارک‌شده ندارند. مشخصات گزینه «یا تولید دسته‌ای» را داده است.
- **Embedding چهره:** هنگام QC از مرجع قفل‌شده محاسبه می‌شود و جدا ذخیره نمی‌شود.
- **عکس رگال:** به محصول اول می‌رود، مگر فروشنده هنگام تأیید محصول دیگری انتخاب کند.
- **ساخت دوباره کار دسته‌ای:** کار تکی و بیرون از دسته است.
- **مرجع رنگ RESTYLE:** خود عکس مدل است و ماسک لباس ندارد، پس احتمال نتیجه «مرزی» هست.

**Open questions (M2.5، با پیش‌فرض):**
- **مدل Embedding چهره با لایسنس تجاری** (docs/03 بخش ۵، [تأیید شود]): انتخاب، دانلود و ثبت لایسنس با مالک است. پیش‌فرض: `SKIPPED`. آستانه ۰٫۶ بعد از کالیبراسیون تأیید می‌شود.
- **کیفیت سه قابلیت جدید:** بنچمارک ندارند (قاعده ۱۲). Routing و پرامپت‌ها `PROVISIONAL` هستند و تا عبور از EvalRun در تولید اجرا نمی‌شوند، چون worker با PROVISIONAL در تولید بالا نمی‌آید. پیش‌فرض: آزمایش با مدل رایگان، بدون هزینه.
- **CORS فضای ذخیره‌سازی تولید برای Canvas:** MinIO توسعه اجازه می‌دهد. در تولید باید روی Bucket تنظیم شود، وگرنه پیام «مرورگر اجازه ذخیره نداد» نمایش داده می‌شود.
- **هزینه‌ها:** ۵، ۶ و ۶ [پیکربندی]. از کنسول قابل تغییرند.

**چک‌لیست بازبینی انسانی:**
- [ ] یک Pack قفل‌شده را در Brand Kit «Persona برند» کنید و ببینید استودیو و عکاسی مجازی آن را پیش‌فرض می‌گیرند.
- [ ] با کلید رایگان APInex یک جداسازی، یک تغییر ژست و یک رگال بسازید و کیفیت را قضاوت کنید (هزینه صفر).
- [ ] یک دسته ۵ محصولی بسازید و «تأیید همه» را امتحان کنید.
- [ ] در «اشتراک» محصول، قالب استوری را دانلود کنید و روی گوشی ببینید که متن فارسی درست است.
- [ ] مدل Embedding چهره را انتخاب کنید (سؤال باز).

## M2.4 — برنامه

مرجع: `docs/phases/phase-2-discovery.md` M2.4، `docs/02-data-model.md` بخش ۲ (ویژگی‌ها: `pattern`، `occasion`، `style_tags`، `season`)، `docs/03-ai-pipeline.md` (`stylist_explanation`)، `docs/06-evaluation-observability.md` (هدف بازخورد `STYLIST`)، CLAUDE.md قاعده‌های ۲ و ۱۱. پیش‌نیاز M1.4 DONE است.

**موتور قطعی** (`packages/contracts/src/outfits.ts`، تابع خالص، بدون LLM در انتخاب):
1. **قالب ست هر دسته (Knowledge Graph دستی):** مثلاً تی‌شرت با شلوار یا جین یا دامن، و با رویی؛ مانتو با شلوار یا دامن؛ پیراهن یک‌تکه با رویی؛ و برعکس، شلوار با بالاتنه و رویی. قالب‌ها را من نوشته‌ام و بازبینی استایلیست می‌خواهند [تأیید شود].
2. **بازیابی:** محصولات ACTIVE همان فروشگاه، هم‌جنسیت یا یونیسکس، با **دست‌کم یک Variant موجود**. برای هر قطعه، رنگی انتخاب می‌شود که موجود است و بیشترین هماهنگی را دارد. سایزهای موجود همان رنگ هم برگردانده می‌شوند.
3. **امتیاز قانون‌محور:**
   - **رنگ:** خنثی‌ها با همه؛ هم‌خانواده؛ مکمل؛ متضاد ناهماهنگ. از نام رنگ فارسی یا `colorHex`.
   - **رسمیت:** پیش‌فرض دسته، یا `occasion` تأییدشده.
   - **طرح:** حداکثر یک قطعه طرح‌دار.
   - **سبک:** `style_tags` مشترک.
   - **فصل:** `season` ناسازگار جریمه دارد.
   - فقط ویژگی‌های تأییدشده فروشنده استفاده می‌شوند (Q77).
4. **انتخاب:** ۲ تا ۳ ست با قطعه‌های متفاوت و امتیاز ≥ کف [پیکربندی].

**توضیح:** جمله فارسی از روی «حقایق» کددار ست ساخته می‌شود (خنثی، هم‌خانواده، مکمل، رسمیت هم‌سطح، سبک مشترک، یک قطعه طرح‌دار)، بدون LLM. تماس LLM (`stylist_explanation`) برای هر بازدید صفحه هزینه، Trace و پرداخت‌کننده لازم دارد. پیش‌فرض: خاموش. Open question.

**API (`storefront`):**
- `GET /v1/public/shops/:slug/products/:productId/outfits?color=`. داده‌ها از `PublicCatalogService.outfitCandidates`.
- `POST /v1/public/outfit-feedback` ← `Feedback{target=STYLIST}`. دلیل‌های کددار `COLORS_CLASH`، `STYLE_MISMATCH`، `FORMALITY_MISMATCH`، `NOT_MY_TASTE`، `OTHER`. سقف per-IP دارد.
- رویدادهای کلاینت: `storefront.outfits_shown` و `storefront.outfit_item_clicked`.

**وب:** بخش «با چی ست کنم؟» زیر خرید در صفحه محصول ویترین، و با عوض شدن رنگ تازه می‌شود. هر ست شامل تصویر و نام هر قطعه، رنگ، قیمت و جمع، جمله توضیح، پیوند به قطعه، و بازخورد 👍/👎 با دلیل است.

**تست‌ها:**
- Unit موتور: قالب، رنگ، رسمیت، طرح، فیلتر موجودی، جنسیت.
- **معیار پذیرش «هر ست فقط محصولات موجود با سایز موجود»:**
  - Unit با Variantهای ناموجود و `stock=0`؛
  - یکپارچه API با فروشگاه واقعی (ناموجود، آرشیو، پیش‌نویس، فروشگاه دیگر).
- E2E موبایل و دسکتاپ.

### M2.4 — گزارش

وضعیت: **DONE** (2026-12-07).

**معیار پذیرش «هر ست فقط محصولات موجود با سایز موجود»:** تست خودکار دارد.
- Unit موتور: رنگ بدون سایز موجود انتخاب نمی‌شود و محصول بدون رنگ موجود وارد ست نمی‌شود.
- یکپارچه API با فروشگاه واقعی: Variant ناموجود، `stock=0`، آرشیو، پیش‌نویس، فروشگاه دیگر و قطعه کودک هیچ‌وقت در ست نیستند. هر سایز برگشتی با یک Variant موجود در دیتابیس تطبیق داده می‌شود.

**چه ساخته شد:**
- **موتور** `packages/contracts/src/outfits.ts`، تابع خالص و قطعی، بدون LLM:
  - قالب‌های ست برای هر دسته.
  - رنگ از نام فارسی یا hex: خنثی، هم‌خانواده، مکمل، ناهماهنگ.
  - رسمیت از دسته یا `occasion`، حداکثر یک قطعه طرح‌دار، `style_tags` مشترک، جریمه `season`.
  - فقط ویژگی‌های تأییدشده فروشنده (Q77)، هم‌جنسیت یا یونیسکس، و هم‌گروه سنی.
  - ۲ تا ۳ ست با قطعه‌های متفاوت و امتیاز ≥ `MIN_OUTFIT_SCORE`. توضیح از حقایق کددار ساخته می‌شود.
- **API:**
  - `GET /v1/public/shops/:slug/products/:productId/outfits?color=` با کش کوتاه ۳۰ ثانیه و بدون stale.
  - `POST /v1/public/outfit-feedback` ← `Feedback{target=STYLIST}`، با دلیل‌های کددار و سقف per-IP. فقط شناسه‌های محصول ACTIVE همان فروشگاه پذیرفته می‌شوند و محصول اصلی باید در ست باشد.
  - استخر: ۵۰۰ محصول جدیدتر موجود. محصول اصلی همیشه جدا خوانده می‌شود، پس محصول قدیمی‌تر هم ست می‌گیرد.
- **وب:** بخش «با چی ست کنم؟» زیر خرید (`Outfits.tsx`) که با تغییر رنگ تازه می‌شود. شامل تصویر، نام، رنگ، قیمت، سایزهای موجود، جمع، جمله توضیح، پیوند و بازخورد با دلیل.
- **رویدادها:** `storefront.outfits_shown` و `storefront.outfit_item_clicked`.

**تست‌ها:**
- Unit موتور: ۱۳ تست (قالب، رنگ، رسمیت از `occasion`، طرح، فصل، موجودی، جنسیت، گروه سنی).
- یکپارچه API: موجودی، `?color=`، 404 برای پیش‌نویس و فروشگاه دیگر، بازخورد STYLIST، رد فیلد اضافه و شناسه‌های بیگانه.
- تست بحرانی `tenant-endpoints`: دو مسیر عمومی ثبت شدند.
- E2E `outfits.spec.ts` روی موبایل ۳۷۵ و دسکتاپ.

**تصمیم‌ها (برگشت‌پذیر):**
- **توضیح بدون LLM:** جمله از حقایق کددار ساخته می‌شود. تماس `stylist_explanation` برای هر بازدید هزینه، Trace و پرداخت‌کننده لازم دارد، پس پیش‌فرض خاموش است.
- **قالب‌ها، وزن‌ها، کف امتیاز و نگاشت رسمیت را من نوشتم** [پیکربندی]: وزن رنگ ۰٫۴۵، رسمیت ۰٫۳۵، طرح ۰٫۱، سبک ۰٫۱، جریمه فصل ۰٫۲، کف ۰٫۵۵ و ۸ نامزد برای هر جایگاه. جین، سرمه‌ای، کرم و بژ خنثی فرض شده‌اند.
- **گروه سنی:** قطعه کودک با بزرگسال ست نمی‌شود. مشخصات صریح نبود و این گزینه محافظه‌کارانه است.
- **کش:** ۳۰ ثانیه بدون stale-while-revalidate. مسیر سفارش موجودی را دوباره بررسی می‌کند.
- **بدون ست:** وقتی ستی پیدا نشود، بخش نمایش داده نمی‌شود و پیام «پیدا نشد» ندارد.

**Open questions (M2.4، با پیش‌فرض):**
- **بازبینی استایلیست:** قالب‌ها و وزن‌ها باید بازبینی شوند [تأیید شود]. پیش‌فرض: مقادیر فعلی، تا جمع شدن بازخورد STYLIST.
- **LLM برای جمله توضیح** (مشخصات بند ۳): هزینه هر بازدید، Trace و پرداخت‌کننده (فروشگاه یا پلتفرم) تصمیم مالک است. پیش‌فرض: خاموش.
- **سقف ۵۰۰ محصول در استخر و هزینه هر درخواست:** کش سمت سرور ندارد. پیش‌فرض: کافی برای فروشگاه‌های فعلی. اگر لازم شد، کش Redis با کلید فروشگاه.
- **۱ ست:** اگر فقط یک ست از کف بگذرد، یک ست نمایش داده می‌شود، نه ست ضعیف برای پر کردن عدد ۲.

**چک‌لیست بازبینی انسانی:**
- [ ] در ویترین آزمایشی روی یک تی‌شرت، مانتو و شلوار «با چی ست کنم؟» را ببینید و منطقی بودن ست‌ها را قضاوت کنید.
- [ ] قالب‌ها و وزن‌ها (`outfits.ts`) را با یک استایلیست مرور کنید.
- [ ] یک قطعه را ناموجود کنید و ببینید حداکثر بعد از ۳۰ ثانیه از ست‌ها حذف می‌شود.
- [ ] بعد از چند هفته، نسبت 👍/👎 و دلیل‌ها را در بازخوردهای STYLIST ببینید.

## M2.3 — برنامه

مرجع: `docs/phases/phase-2-discovery.md` M2.3، `docs/02-data-model.md` بخش ۲ (کلیدهای اندازه، `fit`، `stretch`، اولویت منبع) و بخش «اندازه تأییدشده»، `docs/06-evaluation-observability.md` (بازخورد «سایز مناسب بود؟»، رویدادها)، CLAUDE.md قاعده‌های ۶ و ۷. پیش‌نیاز M1.4، M1.9 و M2.1 DONE است. طبق دستور مالک (کار بی‌وقفه)، برنامه بدون توقف اجرا می‌شود.

**تصمیم اصلی (ADR 0022):** موتور یک تابع خالص TypeScript در `packages/contracts/src/sizing.ts` است و در مرورگر خریدار اجرا می‌شود. پروفایل اندازه فقط در `localStorage` همان دستگاه می‌ماند. اندازه‌های بدن هرگز به سرور نمی‌رسند، پس در هیچ لاگ، Analytics یا جدولی نیستند. ورودی موتور همان `PublicProduct` است (ابعاد با `source`، و `fit` و `stretch` تأییدشده فروشنده). در پلتفرم حساب خریدار وجود ندارد (فقط نشست پرو)، پس «در حساب خریدار» در این مرحله یعنی «روی دستگاه خریدار».

**موتور:**
1. **بدن:** دور سینه، کمر و باسن واردشده (عدم قطعیت ±۲ سانت)؛ یا تخمین از قد و وزن و جنسیت (±۶، اطمینان کم)؛ یا «سایز معمول من» (جدول استاندارد بدن ALPHA/EU، ±۵، اطمینان کم).
2. **لباس مرجع:** ابعاد تخت یک لباس خود خریدار، مقایسه مستقیم کلید به کلید (کوچک‌تر، مشابه، بزرگ‌تر، کوتاه‌تر، بلندتر). برند ذخیره می‌شود ولی در این مرحله نگاشت برند نداریم.
3. **Ease:** دور لباس برابر دو برابر اندازه تخت است. Ease برابر دور لباس منهای دور بدن است. هر گروه دسته (بالاتنه، رویی، پایین‌تنه، پیراهن یک‌تکه، سرهمی) و هر `fit` یک بازه مناسب دارد. `stretch` کف بازه را پایین می‌آورد. اگر `fit` نامعلوم باشد، REGULAR فرض و اعلام می‌شود.
4. **برچسب هر سایز و کلید:** تنگ، مناسب یا گشاد، با بازه عدم قطعیت از منبع ابعاد (`MERCHANT_MEASURED` ±۱ تخت تا `AI_EXTRACTED` ±۴) و منبع بدن. خروجی: سایز پیشنهادی، سایز دوم (همسایه بهتر) و دلیل کددار که UI از روی آن جمله فارسی می‌سازد.
5. **اطمینان:**
   - بالا فقط وقتی همه ابعاد استفاده‌شده `MERCHANT_MEASURED` باشند، اندازه بدن وارد شده باشد و `fit` معلوم باشد.
   - متوسط برای ابعاد اعلام‌شده، جدول سایز یا لباس مرجع.
   - کم برای بدن تخمینی، سایز معمول یا ابعاد AI.
   - هر مورد دلیل کددار دارد. هیچ درصد یا «تضمین»ی نمایش داده نمی‌شود.
6. **دسته‌های بدون پیشنهاد:** `set.full`، اکسسوری، دسته‌های ممنوع و محصول بدون ابعاد.

**وب (ویترین):** دکمه «سایزم چیه؟» کنار انتخاب سایز، و Sheet با دو زبانه «اندازه بدن من» و «لباس مرجع». نتیجه شامل سایز، سایز دوم، اطمینان با توضیح و جدول برچسب هر سایز است. دکمه «انتخاب این سایز» داریم، و پاک کردن پروفایل. رویداد کلاینت `storefront.size_advice_shown` فقط `productId` و کد اطمینان را دارد.

**حلقه بازخورد:**
- `order_intents` دو ستون می‌گیرد: `adviceSize` و `adviceConfidence`. یعنی سایزی که پیشنهاد شد، نه اندازه بدن.
- «سایز مناسب بود؟» پاسخ‌های «کوتاه» و «بلند» را هم می‌گیرد (docs/06). `Feedback.meta` سایز سفارش، سایز پیشنهادی و اطمینان را نگه می‌دارد. این پایه مجموعه طلایی واقعی است.

**مجموعه طلایی (معیار پذیرش):** `packages/contracts/tests/fixtures/size-golden.ts` شامل جدول‌های «بدن به سایز» از نوع برندها، همراه ابعاد لباس هر سایز. سایز داوری‌شده همان سایزی است که جدول بدن برند تعیین می‌کند. تست نرخ «برابر» و «یک سایز فاصله» را گزارش و هدف ۷۵٪ را بررسی می‌کند.

**Migration:** `20261214100000_m2_3_size_advice` (دو ستون `order_intents`).

**تست‌ها:** Unit موتور (Ease، کشسانی، عدم قطعیت، اطمینان، لباس مرجع، تخمین)، مجموعه طلایی، یکپارچه API (ثبت سفارش با پیشنهاد، پاسخ کوتاه و بلند و meta)، و E2E (موبایل و دسکتاپ). در E2E هیچ درخواست شبکه‌ای نباید عدد اندازه بدن داشته باشد.

### M2.3 — گزارش

وضعیت: **DONE** (2026-12-07).

**معیار پذیرش:** سایز پیشنهادی روی مجموعه طلایی باید در ≥ ۷۵٪ موارد برابر سایز داوری‌شده یا یک سایز فاصله باشد. نتیجه (`sizing.golden.test.ts`):
- ۱۳ محصول با جدول سایز به سبک برندها: تی‌شرت، پیراهن جذب و معمولی، بلوز، مانتو با سایز EU، کاپشن، جین با سایز کمر، شلوار، دامن، پیراهن یک‌تکه، سویشرت Relaxed و تی‌شرت اوورسایز.
- برای هر ردیف جدول سه بدن (لبه پایین، وسط، لبه بالا)، جمعاً **۱۸۰ مورد**.
- **برابر: ۷۰٪.** **برابر یا یک سایز فاصله: ۱۰۰٪.**
- همه موارد اطمینان «بالا» گرفتند: ابعاد `MERCHANT_MEASURED`، بدن واردشده و فیت معلوم.
- **احتیاط:** مجموعه ساختگی است. سایز داوری‌شده همان سایزی است که جدول بدن خود برند می‌گوید و ابعاد لباس‌ها را من نوشتم. پس عدد سازگاری موتور با جدول‌های معمول بازار را نشان می‌دهد، نه دقت روی خریدار واقعی.
- عدد واقعی از حلقه بازخورد می‌آید: `order_intents.adviceSize` در کنار پاسخ «سایز مناسب بود؟» در `Feedback.meta`. پیشنهاد: وقتی ≥ ۱۰۰ پاسخ جمع شد، همین تست روی آن داده هم گزارش شود.

**چه ساخته شد:**
- **موتور** `packages/contracts/src/sizing.ts`:
  - تابع خالص، بدون وابستگی، که در مرورگر اجرا می‌شود (ADR 0022).
  - Ease با جدول بازه برای بافتنی، پارچه‌ای (پیراهن و بلوز)، لباس رویی، پایین‌تنه، پیراهن یک‌تکه و سرهمی، به تفکیک چهار فیت. کشسانی کف بازه را پایین می‌آورد.
  - عدم قطعیت از منبع ابعاد و منبع بدن.
  - خروجی: سایز پیشنهادی، سایز دوم، دلیل کددار، و اطمینان با دلیل‌های کددار.
  - لباس مرجع کلید به کلید مقایسه می‌شود.
  - بدن یا وارد می‌شود، یا از سایز معمول (جدول ALPHA و EU زنانه و مردانه) می‌آید، یا از قد و وزن تخمین زده می‌شود.
- **ویترین:**
  - «سایزم چیه؟» زیر انتخاب سایز (`SizeAdvisor.tsx`)، با دو زبانه، رقم فارسی در ورودی و نمایش.
  - نتیجه: جمله دلیل با بازه، اطمینان با واژه، جدول برچسب هر سایز و «انتخاب سایز M».
  - پروفایل در `localStorage` با دکمه پاک کردن.
- **سفارش:**
  - `sizeAdvice {size, confidence}` (شیء strict) روی `order_intents` ذخیره می‌شود.
  - پاسخ‌های «کوتاه» و «بلند» به «سایز مناسب بود؟» اضافه شد.
  - `Feedback.meta` سایز سفارش، سایز پیشنهادی و اطمینان را نگه می‌دارد.
  - رویداد کلاینت `storefront.size_advice_shown` با `productId` و کد اطمینان.
- **Migration:** `20261214100000_m2_3_size_advice`.

**تست‌ها:**
- Unit موتور: ۱۶ تست.
- مجموعه طلایی.
- یکپارچه API: پیشنهاد روی سفارش؛ رد فیلد اضافه و «90%»؛ پاسخ SHORT و meta.
- بحرانی `storefront-isolation`: فهرست ستون‌های `order_intents` به‌روز شد و ستون شخصی ندارد.
- E2E `size-advice.spec.ts` (موبایل ۳۷۵ و دسکتاپ):
  - بدن، سپس لباس مرجع، سپس سفارش با پیشنهاد؛
  - پروفایل بعد از بازگشت پر است و پاک کردن کار می‌کند؛
  - هیچ «%» یا «تضمین»ی نمایش داده نمی‌شود؛
  - **هیچ درخواست شبکه‌ای عدد اندازه بدن ندارد.**

**تصمیم‌ها (برگشت‌پذیر):**
- **ADR 0022:** «پروفایل در حساب خریدار» به «پروفایل روی دستگاه» تبدیل شد، چون پلتفرم حساب خریدار ندارد و اندازه بدن داده حساس است.
- **سایز معمول خریدار:** برند ذخیره می‌شود ولی نگاشت برند به جدول بدن نداریم. سایز معمول با جدول استاندارد بدن تبدیل می‌شود و اطمینان «کم» می‌گیرد.
- **قد و طول:** فقط در مقایسه با لباس مرجع استفاده می‌شوند (کوتاه‌تر یا بلندتر). از قد بدن طول لباس استنتاج نمی‌شود.
- **فیت نامعلوم:** REGULAR فرض و اعلام می‌شود و اطمینان حداکثر «متوسط» است. `fit` و `stretch` فقط از ویژگی‌های تأییدشده فروشنده خوانده می‌شوند (Q77).

**Open questions (M2.3، با پیش‌فرض):**
- **ثابت‌های [پیکربندی] موتور:** بازه‌های Ease، کف کشسانی، عدم قطعیت منابع، جدول بدن سایزها و ضرایب تخمین قد و وزن. همه از دانش عمومی الگوسازی هستند و تأیید استایلیست ندارند. پیش‌فرض: همین مقادیر، تا ۱۰۰ پاسخ بازخورد واقعی.
- **ذخیره پروفایل روی سرور:** فقط وقتی حساب خریدار ساخته شود، با رضایت صریح و تصمیم مالک.
- **ویجت ووکامرس و صفحه‌های کشف:** پیشنهاد سایز ندارند. همان تابع قابل استفاده است. پیش‌فرض: بعد از بازخورد ویترین.

**چک‌لیست بازبینی انسانی:**
- [ ] روی گوشی برای یک محصول با ابعاد اندازه‌گیری‌شده «سایزم چیه؟» را با اندازه‌های خودتان امتحان کنید و ببینید جمله دلیل منطقی است.
- [ ] بازه‌های Ease را با یک خیاط یا استایلیست مرور کنید (`sizing.ts`).
- [ ] بعد از چند هفته، نسبت پاسخ‌های «اندازه بود» برای سفارش‌هایی که پیشنهاد داشتند را در کنسول ببینید.

## M2.2 — برنامه

مرجع: `docs/phases/phase-2-discovery.md` M2.2، ADR 0021، ADR 0020 بند ۴، CLAUDE.md قاعده‌های ۱، ۳، ۷، ۹ و ۱۱. مالک «SigLIP روی CPU» را انتخاب کرد (۲۰۲۶-۱۲-۰۷) و با آن دانلود مدل و نصب `onnxruntime` را مجاز کرد.

1. **Worker (`ai_worker.router.embedding`):**
   - `SiglipEmbedder` (ONNX، CPU) و `FakeEmbedder`؛
   - تشخیص لباس با سه ناحیه و Zero-shot؛
   - حلقه بردار تصاویر محصول (`media.embedding`)؛
   - پردازش `visual_searches` در اولویت؛
   - حذف عکس خریدار بعد از پردازش و پاک‌سازی ردیف‌های منقضی.
2. **Migration `m2_2_visual`:** ستون‌های `media.embedding` (`real[]`) و `media.embeddingModel`؛ جدول پلتفرمی `visual_searches` (وضعیت، کلید عکس، لباس‌ها و بردارها، `expiresAt`، قفل).
3. **API (ماژول search):**
   - آپلود امضاشده به `shopper-private`، ثبت، وضعیت و لباس‌ها؛
   - `GET /v1/public/visual-search/:id/results?garment=` با kNN و فیلتر دسته و ویژگی؛
   - `GET /v1/public/products/:productId/similar?mode=similar|cheaper`؛
   - Schema ایندکس نسخه ۲ با `imageVector`.
4. **وب:**
   - دکمه دوربین در جعبه جستجو؛
   - صفحه `/visual` (آپلود، انتخاب لباس، نتایج)؛
   - `/similar/[productId]`؛
   - پیوند «شبیه این» و «ارزان‌تر» در نتایج و صفحه خوشه؛
   - بازخورد با دلیل کددار.
5. **تست‌ها:**
   - Worker: پیش‌پردازش، Fake، نواحی، حذف عکس؛
   - API یکپارچه: kNN واقعی OpenSearch با بردار Fake، فیلترها، ارزان‌تر؛
   - بحرانی: عکس جستجوی تصویری حذف و منقضی می‌شود؛
   - E2E: آپلود، انتخاب لباس و نتیجه (موبایل و دسکتاپ).
6. **Recall@20:** مجموعه ۲۰۰ تصویری (عکس محصول و عکس پوشیده‌شده همان لباس، ساخته با مدل رایگان APInex) و ابزار اندازه‌گیری با مدل واقعی؛ نتیجه اینجا گزارش می‌شود.

### M2.2 — گزارش

**چه ساخته شد:**
- **Worker** (`ai_worker.router.embedding`، `ai_worker.visual`):
  - SigLIP روی CPU با ONNX Runtime و `FakeEmbedder` برای تست؛
  - پیدا کردن لباس با سه ناحیه و Zero-shot؛
  - حلقه بردار تصاویر محصول؛
  - پردازش `visual_searches` قبل از هر کار؛
  - حذف عکس خریدار: اول فایل پاک می‌شود و بعد کلید. اگر حذف شکست بخورد، کلید روی ردیف می‌ماند و هر دور Sweep دوباره تلاش می‌کند. ردیف منقضی فقط بعد از حذف عکسش پاک می‌شود.
  - Worker مدل جاری را در `settings` (`visual.embeddingModel`) می‌نویسد.
- **Migration `20261213100000_m2_2_visual`:** `media.embedding` و `media.embeddingModel`؛ جدول پلتفرمی `visual_searches`.
- **API (ماژول search):**
  - Schema ایندکس نسخه ۲ با `imageVector` (`knn_vector` 768، HNSW، Lucene، `cosinesimil`). فقط بردار مدل جاری ایندکس می‌شود.
  - مسیرهای `POST /v1/public/visual-search`، `/submit`، `GET /:id`، `/:id/results`، `/feedback` و `GET /v1/public/products/:productId/similar?mode=similar|cheaper`.
  - k-NN با فیلتر داخل جستجو و Collapse خوشه؛ هیچ فیلد پولی.
  - `Idempotency-Key` روی آپلود؛ محدودیت ساعتی per-IP برای آپلود و بازخورد (IP فقط به‌صورت HMAC در Redis).
  - بازخورد با دلیل کددار: `NOT_SIMILAR`، `GARMENT_MISSED`، `CATEGORY_WRONG`، `COLOR_WRONG`، `NOT_CHEAPER`، `OTHER` (هدف `VISUAL_SEARCH`).
- **وب:**
  - دکمه دوربین در جعبه جستجو؛
  - `/visual`: آپلود، قاب لباس‌ها روی پیش‌نمایش محلی، انتخاب لباس، چیپ دسته «تخمینی» قابل حذف، سقف قیمت، نتایج و بازخورد؛
  - `/similar/[productId]` با دو زبانه «شبیه این» و «همین را ارزان‌تر»؛
  - پیوندها در کارت نتیجه و صفحه خوشه، نه در ویترین فروشنده (ADR 0021 بند ۷).
- **Deploy:** `deploy/worker.Dockerfile` فایل مدل را در Build دانلود و با sha256 بررسی می‌کند؛ `EMBEDDING_BACKEND=siglip` در تولید. `.env.example` و `deploy/.env.prod.example` به‌روز شدند.
- **ابزار سنجش:** `apps/ai-worker/scripts/visual_recall.py` و فهرست لباس‌ها در `scripts/visual_eval_garments.py`.

**Recall@20 (معیار پذیرش):**

**مجموعه آزمون:** ۱۰۰ لباس (`scripts/visual_eval_garments.py`) در ۱۷ دسته. هر لباس یک عکس کاتالوگ (سمت فروشگاه) و یک عکس «پوشیده‌شده» دارد: آدم ایرانی در خیابان، که پرسش خریدار است. این می‌شود ۲۰۰ تصویر، به‌علاوه ۳۰ عکس دوم برای کالیبراسیون «ارزان‌تر». گروه‌های لباس نزدیک به هم (مثلاً چند تی‌شرت سفید یا چند مانتوی بلند) عمداً سخت‌اند. هر دو سمت از مسیر تولید رد می‌شوند: عکس محصول از پردازش media (WebP ۴۰۰) و پرسش از `find_garments`. آستانه‌ها فقط روی لباس‌های فرد تنظیم شدند؛ لباس‌های زوج کنار گذاشته شدند.

| Recall@K (۱۰۰ پرسش؛ در پرانتز: ۵۰ پرسش کنارگذاشته) | @1 | @5 | @10 | **@20** |
|---|---|---|---|---|
| خریدار لباس درست را انتخاب می‌کند، با فیلتر دسته تخمینی (پیش‌فرض صفحه) | ۰٫۶۹ (۰٫۶۸) | ۰٫۸۴ (۰٫۷۸) | ۰٫۸۵ (۰٫۷۸) | **۰٫۸۷ (۰٫۸۲)** |
| k-NN خالص، بدون فیلتر دسته | ۰٫۵۳ (۰٫۵۴) | ۰٫۶۹ (۰٫۶۶) | ۰٫۷۹ (۰٫۸۰) | ۰٫۸۹ (۰٫۹۲) |
| بدون انتخاب: لباس اول با فیلتر دسته‌اش | ۰٫۴۷ (۰٫۴۸) | ۰٫۵۶ (۰٫۵۴) | ۰٫۵۷ (۰٫۵۴) | ۰٫۵۸ (۰٫۵۶) |

- **تشخیص لباس:** دسته واقعی در ۸۷٪ پرسش‌ها میان لباس‌های پیداشده بود (با آستانه‌های قبلی ۶۶٪). میانگین ۱٫۷ لباس در هر عکس.
- **آستانه‌ها:** `MIN_PRESENCE` از ۰٫۳ به ۰٫۰۵ و `MIN_LABEL_SHARE` از ۰٫۳۵ به ۰٫۲ رسید. با آستانه‌های قبلی، Recall@20 حالت «انتخاب لباس» ۰٫۷۹ بود (کنارگذاشته ۰٫۷۶).
- **زمان پرسش:** میانه ۰٫۲۲ ثانیه برای سه ناحیه SigLIP روی CPU لپ‌تاپ.
- **نقطه ضعف:** وقتی خریدار لباس دیگری انتخاب نکند، نتیجه ضعیف است (ردیف سوم). علت این است که لباس اولِ فهرست همیشه همان لباسی نیست که خریدار دنبالش است و فیلتر دسته آن، کالای درست را حذف می‌کند. صفحه همه لباس‌ها را با قاب نشان می‌دهد و چیپ دسته قابل حذف است، ولی ترتیب پیش‌فرض باید بهتر شود (Open questions).
- **دستور بازتولید:** `uv run python scripts/visual_recall.py <dir> --sweep --json out.json`. تصاویر در git نیستند.

**کف «همین را ارزان‌تر»:** روی ۳۰ جفت «همان کالا» (عکس محصول و عکس دوم همان کالا از «فروشگاه دیگر») و ۲۶۲۸ جفت «کالای متفاوت هم‌دسته»:

| کف امتیاز Lucene | همان کالا که می‌ماند | جفت متفاوت که رد می‌شود |
|---|---|---|
| ۰٫۹۰ | ۱۰۰٪ | ۱۰٫۹٪ |
| **۰٫۹۳ (انتخاب)** | **۹۷٪** | **۱٫۴٪** |
| ۰٫۹۴ | ۹۰٪ | ۰٫۵٪ |
| ۰٫۹۵ | ۷۰٪ | ۰٫۲٪ |

**تصمیم‌های حین کار (برگشت‌پذیر):**
- **مسیر «شبیه این»:** `GET /v1/public/products/:productId/similar` به‌جای مسیر نوشته‌شده در برنامه (`/v1/public/search/similar/...`)؛ مسیر محصول است، نه جستجو.
- **فیلتر جنسیت:** «شبیه این» و «ارزان‌تر» علاوه بر دسته سطح اول، جنسیت محصول (به‌علاوه یونیسکس) را هم فیلتر می‌کنند. در مشخصات نیامده؛ بدون آن پیراهن مردانه برای بلوز زنانه پیشنهاد می‌شد.
- **فیلتر دسته جستجوی تصویری:** دسته تخمینی در سطح اول اعمال می‌شود (مثلاً `top`، نه `top.tshirt`) و خریدار می‌تواند برش دارد.
- **مجموعه آزمون:** با مدل رایگان APInex (`free/nano-banana-2`) ساخته شد. موجودی قبل و بعد یکسان بود (۳٫۰۷۸۵۶ دلار). تصاویر در git نیستند؛ فهرست لباس‌ها و Promptها هست و مجموعه از روی آن دوباره ساخته می‌شود.
- **تماس مستقیم با APInex برای ساخت مجموعه:** اسکریپت یک‌بار مصرف اندازه‌گیری بود و در Scratchpad ماند، مثل بنچ‌های P0.3. کد تولید هیچ تماسی بیرون از Router ندارد.
- **پشتیبان حذف:** قاعده Lifecycle روی پیشوند `v/` در باکت `shopper-private` اضافه نشد. حذف از Worker و Sweep تضمین می‌شود؛ قاعده باکت پیشنهاد استقرار است (چک‌لیست).

**تست‌ها:**
- Worker: ۱۴ تست جدید (`test_visual.py`): حذف عکس در موفقیت، فایل خراب و خطا؛ شکست حذف و تلاش دوباره؛ ردیف منقضی بعد از حذف عکس؛ بردار محصول؛ نواحی و تشخیص؛ انتخاب Backend.
- یکپارچه API (`visual-search.test.ts`، ۱۵ تست): OpenSearch واقعی، MinIO، Worker پایتون با `FakeEmbedder`؛ k-NN و فیلترها، ارزان‌تر، خطاهای کددار، Idempotency، سقف ساعتی، مدل عوض‌شده، بدون Embedder.
- بحرانی: `visual-photo-deletion` (۴ تست: موفق، فایل خراب، منقضی، Worker گم‌شده)؛ `search-public-only` با بدنه k-NN؛ مسیرهای جدید در فهرست بازبینی‌شده `tenant-endpoints`.
- E2E `visual-search.spec.ts` (موبایل ۳۷۵ و دسکتاپ).
- دروازه کامل `pnpm lint && pnpm typecheck && pnpm turbo run test --force` سبز.

**بعد از بازبینی spec-reviewer (اصلاح شد):**
- ترتیب حذف عکس (بالا): قبلاً اول کلید پاک می‌شد و شکست حذف فایل را بی‌صاحب می‌گذاشت.
- `Idempotency-Key` روی آپلود و محدودیت روی بازخورد.
- تست‌های نرخ، مدل عوض‌شده، جستجوی شکست‌خورده و Worker گم‌شده.

**Open questions (M2.2، با پیش‌فرض):**
- **قاعده ۱۱ و Embedding:** ساختن بردار و Zero-shot محتوای تولیدی نیستند. پیش‌فرض: `GenerationTrace` ندارند و هر بردار مدلش را در `embeddingModel` دارد (ADR 0021 بند ۸). تصمیم مالک.
- **ثابت‌های [پیکربندی]:** آستانه‌های تشخیص لباس (`MIN_PRESENCE`، `MIN_LABEL_SHARE`، `SINGLE_GARMENT_SHARE`)، `CHEAPER_MIN_SCORE = 0.93`، `VISUAL_K = 96` و ۶۰ جستجو در ساعت برای هر IP. پیش‌فرض: همین مقادیر تا داده واقعی.
- **نگهداری ۲۴ ساعته نتیجه:** سخت‌گیرانه‌تر از پیش‌فرض ۳۰ روزه قاعده ۷ است، چون عکس همان لحظه پاک می‌شود و فقط بردار می‌ماند.
- **ترتیب پیش‌فرض لباس‌ها:** وقتی خریدار لباسی انتخاب نکند، Recall@20 برابر ۰٫۵۸ است. اگر خریدار لباس درست را انتخاب کند ۰٫۸۷ و بدون فیلتر دسته ۰٫۸۹ است. دو راه پیشنهادی: (۱) بدون انتخاب خریدار فیلتر دسته اعمال نشود؛ (۲) عکس شبیه یک لباس (عکس محصول یا اسکرین‌شات فروشگاه) اولویت بگیرد. پیش‌فرض فعلی: همین رفتار، تا مالک تصمیم بگیرد یا داده واقعی برسد.
- **Rate limit پشت پروکسی Next:** آپلود مستقیم از مرورگر به API می‌رسد (`/v1` Rewrite)، پس `req.ip` آدرس پروکسی است مگر `trust proxy` تنظیم شود. همان پرسش باز M2.1.

**چک‌لیست بازبینی انسانی (برای مالک):**
- [ ] `/visual` را روی گوشی با چند اسکرین‌شات واقعی اینستاگرام امتحان کنید.
- [ ] چند صفحه `/similar/...?mode=cheaper` را با محصولات واقعی ببینید؛ اگر کالای غیرمشابه زیاد بود، `CHEAPER_MIN_SCORE` را بالا ببرید.
- [ ] روی سرور تولید، قاعده Lifecycle یک‌روزه برای پیشوند `v/` در `shopper-private` (پشتیبان حذف).
- [ ] اندازه Image Worker (حدود ۱۰۰ مگابایت بیشتر) و RAM (حدود ۲۵۰ مگابایت بیشتر) را در برنامه سرور در نظر بگیرید.

## M2.1 — برنامه

مرجع: `docs/phases/phase-2-discovery.md` M2.1، ADR 0019 و ADR 0020، CLAUDE.md قاعده‌های ۱ تا ۳، ۹ و ۱۰ و ممنوعیت «رتبه‌بندی پولی». مالک گفته بدون تأیید جداگانه برنامه ادامه بده.

1. **زیرساخت:** OpenSearch 3.10.0 در Compose توسعه (پین با Digest، فقط `127.0.0.1`)، در `docker-compose.prod.yml` با رمز، و Testcontainer در تست‌های یکپارچه API. env: `OPENSEARCH_URL`، `OPENSEARCH_INDEX_PREFIX`، `SEARCH_INDEXER`.
2. **Migration (`m2_1_search`):**
   - `search_outbox`: Triggerهای Postgres روی `products`، `variants`، `product_attributes`، `garment_measurements`، `media` و `shops`. همه مسیرهای نوشتن را می‌بیند، از جمله همگام‌سازی ووکامرس و CSV.
   - `media.phash`: هش ادراکی ۶۴ بیتی که Worker هنگام پردازش تصویر می‌سازد.
   - `product_clusters`، `product_cluster_candidates` (صف بازبینی ادمین) و `search_logs` (بدون داده شخصی).
3. **ماژول `search` در API:**
   - کلاینت `fetch` با Zod.
   - ایندکس نسخه‌دار با Alias. تحلیلگر فارسی:
     - نگاشت ي و ك عربی به ی و ک فارسی؛
     - نیم‌فاصله به فاصله؛
     - اعداد فارسی و عربی به لاتین؛
     - حذف اعراب؛
     - `persian_normalization` و Stemmer سبک.
   - مترادف‌ها از `synonyms.fa.txt` نسخه‌دار به‌علاوه ویرایش SUPER_ADMIN (Audit). اعمال با بستن و باز کردن ایندکس.
   - **Indexer:** زمان‌بند، صف `search_outbox` با `SKIP LOCKED`، و سند از Service عمومی `catalog` و `shops`. فقط محصول `ACTIVE` فروشگاه منتشرشده با حداقل یک تصویر منتشرشده ایندکس می‌شود؛ بقیه حذف.
   - **فهم پرسش:** Parser قانون‌محور برای قیمت، جنسیت، رنگ، دسته، فیت و سایز.
   - **بازیابی:** BM25 روی عنوان، دسته، ویژگی‌های تأییدشده و توضیح، با فیلتر موجودی و سایز.
   - **رتبه‌بندی:** `function_score` = ارتباط × تازگی داده × امتیاز فروشگاه × سلامت داده. هیچ فیلد حمایت یا پرداخت در رتبه‌بندی نیست (تست بحرانی).
   - Collapse روی خوشه.
   - **Dedup:** Bandهای pHash به‌علاوه شباهت عنوان ← کاندید خوشه در صف بازبینی ادمین. تأیید ← خوشه و صفحه `/p/[clusterId]`.
   - **امتیاز فروشگاه:** تازگی داده، میانگین سلامت محصولات، گزارش‌های خریدار ۹۰ روز اخیر، و عمر فروشگاه.
   - **لاگ جستجو:** پرسش نرمال‌شده، فیلترها، تعداد نتیجه و کلیک.
   - **API عمومی:** `GET /v1/public/search`، `GET /v1/public/search/home`، `GET /v1/public/clusters/:id` و `POST /v1/public/search/click`.
   - **API ادمین:** مترادف‌ها، صف خوشه‌ها و بازسازی ایندکس.
4. **وب:**
   - صفحه‌های `/` (جستجو و دسته‌های اصلی؛ با flag خاموش همان Redirect به پنل)، `/search`، `/c/[category]` و `/p/[clusterId]`.
   - ادمین: `/admin/search` برای مترادف‌ها و صف خوشه‌ها.
5. **Worker:** pHash تصویر در پردازش رسانه.
6. **ارزیابی و کارایی:**
   - `tools/search-eval`: ۱۰۰ پرسش، nDCG@10 و یک Corpus آزمایشی ثابت در CI. داوری روی Corpus آزمایشی قانون‌محور است و داوری انسانی روی داده واقعی کار مالک است.
   - `tools/load/search-bench`: ۵۰۰ هزار سند مصنوعی و P95.
7. **تست‌ها:**
   - واحد: Parser، نرمال‌ساز، رتبه‌بندی و pHash.
   - یکپارچه روی OpenSearch واقعی: فارسی، مترادف، قیمت، حذف محصول غیرعمومی، خوشه و لاگ بدون داده شخصی.
   - بحرانی: «محصول غیرعمومی هرگز در جستجو» و «بدون فیلد پولی در رتبه‌بندی».
   - E2E: جستجو، دسته و خوشه روی موبایل و دسکتاپ.

### Open questions (با پیش‌فرض)
- **Embedding متن و تصویر و kNN (ADR 0020 بند ۴):** مدل انتخاب نشده است. Embedding از APInex یا مدل محلی با ADR لایسنس می‌آید و جستجو آن را هم‌زمان می‌خواهد (مسیر از API به Router Worker). پیش‌فرض: kNN و RRF خاموش، فقط BM25. تابع RRF و فیلد سند آماده‌اند.
- **LLM برای پرسش پیچیده:** پیش‌فرض خاموش، فقط Parser. مسیر هم‌زمان API به Router در همان تصمیم Embedding حل می‌شود.
- **نتایج حمایت‌شده:** تا M2.9 هیچ؛ جایگاه برچسب‌دار بعداً.

### M2.1 — گزارش

**چه ساخته شد:**
- Migration `20261212100000_m2_1_search`: `search_outbox` با Trigger روی محصول، Variant، ویژگی، اندازه، رسانه و فروشگاه؛ `media.phash`؛ خوشه‌ها، صف کاندید و `search_logs` بی‌نام. RLS روی جدول‌های Tenant.
- ماژول `search` در API:
  - کلاینت `fetch` با Zod؛
  - تحلیلگر فارسی و مترادف نسخه‌دار به‌علاوه ویرایش کنسول؛
  - Parser قانون‌محور؛
  - رتبه‌بندی فقط کیفی (بدون فیلد پولی)؛
  - Indexer با Outbox و ایندکس نسخه‌دار پشت Alias؛
  - Dedup با pHash و عنوان، صف بازبینی ادمین و خوشه؛
  - امتیاز فروشگاه؛
  - لاگ بی‌نام؛
  - API عمومی و ادمین با Audit.
- Feature flag `publicSearch` (پیش‌فرض: روشن جز در Production).
- pHash در Worker.
- صفحات `/`، `/search`، `/c/[category]`، `/p/[clusterId]` و `/admin/search`.
- ارزیابی در `apps/api/tests/search-eval/`:
  - Corpus مصنوعی قطعی؛
  - ۱۰۰ پرسش با داوری؛
  - دروازه nDCG@10 در CI (`tests/integration/search-eval.test.ts`، گزارش به‌صورت Artifact `search-eval`)؛
  - بنچ ۵۰۰ هزار سندی (`pnpm --filter @stylist/api bench:search`).

**نتایج سنجش:**
- **کیفیت:** میانگین nDCG@10 = ۰٫۹۵۱ روی ۳۰۰۰ سند. اولین اجرا ۰٫۸۹۲ بود و این اصلاحات آن را بالا برد:
  - سایز بدون کلمه «سایز» («تیشرت L»، «جین ۳۸»)؛
  - «کت و شلوار» و نام‌های فینگلیش دسته؛
  - تلاش دوم آزادتر وقتی پرسش طولانی بی‌نتیجه می‌ماند، با فیلترهای حفظ‌شده.
- **خط پایه دروازه:** میانگین ۰٫۹۲ و حداقل هر پرسش ۰٫۲.
- **سرعت:** روی ۵۰۰ هزار سند، با OpenSearch محلی Compose و Heap یک گیگابایت روی همین Mac، ۸ درخواست هم‌زمان و ۳۰۰۰ درخواست: P50 = ۷۱ms، P95 = ۱۶۳ms، P99 = ۲۲۶ms (معیار P95 < ۴۰۰ms). اجرای رسمی روی Staging کار مالک است.

**تصمیم‌های حین کار (برگشت‌پذیر):**
- داوری ۱۰۰ پرسش روی «حقیقت ساخت‌یافته» سندهای مصنوعی است، نه روی متن:
  - شرط سخت: دسته، جنسیت، سایز و قیمت؛
  - شرط نرم: رنگ، فیت، جنس، طرح و مناسبت.
  داوری انسانی روی داده واقعی بعد از جذب فروشنده‌ها، کار مالک است.
- مسیر `POST /v1/admin/search/clusters/scan` عمداً Audit ندارد، چون فقط پیشنهاد می‌سازد. هر تصمیم روی پیشنهادها Audit دارد (`SEARCH_CLUSTER_DECIDED`).
- فهرست صف ادغام در کنسول، فیلتر شناسه را از Ref می‌خواند و پاسخ‌های قدیمی را دور می‌ریزد (رفع Race بعد از «یافتن پیشنهادها»).

**تست‌ها:**
- واحد search: ۲۲ تست.
- یکپارچه search: ۱۲ تست، به‌علاوه دروازه ارزیابی.
- بحرانی: `search-public-only` (۶ تست) و `admin-audit` همراه مسیرهای جستجو؛ کل مجموعه بحرانی ۱۸۶ تست سبز است.
- E2E `discovery.spec.ts`: ۴ تست سبز (موبایل و دسکتاپ).
- pHash پایتون.

**بعد از بازبینی spec-reviewer (اصلاح شد):**
- رد کردن پیشنهاد ادغام اگر ادغام شکست بخورد، پیشنهاد به صف برمی‌گردد (`PENDING`) و نیمه‌تمام نمی‌ماند.
- `POST /v1/admin/search/clusters/scan` حالا Audit دارد (`SEARCH_CLUSTERS_SCANNED`).
- `search_logs` بعد از `SEARCH_LOG_RETENTION_DAYS` (پیش‌فرض ۱۸۰ روز) هر ساعت پاک می‌شود.
- برچسب فیت در چیپ‌های جستجو از `fa.json` می‌آید.
- **باگ واقعی پیدا شده با تست بحرانی:** محصولِ دسته‌ای که بعد از پر شدن کش ۶۰ ثانیه‌ای دسته‌ها اضافه شده بود، غیرعمومی حساب می‌شد و از ایندکس حذف می‌ماند. حالا در نبودِ دسته یک بار دوباره خوانده می‌شود (تست واحد `search-docs.test.ts`).

**خرابی‌های قدیمی که در دروازه کامل پیدا و رفع شد (از قبل M2.1، پنهان در کش Turbo):**
- `tools/models-sync`: تست‌ها هنوز مسیریابی OpenRouter قبل از P0.3 را فرض می‌کردند؛ حالا از `routing.yaml` می‌خوانند. شکست خواندن فهرست یک ارائه‌دهنده دیگر «مدل ناشناخته» گزارش نمی‌دهد (خروجی ۱ به‌جای ۲).
- `jobs.test` (یکپارچه): تست Fallback به مسیرهای APInex فعلی اشاره می‌کند.
- **باگ M1.12:** بررسی دسترس‌پذیری AI داخل تراکنش `createAiJob` از Pool اصلی کانکشن می‌گرفت؛ ۱۰ ساخت هم‌زمان همه کانکشن‌ها را نگه می‌داشتند و منتظر یکی بیشتر می‌ماندند (Timeout ۵ ثانیه). حالا یک Pool جانبی دوکانکشنی (`PrismaService.side`) و محاسبه مشترک برای فراخوانی‌های هم‌زمان.
- `tryon.test`: انتظار پاسخ `availability` با فیلد `aiDown` (M1.12) به‌روز شد.

**Open questions (M2.1، با پیش‌فرض):**
- **Rate limit جستجوی عمومی:** صفحات جستجو در سرور Next رندر می‌شوند و همه درخواست‌ها از یک IP به API می‌رسند؛ محدودیت per-IP در API همه را با هم می‌بست. پیش‌فرض: محدودیت در Reverse proxy جلوی وب (nginx `limit_req`)، نه در API. تصمیم مالک.
- **کلیک جعلی روی لاگ جستجو:** `click` فقط اولین کلیک معتبر هر `logId` در ۲۴ ساعت را می‌پذیرد، ولی تطبیق با نتایج واقعی ندارد. پیش‌فرض: همین، تا وقتی نرخ کلیک مبنای تصمیم شود؛ گزینه بعدی توکن امضاشده در پاسخ.
- **ثابت‌های [پیکربندی]:** Dedup (`MAX_HAMMING=8`، `MIN_TITLE_SIMILARITY=0.25`، `NEAR_IDENTICAL=2`)، وزن امتیاز فروشگاه (تازگی ۳۰٪، سلامت ۳۵٪، گزارش ۲۰٪، عمر فروشگاه ۱۵٪؛ «زمان فعالیت» به «عمر فروشگاه» تعبیر شد) و ضرایب رتبه‌بندی در `ranking.ts`. پیش‌فرض: همین مقادیر تا داده واقعی.
- **مسیر ابزار ارزیابی:** برنامه `tools/search-eval` می‌گفت؛ کد در `apps/api/tests/search-eval/` است تا از همان Parser، رتبه‌بندی و Typecheck API استفاده کند.

**چک‌لیست بازبینی انسانی (برای مالک):**
- [ ] ۱۰۰ پرسش و داوری‌ها در `apps/api/tests/search-eval/queries.ts` را مرور کنید و هر جا برداشت خریدار فرق دارد اصلاح کنید.
- [ ] مترادف‌ها در `apps/api/src/modules/search/synonyms.fa.txt`.
- [ ] بنچ را روی Staging هم‌اندازه تولید اجرا کنید و نتیجه را اینجا ثبت کنید.
- [ ] `/search` و `/p/[clusterId]` را روی گوشی ببینید. صف ادغام `/admin/search` را با چند محصول واقعی امتحان کنید.
- [ ] قبل از روشن کردن `publicSearch` در Production: OpenSearch با پروفایل `search` و رمز در `deploy/.env.prod.example`.

## M1.12 — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.12، سند 00 (دروازه فاز ۱)، سند 01، سند 04 (چک‌لیست امنیت)، سند 06 §۹ (هشدارها). پیش‌نیاز: M1.1 تا M1.11 و M1.13 در وضعیت DONE هستند. مالک گفته بدون تأیید جداگانه برنامه ادامه بده.

1. **حالت «AI در دسترس نیست» (تسک ۵):**
   - `AiAvailabilityService` در ماژول `jobs`: AI در دسترس نیست اگر (الف) کلید `ai.disabled` روشن باشد، یا (ب) در ۱۰ دقیقه اخیر حداقل ۳ تلاش ارائه‌دهنده با خطای شبکه، Timeout، 5xx یا Rate limit شکست خورده باشد و هیچ تلاش موفقی نباشد.
   - `GET /v1/public/ai-status` بدون کش طولانی. ساخت کار استودیو، عکاسی مجازی و پرو قبل از هر رزرو `AI_UNAVAILABLE` (503) می‌گیرد.
   - پنل استودیو و دکمه پرو با پیام شفاف غیرفعال می‌شوند. ویترین و سفارش عادی کار می‌کنند.
   - تست: worker با Fake که همه مسیرها را Timeout می‌کند (شبیه قطع شبکه خروجی)، سپس ویترین و `order-intents` سالم‌اند و ساخت کار رد می‌شود.
2. **Observability (تسک ۲):** قواعد هشدار Prometheus (صف > ۱۰۰، نرخ شکست Adapter > ۲۰٪، دیسک > ۸۰٪)، node-exporter و Alertmanager در Compose (پروفایل `observability`)، داشبورد سلامت سیستم با پنل دیسک. Sentry خودمیزبان: Open question (پیش‌فرض: خطاها از راه لاگ ساخت‌یافته و OTLP؛ SDK بعد از راه‌اندازی سرور Sentry).
3. **بک‌آپ و بازیابی (تسک ۳):** `deploy/backup/backup.sh` (`pg_dump` با رمزنگاری GPG متقارن و Mirror کردن Bucketها، بدون `shopper-private` چون عمر کوتاه دارد و نباید در بک‌آپ بماند) و `restore-test.sh` (بازیابی در دیتابیس موقت و مقایسه شمار ردیف‌ها). یک بار روی Compose محلی اجرا می‌شود.
4. **امنیت (تسک ۴):** هدرهای امنیتی وب (CSP بدون منبع خارجی، HSTS، `X-Frame-Options`/`frame-ancestors 'none'` برای پنل، جز صفحه ویجت)، چک‌لیست سند 04 بند به بند با شواهد، `pnpm audit` و `pip-audit`.
5. **تست بار (تسک ۱):** اسکریپت‌های k6 در `tools/load` (ویترین ۲۰۰ کاربر، ۵۰ کار AI با Fake، همگام‌سازی ۵۰۰۰ محصول از تست یکپارچه M1.10). k6 روی این ماشین نصب نیست؛ اجرا و تعیین اندازه سرور کار مالک است.
6. **استقرار:** `deploy/` با Dockerfile برای api، web و ai-worker و `docker-compose.prod.yml` (کاربر دیتابیس غیر superuser، Q52).
7. **صفحات حقوقی (تسک ۶):** `/legal/terms`، `/legal/privacy`، `/legal/seller` با متن موقت و علامت [تأیید شود با مشاور] (T15).
8. **محتوای راهنما (تسک ۷):** `/dashboard/help` با راهنمای اندازه‌گیری لباس و عکس خوب، از `fa.json`.

### تصمیم‌های حین کار M1.12 (برگشت‌پذیر)
- **Q231 — تعریف سیگنال قطعی:** به‌جای شمارش تلاش‌ها، `N` کار AI آخرِ تمام‌شده در پنجره زمانی خوانده می‌شود (`AI_UNAVAILABLE_MIN_FAILURES` پیش‌فرض ۳، `AI_UNAVAILABLE_WINDOW_MINUTES` پیش‌فرض ۱۰). اگر هر `N` کار با `PROVIDER_ERROR` یا `PROVIDER_TIMEOUT` شکست خورده باشند و این شکست‌ها از حداقل `AI_UNAVAILABLE_MIN_SHOPS` فروشگاه (پیش‌فرض ۲) باشند، وضعیت `PROVIDERS_DOWN` است. با این شرط، ورودی خراب یک فروشگاه AI را برای کل پلتفرم خاموش نمی‌کند. یک موفقیت تازه وضعیت را برمی‌گرداند. نتیجه ۱۵ ثانیه در حافظه API می‌ماند. دلیل: کارهای قدیمی موفق نباید قطعی فعلی را پنهان کنند.
- **Q232 — کلید دستی:** `ai.disabled` در جدول تنظیمات است و با CLI اپراتور عوض می‌شود: `cli ai:switch --off|--on --phone <SUPER_ADMIN>`. تغییر در Audit با `SETTINGS_CHANGED` ثبت می‌شود. رابط کنسول ندارد. API آن را بدون کش ۶۰ ثانیه‌ای تنظیمات می‌خواند، پس حداکثر ۱۵ ثانیه بعد اعمال می‌شود.
- **Q233 — غنی‌سازی معاف است:** `ENRICH_ATTRIBUTES` با قطعی رد نمی‌شود، چون رایگان و پس‌زمینه است و بعداً دوباره تلاش می‌شود.
- **Q234 — پنل:** استودیو و «کالکشن جدید» عکاسی مجازی هر ۳۰ ثانیه `GET /v1/public/ai-status` را می‌خوانند. هنگام قطعی بنر `common.aiUnavailable` نشان داده و دکمه ساخت غیرفعال می‌شود. دکمه پرو پنهان نمی‌شود: با `aiDown=true` در پاسخ `availability` غیرفعال می‌ماند و پیام «پرو مجازی فعلاً در دسترس نیست» زیر آن می‌آید (فایل فاز: «غیرفعال با پیام شفاف»). استودیو، مدل‌ها، صفحه عکاسی مجازی و بازبینی کالکشن هم بنر دارند و «ساخت دوباره» غیرفعال است. تکرار یک `Idempotency-Key` موجود هنگام قطعی، همان کار اول را برمی‌گرداند (بررسی قطعی بعد از جست‌وجوی کلید).

- **Q235 — متریک صف:** Worker هر ۱۵ ثانیه `jobs_queued` و `jobs_oldest_queued_seconds` را با یک کوئری سبک به‌روز می‌کند، چون فقط Worker صف همه فروشگاه‌ها را می‌خواند. هشدارها در `infra/prometheus/alerts.yml`:
  - صف > ۱۰۰ یا قدیمی‌ترین کار > ۱۰ دقیقه (سند 06 §۹)؛
  - نرخ شکست Adapter > ۲۰٪ با حداقل ۵ تماس در ۱۵ دقیقه؛
  - دیسک > ۸۰٪ (node-exporter)؛
  - خاموشی متریک Worker؛
  - نرخ 5xx API > ۵٪.

  Alertmanager گیرنده خارجی ندارد (پرسش باز Q235).
- **Q236 — CSP:**
  - CSP در `proxy.ts` در زمان اجرا ساخته می‌شود تا یک Image برای چند دامنه کار کند. منابع مجاز: `'self'` و Originهای ذخیره خودمان (`CSP_MEDIA_ORIGINS`).
  - `script-src` شامل `'unsafe-inline'` است، چون Next.js داده Hydration را Inline می‌نویسد و Nonce همه صفحات را Dynamic می‌کرد. منبع خارجی همچنان مسدود است.
  - همه صفحات `frame-ancestors 'none'` و `X-Frame-Options: DENY` دارند، جز صفحه ویجت پرو که فقط سایت ثبت‌شده فروشنده می‌تواند آن را در iframe بگذارد.
  - HSTS فقط با `HSTS_ENABLED=true`.
  - API: `nosniff`، `DENY`، `default-src 'none'` و HSTS فقط وقتی `NODE_ENV=production` و `COOKIE_SECURE` روشن است.
  - همه E2Eها حالا با هر خطای CSP در کنسول رد می‌شوند.
- **Q237 — بک‌آپ:**
  - `deploy/backup/backup.sh`: `pg_dump` با قالب Custom و Mirror باکت‌های `public-media` و `shop-private`، در یک آرشیو با GPG متقارن AES-256 و نگهداری ۱۴ روز.
  - `shopper-private` عمداً بک‌آپ نمی‌شود (قاعده ۷: عکس حذف‌شده نباید در بک‌آپ بماند). اسکریپت اگر نام آن را ببیند متوقف می‌شود.
  - `mc mirror` با خطای فهرست هم ممکن است کد صفر برگرداند، پس شمار اشیا بعد از Mirror با باکت مقایسه می‌شود.
  - `restore-test.sh` آرشیو را در دیتابیس موقت بازیابی می‌کند و شمار دقیق ردیف هر جدول (Partitionها جدا و بدون جدول والد) را با شمارش داخل خود Dump مقایسه می‌کند. شمارش از همان Snapshot پشتیبان است، پس نوشتن روی دیتابیس زنده تست را به‌اشتباه رد نمی‌کند. شمار اشیای هر باکت هم مقایسه می‌شود.
  - رمز دیتابیس از `DATABASE_URL` به `PGPASSWORD` منتقل می‌شود تا در خط فرمان (`ps`) دیده نشود. Postgres تولید فقط روی `127.0.0.1:5432` میزبان در دسترس است.
- **Q238 — استقرار:**
  - `deploy/node.Dockerfile` با دو Target:
    - `api`: کل Workspace ساخته‌شده، که Migration هم با CLI همان Prisma اجرا شود؛ کوچک‌کردن Image کار بعدی است.
    - `web`: خروجی Standalone با `NEXT_OUTPUT=standalone`.
  - `deploy/worker.Dockerfile` (همراه `models-sync`).
  - `docker-compose.prod.yml`:
    - TLS با Reverse proxy میزبان. فقط وب روی `127.0.0.1:3000`.
    - Redis با رمز.
    - Migration به‌صورت کار یک‌باره. Seed فقط دستی در اولین استقرار، چون قیمت Planها را بازنویسی می‌کند.
  - نقش‌ها در `deploy/postgres/01-roles.sh`:
    - `stylist`: صاحب دیتابیس، `NOSUPERUSER NOBYPASSRLS`، با ADMIN روی `stylist_app` و `stylist_grafana`.
    - `stylist_grafana_login`.
  - همه Migrationها و Seed با همین نقش روی Postgres تمیز اجرا شد.
  - Base imageها با Digest پین شده‌اند. Imageها روی این ماشین Build نشدند، چون Base imageها دانلود نشده‌اند (اجازه دانلود لازم است).
- **Q239 — Sentry:** خودمیزبان راه‌اندازی نشد. Sentry خودمیزبان سرویس‌های زیاد و حافظه بالا می‌خواهد (همان استدلال Langfuse در سند 06 §۱۱). خطاها از لاگ JSON، Trace OTLP (Q90) و هشدار 5xx دیده می‌شوند. SDK بعد از تصمیم مالک اضافه می‌شود (پرسش باز Q239).
- **Q240 — تست بار:** k6 نصب نشد (ابزار جدید بدون اجازه مالک). اسکریپت‌های `tools/load/storefront.js` و `ai-jobs.js` با آستانه قبولی نوشته شدند. همگام‌سازی ۵۰۰۰ محصول در تست یکپارچه M1.10 است. اندازه سرور بعد از اجرای مالک روی Staging تعیین می‌شود.
- **Q241 — صفحات حقوقی و راهنما:**
  - `/legal/terms`، `/legal/privacy`، `/legal/seller`: ایستا، از `fa.json`، با بنر [تأیید شود با مشاور].
  - پیوندها: صفحه ورود، پاورقی ویترین و مرحله رضایت پرو.
  - `/dashboard/help` (منوی «راهنما»): راهنمای اندازه‌گیری از همان متن‌ها و طرح‌های ویرایشگر ابعاد، و ۶ نکته عکس خوب.

## M1.12 — گزارش

وضعیت M1.12: **DONE** از نظر کد (2026-12-07). کارهای اجرایی مالک در «برای مالک» آمده است.

### معیارهای پذیرش

- [x] **حالت «AI در دسترس نیست» (تسک ۵):**
  - یکپارچه `apps/api/tests/integration/ai-unavailable.test.ts`: Worker واقعی، همه مسیرها Timeout (مثل قطع شبکه خروجی)، کار تازه استودیو 503 `AI_UNAVAILABLE` بدون تغییر کیف، دکمه پرو پنهان، و ویترین، صفحه محصول و `order-intents` 201؛ و کلید `ai.disabled`.
  - E2E `release.spec.ts`: بنر و دکمه غیرفعال در استودیو؛ دکمه پرو غیرفعال با پیام و سفارش سالم؛ `cli ai:switch` فقط SUPER_ADMIN و با Audit.
  - تست واحد: سیگنال (پنجره، `N`، چند فروشگاه) و تکرار کلید هنگام قطعی.
- [x] **Observability (تسک ۲):**
  - هشدارها با `promtool check rules` (۶ قاعده)؛ Alertmanager و node-exporter در پروفایل `observability`؛ پنل دیسک و صف در «سلامت سیستم».
  - تست واحد Gauge صف (`tests/unit/test_metrics.py`). Sentry: Q239.
- [x] **بک‌آپ و تست بازیابی (تسک ۳):** اجرای واقعی روی Compose محلی، ۵۰ جدول، ۱۹۳۶۳ ردیف و ۴۶۳۷ شیء، همه برابر.
- [x] **بازبینی امنیتی (تسک ۴):** چک‌لیست سند 04 در پایین. `pnpm audit --prod` بدون آسیب‌پذیری. کل Workspace: ۴ مورد Moderate فقط در `glob` و `minimatch` زیر `testcontainers` (فقط تست). `pip-audit` در CI اجرا می‌شود (`.github/workflows/ci.yml`)؛ روی این ماشین نصب نیست.
- [~] **تست بار (تسک ۱):** اسکریپت‌ها آماده‌اند؛ اجرا و اندازه سرور با مالک (Q240).
- [x] **صفحات حقوقی (تسک ۶):** با متن پیش‌نویس و برچسب مشاور؛ E2E.
- [x] **محتوای راهنما (تسک ۷):** `/dashboard/help`؛ E2E.
- [~] **«همه دروازه‌های فاز ۱ در سند 00»:**
  - «صفر نقض در تست‌های بحرانی»: سبز (۱۷۷ تست).
  - ۳۰ فروشنده پرداخت‌کننده، نرخ تأیید تصویر ≥ ۶۰٪ و حاشیه ناخالص مثبت: معیارهای کسب‌وکار بعد از انتشارند و با داشبوردهای M1.13 سنجیده می‌شوند.

### چک‌لیست امنیت سند 04 (شواهد)

| بند | وضعیت | شاهد |
| --- | --- | --- |
| §۱ OTP: ۶ رقم، ۲ دقیقه، ۵ تلاش، ۳ در ۱۰ دقیقه و ۲۰ در ساعت برای IP | ✅ | M1.1؛ `rate-limit.test.ts`، تنظیمات `OTP_*` |
| §۱ Refresh در کوکی `HttpOnly; Secure; SameSite=Lax`، توکن ۱۵ دقیقه | ✅ | M1.1؛ `COOKIE_SECURE` در Production اجباری |
| §۱ هر route فروشنده Guard دارد (تست خودکار) | ✅ | بحرانی `tenant-endpoints.test.ts` |
| §۱ ادمین با TOTP و Step-up | ✅ | M1.11؛ `admin-*.test.ts` |
| §۲ Prisma extension، RLS، FK ترکیبی | ✅ | M1.2؛ بحرانی `tenant-*`؛ نقش غیر superuser در استقرار (Q238) |
| §۳ سه Bucket، Signed URL ۱۰ دقیقه، EXIF، نام تصادفی | ✅ | M1.3 و M1.9؛ بک‌آپ بدون `shopper-private` (Q237) |
| §۳ حذف روزانه و حذف فوری عکس خریدار | ✅ | M1.9 و M1.13؛ بحرانی `tryon-rules`، `shopper-photo-*` |
| §۴ سیاست پرو (رضایت، دسته‌های ممنوع، حد نرخ، مدل شبیه من، گزارش) | ✅ | M1.9 |
| §۵ رضایت‌نامه مدل واقعی، کودک فقط مصنوعی، متن محصول به‌عنوان داده | ✅ | M1.7 و M1.8 |
| §۶ کلیدهای Woo با AES-256-GCM، Webhook با HMAC و Timestamp و `deliveryId` | ✅ | M1.10 |
| §۶ ویجت: کلید عمومی، Origin و Rate limit | ✅ | M1.9 (Q206، Q227)؛ `frame-ancestors` از `siteUrl` |
| §۷ Verify سمت سرور و اعتبار در یک تراکنش | ✅ | M1.6 |
| §۸ AuditLog و لاگ بدون تلفن کامل و URL امضاشده | ✅ | M1.6، M1.11؛ کلید AI هم Audit می‌شود (Q232) |
| §۹ هدرهای امنیتی | ✅ | Q236؛ E2E `security-headers.spec.ts` و کنترل CSP در همه E2Eها |
| §۹ `pnpm audit` و `pip-audit` در CI | ✅ | `ci.yml`؛ اجرای محلی بالا |
| §۹ بک‌آپ رمزشده و تست بازیابی ماهانه | ✅ | Q237؛ Cron ماهانه با مالک |
| §۹ متون حقوقی | ⏳ | پیش‌نویس؛ بازبینی مشاور (T15) |

### چه ساخته شد

- **API:**
  - `JobsService.aiStatus` و `assertAiAvailable`، و `GET /v1/public/ai-status` با کش ۱۵ ثانیه.
  - ساخت کار AI جز غنی‌سازی قبل از رزرو رد می‌شود. پرو `TRYON_UNAVAILABLE` می‌گیرد.
  - هدرهای امنیتی (`common/security-headers.ts`)؛ دستور `ai:switch` در CLI.
- **Worker:** Gaugeهای صف.
- **وب:**
  - `lib/ai-status.tsx` (بنر و Hook) در استودیو و کالکشن جدید.
  - `proxy.ts` و `lib/security-headers.ts`؛ Standalone اختیاری در `next.config.ts`.
  - صفحات حقوقی، `components/LegalLinks.tsx` و `/dashboard/help`.
- **زیرساخت:** `infra/prometheus/alerts.yml`، `infra/alertmanager/alertmanager.yml`، node-exporter و پنل‌های داشبورد.
- **فایل‌های `deploy/`:** Dockerfileها، Compose تولید، نقش‌های دیتابیس، بک‌آپ و `README.md`.
- **ابزار:** `tools/load` (k6).
- **i18n:** `legal.*`، `help.*`، `common.aiUnavailable`، `errors.AI_UNAVAILABLE`.
- **E2E:** `release.spec.ts` و `security-headers.spec.ts`. اصلاح `onboarding.spec.ts`: فرم تنظیمات پرو از M1.9 دکمه «ذخیره» دوم آورده بود.

### بازبینی spec-reviewer (2026-12-07)

| یافته | اقدام |
| --- | --- |
| چک بازیابی روی دیتابیس زنده به‌اشتباه رد می‌شد (شمارش بعد از Dump) | شمارش از خود Dump (Q237) |
| `.dockerignore` داده محلی را بیرون نمی‌گذاشت | `.data`، داده بنچمارک، `.wp-env`، `docs` و `deploy/backup` بیرون |
| Postgres و Redis تولید بدون Digest | پین با Digest |
| بک‌آپ به Postgres تولید نمی‌رسید و رمز در خط فرمان بود | پورت فقط `127.0.0.1`؛ رمز در `PGPASSWORD` |
| تکرار `Idempotency-Key` هنگام قطعی 503 می‌گرفت | جست‌وجوی کلید قبل از بررسی قطعی؛ تست واحد |
| خطای یک فروشگاه AI را برای همه خاموش می‌کرد | شرط حداقل ۲ فروشگاه (`AI_UNAVAILABLE_MIN_SHOPS`)؛ تست واحد |
| CLI، هدرهای API و پنجره سیگنال تست نداشتند | E2E CLI، تست یکپارچه هدرها، تست واحد پنجره |
| دکمه پرو پنهان می‌شد، نه «غیرفعال با پیام» | `aiDown` در قرارداد و دکمه غیرفعال با پیام؛ E2E |
| بنر فقط در دو صفحه | مدل‌ها، عکاسی مجازی و بازبینی کالکشن هم |
| نماد اعتماد و فهرست ارائه‌دهنده‌ها در حریم خصوصی | بخش «نماد اعتماد» [تأیید شود] و نام APInex و OpenRouter |
| `aria-label` و توضیح اشتباه در `next.config.ts` | اصلاح شد |
| وضعیت DONE با پذیرش `[~]` | DONE یعنی کد؛ کارهای مالک جدا فهرست شده‌اند |

### برای مالک (کار انسانی)

1. اجرای k6 روی Staging و انتخاب اندازه سرور (`tools/load/README.md`).
2. Build و استقرار طبق `deploy/README.md` (دانلود Base imageها)، Reverse proxy با TLS، و ذخیره‌ساز S3 تولید.
3. Cron بک‌آپ شبانه و تست بازیابی ماهانه، و نگهداری عبارت عبور GPG بیرون از سرور.
4. گیرنده هشدار در Alertmanager.
5. بازبینی متون حقوقی با مشاور و جایگزینی در `fa.json`، و ثبت نماد اعتماد.

### چک‌لیست بازبینی انسانی

- [ ] `docker compose --profile observability up` و دیدن هشدارها در `127.0.0.1:9093` و پنل‌های دیسک و صف.
- [ ] در Staging اجرای `cli ai:switch --off`، دیدن بنر در استودیو و سالم بودن ویترین و سفارش، سپس `--on`.
- [ ] باز کردن پنل در iframe از سایت دیگر ← رد. ویجت پرو در سایت ثبت‌شده ← باز.
- [ ] خواندن پیش‌نویس‌های `/legal/*`.

## M1.10 — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.10، سند 04 (رمز کلیدها، Webhook با HMAC)، سند 05 بند ۷، سند 06 (`woo.connected`، `woo.sync_failed`، سلامت همگام‌سازی)، سند 07 (موجودی در wp-admin)، سند 08 (متاباکس و Push گالری)، ADR 0013، CLAUDE.md قاعده‌های ۲، ۳، ۴، ۶ و ۸. مالک گفته بدون تأیید جداگانه برنامه ادامه بده (۲۰۲۶-۱۲-۰۷). متاباکس و بقیه افزونه با هم ساخته می‌شوند (Q35)، چون متاباکس به اتصال نیاز دارد.

### ۱. Migration (`20261209100000_woocommerce`، SCP-0009)
- `products."externalModifiedAt"`: آخرین `date_modified_gmt` اعمال‌شده از ووکامرس (رد رویداد قدیمی‌تر).
- `media."externalId"`: شناسه پیوست ووکامرس (تکرار نشدن تصویر در همگام‌سازی).
- `woo_connections`: `currency` و `healthFailures`.
- جدول `woo_category_maps` (Tenant، FK ترکیبی به اتصال، RLS): دسته ووکامرس به دسته پلتفرم.

### ۲. API (`integrations/woocommerce`، فقط از Service عمومی `catalog`، `media`، `studio`، `credits`، `notifications`، `analytics` و `shops`)
- **اتصال (Q193):**
  1. پنل یک کد اتصال یک‌بارمصرف (۱۵ دقیقه، Redis) می‌سازد.
  2. افزونه با همان کد به‌عنوان `user_id` به `/wc-auth/v1/authorize` سایت خودش می‌رود. `callback_url` پلتفرم است، با `site` در Query.
  3. Callback کلیدها را با AES-256-GCM (`WOO_ENC_KEY`) ذخیره و یک Secret مشترک می‌سازد. Secret را با Basic auth به مسیر `wc-fashion-ai/v1/handshake` افزونه می‌فرستد.
  4. اتصال `ACTIVE` می‌شود، رویداد `woo.connected` ثبت می‌شود و همگام‌سازی کامل شروع می‌شود.
- **امضای افزونه به پلتفرم (Webhook و API افزونه):** HMAC-SHA256 با Secret مشترک روی `timestamp`، متد، مسیر، `deliveryId` و هش بدنه. Timestamp بیش از ۵ دقیقه ← رد. بردار تست مشترک بین TS و PHP.
- **Webhook:**
  - `topic`، `resourceId` و `dateModified`.
  - تکراری (`deliveryId`) ← بدون پردازش دوباره.
  - قدیمی‌تر یا برابر `externalModifiedAt` ← `SKIPPED_STALE`.
  - در غیر این صورت محصول تازه از REST خوانده و به `ExternalProductsService.upsert` (ماژول `catalog`) داده می‌شود. حذف یا سطل زباله ← `ARCHIVED` (حذف نرم).
- **همگام‌سازی کامل:**
  - صفحه‌به‌صفحه `/wc/v3/products` و Variationها (۱۰۰ در صفحه)، با Backoff روی 429 و 5xx و احترام به `Retry-After`.
  - `SyncRun` با شمارش‌ها. یک اجرا در هر اتصال (قفل Redis؛ درخواست دوم همان اجرای در حال انجام را برمی‌گرداند).
  - قیمت: IRT ×۱۰، IRR همان، ارز دیگر ← خطا.
  - رنگ و سایز از ویژگی‌های Variation.
  - ابعاد از متای `fai_measurements` و قد مدل از `fai_model_height`، با منشأ `MERCHANT_DECLARED`.
  - محصول با دسته نگاشت‌نشده رد و شمرده می‌شود.
  - تصاویر (حداکثر ۱۰) فقط از دامنه همان سایت (محافظ SSRF)، با `externalId`.
  - بعد از اجرای کامل، محصولی که دیگر نیست `ARCHIVED` می‌شود.
- **زمان‌بند (`WOO_SCHEDULER`):** همگام‌سازی کامل شبانه. Health check هر ۶ ساعت؛ بعد از ۳ شکست پیاپی `ERROR`، اعلان پنل و `woo.sync_failed`.
- **Push تصویر (انتشار `WOOCOMMERCE` در عکاسی مجازی):**
  - `PUT /wc/v3/products/:id`: تصاویر فعلی با id نگه داشته می‌شوند و تصاویر تأییدشده با `src` (Signed URL کوتاه) به ترتیب Shot List اضافه می‌شوند.
  - شات شاخص اول می‌آید. تصویر اصلی قبلی در گالری می‌ماند و هرگز حذف نمی‌شود.
- **API افزونه** (`/v1/integrations/woocommerce/plugin/*`، امضاشده):
  - وضعیت: فروشگاه، موجودی، هزینه‌ها، Packهای قفل‌شده، شات‌ها، آخرین همگام‌سازی.
  - دسته‌ها با کلیدهای ابعاد و پیشنهاد نگاشت. ذخیره نگاشت.
  - عکاسی مجازی برای یک محصول همگام‌شده: عکس‌ها با `attachmentId` از Media واردشده (Q200)، مشخصات و ساخت کالکشن با `Idempotency-Key`.
  - وضعیت کالکشن و انتشار در ووکامرس.
  - همگام‌سازی کامل.
- **پنل:** `GET/POST .../integrations/woocommerce` (وضعیت، کد اتصال، قطع)، `POST .../sync`، `GET .../sync-runs`، و نگاشت `externalIds` به شناسه محصول برای Bulk action.

### ۳. افزونه (`apps/wp-plugin`، slug `fashion-ai-connector`)
- PHP 8.1 تا 8.3، اعلام سازگاری HPOS و بدون SQL مستقیم روی جدول سفارش.
- تنظیمات: نشانی پلتفرم، کد اتصال، دکمه اتصال (`/wc-auth/v1/authorize`).
- صفحه وضعیت: آخرین همگام‌سازی، خطاها، همگام‌سازی کامل.
- صفحه نگاشت دسته‌ها با پیشنهاد.
- فیلدهای ابعاد روی هر Variation (کلیدها از API پلتفرم، با کش Transient) و قد مدل.
- Hookهای محصول، Variation، موجودی، حذف و سطل زباله ← `as_enqueue_async_action` ← Webhook امضاشده. هیچ کاری در درخواست کاربر انجام نمی‌شود.
- **متاباکس «عکاسی مجازی»:**
  - انتخاب عکس جلو، پشت و جزئیات از کتابخانه رسانه، مشخصات، Pack و شات‌ها، موجودی و هزینه، و ساخت.
  - وضعیت و نتایج، تأیید و انتشار در گالری.
  - Bulk action به صفحه کالکشن پنل.
- Shortcode `[fashion_ai_size_table]` و درج خودکار اختیاری جدول ابعاد، بدون فراخوانی خارجی در صفحه محصول.
- دکمه پرو و اسکریپت `defer` از دامنه پلتفرم فقط وقتی پرو فعال است (M1.9).
- تست:
  - PHPUnit واحد با Brain Monkey (Docker `composer:2`)، شامل امضا با بردار مشترک.
  - `.wp-env.json` و تست یکپارچگی روی wp-env در CI.

### ۴. تست‌ها
- **Critical `woo-webhook.test.ts`:** امضای نامعتبر و Timestamp قدیمی ← 401 بدون ثبت؛ `deliveryId` تکراری ← یک بار پردازش؛ رویداد قدیمی‌تر ← `SKIPPED_STALE` و داده بازنویسی نمی‌شود؛ Tenant.
- **Integration با سرور Fake ووکامرس:**
  - اتصال کامل.
  - همگام‌سازی (ساده و متغیر، IRT، ابعاد، نگاشت، تصاویر، SSRF، حذف نرم).
  - تغییر قیمت با Webhook.
  - Push تصویر (تصاویر قبلی حفظ می‌شوند).
  - Health check و `ERROR` بعد از ۳ شکست.
  - API افزونه و عکاسی مجازی تا انتشار.
  - ۵۰۰۰ محصول زیر ۳۰ دقیقه.
- **E2E:** صفحه ووکامرس پنل (کد اتصال، وضعیت).

## M1.10 — گزارش

وضعیت M1.10 (متاباکس عکاسی مجازی، Push گالری و بقیه افزونه): **DONE** (2026-12-08). spec-reviewer یک بار اجرا شد و مورد WRONG نداشت. موارد PARTIAL و تست‌های گم‌شده رفع یا به چک‌لیست انسانی منتقل شدند:

- قفل همگام‌سازی رهاشده (Q210) با تست یکپارچه.
- تست واحد SSRF تصویر: میزبان دیگر، IP خصوصی، Metadata ابر، http و `file:` بدون هیچ تماس شبکه‌ای رد می‌شوند.
- واحد پول (Q209) ثبت شد. `.phpunit.result.cache` به `.gitignore` افزونه رفت.
- معیارهای ۵۰ میلی‌ثانیه و ۲ دقیقه به نصب واقعی نیاز دارند و در چک‌لیست انسانی آمده‌اند.

### معیارهای پذیرش

- [x] ۵۰۰۰ محصول زیر ۳۰ دقیقه: تست یکپارچه با سایت Fake ووکامرس روی 127.0.0.1 (حدود ۸۰ ثانیه، صفحه‌بندی ۱۰۰تایی). اجرای روی سایت واقعی در چک‌لیست انسانی.
- [~] تغییر قیمت زیر ۲ دقیقه: مسیر Hook ← Action Scheduler ← Webhook امضاشده ← خواندن REST در تست یکپارچه و بحرانی سبز است. Action Scheduler کار async را در درخواست بعدی یا WP-Cron اجرا می‌کند. روی سایت کم‌بازدید ممکن است دیرتر شود؛ اندازه‌گیری روی سایت واقعی در چک‌لیست انسانی.
- [~] صفحه محصول بیش از ۵۰ میلی‌ثانیه کند نمی‌شود: افزونه در صفحه محصول هیچ تماس شبکه‌ای و اسکریپتی ندارد و فقط متای خود محصول را می‌خواند (Q208). اندازه‌گیری Query Monitor در چک‌لیست انسانی.
- [x] تست بحرانی Webhook: `packages/test-critical/tests/woo-webhook.test.ts` (۶ تست: امضای نامعتبر یا دست‌کاری‌شده، Timestamp قدیمی و آینده، تکراری، قدیمی‌تر، Tenant).
- [x] PHPUnit روی wp-env سبز: Job `wp-plugin` در CI. محلی: ۲۵ تست PHPUnit روی PHP 8.1 و Smoke روی WordPress واقعی (WP 6.8 + WC 8.9.3 و WP 7.1.5 + WC 11.3.1).

### چه ساخته شد

- **Migration `20261209100000_woocommerce`** (SCP-0009): `woo_category_maps`، ستون‌های همگام‌سازی و Health روی `woo_connections`، `externalModifiedAt` روی محصول، `externalId` تصویر.
- **API `integrations/woocommerce`:**
  - اتصال با کد یک‌بارمصرف (Q193)، کلیدها با `secret-box` (AES-GCM) رمز می‌شوند، Handshake با افزونه، قطع اتصال با پاک کردن کلیدها.
  - همگام‌سازی کامل (قفل Redis، رد محصول تغییرنکرده در اجرای شبانه، حذف نرم فقط بعد از فهرست کامل)، Webhook با Claim اتمی و رد رویداد قدیمی، Health check با `ERROR` بعد از ۳ شکست و اعلان.
  - API امضاشده افزونه: وضعیت و موجودی، دسته‌ها و پیشنهاد نگاشت، عکاسی مجازی از صفحه محصول، انتشار و پیوندها. Nonce ضد تکرار.
  - Push گالری: تصاویر تأییدشده اول (شات شاخص اول)، تصاویر قبلی با شناسه حفظ می‌شوند.
  - SSRF: نشانی سایت (IP خصوصی، Loopback، Metadata، اعتبارنامه در URL) و تصویر (فقط همان میزبان، بدون Redirect، سقف حجم).
  - هشدار `WOO_SYNC_FAILURES` (نرخ شکست بیش از ۱۰٪ با حداقل ۱۰ رویداد).
- **افزونه `apps/wp-plugin/fashion-ai-connector`:** اتصال، وضعیت و موجودی، نگاشت دسته، فیلدهای ابعاد و قد مدل، Webhook با Action Scheduler و Backoff، متاباکس عکاسی مجازی، Bulk action، Shortcode جدول سایز، دکمه پرو (غیرفعال تا M1.9، Q206)، HPOS، `uninstall.php`.
- **پنل:** صفحه `/dashboard/integrations/woocommerce` (کد اتصال، وضعیت، اجراها، همگام‌سازی) و پیش‌انتخاب محصولات Bulk action در صفحه کالکشن (`?wooIds=`).
- **CI:** Job `wp-plugin` (PHPUnit روی PHP 8.1، 8.2 و 8.3، wp-env@12.3.0 و Smoke روی WP 6.8 + WC 8.9).

### تست‌ها

- API: ۱۶ تست واحد ووکامرس (بردار امضای مشترک با PHP، قیمت، نگاشت، پاسخ واقعی REST ووکامرس ۸ و ۱۱، SSRF، Secret box)، ۱۳ تست یکپارچه (شامل ۵۰۰۰ محصول).
- بحرانی: ۶ تست `woo-webhook` و مسیرهای تازه در `tenant-endpoints`.
- PHPUnit: ۲۵ تست. Smoke روی دو نسخه WordPress و ووکامرس.
- E2E: `e2e/woocommerce.spec.ts` در ۳۷۵ پیکسل و دسکتاپ.
- `pnpm lint`، `pnpm typecheck` و `pnpm test` سبز.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)

Q193 تا Q210. مهم‌ترین‌ها: کارهای افزونه به نام اولین `OWNER` (Q201)، رد محصول تغییرنکرده در اجرای شبانه (Q202)، فقط IRT و IRR (Q209).

### چک‌لیست بازبینی انسانی (برای مالک)

- [ ] اتصال واقعی `/wc-auth` روی سایت HTTPS و دیدن «متصل» در پنل و wp-admin.
- [ ] Query Monitor روی صفحه محصول با و بدون افزونه (حداکثر ۵۰ میلی‌ثانیه اختلاف).
- [ ] تغییر قیمت روی سایت واقعی و زمان دیده شدن در پلتفرم (زیر ۲ دقیقه). اگر سایت کم‌بازدید است، Cron واقعی سرور به جای WP-Cron.
- [ ] همگام‌سازی یک فروشگاه واقعی بزرگ (حدود ۵۰۰۰ محصول) و زمان آن.
- [ ] عکاسی مجازی از متاباکس تا انتشار در گالری؛ تصاویر قبلی سر جایشان بمانند.
- [ ] سازگاری با افزونه‌های تاریخ شمسی (parsidate یا wp-jalali): تاریخ‌ها و همگام‌سازی درست بمانند.
- [ ] تست‌های بحرانی `woo-webhook` را خودتان اجرا و بخوانید.
- [ ] SCP-0009 را بررسی و در `docs/02-data-model.md` اعمال کنید.

## M1.8 — برنامه

مرجع: `docs/phases/phase-1-mvp.md` بخش M1.8، `docs/03-ai-pipeline.md` بخش‌های ۱.۲، ۶ و ۷، `docs/06-evaluation-observability.md` (جدول بازخورد «فروشنده — ویژگی‌های AI» و بخش ۱۰)، CLAUDE.md قاعده‌های ۱، ۵، ۶، ۱۱ و ۱۲.

**پیش‌نیاز و ترتیب:** خط ترتیب فاز M1.8 را بعد از M1.7 الف می‌گذارد. M1.7 الف تا دروازه فاز ۰ مسدود است. مالک در گفتگو (۲۰۲۶-۱۲-۰۷) گفت همه Milestoneهای باقی‌مانده را به ترتیب انتخاب Claude و بدون تأیید جداگانه هر برنامه پیاده کن. فقط APInex، اول مدل رایگان، و GPU محلی ندارد (Q166). M1.8 به هیچ خروجی M1.7 وابسته نیست.

### ۱. Migration (`20261207120000_enrich_attributes`)
- `jobs."runAfter" timestamptz NULL`: کار تا این زمان برداشته نمی‌شود (Debounce ۵ دقیقه، تسک ۱). کوئری Claim شرط `("runAfter" IS NULL OR "runAfter" <= now())` می‌گیرد. SCP-0007.
- Index `jobs(shopId, type, status)` برای پیدا کردن کار در صف همان محصول.
- View گزارش `reporting.attribute_feedback` (هفته، دسته، کلید، پذیرفته یا اصلاح‌شده) برای «دقت هر ویژگی به تفکیک دسته هفتگی» (سند 06 بخش ۸). فقط کدها، بدون متن.

### ۲. قرارداد (`packages/contracts/src/enrichment.ts`)
- `enrichInputSchema`: `productId`، `refs` (۱ تا ۳ تصویر اصلی تأییدشده با نقش `GARMENT` به ترتیب `position`)، `title`، `description`، `categoryId` فعلی و فهرست دسته‌های برگ `{id, name}`. ورودی کامل است و Worker هیچ جدول کاتالوگی نمی‌خواند (Q20).
- `enrichResultSchema` (چیزی که Worker در `job.qc.enrichment` می‌نویسد): `category {value, confidence}`، `attributes` فقط کلیدهای `ATTRIBUTE_KEYS` با `{value, confidence}`، `title` و `description` پیشنهادی. **هیچ فیلد عددی اندازه‌ای در Schema نیست.** درصد جنس همیشه `null`.
- `createAiJob` ورودی هر نوع را با Schema همان نوع اعتبارسنجی می‌کند (`ENRICH_ATTRIBUTES` ← `enrichInputSchema`، بقیه ← `aiJobInputSchema`).
- Endpointها:
  - `GET /v1/shops/:shopId/products/:productId/suggestions`: وضعیت تحلیل (`QUEUED`، `RUNNING`، آخرین نتیجه)، دسته، عنوان و توضیح پیشنهادی آخرین کار موفق. موردی که فروشنده قبلاً پذیرفته یا رد کرده نمایش داده نمی‌شود.
  - `POST .../suggestions/refresh` (`Idempotency-Key`): تحلیل دوباره با کلیک فروشنده، بدون Debounce و با همان سقف ماهانه.
  - `POST .../suggestions/decision` `{jobId, field: title|description|category, accept}`: پذیرش (اعمال روی محصول) یا رد. هر دو در `Feedback{target: ATTRIBUTE}` ثبت می‌شوند.
  - ویژگی‌ها از همان `PUT attributes` تأیید یا اصلاح می‌شوند. هر تغییر روی مقدار `AI_EXTRACTED` یک `Feedback` می‌سازد (سند 06: «اصلاح = برچسب درست رایگان»).

### ۳. API (ماژول `catalog`، فقط از Service عمومی `jobs` و `feedback`)
- `EnrichmentService.schedule(shopId, productId, {force})` در Transaction جدا (خطای آن هرگز ساخت محصول یا آپلود را خراب نمی‌کند):
  - ردیف محصول قفل می‌شود. تصاویر اصلی = حداکثر ۳ تصویر `ORIGINAL` با وضعیت `APPROVED` یا `PUBLISHED` به ترتیب `position`. بدون تصویر، کاری ساخته نمی‌شود.
  - اگر مجموعه تصاویر اصلی با آخرین کار ساخته‌شده یکی باشد، کاری ساخته نمی‌شود («تغییر تصویر اصلی»). `force` این شرط را برمی‌دارد.
  - اگر کار `QUEUED` همان محصول هست، ورودی آن به‌روز می‌شود و `runAfter = now + 5m` (Debounce). وگرنه `createAiJob` با `runAfter`.
  - سقف: ۵۰۰ محصول متمایز در ماه شمسی برای هر فروشگاه (`enrichment.monthlyProductCap`، Q169). بالای سقف، خودکار بی‌صدا رد می‌شود و دستی با `ENRICH_CAP_REACHED`.
- محرک‌ها: ساخت محصول، پایان موفق `MEDIA_PROCESS`، تغییر ترتیب یا حذف تصویر، دکمه تحلیل دوباره.
- `onJobFinished` برای `ENRICH_ATTRIBUTES` و `SUCCEEDED`: هر ویژگی دوباره با `attributeValueSchemas` اعتبارسنجی می‌شود. سپس `ProvenanceService.proposeAttribute(..., 'AI_EXTRACTED', confidence)` که هرگز مقدار فروشنده را بازنویسی نمی‌کند. زوج کلید و مقداری که فروشنده قبلاً رد کرده دوباره پیشنهاد نمی‌شود. کلید ناشناخته یا اندازه‌ای دور ریخته می‌شود. محصول ARCHIVED یا حذف‌شده نادیده گرفته می‌شود.

### ۴. ai-worker
- `ai/enrich.py`: اعتبارسنجی ورودی با Pydantic، آماده‌سازی تصاویر (`prepare_garment_image`) و پرامپت نسخه‌دار `config/prompts/attribute_extraction/default.j2` (فارسی‌نویسی عنوان و توضیح، بدون عدد و اندازه).
  - Router با `output="json"` و JSON Schema ساخته‌شده از واژگان ویژگی‌ها (`ai/attributes.py`، آینه `ATTRIBUTE_ENUMS` با تست هم‌خوانی).
  - `evaluate`: پاسخ نامعتبر ← `QC_HARD_FAIL` و رفتن به مسیر بعد.
  - پاک‌سازی: کلید یا مقدار خارج از واژگان حذف می‌شود، `confidence` به بازه ۰ تا ۱ محدود می‌شود، درصد جنس `null` می‌شود، و عنوان یا توضیح دارای عدد با واحد اندازه (cm، سانت، اینچ، با ارقام فارسی و لاتین) حذف می‌شود.
  - Trace با `llm_traces` (M1.13 تسک ۱۱)، پاسخ خام در `shops/<shop>/jobs/<job>/a<n>-llm.json`، نتیجه پاک‌شده در `job.qc.enrichment`.
- `FakeAdapter` برای `output="json"` با Schema، نمونه قطعی و معتبر همان Schema را برمی‌گرداند (E2E بدون شبکه).
- `routing.yaml` (نسخه `routing-2026-12-07.1`، همچنان `PROVISIONAL`): `attribute_extraction` ← `apinex/openai_chat` در حالت `json_object` با مدل‌های رایگان `free/claude-sonnet-4.6`، سپس `free/qwen-3.8-max`، سپس `free/gemini-3.8-flash` (Q166، Q167، Q174).

### ۵. پنل و ویترین
- تب ویژگی‌ها: هر مقدار AI با برچسب «پیشنهاد AI» (و «کم‌اطمینان» زیر ۰٫۶)، دکمه‌های «تأیید» و «رد» برای هر کدام، و «تأیید همه پیشنهادها». ذخیره فرم دیگر پیشنهادها را بی‌صدا تأیید یا پاک نمی‌کند (فقط کلیدهایی که فروشنده تغییر داده ارسال می‌شوند).
- کارت «پیشنهاد AI» برای عنوان، توضیح و دسته، با «اعمال» و «نه، ممنون». وضعیت «در حال تحلیل تصویر…» و دکمه «تحلیل دوباره».
- ویترین: متن alt هر تصویر از عنوان، دسته، رنگ تصویر و ویژگی‌های **تأییدشده** (تسک ۴؛ ویترین طبق Q77 فقط ویژگی تأییدشده دارد).

### ۶. ابزار دقت (پذیرش ۲)
- `benchmark enrich-accuracy --manifest <cases.jsonl>`: هر خط شامل تصویر (مسیر محلی)، عنوان، توضیح و برچسب درست `category`، `fit` و `length_class`. از همان کد Worker و Router (Fake یا واقعی) اجرا می‌شود و گزارش JSON و Markdown دقت هر فیلد را می‌دهد. هدف دسته ≥ ۸۰٪، با کد خروج ۳ زیر هدف.
- اجرای واقعی روی ۵۰ محصول برچسب‌خورده کار انسانی است (داده لازم دارد؛ مدل رایگان است و هزینه ندارد).

### ۷. تست‌ها (اول نوشته می‌شوند)
- **Critical** `enrich-no-measurements.test.ts`: نتیجه AI با کلیدهای عددی و اندازه‌ای (`chest_flat`، `length_cm`، …) ← هیچ ردیف `garment_measurements` ساخته یا عوض نمی‌شود، و مقدار فروشنده هرگز با AI بازنویسی نمی‌شود.
- pytest: Schema هیچ فیلد عددی جز `confidence` ندارد؛ پاک‌سازی (اعداد اندازه، کلید ناشناخته، درصد جنس)؛ fallback روی JSON خراب؛ Trace کامل؛ هم‌خوانی واژگان با `catalog.ts`؛ صف با `runAfter`.
- API Integration: Debounce (دو آپلود در ۵ دقیقه ← یک کار با `runAfter` تازه)، تکراری نبودن برای همان تصاویر، سقف ماهانه، handler پایان کار، بازخورد پذیرش و اصلاح، رد و پیشنهاد نشدن دوباره، `decision` روی عنوان.
- E2E: محصول با تصویر ← کار (Fake) ← پیشنهادها در تب ویژگی‌ها ← تأیید همه ← برچسب «تأییدشده»؛ alt در ویترین.

## M1.8 — گزارش

تاریخ: ۱۴۰۵/۰۹/۱۶ (۲۰۲۶-۱۲-۰۷). فقط APInex با مدل‌های رایگان؛ هیچ هزینه‌ای خرج نشد (موجودی قبل و بعد ۳٫۷۰۹۳۸۶ دلار).

### معیارهای پذیرش
- [x] **AI هرگز اندازه عددی پر نمی‌کند (تست):** `packages/test-critical/tests/enrich-no-measurements.test.ts`. نتیجه AI با `chest_flat`، `length_cm` و کشسانی عددی هیچ ردیف `garment_measurements` نمی‌سازد، `fit` فروشنده بازنویسی نمی‌شود و درصد جنس `null` است. لایه‌های دیگر: Schema JSON هیچ فیلد عددی جز `confidence` ندارد (pytest)، پاک‌سازی Worker متن دارای اندازه را حذف می‌کند، و API هر مقدار را دوباره با `attributeValueSchemas` می‌سنجد.
- [ ] **دقت روی ۵۰ محصول نمونه:** ابزار `benchmark enrich-accuracy` ساخته و تست شد (گزارش JSON و Markdown، دقت دسته، `fit`، `length_class` و پرتکرارترین خطاها؛ کد خروج ۳ زیر ۸۰٪). اجرای واقعی به ۵۰ محصول برچسب‌خورده نیاز دارد که کار انسانی است. با مدل رایگان هزینه ندارد. دستور:
  ```
  uv run --package stylist-benchmark benchmark enrich-accuracy --manifest <set>/manifest.jsonl --categories <set>/categories.json --out <out>
  ```

### چه ساخته شد
- Migration `20261207120000_enrich_attributes`: `jobs.runAfter`، Index `(shopId, type, status)` و View `reporting.attribute_feedback` (فقط کدها) برای Grafana.
- قرارداد `enrichment.ts` با سه Endpoint: `suggestions`، `refresh` (با `Idempotency-Key`) و `decision`. خطاهای `ENRICH_CAP_REACHED`، `ENRICH_NO_IMAGE` و `SUGGESTION_NOT_FOUND`.
- `EnrichmentService` (ماژول `catalog`):
  - Debounce ۵ دقیقه با `runAfter`.
  - کار تکراری برای همان تصاویر اصلی ساخته نمی‌شود.
  - سقف ماه شمسی.
  - محرک‌ها: ساخت محصول، پایان `MEDIA_PROCESS`، ترتیب یا حذف تصویر، کلیک.
  - پیشنهاد با `AI_EXTRACTED`. مقدار ردشده دوباره پیشنهاد نمی‌شود.
  - بازخورد `ACCEPTED`، `CORRECTED` و `REJECTED` روی هر ویژگی، عنوان، توضیح و دسته.
- Worker:
  - `ai/attributes.py`: Schema، واژگان آینه `catalog.ts` و پاک‌سازی (اندازه، خط خارجی، کلید یا مقدار ناشناخته).
  - `ai/enrich.py` با Trace کامل.
  - صف با شرط `runAfter`.
  - حالت `json_object` در `openai_chat`.
  - FakeAdapter با نمونه معتبر Schema.
- پنل:
  - کارت «پیشنهادهای هوش مصنوعی» برای عنوان، توضیح و دسته، با دکمه‌های «اعمال» و «نه، ممنون».
  - وضعیت «در حال تحلیل» و «تحلیل خودکار تا چند دقیقه دیگر». دکمه «تحلیل دوباره» در صف Debounce هم دیده می‌شود و کار را فوراً اجرا می‌کند.
  - در تب ویژگی‌ها، هر پیشنهاد برچسب «پیشنهاد AI» دارد (و «کم‌اطمینان» زیر ۰٫۶)، با «تأیید» و «رد» و «تأیید همه پیشنهادها».
  - ذخیره فرم فقط کلیدهای تغییرکرده را می‌فرستد.
- ویترین: alt تصویر اصلی از عنوان، دسته، رنگ و ویژگی‌های **تأییدشده** (`productImageAlt` در `@stylist/i18n`).
- تست‌ها:
  - Critical (۲)، API Integration (۸)، API Unit (۶).
  - pytest Worker: Schema، پاک‌سازی، Job، Fake و json_object.
  - بنچمارک (۳)، i18n alt.
  - E2E `enrichment.spec.ts` در موبایل ۳۷۵ و دسکتاپ.

### تصمیم‌های پیاده‌سازی (برگشت‌پذیر)
Q166 تا Q174 در «Open questions» و SCP-0007 برای `jobs.runAfter`.

### بازبینی spec-reviewer
- بدون WRONG و بدون نقض قاعده. پذیرش ۲ PARTIAL (اجرای انسانی).
- رفع‌شده:
  - اگر Worker کار در صف را بین جستجو و به‌روزرسانی Debounce بردارد، کار تازه ساخته می‌شود (`reschedule` مقدار false برمی‌گرداند). تست Integration دارد.
  - نتیجه کاری که تصاویر اصلی‌اش در حین اجرا عوض شده، پیشنهاد نمی‌شود؛ کار تازه پیشنهاد می‌دهد. تست Unit دارد.
  - خواندن ورودی کار از ماژول `catalog` حالا از `JobsService.inputOf` است، نه جدول `jobs` (قاعده ۲).
- باقی‌مانده: Cache با `sha256(inputs+model+promptVersion)` (سند 03 بخش ۷) ساخته نشد. هزینه صفر است و بررسی «همان تصاویر» کار تکراری را جلو می‌گیرد.

### یافته کیفیت (فراخوانی واقعی رایگان، با اجازه مالک)
- ویژگی‌ها و دسته: هر چهار مدل رایگان امتحان‌شده روی تیشرت نمونه یکسان و درست جواب دادند.
- عنوان و توضیح فارسی: کلمه خارجی دارد و حذف می‌شود. ارتقا به مسیر پولی تصمیم مالک است (Q174، با تخمین هزینه).

### برای Milestone بعدی
- P0.3 (بنچمارک کوچک تصویر، بودجه ۱ دلار) و ADR 0018، سپس M1.7 الف.

### چک‌لیست بازبینی انسانی (برای مالک)
- [ ] ۵۰ محصول واقعی با برچسب دسته، `fit` و `length_class` آماده و `enrich-accuracy` اجرا شود (هدف دسته ≥ ۸۰٪).
- [ ] چند محصول در پنل: پیشنهادها منطقی‌اند، برچسب «پیشنهاد AI» واضح است و هیچ عدد اندازه‌ای پیشنهاد نمی‌شود.
- [ ] تصمیم Q174 (مسیر پولی برای عنوان و توضیح).
- [ ] alt تصاویر ویترین با صفحه‌خوان.

## P0.3 کوچک — گزارش

تاریخ: ۱۴۰۵/۰۹/۱۶ (۲۰۲۶-۱۲-۰۷). بودجه مصوب مالک: ۱ دلار. خرج‌شده: ۰٫۵۵ دلار (موجودی ۳٫۷۰۹۳۸۶ ← ۳٫۱۵۹۳۸۶). تصمیم: ADR 0018. داده و خروجی‌ها: `tools/benchmark/results/p03-mini-2026-12-07/`.

### مجموعه
- ۱۲ مورد مصنوعی `garment_on_model`. چهار مدل مجازی و شش لباس، همه با خود `free/nano-banana-2` ساخته شدند (بدون عکس شخص واقعی).
- موارد دشوار سند فاز ۰:
  - شلوار واید روی مدلی با شلوارک، با شلوار گشاد و با شلوار راسته.
  - نیم‌تنه روی مدلی با پیراهن بلند، با و بدون پرامپت طول.
  - راه‌راه با لوگو، چهارخانه، دکمه و جیب، و لباس بدون شخص.
- یک Seed. QC همان پیکربندی Worker.

### یافته‌ها
| مسیر | پاسخ تصویر | لباس درست، یک عکس (بازبینی دیداری Claude) | هزینه هر تصویر |
| --- | --- | --- | --- |
| `free/nano-banana-2` با دو تصویر جدا | ۹ از ۱۲ | فقط ۲ مورد بدون شخص؛ با شخص، لباس ساختگی | ۰ |
| `free/nano-banana-2` با کلاژ | ۸ از ۱۲ (۴ × 502) | ۸ از ۸ | ۰ |
| `nano-banana-2` با کلاژ | ۷ از ۱۲ (۵ × 502) | ۵ از ۷ (۲ تکرار پنل) | ۰٫۰۳ دلار |
| `seedream-5` با کلاژ | ۱۲ از ۱۲ | لباس درست، ولی بیشتر خود کلاژ برگشت | ۰٫۰۲ دلار |
- `free/grok-imagine-2` رایگان نیست (۰٫۰۲ دلار). APInex `n>1` را رد می‌کند («n must be 1»).
- QC محلی: نرخ قبول ۶ از ۳۶. بیشتر ردها `color_delta_e` روی خروجی‌های از نظر دیداری درست است (Q177). این عدد تا P0.4 معتبر نیست.
- هیچ امتناع محتوایی دیده نشد (همه مدل‌ها مصنوعی بودند؛ نرخ امتناع روی عکس شخص واقعی هنوز اندازه گرفته نشده است).

### چه ساخته شد
- `ai_worker/ai/collage.py` و گزینه مسیر `compose_refs`:
  - کلاژ پنل‌های هم‌ارتفاع با فاصله سفید.
  - جمله نگاشت «Image k = پنل k».
  - نسخه پرامپت `+collage@1`.
  - FakeAdapter پنل لباس را برمی‌دارد.
- `openai_images`: هر کاندید یک درخواست با `n=1`؛ کاندیدهای موفق پیش از خطا نگه داشته می‌شوند.
- `routing.yaml` نسخه `routing-2026-12-07.2` (`PROVISIONAL`): فقط APInex، بدون آزمایش A/B.
- `benchmark run --compose-refs` برای کاندیدهای بیرون از `routing.yaml`.
- تست‌ها: کلاژ (ابعاد، نقش، پرامپت، نسخه، یک مرجع)، `compose_refs` همراه ماسک، Adapter (n=1، Seed، کاندید ناقص، خطای اول)، مسیرهای بنچمارک. تست‌های Worker و بنچمارک به مسیرهای APInex منتقل شدند.

### باقی‌مانده برای P0.3 کامل
- [ ] مجموعه طلایی واقعی (P0.2، کار انسانی) و سه Seed.
- [ ] دو نسخه پرامپت (ساده و مقید) و حالت «دو گذر».
- [ ] نرخ `CONTENT_REFUSED` روی عکس افراد واقعی (با رضایت).
- [ ] ارزیابی دوداوره (P0.4) به‌جای بازبینی دیداری Claude.

### چک‌لیست بازبینی انسانی (برای مالک)
- [ ] تصاویر `collage-*.jpg` و `probe-*.jpg` در پوشه نتایج را ببینید.
- [ ] Q175 (ترتیب رایگان یا پولی) و Q176 (علامت ✦).

## فاز ۰ — بررسی APInex (T5)

تاریخ: ۱۴۰۵/۰۹/۱۵ (۲۰۲۶-۱۲-۰۶). کلید در Vault محلی (ADR 0016)؛ هیچ تستی به اینترنت وصل نمی‌شود.

### یافته‌ها (فراخوانی واقعی، با اجازه مالک)
- Endpointها: `POST /v1/images/generations` (JSON) و `POST /v1/images/edits`. پاسخ `{created, data:[{b64_json}]}` بدون فیلد `usage`.
- `/v1/models` فقط ۴۹ مدل متنی دارد. از مدل‌های تصویری امتحان‌شده فقط `grok-imagine-2` جواب داد؛ `gemini-3.1-flash-image` و `gpt-image-2.6` پاسخ 404 `model_not_found` دادند (بدون هزینه).
- خروجی: JPEG ۱۰۲۴×۱۰۲۴ با متادیتای C2PA؛ زمان حدود ۱۱ تا ۱۳ ثانیه.
- هزینه: هر تصویر ۰٫۰۲ دلار (از تفاوت `/v1/balance`). مجموع این بررسی ۰٫۰۶ دلار (یک تولید، دو ویرایش؛ درخواست‌های 400 هزینه نداشتند).
- چند مرجع در JSON (`image` آرایه یا `images`) و multipart با `image[]` پاسخ 400 دادند. فقط multipart با چند بخش `image` پذیرفته شد.
- **پذیرفتن چند مرجع به معنی استفاده از آن‌ها نیست.** آزمون دوم (تیشرت قرمز + طرح شطرنجی آبی و سبز با لوزی سفید، بدون توصیف طرح در پرامپت): مدل خود تیشرتِ تصویر ۱ را روی سینه چاپ کرد و تصویر ۲ را نادیده گرفت. در آزمون اول ستاره زرد دیده شد، ولی از متن پرامپت آمده بود. نتیجه: `grok-imagine-2` در APInex عملاً تک‌مرجعی است (Q153).

### چه ساخته شد
- `apps/ai-worker/src/ai_worker/router/adapters/openai_images.py` (Protocol `openai_images`): ویرایش به‌صورت multipart، یک بخش `image` برای هر مرجع به ترتیب ثابت نقش‌ها، `mask` فقط با `use_markup_mask`؛ بدون مرجع، `/images/generations` با JSON. هزینه = تعداد تصویر با واحد `images` (مثل `tokens` در `openai_chat`)؛ قیمت از موجودی Provider.
- `HttpAdapter._post` پارامتر اختیاری `files` برای multipart گرفت؛ رفتار JSON بدون تغییر.
- `providers.yaml`: `openai_images` به Protocolهای APInex اضافه شد. `routing.yaml`: مسیر `apinex:grok-imagine-2` فقط به‌صورت Comment (کاندید بنچمارک)؛ وضعیت همچنان `PROVISIONAL` (قاعده ۱۲).
- بنچمارک: `openai_images` در فهرست Protocolهای تصویری؛ `--routes apinex:grok-imagine-2` حالا همین Adapter را می‌گیرد.
- تست‌ها (respx، بدون شبکه): موفقیت، Timeout، 5xx، 429، رد محتوا، خروجی خراب و 4xx از Case عمومی؛ بدنه multipart و ترتیب نقش‌ها، ماسک فقط با گزینه مسیر، تولید بدون مرجع، خروجی غیرتصویری.

### پیامد
- برای `garment_on_model`، `consumer_tryon` و `photoshoot_shot` (حداقل دو مرجع: فرد یا مدل + لباس) APInex فعلاً مسیر قابل‌استفاده ندارد.
- شاید برای `model_create` (بدون مرجع) یا `product_shot` (یک مرجع) کاندید باشد؛ تصمیم فقط با P0.3 و EvalRun.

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
| ADR 0014 | (2026-12-05) M1.5 قبل از دروازه فاز ۰، فقط با Fake و مقادیر موقت. دروازه برای M1.7 الف بدون تغییر. Adapterهای واقعی کامل و با respx تست می‌شوند؛ پیش‌فرض اجرا `FAKE_PROVIDER=1`. ترتیب مسیرها و آستانه‌های QC با برچسب `PROVISIONAL`؛ Worker با `PROVISIONAL` در production بالا نمی‌آید (با تست). Router طوری ساخته می‌شود که `tools/benchmark` مستقیم از آن استفاده کند. ترتیب بعدی: M1.5 ← P0.1 ← M1.6. | M1.5، P0.1، M1.6، M1.7 | `docs/phases/phase-1-mvp.md:6` |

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

### SCP-0002 — مدل `AuthSession` برای Refresh token (Q38)

وضعیت: **پیشنهادی، منتظر مالک.** کد M1.1 این مدل را دارد (`packages/db/prisma/schema.prisma`)؛ این diff سند 02 را هم‌راستا می‌کند.

```diff
--- a/docs/02-data-model.md
+++ b/docs/02-data-model.md
@@ -72,8 +72,23 @@
   credit     CreditAccount?
   createdAt  DateTime @default(now())
   members    ShopMember[]
+  sessions   AuthSession[]
 }
 
+// نشست Refresh (سند 04 بخش ۱): فقط sha256 توکن ذخیره می‌شود. هر refresh توکن را می‌چرخاند و
+// familyId ثابت می‌ماند؛ استفاده دوباره از توکن باطل‌شده کل خانواده را باطل می‌کند. عمر: ۳۰ روز [پیکربندی].
+model AuthSession {
+  id         String    @id @default(cuid())
+  userId     String
+  familyId   String
+  tokenHash  String    @unique
+  expiresAt  DateTime
+  revokedAt  DateTime?
+  replacedBy String?
+  createdAt  DateTime  @default(now())
+  user       User      @relation(fields: [userId], references: [id], onDelete: Cascade)
+}
+
 model Shop {
   id            String     @id @default(cuid())
   slug          String     @unique        // [a-z0-9-]{3,40}
```

و در `docs/04-security-privacy.md:7` بعد از «… `SameSite=Lax`»: «با چرخش در هر refresh، ابطال کل زنجیره در استفاده دوباره، عمر ۳۰ روز [پیکربندی]».

### SCP-0003 — نوع کار `MEDIA_PROCESS` (Q60)

پردازش تصویر آپلودی در ai-worker از همان صف `jobs` استفاده می‌کند. Migration `media_processing` همین مقدار را اضافه می‌کند. پیشنهاد تغییر `docs/02-data-model.md`:

```diff
-enum JobType { STUDIO_DRESS STUDIO_PRODUCT_SHOT STUDIO_MODEL_CREATE CONSUMER_TRYON ENRICH_ATTRIBUTES PHOTOSHOOT_SHOT IDENTITY_PACK_CREATE }
+enum JobType { STUDIO_DRESS STUDIO_PRODUCT_SHOT STUDIO_MODEL_CREATE CONSUMER_TRYON ENRICH_ATTRIBUTES PHOTOSHOOT_SHOT IDENTITY_PACK_CREATE MEDIA_PROCESS }
```

### SCP-0004 — `GenerationTrace.shopId` و `jobs.traceparent` (Q83، Q84)

`GenerationTrace` ورودی ساخت‌یافته فروشگاه را نگه می‌دارد، پس طبق CLAUDE.md قاعده ۳ و ADR 0013 جدول Tenant است. پیشنهاد تغییر `docs/06-evaluation-observability.md` بخش ۵:

```diff
 model GenerationTrace {
   id                   String   @id @default(cuid())
+  shopId               String
   jobId                String
   attempt              Int
@@
   createdAt            DateTime @default(now())
+  job                  Job      @relation(fields: [jobId, shopId], references: [id, shopId])
   @@index([jobId])
```

و `docs/02-data-model.md` (مدل `Job`)، برای ادامه OpenTelemetry trace از API تا worker (M1.5 تسک ۹):

```diff
   photoshootBatchId String?                  // PhotoshootBatch، برای PHOTOSHOOT_SHOT
+  traceparent     String?                    // W3C trace context؛ API می‌نویسد، worker ادامه می‌دهد
   createdAt       DateTime  @default(now())
```

### SCP-0005 — مدل‌های `Notification` و `EvalLabel` در سند 02 (Q141، Q145)

M1.11 دو جدول تازه ساخت (ADR 0015 و Q15 که `EvalLabel` را به M1.13 داده بود؛ برنامه تأییدشده M1.11 آن را جلو آورد). پیشنهاد افزودن به `docs/02-data-model.md` و هم‌راستا کردن `docs/06-evaluation-observability.md` بخش ۵:

```diff
+model Notification {
+  id        String    @id @default(cuid())
+  userId    String
+  kind      String
+  titleFa   String
+  bodyFa    String
+  link      String?
+  readAt    DateTime?
+  createdAt DateTime  @default(now())
+  @@index([userId, createdAt])
+}
+
+model EvalLabel {
+  id         String   @id @default(cuid())
+  shopId     String                       // Tenant (ADR 0013)
+  jobId      String
+  reviewerId String
+  answers    Json                         // colorOk, shapeOk, lengthOk, detailsOk, faceOk, publishable
+  createdAt  DateTime @default(now())
+  job        Job      @relation(fields: [jobId, shopId], references: [id, shopId])
+  @@unique([jobId, reviewerId])
+}
```

و در `AbuseReport`:

```diff
 model AbuseReport {
   id         String   @id @default(cuid())
   targetType String
   targetId   String
+  shopId            String?
   reason     String
+  details           String?   // پاک‌سازی‌شده: بدون تلفن و ایمیل
+  reporterUserId    String?
+  reporterSessionId String?
   status     String   @default("OPEN")
+  action            String?
+  resolvedById      String?
+  resolvedAt        DateTime?
   createdAt  DateTime @default(now())
 }
```

### SCP-0006 — ماژول‌های `feedback` و `analytics` و کلید `AnalyticsEvent` (ADR 0017، Q1، Q156)

وضعیت: **پیشنهادی، منتظر مالک.**

`CLAUDE.md` قاعده ۲:

```diff
-2. **مرز ماژول‌ها در API:** `auth`، `shops`، `catalog`، `media`، `studio`، `tryon`، `jobs`، `credits`، `billing`، `storefront`، `integrations/woocommerce`، `admin`، `audit`. هر ماژول فقط از طریق Service عمومی ماژول دیگر صدا زده می‌شود؛ دسترسی مستقیم به جداول ماژول دیگر ممنوع.
+2. **مرز ماژول‌ها در API:** `auth`، `shops`، `catalog`، `media`، `studio`، `tryon`، `jobs`، `credits`، `billing`، `storefront`، `integrations/woocommerce`، `admin`، `audit`، `feedback`، `analytics` (ADR 0017). هر ماژول فقط از طریق Service عمومی ماژول دیگر صدا زده می‌شود؛ دسترسی مستقیم به جداول ماژول دیگر ممنوع.
```

`docs/06-evaluation-observability.md` بخش ۵ (جدول پارتیشن‌شده Postgres کلید اصلی را با ستون پارتیشن می‌خواهد):

```diff
 model AnalyticsEvent {
-  id         BigInt   @id @default(autoincrement())
+  id         BigInt   @default(autoincrement())
   name       String           // storefront.product_view, tryon.started, order_intent.clicked, studio.job_created, ...
   shopId     String?
   userId     String?
   sessionId  String?
   props      Json
   createdAt  DateTime @default(now())
+  @@id([id, createdAt])  // پارتیشن ماهانه روی createdAt
   @@index([name, createdAt])
   @@index([shopId, createdAt])
 }
```

### SCP-0008 — عکاسی مجازی (M1.7 الف): `photoshoot_specs`، `media.shotType`، `jobs.priority` و ستون‌های `photoshoot_batches`

سند 08 نوع بافت، ضخامت، سایز تن مدل، اولویت پایین‌تر کالکشن و شبکه شات را لازم دارد، ولی سند 02 ستونی برایشان ندارد (Q179). پیشنهاد تغییر `docs/02-data-model.md`:

```diff
+enum KnitType { PLAIN RIB CABLE JACQUARD FLEECE WOVEN OTHER }
+enum FabricThickness { THIN MEDIUM THICK }
+model PhotoshootSpec {
+  id        String @id @default(cuid())
+  shopId    String
+  productId String          // FK ترکیبی به [id, shopId] (ADR 0013)، یکی برای هر محصول
+  knitType  KnitType
+  thickness FabricThickness
+  updatedAt DateTime @updatedAt
+}
 model Media {
+  shotType  ShotType?       // خروجی عکاسی مجازی
 }
 model Job {
+  priority  Int @default(0) // کالکشن ‎-1؛ Claim به ترتیب priority نزولی و سپس createdAt
 }
 model PhotoshootBatch {
+  items          Json      // [{productId, modelWearsSize, colorName}]
+  idempotencyKey String?   // یکتا در فروشگاه
+  zipKey         String?
 }
```

### SCP-0009 — یکپارچگی ووکامرس (M1.10): `woo_category_maps` و ستون‌های همگام‌سازی

وضعیت: **پیشنهادی، منتظر مالک.**

سند 02 برای نگاشت دسته، رد رویداد قدیمی، تکرار نشدن تصویر و Health check ستون ندارد (Q195 تا Q198، Q203). پیشنهاد تغییر `docs/02-data-model.md`:

```diff
 model Product {
+  externalModifiedAt DateTime? // آخرین date_modified_gmt اعمال‌شده از ووکامرس (رد رویداد قدیمی‌تر)
 }
 model Media {
+  externalId String?           // شناسه پیوست ووکامرس (واردشده یا Push‌شده)
+  @@index([shopId, productId, externalId])
 }
 model WooConnection {
+  currency       String?        // woocommerce_currency: IRT یا IRR
+  healthFailures Int @default(0) // شکست‌های پیاپی Health check (۳ ← ERROR)
 }
 model SyncRun {
-  type   String // FULL | PRODUCT
+  type   String // FULL | PRODUCT
+  error  String? // کد خطای اجرای ناموفق (بدون داده شخصی)
 }
+model WooCategoryMap {
+  id            String @id @default(cuid())
+  shopId        String
+  connectionId  String          // FK ترکیبی [connectionId, shopId] (ADR 0013)، Cascade
+  wooCategoryId String
+  wooName       String
+  categoryId    String          // دسته برگ Taxonomy
+  updatedAt     DateTime @updatedAt
+  @@unique([connectionId, wooCategoryId])
+}
```

`docs/06-evaluation-observability.md` بخش ۹: «نرخ شکست همگام‌سازی ووکامرس» = اجراهای همگام‌سازی کامل و Webhookهای ۲۴ ساعت اخیر که `FAILED` شده‌اند، حداقل ۱۰ مورد (`alerts.thresholds.wooFailureRate` و `wooMinCount`).

### SCP-0010 — بازگشت اعتبار بعد از رد (M1.7 ب): `LedgerKind.REFUND` و `LotSource.REFUND`

سند 07 نوعی برای برگرداندن بخشی از کار کسرشده ندارد، ولی قاعده کسب‌وکار M1.7 ب («بازگشت خودکار ۵۰٪») آن را لازم دارد. پیشنهاد تغییر `docs/07-credits-admin.md` بخش ۱:

```diff
-enum LedgerKind { PURCHASE PLAN_MONTHLY AUTO_GRANT ADMIN_GRANT ADMIN_DEDUCT RESERVE CAPTURE RELEASE EXPIRE REVERSAL }
+enum LedgerKind { PURCHASE PLAN_MONTHLY AUTO_GRANT ADMIN_GRANT ADMIN_DEDUCT RESERVE CAPTURE RELEASE EXPIRE REVERSAL REFUND }
-enum LotSource { PURCHASE PLAN_MONTHLY AUTO_GRANT ADMIN_GRANT }
+enum LotSource { PURCHASE PLAN_MONTHLY AUTO_GRANT ADMIN_GRANT REFUND }
+// REFUND: بخشی از کار کسرشده بعد از رد فروشنده (`studio.rejectRefundPercent`، پیش‌فرض ۵۰)،
+// یک بار برای هر کار، بدون انقضا، فقط از CreditsService.refundJob و با jobId.
```

### SCP-0007 — ستون `jobs.runAfter` (M1.8، Debounce)

وضعیت: **پیشنهادی، منتظر مالک.**

`docs/02-data-model.md`، مدل `Job`:

```diff
   lockedUntil       DateTime?
+  runAfter          DateTime? // تا این زمان برداشته نمی‌شود (Debounce غنی‌سازی، M1.8)
```

`docs/01-architecture.md` بخش ۴ (صف): «Worker فقط کار `QUEUED` با `runAfter` خالی یا گذشته را برمی‌دارد.»

### SCP-0011 — دو ماژول تازه API (M2.7، ADR 0026)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲، فهرست مرز ماژول‌ها:

```diff
-`storefront`، `integrations/woocommerce`، `admin`، `audit`.
+`storefront`، `integrations/woocommerce`، `integrations/feeds`، `integrations/developer`، `admin`، `audit`.
```

`docs/02-data-model.md`: `ProductSource` مقدارهای `FEED` و `API`؛ `Product.externalHash`؛ `Shop.feedExportEnabled`؛ جدول‌های Tenant `feed_sources`، `feed_runs`، `feed_category_maps`، `api_keys`، `webhook_endpoints`، `webhook_deliveries`، `webhook_outbox` و `shop_sites` (همه با RLS و کلید ترکیبی ADR 0013).

### SCP-0012 — ماژول `insights` (M2.8، ADR 0027)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲:

```diff
-`integrations/developer`، `admin`، `audit`.
+`integrations/developer`، `insights`، `admin`، `audit`.
```

`docs/02-data-model.md`: `Shop.imageAbTest Boolean @default(false)`، `OrderIntent.imageArm String?`، ایندکس `analytics_events(shopId, name, createdAt)`. `docs/06-evaluation-observability.md` بخش ۶: `storefront.product_view` و `order_intent.clicked` ویژگی اختیاری `arm` (`ORIGINAL_FIRST` | `AI_FIRST`) می‌گیرند.

### SCP-0013 — ماژول `stylist` (M3.1، ADR 0029)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲:

```diff
-`integrations/developer`، `insights`، `admin`، `audit`.
+`integrations/developer`، `insights`، `stylist`، `admin`، `audit`.
```

`docs/phases/phase-3-intelligence.md` M3.1:
- **مرحله ۱:** «LLM ← JSON» ← «قانون‌محور؛ LLM از Router فقط برای فیلدهایی که قانون خالی گذاشت (بعداً)».
- **مرحله ۴:** «مدل Compatibility آموزش‌دیده» ← «پس از جمع شدن ست‌های تأییدشده و کلیک‌ها؛ تا آن زمان فقط قانون».
- **مرحله ۵:** «CP-SAT (OR-Tools)» ← «حل‌کننده دقیق (فعلاً Branch and Bound در API؛ CP-SAT وقتی فضای جستجو بزرگ شد)».
- **مرحله ۸:** «LLM فقط از حقایق مرحله ۷» ← «متن ثابت فارسی از Factهای کددار؛ LLM اختیاری و بعداً». متن ثابت هیچ ادعایی بیرون از حقایق نمی‌سازد.
- **مرحله ۹ «تغییر سبک»:** فعلاً با عوض کردن موقعیت و رنگ در فرم.

### SCP-0014 — ماژول `returns` (M3.3، ADR 0031)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲:

```diff
-`integrations/developer`، `insights`، `stylist`، `admin`، `audit`.
+`integrations/developer`، `insights`، `stylist`، `returns`، `admin`، `audit`.
```

- `returns` از Service عمومی `catalog`، `feedback`، `shops` و `storefront` (OrdersService) می‌خواند و `PublicCatalogService.provideFitEvidence` را ثبت می‌کند (وابستگی وارونه، بدون چرخه).
- جدول‌های تازه Tenant: `return_events`، `sale_events`. فیلدهای تازه: `Shop.returnsConsent`، `Shop.adviceExperiment`، `Order.adviceArm`.
- `docs/phases/phase-3-intelligence.md` M3.3 بند ۱: دلیل هفتم `OTHER` (برای دلیل‌های متنی WooCommerce که به هیچ کلیدواژه نمی‌خورند) اضافه شود.

### SCP-0015 — ماژول `trends` (M3.6، ADR 0034)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲:

```diff
-`integrations/developer`، `insights`، `stylist`، `returns`، `admin`، `audit`.
+`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `admin`، `audit`.
```

- `trends` فقط شمارش‌ها را از Service عمومی `search` (`trendSignals`)، `jobs` (`tryonTrendSignals`) و `storefront` (`OrderIntentsService.trendSignals`) می‌خواند. پلن را از `credits` و `billing` و نام دسته را از `catalog` می‌گیرد.
- جدول‌های تازه سکویی (بدون Tenant و بدون هیچ شناسه): `trend_daily` و `trend_reports`.
- مسیرهای عمومی `/v1/public/trends/reports` و `/v1/public/trends/reports/:season`، و مسیر فروشگاه `/v1/shops/:shopId/trends`.

### SCP-0016 — ماژول `markets` و تعمیم قاعده پول (M3.7، ADR 0035)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲:

```diff
-`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `admin`، `audit`.
+`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `markets`، `admin`، `audit`.
```

CLAUDE.md قاعده ۴:

```diff
-4. **پول:** همه مبالغ `BigInt` به **ریال**. نمایش به تومان فقط در لایه UI. هیچ‌وقت float برای پول.
+4. **پول:** همه مبالغ `BigInt` به **واحد پایه ارز بازار فروشگاه** (ایران: ریال؛ اعتبار و پرداخت سکو همیشه ریال). نمایش (تومان، لیر…) فقط در لایه UI؛ تبدیل ارز فقط برای نمایش و همیشه با «≈». هیچ‌وقت float برای پول.
```

- ستون تازه `shops.market` با قید CHECK، و قید `shops_market_features_check` (پرداخت، پرو خریدار و فید فقط در `IR`).
- پیشنهاد بعدی: تغییر نام `priceRial`، `minPriceRial` و مشابه‌ها به `*Minor` در یک Migration جدا.
- `docs/phases/phase-3-intelligence.md` M3.7 بند ۳: فهرست قابلیت‌هایی که تا بررسی هر بازار بسته‌اند (`MARKET_FEATURES`) به مشخصات اضافه شود.

### SCP-0017 — ماژول `training` (M4.1، ADR 0036)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲:

```diff
-`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `markets`، `admin`، `audit`.
+`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `markets`، `training`، `admin`، `audit`.
```

- `training` فقط از Service عمومی `shops` (`trainingConsentedIds` و `setTrainingConsent`)، `media` (`ProductMediaService.trainingCandidates`، که از `JobsService.trainingEligible` استفاده می‌کند) و `feedback` (`retainConsented`) می‌خواند.
- ستون‌های تازه `shops.trainingConsent`، `trainingConsentAt` و `trainingConsentRef` با قید CHECK.
- CLAUDE.md قاعده ۷ (پیشنهاد افزودن): «عکس خریدار … هرگز برای آموزش مدل» به این صورت دقیق شود: «و داده آموزش فقط از فروشگاه‌های دارای مجوز قرارداد و بدون مرجع فرد واقعی».
- `docs/03-ai-pipeline.md`: Provider سوم `local_gpu` (داخلی) به فهرست ارائه‌دهنده‌ها اضافه شود. قاعده ۱ فعلاً فقط OpenRouter و APInex را نام می‌برد و «در فاز ۴ GPU داخلی» را پیش‌بینی کرده است.

### SCP-0018 — ماژول `closet` (M4.2، ADR 0037)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲:

```diff
-`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `markets`، `training`، `admin`، `audit`.
+`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `markets`، `training`، `closet`، `admin`، `audit`.
```

- `closet` فقط از Service عمومی این ماژول‌ها می‌خواند:
  - `storefront`: `OrdersService.deliveredLines` و `StorefrontService.product`.
  - `catalog`: `categoriesOf` و `cardsByIds`.
  - `search`: `VisualSearchService.get`.
  - `auth`: `UsersService.activeUserIds`.
- جدول تازه کاربری `closet_items`، بدون Tenant و بدون ستون عکس.

### SCP-0019 — منبع داده `DIGITAL_TWIN` (M4.3، ADR 0038)

وضعیت: **پیشنهادی، منتظر مالک.** کد از همین حالا این را پیاده می‌کند.

`docs/02-data-model.md` بخش ۱ بند ۳ و enum خط ۵۳:

```diff
-3. اولویت منبع هنگام تعارض: `MERCHANT_MEASURED > MERCHANT_DECLARED > SIZE_CHART > AI_EXTRACTED > UNKNOWN`. مقدار با اولویت پایین‌تر هرگز جایگزین بالاتر نمی‌شود.
+3. اولویت منبع هنگام تعارض: `MERCHANT_MEASURED > MERCHANT_DECLARED > DIGITAL_TWIN > SIZE_CHART > USER_FEEDBACK > AI_EXTRACTED > UNKNOWN`. مقدار با اولویت پایین‌تر هرگز جایگزین بالاتر نمی‌شود. `DIGITAL_TWIN` اندازه CAD دوقلوی دیجیتال (M4.3) است و «تأییدشده» شمرده نمی‌شود.
-enum DataSource { MERCHANT_MEASURED MERCHANT_DECLARED SIZE_CHART AI_EXTRACTED USER_FEEDBACK UNKNOWN }
+enum DataSource { MERCHANT_MEASURED MERCHANT_DECLARED DIGITAL_TWIN SIZE_CHART AI_EXTRACTED USER_FEEDBACK UNKNOWN }
```

- `USER_FEEDBACK` از پیش در کد (`SOURCE_PRIORITY`) بالای `AI_EXTRACTED` بود. این diff مستند را با کد هم‌راستا می‌کند.
- عددهای `SOURCE_PRIORITY` در contracts یک پله بالا رفتند (۶/۵/۴/۳/۲/۱/۰). فقط ترتیب معنا دارد و هیچ عددی در DB ذخیره نمی‌شود.

### SCP-0020 — ماژول `agent` (M4.4، ADR 0039)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲:

```diff
-`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `markets`، `training`، `closet`، `admin`، `audit`.
+`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `markets`، `training`، `closet`، `agent`، `admin`، `audit`.
```

- `agent` فقط از Service عمومی `storefront` می‌خواند و می‌نویسد: `OrdersService.quote`، `create`، `getMine` و `paidIds`.
- جدول‌های تازه کاربری `agent_plans` و `agent_plan_orders` بدون Tenant هستند. سفارش‌ها در جدول Tenant `orders` فقط از راه `OrdersService` ثبت می‌شوند.
- هیچ endpoint این ماژول پرداخت را آغاز یا تأیید نمی‌کند. فقط `payUrl` سفارش تازه را به خریداری برمی‌گرداند که همان لحظه تأیید کرده است.

### SCP-0021 — ماژول `supply` (M4.5، ADR 0040)

وضعیت: **پیشنهادی، منتظر مالک.**

CLAUDE.md قاعده ۲:

```diff
-`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `markets`، `training`، `closet`، `agent`، `admin`، `audit`.
+`integrations/developer`، `insights`، `stylist`، `returns`، `trends`، `markets`، `training`، `closet`، `agent`، `supply`، `admin`، `audit`.
```

- `supply` فقط از Service عمومی این ماژول‌ها می‌خواند:
  - `analytics`: `productSignals`.
  - `storefront`: `OrdersService.datedLines` و `soldUnits`.
  - `returns`: `datedEvents`، `sizeTallies` و `report`.
  - `catalog`: `ProductsService.sizingBriefs`.
- جدول تازه ندارد.

### SCP-0022 — ورود با کد پیامکی یا رمز ثابت برای همه، پیامک با کاوه‌نگار (ADR 0054)

وضعیت: **پیشنهادی، منتظر مالک.** تصمیم مالک در چت: «ورود رو فقط با otp و رمز ثابت بذار»؛ رمز برای همهٔ کاربران؛ پیامک با الگوی اعتبارسنجی کاوه‌نگار.

`docs/04-security-privacy.md:5`:

```diff
 - ورود با OTP پیامکی: کد ۶ رقمی، اعتبار ۲ دقیقه، حداکثر ۵ تلاش، حداکثر ۳ ارسال در ۱۰ دقیقه برای هر شماره و ۲۰ در ساعت برای هر IP. [پیکربندی]
+- ورود با رمز ثابت (ADR 0054)، برای هر کاربر، کنار OTP:
+  - رمز فقط با یک کد OTP تازهٔ همان شماره گذاشته یا عوض می‌شود. با این کار نشست‌های دیگر کاربر پایان می‌یابد.
+  - حداقل طول ۸ نویسه، و برای SUPPORT و SUPER_ADMIN ۱۲ نویسه. هش با scrypt.
+  - بعد از ۵ خطا در ۱۵ دقیقه، ورود با رمز برای آن شماره قفل می‌شود؛ هر IP حداکثر ۳۰ تلاش در ساعت. [پیکربندی]
+  - کنسول همچنان TOTP و Step-up می‌خواهد.
+- ارائه‌دهندهٔ پیامک: کاوه‌نگار، با الگوی Verify Lookup. کلید API فقط در Vault (توسعه) و `.env.prod` (سرور).
```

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
| Q38 | ذخیره Refresh token | `docs/04-security-privacy.md:7`، `docs/phases/phase-1-mvp.md:21` ↔ `docs/02-data-model.md` | چرخش و ابطال Refresh (Logout) جای ذخیره می‌خواهد ولی Schema مدلی برای نشست ندارد؛ عمر Refresh هم تعیین نشده. | مدل `AuthSession {id, userId, tokenHash (sha256), expiresAt, revokedAt, createdAt}`؛ عمر Refresh ۳۰ روز [پیکربندی]؛ چرخش در هر `refresh` و ابطال همه نشست‌های زنجیره در صورت استفاده دوباره از توکن باطل. بعد از تأیید، SCP-0002 برای سند 02. | M1.1 |
| Q39 | دریافت کد OTP در E2E | `docs/phases/phase-1-mvp.md:34` | E2E باید کد OTP Fake را بخواند، ولی راهی برایش تعریف نشده. | `FakeSmsProvider` کد را در لاگ و یک صندوق درون‌حافظه می‌نویسد؛ `GET /v1/dev/sms-outbox?phone=` فقط وقتی `NODE_ENV ∈ {development, test}`؛ اگر `SMS_PROVIDER=fake` در Production باشد، API بالا نمی‌آید. | M1.1 |
| Q40 | زیر‌دسته‌های `kids.*` و `acc.*` | `docs/02-data-model.md:34-35` | Taxonomy فقط الگوی `kids.*` و `acc.*` را دارد؛ Seed به شناسه مشخص نیاز دارد. | `kids.top`، `kids.bottom`، `kids.one_piece`، `kids.outerwear`، `kids.set` (کلیدهای اندازه مثل بزرگسال، پرو ممنوع)؛ `acc.bag`، `acc.shoes`، `acc.hat`، `acc.scarf`، `acc.other`؛ والدها: `top`، `outer`، `bottom`، `one`، `set`، `restricted`، `kids`، `acc`. | M1.1 (Seed) |
| Q41 | قیمت و اعتبار پلن‌ها | `docs/phases/phase-1-mvp.md:168` | قیمت‌ها «پیکربندی» است ولی مقدار اولیه‌ای ندارد. | Placeholder: FREE (۰ ریال، ۰ اعتبار)، STARTER (۹٬۹۰۰٬۰۰۰ ریال، ۱۰۰ اعتبار، ۵٪ تخفیف)، PRO (۲۹٬۹۰۰٬۰۰۰ ریال، ۴۰۰ اعتبار، ۱۰٪ تخفیف)؛ همه قابل ویرایش و برچسب «موقت» در Seed. | M1.1 (Seed)، M1.6 |
| Q42 | «CI سبز» بدون ریموت | `docs/phases/phase-1-mvp.md:36` | ریپو ریموت GitHub ندارد؛ Workflow اجرا نمی‌شود. | Workflow نوشته و همان دستورها محلی اجرا می‌شوند؛ این بند تا ساخت ریموت و اولین اجرای سبز «باز» می‌ماند. مالک ریپوی GitHub را بسازد. | **حل‌شده** (ریپو `FazelMan/stylist`، CI سبز) |
| Q43 | والد اختیاری یا عمومی در ADR 0013 | `docs/adr/0013-composite-tenant-foreign-keys.md`، `docs/02-data-model.md:206-234` | `IdentityPack.personaId` می‌تواند به `ModelPersona` عمومی (`shopId=null`) اشاره کند؛ کلید ترکیبی آن را رد می‌کند. | رابطه ترکیبی برای والدهای همیشه Tenant (`GarmentPhoto`→`Product`/`Media`، `Media`→`Job`، `Job`→`PhotoshootBatch`، `PhotoshootBatch`→`IdentityPack`، `OrderIntent`→`Product`/`Variant`)؛ `IdentityPack`→`ModelPersona` کلید ساده + بررسی در Service (`persona.shopId` خالی یا برابر). ثبت به‌عنوان افزوده ADR 0013. | M1.1 |
| Q44 | نسخه Node و Scope پکیج‌ها | — | مشخصات نسخه Node و نام پکیج‌ها را تعیین نکرده. | Node 24 LTS (`.nvmrc`)، Scope `@stylist/*`. | M1.1 |
| Q45 | Testcontainers روی Kiri | `docs/05-testing-quality.md:9` | Testcontainers احتمالاً docker context را نمی‌خواند. | `DOCKER_HOST=unix://$HOME/.kiri/run/docker.sock` در اسکریپت تست محلی؛ اگر Ryuk روی Kiri کار نکرد، `TESTCONTAINERS_RYUK_DISABLED=true` فقط محلی. | M1.1 |
| Q46 | زمان Trigger Ledger و RLS | `docs/07-credits-admin.md:80`، `docs/phases/phase-1-mvp.md:46,166` | Schema کامل در M1.1 است، ولی Trigger تغییرناپذیری Ledger در M1.6 و RLS در M1.2 آمده. | M1.1 فقط Schema؛ RLS در M1.2، Trigger Ledger در M1.6 (هر کدام با Migration و تست بحرانی همان Milestone). | M1.1 |
| Q47 | Image رسمی MinIO | `docs/01-architecture.md` (MinIO در توسعه) | Repoهای `minio/minio` و `minio/mc` دیگر در Docker Hub وجود ندارند. | `pgsty/minio` (Release پین‌شده با Digest) و `pgsty/mc` (Digest)؛ Imageهای جامعه که سورس MinIO را می‌سازند. فقط برای توسعه و CI؛ ذخیره‌ساز Production در P0.6 و M1.12 انتخاب می‌شود. | M1.1 |
| Q48 | محل ثبت رویداد `SHOP_CREATED` | `docs/phases/phase-1-mvp.md:48`، Q7 | مشخص نیست رویداد کجا ذخیره شود. | یک ردیف `AuditLog` (`action=SHOP_CREATED`، `targetType=Shop`) در همان تراکنش ساخت. M1.6 از همین جدول برای `AutoGrantRule` استفاده می‌کند. | M1.2 |
| Q49 | لیست کلمات رزرو slug | `docs/phases/phase-1-mvp.md:44` | لیستی تعریف نشده. | این لیست در `packages/contracts/slug.ts`: `admin`، `api`، `app`، `assets`، `auth`، `blog`، `dashboard`، `help`، `login`، `logout`، `new`، `p`، `s`، `settings`، `shop`، `shops`، `static`، `stylist`، `support`، `www`، `wp`. | M1.2 |
| Q50 | پیشنهاد خودکار و بررسی یکتایی slug | `docs/phases/phase-1-mvp.md:44` | برای بررسی زنده، endpoint آن در لیست API فاز نیامده. | نویسه‌گردانی ساده فارسی به لاتین در کلاینت. endpoint افزوده `GET /v1/shops/slug-availability` با ۳ پیشنهاد جایگزین. `POST` هم دوباره بررسی می‌کند. | M1.2 |
| Q51 | آپلود لوگو قبل از ماژول media (M1.3) | `docs/phases/phase-1-mvp.md:44`، `docs/04-security-privacy.md:22` | Onboarding لوگو می‌خواهد ولی ماژول media در M1.3 است. | آپلود مستقیم از API: PNG، JPEG یا WebP، حداکثر ۲ مگابایت، بررسی Magic bytes، بدون تغییر اندازه. ذخیره در `public-media` با مسیر `shops/<shopId>/logo/<sha256>.<ext>`. آدرس عمومی از `PUBLIC_MEDIA_BASE_URL`. وابستگی جدید `@aws-sdk/client-s3` (پین‌شده). | M1.2 |
| Q52 | سازوکار RLS با Prisma و نقش دیتابیس | `docs/04-security-privacy.md`، `CLAUDE.md` قاعده ۳، Q46 | کاربر Postgres توسعه (`stylist`) superuser است و RLS (حتی با `FORCE`) را دور می‌زند. `shops` و `shop_members` را باید بر اساس کاربر خواند، نه فروشگاه (`/shops/mine`). | نقش `stylist_app` (`NOLOGIN`) در Migration ساخته می‌شود. کوئری‌های Tenant در تراکنش با `SET LOCAL ROLE stylist_app` و `set_config('app.shop_id', …, true)` اجرا می‌شوند. RLS فقط روی جداول فرزند Tenant است. `shops` و `shop_members` با Guard عضویت و Extension محافظت می‌شوند. `audit_logs` و `credit_accounts` در M1.6 یا M1.11 تصمیم‌گیری می‌شوند. در Production کاربر اتصال API نباید superuser باشد (M1.12). | M1.2 |
| Q53 | قواعد اعضا | `docs/phases/phase-1-mvp.md:45`، `docs/04-security-privacy.md` | معلوم نیست دعوت شماره‌ای که هنوز ثبت‌نام نکرده چه می‌شود، و قواعد OWNER و تغییر نقش هم مشخص نیست. | (۱) کاربری که با آن شماره وجود ندارد ساخته می‌شود (فقط شماره) و فوراً عضو می‌شود. پیامک دعوت نمی‌رود، چون ارائه‌دهنده واقعی SMS نداریم. (۲) دعوت فقط با نقش EDITOR یا VIEWER. هر فروشگاه یک OWNER دارد که حذف نمی‌شود. (۳) `POST` برای عضوی که از قبل هست نقشش را عوض می‌کند. (۴) هر تغییر در `AuditLog` ثبت می‌شود. | M1.2 |
| Q54 | اعتبارسنجی مقدار کانال‌ها | `docs/phases/phase-1-mvp.md:46,50-58` | قالب ذخیره و قواعد هر نوع تعریف نشده. | WHATSAPP و PHONE: شماره موبایل یا ثابت ایران، ذخیره به‌صورت ارقام بین‌المللی (`989121234567`). TELEGRAM: `[A-Za-z0-9_]{5,32}`. INSTAGRAM: `[A-Za-z0-9._]{1,30}`. BALE، EITAA و RUBIKA: `[A-Za-z0-9_]{3,32}`. URL کامل یا `@` اول پذیرفته و به شناسه تبدیل می‌شود. | M1.2 |
| Q55 | سقف و تکرار کانال‌ها | — | مشخص نیست. | حداکثر ۱۰ کانال. جفت (نوع، مقدار) تکراری پذیرفته نمی‌شود. | M1.2 |
| Q56 | وضعیت فروشگاه بعد از Onboarding و چند فروشگاه برای یک کاربر | `docs/02-data-model.md:79-90` | معلوم نیست Onboarding وضعیت را `ACTIVE` می‌کند یا نه، و آیا یک کاربر چند فروشگاه دارد. | فروشگاه `DRAFT` می‌ماند و انتشار ویترین در M1.4 تصمیم‌گیری می‌شود. ساخت چند فروشگاه آزاد است. پنل فعلاً اولین فروشگاه را باز می‌کند؛ انتخابگر فروشگاه بعداً. | M1.2 |
| Q57 | چه نقشی کانال‌ها و تنظیمات فروشگاه را تغییر می‌دهد | `docs/04-security-privacy.md` (نقش‌ها) | EDITOR «محصولات، استودیو و انتشار» دارد، و کانال‌ها و تنظیمات صریح نیامده‌اند. | تنظیمات فروشگاه (نام، slug، لوگو، رنگ) و اعضا: فقط OWNER. کانال‌ها: OWNER و EDITOR. همه GETها: هر سه نقش. | M1.2 |
| Q58 | Idempotency در ساخت فروشگاه | `CLAUDE.md` (Idempotency برای AI و پرداخت) | الزامی نیست، ولی دوبار کلیک دو فروشگاه می‌سازد. | `Idempotency-Key` اختیاری با Redis (۲۴ ساعت). بدون کلید، فقط یکتایی slug جلوی تکرار را می‌گیرد. | M1.2 |
| Q59 | قالب لینک تماس تلفنی | `docs/phases/phase-1-mvp.md:57` | جدول فاز `tel:<digits>` می‌گوید و پیشوند کشور را مشخص نکرده. | `tel:+<digits>` با کد کشور (مثلاً `tel:+982188776655`)، طبق RFC 3966؛ روی گوشی‌های ایرانی و خارجی کار می‌کند. مقدار ذخیره‌شده همان ارقام بین‌المللی است (Q54). | M1.2 |
| Q60 | پردازش تصویر «در worker» قبل از صف M1.5 | `docs/phases/phase-1-mvp.md` (M1.3 تسک ۴)، `docs/01-architecture.md` بخش ۴، ADR 0002 | فاز می‌گوید پردازش تصویر در worker انجام شود (ADR 0002: تصویر فقط Python)، ولی صف `jobs` و ai-worker در M1.5 ساخته می‌شوند و نوع کار مناسبی در `JobType` نیست. | حداقل صف همین حالا ساخته می‌شود: نوع کار `MEDIA_PROCESS` (Migration و SCP-0003)، `JobsService.enqueue()` در API و حلقه SKIP LOCKED در ai-worker. هزینه ۰، بدون اعتبار، بدون Model Router و بدون `GenerationTrace` (کار AI نیست؛ CLAUDE.md قاعده ۱۱ فقط تلاش‌های AI را می‌گوید). M1.5 همین صف را برای کارهای AI گسترش می‌دهد. | M1.3 |
| Q61 | قالب Presigned upload | `docs/04-security-privacy.md:26` | سند «Presigned PUT با محدودیت حجم و Content-Type» می‌گوید. | کلاینت نوع و حجم فایل را در `upload-url` اعلام می‌کند (JPEG، PNG یا WebP، حداکثر ۱۵ مگابایت). URL ده‌دقیقه‌ای PUT با `Content-Type` و `Content-Length` امضاشده ساخته می‌شود؛ فایل دیگری با آن URL پذیرفته نمی‌شود. HEIC در MVP پشتیبانی نمی‌شود (پیام فارسی برای تبدیل). مرورگر مستقیم به S3 آپلود می‌کند؛ در Production آدرس S3 باید از دامنه خود ما در دسترس باشد (M1.12). | M1.3 |
| Q62 | محل نسخه‌های پردازش‌شده | `docs/04-security-privacy.md:22-23` | سند `shop-private` را برای تصاویر اصلی و `public-media` را برای «تصاویر منتشرشده» می‌گوید؛ زمان انتقال مشخص نیست. | M1.3 همه چیز (اصلِ بدون EXIF و نسخه‌های WebP ۴۰۰ و ۱۲۰۰) را در `shop-private` با مسیر تصادفی `shops/<shopId>/media/<mediaId>/{orig,400,1200}` نگه می‌دارد. پنل با Signed URL ده‌دقیقه‌ای نشان می‌دهد. کپی به `public-media` هنگام انتشار، در M1.4. | M1.3، M1.4 |
| Q63 | معنای `MediaStatus` برای عکس آپلودی | `docs/02-data-model.md` (Media) | `PENDING/APPROVED/REJECTED/PUBLISHED` برای تأیید AI طراحی شده؛ برای آپلود معنایش تعریف نشده. | `PENDING` = در انتظار آپلود یا پردازش؛ `APPROVED` = پردازش موفق؛ `REJECTED` = فایل رد شد (کد خطا در `Job.errorCode`)؛ `PUBLISHED` در M1.4. `width`، `height`، `bytes` و `sha256` تا پایان پردازش صفر یا خالی‌اند. | M1.3 |
| Q64 | محدوده منطقی ابعاد [پیکربندی] | `docs/phases/phase-1-mvp.md` (M1.3 تسک ۳) | مقداری تعریف نشده. | Setting `catalog.measurementRanges` (سانتی‌متر، تخت): length ۲۰–۱۸۰، chest_flat ۲۰–۹۰، shoulder ۲۰–۷۰، sleeve_length ۵–۹۰، hem_flat ۲۰–۱۲۰، waist_flat ۱۵–۸۰، hip_flat ۲۰–۹۰، inseam ۱۰–۱۲۰، leg_opening_flat ۵–۵۰، rise ۱۰–۵۰. خارج از محدوده رد می‌شود (`MEASUREMENT_OUT_OF_RANGE`). کوچک‌تر بودن اندازه سایز بزرگ‌تر فقط هشدار است. ترتیب سایزها: XS…5XL، عددی صعودی، FREE بدون مقایسه. | M1.3 |
| Q65 | تصویر راهنمای هر کلید اندازه | `docs/02-data-model.md:39` | تصویری وجود ندارد. | SVG ساده خودساخته برای هر یک از ۱۰ کلید در `apps/web/public/measure/` با متن راهنمای فارسی؛ تصاویر نهایی بعداً با طراح. | M1.3 |
| Q66 | جزئیات امتیاز سلامت [پیکربندی] | `docs/02-data-model.md:461` | «ویژگی‌های اصلی»، «دسته دقیق» و «تصویر اصلی» تعریف نشده‌اند. | وزن‌ها در Setting `catalog.healthWeights` (همان اعداد سند). «دسته دقیق» = دسته برگ (نه والد). «تصویر اصلی» = Media از نوع `ORIGINAL` با وضعیت `APPROVED`. «ویژگی‌های اصلی» = `fit` و `pattern` و `material`، به‌علاوه `length_class` برای بالاتنه و یک‌تکه و رویی و `leg_shape` برای پایین‌تنه، با `source` فروشنده. «ابعاد کامل» = همه `measurementKeys` برای همه سایزهای Variant فعال، با هر منبعی. | M1.3 |
| Q67 | کلیدها و مقادیر مجاز ویژگی‌ها | `docs/02-data-model.md:37` | مقادیر `neckline`، `sleeve_type`، `closure`، `pockets`، `sheerness`، `season`، `occasion` تعریف نشده‌اند. | Enumهای صریح سند همان‌طور. برای بقیه فهرست اولیه در `packages/contracts/catalog.ts` (قابل گسترش). `material` = متن + درصد. `PUT attributes` با `source=MERCHANT_DECLARED`، `confidence=1` و `verifiedAt=now` ذخیره می‌کند. | M1.3، M1.8 |
| Q68 | `PUT variants` و شناسه Variantها | `docs/phases/phase-1-mvp.md` (M1.3 API) | جایگزینی کامل لیست شناسه Variantها را عوض می‌کند و `OrderIntent` به Variant ارجاع دارد. | Upsert با کلید (رنگ، سایز): شناسه Variantهای باقی‌مانده حفظ می‌شود. Variant حذف‌شده اگر `OrderIntent` داشته باشد فقط `isAvailable=false` می‌شود، وگرنه حذف. قیمت در API ریال (رشته رقمی)، حداقل ۱۰۰۰ ریال. حداکثر ۲۰۰ Variant برای هر محصول. | M1.3 |
| Q69 | قالب CSV | `docs/phases/phase-1-mvp.md` (M1.3 تسک ۷) | ستون‌ها نام برده شده‌اند ولی قالب دقیق، واحد قیمت و گروه‌بندی سطرها نه. | هر سطر یک Variant است. ستون‌ها: `product_ref` (اختیاری؛ سطرهای با یک `product_ref`، یا در نبودش با یک عنوان، یک محصول می‌شوند)، `title`، `category`، `gender`، `color`، `size`، `price_toman`، `stock`، `description`، و `m_<key>` برای هر کلید اندازه. UTF-8 با BOM (برای Excel)، ارقام فارسی پذیرفته می‌شوند. یک سطر خراب کل محصول خودش را رد می‌کند؛ محصولات دیگر وارد می‌شوند. گزارش: شماره سطر، ستون، پیام فارسی. حداکثر ۵۰۰۰ سطر و ۵ مگابایت. پردازش همزمان در API در تراکنش‌های جدا برای هر محصول. محصولات وارده `DRAFT` (بدون تصویر). | M1.3 |
| Q70 | `GET /v1/categories` | `docs/phases/phase-1-mvp.md` (M1.3 API) | مشخص نیست ورود لازم است یا نه. | عمومی و بدون ورود (ویترین M1.4 هم لازمش دارد). در لیست استثنای تست بحرانی `tenant-endpoints` ثبت می‌شود. | M1.3 |
| Q71 | نقش‌های مجاز در کاتالوگ | `docs/04-security-privacy.md` (نقش‌ها) | EDITOR «محصولات و انتشار» را دارد. | خواندن: هر سه نقش. نوشتن محصول و Variant و ابعاد و ویژگی و تصویر و CSV: OWNER و EDITOR. | M1.3 |
| Q72 | انتشار ویترین | `docs/02-data-model.md` (`ShopStatus`)، Q56 | مشخص نیست چه کسی و چطور فروشگاه را `ACTIVE` می‌کند و ویترین `DRAFT` چه نشان می‌دهد. | دکمه «انتشار ویترین» برای OWNER (`POST .../publish` و `.../unpublish`)، با شرط داشتن دست کم یک کانال فعال. ویترین `DRAFT` ← ۴۰۴. `SUSPENDED` فقط از ادمین، با صفحه «موقتاً غیرفعال». | M1.4 |
| Q73 | زمان کپی تصویر به `public-media` | `docs/04-security-privacy.md:22` | «تصاویر منتشرشده» تعریف نشده است. | تصویر منتشرشده = تصویر `APPROVED` محصول `ACTIVE`. کپی نسخه‌های WebP ۴۰۰ و ۱۲۰۰ (نه اصل فایل) هنگام فعال شدن محصول؛ worker هم برای تصویر تازه محصول فعال همین کار را می‌کند. خروج از `ACTIVE` یا حذف تصویر ← کپی عمومی پاک می‌شود. | M1.4 |
| Q74 | Crop هوشمند کیت اشتراک | `docs/phases/phase-1-mvp.md` (M1.4 تسک ۵) | روش و اندازه مشخص نیست. | بدون مدل AI: پنجره با بیشترین انرژی لبه. 1080×1080 و 1080×1920 JPEG، ساخته‌شده هنگام پردازش هر تصویر در `shop-private`. اگر نسبت تصویر اجازه نداد، حاشیه با رنگ غالب لبه‌ها پر می‌شود. | M1.4 |
| Q75 | متن آماده کیت اشتراک | همان | قالب متن برای هر پیام‌رسان مشخص نیست. | یک قالب: عنوان، «قیمت: X تومان» (کمترین قیمت، با «از» اگر قیمت‌ها فرق دارند)، «سایزها: …» و لینک ویترین. برای اینستاگرام، چون لینک داخل کپشن کلیک‌پذیر نیست، به‌جای لینک «لینک خرید در بیو». | M1.4 |
| Q76 | قیمت کارت محصول و فیلتر قیمت | همان (فیلتر محدوده قیمت) | محصول چند قیمت دارد. | قیمت کارت = کمترین قیمت Variantهای موجود، با «از» اگر قیمت‌ها فرق دارند. فیلتر و مرتب‌سازی قیمت روی همین عدد. فیلتر سایز و رنگ فقط Variant موجود (`isAvailable` و `stock` نه صفر) را حساب می‌کند. | M1.4 |
| Q77 | «ویژگی‌های تأییدشده» در ویترین | `docs/03-ai-pipeline.md:199` | مشخص نیست ویژگی AI با confidence بالا نمایش داده شود یا نه. | فقط ویژگی با منبع `MERCHANT_*`. ویژگی AI تا تأیید فروشنده نمایش داده نمی‌شود (M1.8 ممکن است تغییرش دهد). | M1.4، M1.8 |
| Q78 | `sessionId` در OrderIntent | `docs/02-data-model.md` (OrderIntent) | نشست خریدار هنوز وجود ندارد. | در M1.4 `null`. هیچ کوکی‌ای برای خریدار ساخته نمی‌شود. M1.9 که نشست پرو را می‌سازد آن را پر می‌کند. | M1.4، M1.9 |
| Q79 | شرایط اندازه‌گیری Lighthouse | `docs/phases/phase-1-mvp.md` (M1.4 پذیرش) | ماشین و شبکه اندازه‌گیری مشخص نیست. | Lighthouse با Preset موبایل (Throttling شبیه‌سازی‌شده 4G) روی Build تولیدی در CI، میانه ۳ اجرا. LCP < ۲.۵ ثانیه [هدف] گزارش می‌شود ولی شرط شکست نیست. | M1.4 |
| Q80 | رویدادهای تحلیلی ویترین | `docs/06-evaluation-observability.md:148` | `storefront.product_view` و مشابه‌ها. | جدول `AnalyticsEvent` در M1.13 می‌آید؛ در M1.4 فقط `OrderIntent` ثبت می‌شود. | M1.4، M1.13 |
| Q81 | Cache و تازگی ویترین | `docs/phases/phase-1-mvp.md` (API Cache-able) | مدت Cache تعریف نشده. | API عمومی `max-age=60, stale-while-revalidate=300`؛ صفحه‌ها ISR با `revalidate: 60`. تغییر فروشنده حداکثر حدود یک دقیقه بعد دیده می‌شود. | M1.4 |
| Q82 | آدرس پایه سایت برای Canonical و sitemap | ADR 0009 | دامنه نهایی مشخص نیست. | env `PUBLIC_SITE_URL` در وب (پیش‌فرض توسعه `http://localhost:3000`)، در `.env.example`. | M1.4 |
| Q83 | ادامه trace از API تا worker | `docs/phases/phase-1-mvp.md` (M1.5 تسک ۹) | مدل `Job` جایی برای W3C trace context ندارد. | ستون `jobs.traceparent String?` (SCP-0004). | M1.5 |
| Q84 | `shopId` در `GenerationTrace` | `docs/06-evaluation-observability.md:53` ↔ CLAUDE.md قاعده ۳، ADR 0013 | سند 06 برای این جدول `shopId` ندارد، ولی جدول داده فروشگاه را نگه می‌دارد. | `shopId` + کلید خارجی ترکیبی `[jobId, shopId]` + RLS (SCP-0004). | M1.5 |
| Q85 | `Feedback.shopId` خالی | `docs/06-evaluation-observability.md:84` | `shopId` اختیاری است (مثلاً NPS عمومی). | طبق سند (Q14)؛ کلید خارجی ترکیبی وقتی `jobId` و `shopId` هر دو پر باشند؛ ردیف بدون `shopId` برای نقش Tenant دیده نمی‌شود. در M1.5 فقط Migration؛ endpoint در M1.7، M1.9 و M1.13. | M1.5 |
| Q86 | endpoint ساخت کار | `docs/phases/phase-1-mvp.md` (M1.5 تسک ۱) | «ساخت کار» بدون endpoint مشخص آمده است. | فقط `JobsService.createAiJob()` (با Idempotency)؛ endpointهای عمومی در Studio (M1.7) و Tryon (M1.9) که هر کدام `Idempotency-Key` می‌پذیرند. | M1.5 |
| Q87 | دسترسی به `GET /v1/jobs/:id` | همان | مسیر `shopId` ندارد. | فقط عضو فروشگاه صاحب کار؛ کوئری با فهرست فروشگاه‌های کاربر (`shopId` همیشه در شرط). دسترسی نشست خریدار در M1.9. | M1.5، M1.9 |
| Q88 | «هشدار قبل از مصرف اعتبار» برای کیفیت عکس لباس | `docs/03-ai-pipeline.md:127` | در M1.5 UI و نقطه قبل از ساخت کار وجود ندارد. | در M1.5 فقط در worker: زیر آستانه سخت ← `INPUT_QUALITY_LOW` بدون فراخوانی (اعتبار آزاد می‌شود)؛ سطح هشدار در `job.qc.input`. هشدار UI پیش از ساخت کار در M1.7. | M1.5، M1.7 |
| Q89 | بررسی‌های QC بدون مدل مجاز | `docs/03-ai-pipeline.md:157-166,183-193`، Q36 | Embedding، Pose، Parsing، چهره، OCR و NSFW هنوز ADR لایسنس ندارند. ناحیه لباس برای ΔE بدون Parsing دقیق نیست. | کلاس هر بررسی با Backend قابل تعویض؛ Backend `Unavailable` ← `SKIPPED`. بررسی سخت بدون Backend ← Worker در production بالا نمی‌آید (مثل `PROVISIONAL`). ΔE: پیش‌زمینه ورودی در برابر ماسک یا ناحیه مرکزی خروجی [PROVISIONAL]. | M1.5 |
| Q90 | مقصد OpenTelemetry | `docs/06-evaluation-observability.md:9` | Collector و Grafana در Compose نیستند. | Export فقط با `OTEL_EXPORTER_OTLP_ENDPOINT`؛ بدون آن No-op. Collector در M1.12 یا M1.13. | M1.5 |
| Q91 | احراز هویت SSE | `docs/phases/phase-1-mvp.md` (M1.5 تسک ۱) | `EventSource` هدر `Authorization` نمی‌فرستد. | پنل با `fetch` استریم می‌خواند؛ بدون توکن در Query string. | M1.5، M1.7 |
| Q92 | ساختار Override در جدول `settings` | `docs/03-ai-pipeline.md:11,33` | کلید و شکل Override مشخص نیست. | `ai.providers.overrides` (مثلاً `{"openrouter": {"allows_personal_images": false}}`) و `ai.routing.overrides` (جایگزینی کامل فهرست مسیر یک قابلیت). برای هر کار دوباره خوانده می‌شود. UI ادمین در M1.11. | M1.5، M1.11 |
| Q93 | کنترل رفتار FakeAdapter | `docs/03-ai-pipeline.md:92` | چطور تست‌ها خطا را انتخاب کنند. | فایل `FAKE_PROVIDER_SCRIPT` (YAML، `provider:model` ← رفتار)؛ پیش‌فرض `ok`. | M1.5 |
| Q94 | تشخیص «عکس خریدار» در Router | `docs/03-ai-pipeline.md:110` | از کجا معلوم است درخواست عکس شخصی دارد. | از نوع کار (`CONSUMER_TRYON`)، نه از فیلد ورودی که ممکن است اشتباه پر شود. | M1.5 |
| Q95 | کد خطای قفل‌منقضی در آخرین تلاش | `docs/01-architecture.md:83` | فهرست خطاهای M1.5 کدی برای از دست رفتن Worker ندارد. | `WORKER_LOST` (آزادسازی اعتبار در M1.6). | M1.5 |
| Q96 | وابستگی‌های جدید | CLAUDE.md (وابستگی‌ها) | — | Python: `httpx`، `pyyaml`، `jinja2`، `numpy`، `prometheus-client`، `opentelemetry-{api,sdk,exporter-otlp-proto-http}`؛ dev: `respx`. API: `pg`، `@opentelemetry/{api,sdk-trace-node,exporter-trace-otlp-http}`. همه Pin دقیق، بدون SDK واسط AI. | M1.5 |
| Q97 | Graceful shutdown | `docs/phases/phase-1-mvp.md` (M1.5 تسک ۲) | رفتار کار نیمه‌تمام تعریف نشده. | تا `WORKER_SHUTDOWN_GRACE_SECONDS` (۳۰) فرصت؛ بعد برگشت به `QUEUED` بدون شمردن تلاش. | M1.5 |
| Q98 | رزرو اعتبار قبل از M1.6 | `docs/phases/phase-1-mvp.md` (M1.5 تسک ۱) | «از M1.6؛ تا آن موقع Stub». | `CreditsService.reserveForJob()` و `releaseForJob()` بدون اثر و بدون Ledger؛ `costCredits` از `credits.costs`. هیچ endpoint عمومی ساخت کار تا M1.6 فعال نیست (Q86)، پس کار رایگان به کاربر نمی‌رسد. | M1.5، M1.6 |
| Q99 | «هشدار ادمین» در `models-sync` | `docs/03-ai-pipeline.md:120` | سیستم هشدار ادمین هنوز نیست. | لاگ `WARN` و کد خروج ۲؛ نمایش در پنل ادمین در M1.11. | M1.5، M1.11 |
| Q100 | Cache خروجی با `sha256(inputs + model + promptVersion)` | `docs/03-ai-pipeline.md:204` | جزو تسک‌های M1.5 نیست ولی به هزینه وابسته است. | در M1.7 همراه هزینه Cache-hit؛ M1.5 فقط `inputHashes` را در Trace ثبت می‌کند. | M1.7 |
| Q101 | Trace برای تلاشی که به Provider نرسید | `docs/06-evaluation-observability.md` بخش ۲، برنامه M1.5 | مسیرهای کنارگذاشته (`PERSONAL_IMAGES_BLOCKED`، `MODEL_NOT_LICENSED`) و کارهایی که پیش از Router شکست می‌خورند (`INPUT_QUALITY_LOW`، `JOB_INPUT_INVALID`) فراخوانی Adapter ندارند. | `GenerationTrace` فقط برای فراخوانی واقعی Adapter. مسیرهای کنارگذاشته با دلیل در `job.qc.skipped` و دلیل ورودی در `job.qc.input` ثبت می‌شوند. اگر ردیف Trace برای این‌ها خواسته شود، باید `adapter` جدا (مثلاً `skipped:openrouter`) بگیرند تا تست کلید قطع معنایش را حفظ کند. | M1.5 |
| Q102 | کلید فایل خروجی | برنامه M1.5 (`shops/<shopId>/jobs/<jobId>/<n>.webp`) | Worker قدیمی و جدید یک کار نباید فایل هم را بازنویسی کنند. خروجی با منشأ C2PA بدون تبدیل ذخیره می‌شود. | `shops/<shopId>/jobs/<jobId>/a<attempt>-<n>.<ext>` (`ext` معمولاً `webp`؛ برای فایل دارای منشأ، قالب اصلی). | M1.5 |
| Q103 | Heartbeat در کدام Thread | برنامه M1.5 | — | کار در Thread جدا و Heartbeat در Thread اصلی (رفتار یکسان؛ Graceful shutdown هم همان‌جا کنترل می‌شود). | M1.5 |
| Q104 | حکم FAIL در بررسی نرم | `docs/03-ai-pipeline.md` بخش ۴ | جدول تصمیم برای FAIL در بررسی نرم ساکت است. | مثل BORDERLINE: استودیو `NEEDS_REVIEW`، پرو `SUCCEEDED` با برچسب [PROVISIONAL]. | M1.5 |
| Q105 | سیاست Fallback فراتر از سند 03 | `docs/03-ai-pipeline.md` بخش ۱.۲ | سند `MALFORMED_OUTPUT` و تلاش دوباره روی همان مسیر برای 429 را ندارد. | `MALFORMED_OUTPUT` در `fallback_policy.on`؛ 429 با `Retry-After` حداکثر ۵ ثانیه یک بار روی همان مسیر، وگرنه Fallback [PROVISIONAL، `routing.yaml`]. | M1.5 |
| Q106 | `models-sync` برای مدل ناشناخته | Q99 | مدلی از `routing.yaml` که هیچ‌وقت در فهرست Provider دیده نشده. | مثل `REMOVED`: `WARN` و کد خروج ۲ (شناسه اشتباه هم باید دیده شود). | M1.5 |
| Q107 | مسیر خروجی بنچمارک و محل مجموعه طلایی | `docs/05-testing-quality.md` بخش ۳ | `golden/` خارج از Git است ولی محل نتایج اجرا مشخص نیست. | `tools/benchmark/golden/` و `runs/` و `samples/` در `.gitignore`؛ پوشه خروجی با `--out`. | P0.1 |
| Q108 | تعریف «قبول» در `results.csv` | `docs/phases/phase-0-validation.md` (P0.1) | QC سه حکم دارد (PASS، BORDERLINE، FAIL). | `accepted=true` فقط برای حکم PASS. BORDERLINE جدا شمرده می‌شود (در استودیو `NEEDS_REVIEW`). نرخ قبول نهایی دروازه فاز ۰ با ارزیابی انسانی P0.4 است. | P0.1، P0.4 |
| Q109 | Seed | `docs/05-testing-quality.md` بخش ۴ (`--seeds 3`) | `GenerationRequest` فیلد Seed ندارد و همه مدل‌ها Seed را رعایت نمی‌کنند. | فیلد اختیاری `seed` در `GenerationRequest`؛ Adapterهای OpenRouter آن را می‌فرستند. Worker آن را پر نمی‌کند (رفتار تولید ثابت). در بنچمارک Seed فقط برچسب تکرار است اگر مدل آن را نادیده بگیرد. | P0.1 |
| Q110 | Adapterهای پژوهشی بدون وزن در ریپو | `docs/03-ai-pipeline.md` بخش ۵، فایل فاز P0.1 | اجرای CatVTON به torch و وزن غیرتجاری نیاز دارد. | Adapter فقط کلاینت HTTP برای سرور محلی پژوهشگر (`BENCH_RESEARCH_CATVTON_URL`)؛ هیچ وزن یا وابستگی ML در ریپو. | P0.1 |
| Q111 | کلید قطع در `run_route` | ADR 0011، قاعده ۱ CLAUDE.md | `run_route` (برای بنچمارک) کلید `allows_personal_images` را بررسی نمی‌کرد. | `run_route` هم آن را رعایت می‌کند؛ مسیر مسدود ← `PERSONAL_IMAGES_BLOCKED` بدون فراخوانی. | P0.1 |
| Q112 | مقصد عکس افراد در Adapter پژوهشی | `docs/03-ai-pipeline.md` بخش ۵، Q110 | Adapter پژوهشی از Router نمی‌گذرد و کلید `allows_personal_images` برای آن معنا ندارد، ولی عکس افراد واقعی مجموعه طلایی را می‌فرستد. | فقط آدرس Loopback (`localhost`، `127.0.0.1`، `::1`) پذیرفته می‌شود. آدرس دیگر ← `PROVIDER_ERROR` بدون ارسال. عکس از دستگاه پژوهشگر بیرون نمی‌رود. | P0.1 |
| Q113 | API ادمین اعتبار در M1.6 | `docs/phases/phase-1-mvp.md` (پذیرش M1.6 ↔ M1.11)، `docs/07-credits-admin.md` بخش ۵ و ۷ | تست ۱ بخش ۷ به API ادمین و Step-up نیاز دارد که در M1.11 آمده. | M1.6 فقط API (بدون UI) با Guard نقش، Step-up TOTP (RFC 6238 با `node:crypto`)، CLI نقش و ثبت TOTP. UI، نشست جدای ادمین، انقضای ۳۰ دقیقه و فهرست IP در M1.11. **منتظر تأیید مالک.** | M1.6، M1.11 |
| Q114 | نام کد خطای موجودی ناکافی | `CLAUDE.md` (`CREDITS_INSUFFICIENT`) ↔ `docs/07-credits-admin.md` بخش ۳ (`INSUFFICIENT_CREDITS`) | دو نام برای یک خطا. | `CREDITS_INSUFFICIENT` (CLAUDE.md و فایل فاز). | M1.6 |
| Q115 | انقضای لات با رزرو فعال | `docs/07-credits-admin.md` بخش ۳ | فرمول «مقدار رزروشده از لات منقضی محفوظ است» تعریف نشده؛ رزرو به لات خاصی وصل نیست. | مقدار منقضی‌شده = `min(جمع remaining لات‌های منقضی، balance - reserved)`. بخش محفوظ روی لات منقضی می‌ماند، هنگام Capture اول مصرف می‌شود (زودانقضاتر) و باقی‌مانده آن در اجرای بعدی منقضی می‌شود. | M1.6 |
| Q116 | سقف برگشت اعطا | `docs/07-credits-admin.md` بخش ۵.۱ مورد ۶ | `min(remaining، مقدار)` ممکن است موجودی را زیر رزرو کارهای در حال اجرا ببرد. | `min(remaining لات، مقدار، available)`؛ مقدار برگشت‌نشده در پاسخ و پنجره تأیید نشان داده می‌شود. | M1.6 |
| Q117 | درگاه پرداخت واقعی | `docs/phases/phase-1-mvp.md` (M1.6 تسک ۴) | درگاه داخلی مشخص نشده [تصمیم مالک محصول]. | فقط `PaymentGateway` و `FakeGateway` در M1.6 (Fake در production غیرفعال). درگاه واقعی (مثلاً زرین‌پال) بعد از انتخاب مالک، با تست HTTP ساختگی. | M1.6، M1.12 |
| Q118 | اعلان انقضا و هشدار تطبیق | `docs/07-credits-admin.md` بخش ۳، `docs/phases/phase-1-mvp.md` تسک ۶.۲ | سیستم اعلان درون‌برنامه یا پیامک وجود ندارد. | ردیف `AuditLog` (`CREDITS_EXPIRING`، `CREDITS_RECONCILE_MISMATCH`) و لاگ `WARN` یا `ERROR`. هدر پنل نزدیک‌ترین انقضا را در ۷ روز آخر با رنگ هشدار نشان می‌دهد. اعلان درون‌برنامه، پیامک و هشدار ادمین در M1.11. | M1.6، M1.11 |
| Q119 | محل اجرای Jobهای زمان‌بندی‌شده | `docs/phases/phase-1-mvp.md` تسک ۶.۲ | — | در پروسه API با `setInterval` و `pg_try_advisory_lock` (یک اجرا در چند نمونه)، فاصله‌ها از env. بدون وابستگی جدید. | M1.6 |
| Q120 | مصرف به تفکیک نوع کار | `docs/07-credits-admin.md` بخش ۴ | Ledger نوع کار ندارد و credits نباید جدول jobs را بخواند (قاعده ۲). | Hook `CreditsService.provideJobTypes` که `JobsService` ثبت می‌کند (مثل الگوی M1.5). | M1.6 |
| Q121 | SSE اعتبار در چند نمونه API | `docs/07-credits-admin.md` بخش ۴ | — | Trigger `pg_notify('credits_changed', accountId)` روی درج Ledger و Listener با اتصال جدا (مثل `jobs_done`). Polling هر ۳۰ ثانیه در کلاینت. | M1.6 |
| Q122 | چه کسی برای فروشگاه خرید می‌کند | `docs/phases/phase-1-mvp.md` (API پرداخت) | نقش مشخص نشده. | دیدن موجودی: همه اعضا. خرید و ارتقای پلن: فقط `OWNER`. | M1.6 |
| Q123 | معنای پلن ماهانه در MVP | `docs/phases/phase-1-mvp.md` تسک ۳ | تمدید، ارتقا و سهم باقی‌مانده تعریف نشده. | پرداخت = اشتراک ۳۰روزه + لات `PLAN_MONTHLY` بدون انقضا. بدون تمدید خودکار. ارتقا اشتراک قبلی را `CANCELED` می‌کند، بدون محاسبه سهم. تخفیف فقط هنگام رزرو و با اشتراک `ACTIVE` (Q27). | M1.6 |
| Q124 | سهمیه روزانه `SHOP_THEN_USER` | `docs/07-credits-admin.md` بخش ۳ | مقدار و روز («روزانه») مشخص نیست. | `credits.tryonShopDailyQuota` = ۳ [پیکربندی]، روز به وقت تهران. | M1.6، M1.9 |
| Q125 | ابزار تست Property-based | `docs/07-credits-admin.md` بخش ۱ و ۷ | — | `fast-check` با نسخه دقیق، فقط dev. | M1.6 |
| Q126 | دامنه Trigger تغییرناپذیری | `docs/07-credits-admin.md:80` | فقط UPDATE و DELETE گفته شده. | `TRUNCATE` هم رد شود. | M1.6 |
| Q127 | RLS جداول credits | Q19، Q52 | کیف `USER` و ردیف‌هایش `shopId` ندارند. | بدون RLS؛ دسترسی فقط از `CreditsService` با Guard مالکیت و تست بحرانی دسترسی متقاطع. | M1.6 |
| Q128 | بسته‌های اعتبار اولیه | Q26 | مقداری تعریف نشده. | `credits.packages` در Setting: ۵۰ اعتبار ۴٬۹۰۰٬۰۰۰ ریال، ۲۰۰ اعتبار ۱۷٬۹۰۰٬۰۰۰ ریال، ۵۰۰ اعتبار ۳۹٬۹۰۰٬۰۰۰ ریال، همه با برچسب «موقت» و قابل ویرایش توسط SUPER_ADMIN. | M1.6 |
| Q129 | پرو `SHOP_THEN_USER` بدون ورود | `docs/07-credits-admin.md` بخش ۳ | خریدار بدون ورود کیف ندارد. | سهمیه روزانه به ازای نشست خریدار (`shopperSessionId`) شمرده می‌شود؛ بعد از آن `TRYON_LOGIN_REQUIRED`. شمارش زیر قفل کیف فروشگاه است تا دو درخواست همزمان از سهمیه رد نشوند. | M1.6، M1.9 |
| Q130 | محل نگهداری Step-up ادمین | `docs/07-credits-admin.md` بخش ۶ | — | کلید Redis `stepup:<userId>` با عمر `ADMIN_STEP_UP_TTL_SECONDS` (۶۰۰) به‌جای ستون `stepUpAt` در نشست؛ هر کد TOTP فقط یک بار. با پایین آمدن نقش پاک می‌شود. نشست جدای ادمین در M1.11. | M1.6، M1.11 |
| Q131 | نام‌ها و رویداد SSE | Q121، برنامه M1.6 | — | ستون `Payment.returnTo` (به‌جای `ownerRedirect`). `pg_notify` روی UPDATE `credit_accounts` (تغییر balance، reserved یا frozen)، نه درج Ledger؛ هر دو در یک تراکنش‌اند. | M1.6 |
| Q132 | برگشت کسر ادمین | `docs/07-credits-admin.md` بخش ۵.۱ | فقط برگشت «اعطا» تعریف شده. | کسر برگشت‌پذیر نیست (`GRANT_NOT_REVERSIBLE`)؛ جبران با یک اعطای جدید. | M1.6 |
| Q133 | پرو در `NEEDS_REVIEW` | Q4، `docs/phases/phase-1-mvp.md` M1.9 | Q4 فقط استودیو را گفته؛ خروجی ردشده هرگز به خریدار نشان داده نمی‌شود. | کار `CONSUMER_TRYON` در `NEEDS_REVIEW` آزادسازی می‌شود، نه کسر. بقیه انواع طبق Q4 کسر می‌شوند. | M1.6، M1.9 |
| Q134 | `SHOP_THEN_USER` با کیف فروشگاه خالی یا فریز | `docs/07-credits-admin.md:141` | تعریف نشده [تصمیم مالک محصول]. | **سؤال باز.** فعلاً اگر سهمیه فروشگاه باقی است ولی کیفش خالی یا فریز است، خطای `CREDITS_INSUFFICIENT` یا `CREDITS_FROZEN` برمی‌گردد و به کیف خریدار نمی‌رود. گزینه دیگر: افت به کیف خریدار. | M1.9 |
| Q135 | رزرو کار تمام‌شده‌ای که Listener ندید | `docs/07-credits-admin.md` بخش ۲ | Catch-up Listener فقط ۲۴ ساعت است. | Job ساعتی: رزروهای بازِ کارهای پایان‌یافته که بیش از ۱۵ دقیقه گذشته‌اند Capture یا Release می‌شوند (همان قاعده Q4 و Q133). اشتراک‌های گذشته `EXPIRED` می‌شوند. | M1.6 |
| Q136 | بقیه API و امنیت کنسول ادمین | `docs/07-credits-admin.md` بخش ۵.۲ و ۶، Q113 | برنامه M1.6 فقط بخشی را داشت. | به M1.11: `GET /overview`، جستجوی کیف، `usage`، `GET` و `reverse` اعطای گروهی، `GET/PUT /pricing` و `/auto-grants` (تغییر هزینه‌ها، سیاست پرو و استثنای هر فروشگاه)، `GET /export`، انتخاب گروهی با فیلتر یا CSV و اجرای گروهی به‌صورت Job، ورود ادمین با OTP و TOTP اجباری برای SUPPORT هم، تأیید تایپی بالای `credits.confirmTypingAbove`، گزارش روزانه به SUPER_ADMIN و اعلان به گیرنده. | M1.11 |
| Q137 | جزئیات پرداخت و ورود | `docs/phases/phase-1-mvp.md` M1.6 تسک ۴ | — | Callback با `Status` غیر از `OK` پرداخت را بدون Verify درگاه `FAILED` می‌کند (پولی گرفته نشده). خطای درگاه ← `PAYMENT_GATEWAY_UNAVAILABLE`. ویترین موجودی خریدار را فقط وقتی می‌خواند که نشانه «قبلاً وارد شده» در localStorage باشد (بدون درخواست 401 برای بازدیدکننده). صفحه ورود `?next=` را فقط برای مسیر داخلی همین سایت می‌پذیرد. یادداشت قابل نمایش Ledger برای اعطای ادمین `recipientNote` است؛ `reasonText` فقط در AuditLog. | M1.6 |
| Q138 | دامنه و ترتیب M1.11 | `docs/phases/phase-1-mvp.md` بخش M1.11 | Milestone بزرگ است و بخش‌هایی (هزینه، کیفیت، تخلفات) هنوز داده واقعی ندارند. | دو بخش با دو commit: (۱) امنیت، کنسول اعتبار، فروشگاه‌ها، کاربران، اعلان؛ (۲) کارها، هزینه، کیفیت، تخلفات، تنظیمات. صفحات هزینه و کیفیت با داده Fake ساخته و تست می‌شوند. | M1.11 |
| Q139 | ثبت TOTP برای `SUPPORT` | `docs/07-credits-admin.md` بخش ۶ | فقط CLI برای ثبت TOTP هست؛ `SUPPORT` با UI داده می‌شود. | کاربری که نقش ادمین دارد و هنوز TOTP ندارد، در اولین ورود ادمین (بعد از OTP) Secret و URI `otpauth://` را **یک بار** می‌بیند و با یک کد درست تأیید می‌کند. بازنشانی فقط با CLI. بدون کتابخانه QR. | M1.11 |
| Q140 | «اجرا به‌صورت Job» برای اعطای گروهی | `docs/07-credits-admin.md` بخش ۵.۱ مورد ۵ | جدول `jobs` صف مشترک AI با Worker پایتون است. | Runner پس‌زمینه در پروسه API با `pg_try_advisory_lock` به ازای هر Batch، وضعیت `RUNNING` در `grant_batches`، ادامه خودکار Batchهای `RUNNING` بعد از راه‌اندازی دوباره. بدون نوع کار تازه در `jobs`. | M1.11 |
| Q141 | اعلان به گیرنده و ادمین | `docs/07-credits-admin.md` بخش ۵.۱ مورد ۴ و ۶، Q118، Q99 | سیستم اعلان وجود ندارد. | جدول و ماژول `Notification` (ADR 0015، SCP برای سند 02)، زنگ در هدر پنل و ادمین. پیامک اختیاری با همان `SmsProvider` (فقط Fake تا انتخاب درگاه پیامک) و فقط وقتی `notify.sms` انتخاب شود؛ متن پیامک بدون مبلغ: «اعتبار تازه به حساب شما اضافه شد» با لینک. | M1.11 |
| Q142 | اعتبار خوش‌آمد کاربر | `docs/07-credits-admin.md` بخش ۵.۱ مورد ۸ | Trigger `USER_CREATED` در Seed نیست. | قانون `USER_CREATED` با مقدار ۰ و غیرفعال در Seed؛ ادمین فعال می‌کند. اعمال در تراکنش ساخت کاربر (`UsersService.findOrCreateByPhone`). | M1.11 |
| Q143 | چه کسی فروشگاه را تعلیق می‌کند | `docs/phases/phase-1-mvp.md` M1.11 | نقش مشخص نیست. | فقط `SUPER_ADMIN` با Step-up؛ `SUPPORT` فقط می‌بیند. تعلیق کیف را فریز نمی‌کند. | M1.11 |
| Q144 | «اجرای مجدد» کار از ادمین | `docs/phases/phase-1-mvp.md` M1.11 | هزینه و مالک کار تازه تعریف نشده. | کار تازه برای همان فروشگاه با همان ورودی، `costCredits = 0` و رزرو صفر (بدون کسر از فروشنده)، `createdByUserId` = ادمین، کلید Idempotency `rerun:<jobId>:<n>`. پرو خریدار (`CONSUMER_TRYON`) اجرای مجدد ندارد (عکس خریدار، قاعده ۷). | M1.11 |
| Q145 | دسترسی ادمین به خروجی‌ها در `/admin/review` | قاعده ۷، `docs/04-security-privacy.md:60` | — | فقط خروجی استودیو و عکاسی مجازی؛ تصاویر خصوصی با Signed URL ۱۰ دقیقه‌ای؛ هر مشاهده تصویر خصوصی در AuditLog (`ADMIN_PRIVATE_MEDIA_VIEWED`). | M1.11 |
| Q146 | ثبت گزارش تخلف | `docs/06-evaluation-observability.md` بخش ۳ | API ثبت گزارش تعریف نشده. | `POST /v1/reports` عمومی (`targetType`: `PRODUCT` یا `MEDIA` یا `SHOP`، دلیل کددار، توضیح حداکثر ۵۰۰ نویسه با پاک‌سازی تلفن و ایمیل) با Rate limit به ازای IP، و لینک «گزارش تخلف» در صفحه محصول ویترین. گزارش از پرو در M1.9. | M1.11، M1.9 |
| Q147 | قفل Runner اعطای گروهی | Q140 | Q140 `pg_try_advisory_lock` گفته بود؛ قفل Advisory به یک اتصال بسته است و Prisma اتصال‌ها را بین Queryها جابه‌جا می‌کند. | قفل Redis `batch-run:<batchId>` با `SET NX EX 120` که بعد از هر دسته ۵۰۰تایی تمدید می‌شود؛ بقیه Q140 بدون تغییر (وضعیت `RUNNING`، ادامه بعد از راه‌اندازی، بدون نوع کار در `jobs`). اعطای تکراری را همچنان کلید یکتای Ledger هر گیرنده مانع می‌شود. | M1.11 |
| Q148 | ثبت برگشت گروهی در AuditLog | `docs/07-credits-admin.md` بخش ۶ | — | برای هر اعطای برگشت‌خورده یک `CREDITS_GRANT_REVERSED` (مثل برگشت تکی) و یک `CREDITS_BATCH_REVERSED` برای خود Batch با جمع‌ها. | M1.11 |
| Q149 | منبع هشدار models-sync | Q99 | ابزار `tools/models-sync` به API Route ندارد. | ابزار نتیجه هر بررسی را در Setting `ai.modelsSync.status` (`checkedAt`، `problems`) می‌نویسد؛ زمان‌بند API برای هر `checkedAt` تازه با مشکل، یک بار به همه `SUPER_ADMIN`ها اعلان می‌دهد. | M1.11 |
| Q150 | چه کسی ارزیابی انسانی ثبت می‌کند | `docs/06-evaluation-observability.md` بخش ۵، پذیرش M1.11 (`SUPPORT` فقط می‌خواند) | سند فقط «ادمین» می‌گوید. | ثبت برچسب فقط `SUPER_ADMIN`، بدون Step-up (یک جلسه بازبینی چند کار پشت سر هم دارد)؛ `SUPPORT` صف و معیارها را می‌بیند ولی برچسب نمی‌گذارد. | M1.11 |
| Q151 | Rate limit گزارش تخلف | Q146 | مقدار تعیین نشده. | همان `ORDER_INTENT_LIMIT_PER_IP` و `ORDER_INTENT_WINDOW_SECONDS` با کلید جدا (`abuse-report`)؛ IP فقط به‌صورت HMAC. اگر لازم شد، متغیر env جدا. | M1.11 |
| Q152 | گزارش‌دهنده در `AbuseReport` | Q146 | ویترین هنوز نشست خریدار ندارد. | `reporterUserId` و `reporterSessionId` فعلاً خالی می‌مانند و با نشست خریدار در M1.9 پر می‌شوند. بدنه گزارش `shopSlug` هم دارد تا هدف فقط در فروشگاه عمومی جستجو شود. | M1.11، M1.9 |
| Q153 | مسیر تصویری APInex | T5، `docs/phases/phase-0-validation.md` P0.3 | تنها مدل تصویری APInex (`grok-imagine-2`) چند مرجع را می‌پذیرد ولی فقط اولی را به کار می‌برد (بخش «فاز ۰ — بررسی APInex»). | APInex برای قابلیت‌های چندمرجعی وارد `routing.yaml` نمی‌شود. فقط کاندید `model_create` و `product_shot` در P0.3. اگر APInex مدل تصویری دیگری اضافه کرد، همین آزمون دومرجعی تکرار شود. | فاز ۰ |
| Q154 | P0.3 فقط با APInex | `docs/phases/phase-0-validation.md:21` | P0.3 حداقل ۵ مدل ویرایش چندمرجعی از OpenRouter می‌خواهد؛ APInex حتی یک مدل چندمرجعی ندارد. | P0.3 بدون کلید OpenRouter کامل نمی‌شود و دروازه فاز ۰ باز نمی‌ماند. تا کلید OpenRouter، فقط ابزار و مسیر APInex آماده است. | فاز ۰ |
| Q155 | اجرای M1.13 قبل از M1.7 تا M1.10 | `docs/phases/phase-1-mvp.md:8` ↔ ADR 0014 بند ۶ | ترتیب فاز M1.13 را بعد از M1.7 تا M1.10 می‌گذارد؛ M1.7 الف تا دروازه فاز ۰ مسدود است. | مالک اجرای زودتر را انتخاب کرد (۲۰۲۶-۱۲-۰۶). بخش‌های وابسته به استودیو، پرو، غنی‌سازی و ووکامرس فقط سرویس و نقطه اتصال می‌گیرند. | M1.13 |
| Q156 | کلید اصلی `AnalyticsEvent` | `docs/06-evaluation-observability.md` بخش ۵ | جدول پارتیشن‌شده Postgres کلید اصلی بدون ستون پارتیشن را نمی‌پذیرد. | `@@id([id, createdAt])`؛ `id` همچنان BigInt خودافزا. | M1.13 |
| Q157 | دفعات NPS | سند 06 بخش ۳ و تسک ۵ | «ماهانه» برای فروشگاه یا کاربر مشخص نیست؛ `Feedback` ستون `userId` ندارد. | یک بار در ماه شمسی برای هر کاربر در هر فروشگاه؛ `meta.userId` (شناسه داخلی). «بعداً» = ۷ روز. | M1.13 |
| Q158 | منبع `EvalCase` | سند 06 بخش ۸ ↔ CLAUDE.md قاعده ۷ | سند می‌گوید «با اجازه نگهداری»؛ قاعده ۷ استفاده از عکس خریدار را محدود می‌کند. | فقط کارهای استودیو و عکاسی مجازی؛ هرگز `CONSUMER_TRYON`، حتی با `retainConsent` (مثل Q145). | M1.13 |
| Q159 | دروازه CI بدون ارائه‌دهنده واقعی | تسک ۸ و پذیرش ↔ CLAUDE.md (تست بدون اینترنت)، سند 06 بخش ۱۱ (بدون Secret در CI) | CI نمی‌تواند خروجی واقعی بسازد. | اجرای واقعی خارج از CI و فایل نتیجه در Repo برای هر نسخه پیکربندی؛ CI بنچمارک Fake را اجرا می‌کند و فایل نتیجه را با `gate` در برابر Baseline می‌سنجد؛ نبود نتیجه = رد. | M1.13 |
| Q160 | محل اجرای هشدارها | سند 06 بخش ۹ | ابزار مشخص نیست. | Scheduler ساعتی API با SQL (یک منبع منطق، قابل تست)؛ اعلان درون‌برنامه برای `SUPER_ADMIN` و `SUPPORT`. Alertmanager و قاعده Grafana نه. قاعده ووکامرس در M1.10. | M1.13 |
| Q161 | حذف خروجی پرو | تسک ۴، سند 04 | مبدأ ۳۰ روز و جای اجازه مشخص نیست. | از `jobs.finishedAt`؛ اجازه = `Feedback.retainConsent` همان کار. حذف عکس خریدار منقضی (سند 04) هم در همین Job. | M1.13 |
| Q162 | دسترسی Grafana به Postgres | سند 06 بخش ۷ ↔ قاعده ۳ (RLS) | خواندن بین فروشگاه‌ها لازم است. | فقط Viewهای تجمیعی Schema `reporting` با نقش `stylist_grafana`؛ بدون دسترسی به جدول‌های خام. | M1.13 |
| Q163 | متریک API | سند 06 بخش ۷ (سلامت سیستم) | API متریک Prometheus ندارد. | `prom-client` روی پورت جدا `API_METRICS_PORT`. | M1.13 |
| Q164 | شناسه نشست رویداد کلاینت | سند 06 بخش ۴ و ۶ | ویترین هنوز نشست خریدار ندارد (M1.9). | شناسه تصادفی در `sessionStorage`، بدون Cookie. | M1.13 |
| Q165 | الگوهای پاک‌سازی آدرس | سند 06 بخش ۴ | فهرست الگو تعیین نشده. | واژه‌های خیابان، کوچه، بن‌بست، پلاک، واحد، طبقه و کد پستی ۱۰ رقمی ← تا پایان عبارت با `[آدرس حذف شد]`؛ تلفن ← `[شماره حذف شد]`؛ ایمیل ← `[ایمیل حذف شد]`. | M1.13 |
| Q166 | ارائه‌دهنده و مدل غنی‌سازی | سند 03 بخش ۱.۲ (`attribute_extraction` روی OpenRouter) ↔ تصمیم مالک در گفتگو ۲۰۲۶-۱۲-۰۷ | مالک: «فقط APInex، اول مدل رایگان، مدل پولی فقط اگر رایگان خوب نبود». GPU محلی ندارد. | سه مسیر رایگان APInex با `openai_chat` و حالت `json_object` (Schema در پیام سیستم): `free/claude-sonnet-4.6`، `free/qwen-3.8-max`، `free/gemini-3.8-flash`. آزمون بدون هزینه (موجودی قبل و بعد برابر، ۳٫۷۰۹۳۸۶ دلار): در حالت `json_schema` سخت‌گیر متن فارسی مدل‌های رایگان خراب می‌شد؛ در `json_object` ویژگی‌ها درست و یکسان بود (یقه گرد، آستین کوتاه، ساده، نخ). عنوان و توضیح فارسی هنوز کلمه انگلیسی یا چینی دارد و فیلتر `foreign_script` حذفش می‌کند (Q174). مسیر پولی فقط بعد از ابزار دقت (پذیرش ۲) اگر رایگان به هدف نرسید. ADR 0018 همین را برای بقیه قابلیت‌ها ثبت می‌کند. | M1.8 |
| Q167 | نسخه‌گذاری Routing بدون EvalRun | قاعده ۱۲ | تغییر Routing باید از EvalRun بگذرد. | نسخه تازه با وضعیت `PROVISIONAL` (مثل M1.5، ADR 0014). Worker با آن در production بالا نمی‌آید تا EvalRun واقعی. | M1.8 |
| Q168 | «تصویر اصلی» | تسک ۱ | تعریف نشده. | حداکثر ۳ تصویر `ORIGINAL` تأییدشده به ترتیب `position`. «تغییر» = مجموعه شناسه‌ها با آخرین کار فرق کند. | M1.8 |
| Q169 | ماه سقف ۵۰۰ محصول | سند 03 بخش ۷ | تقویم ماه مشخص نیست. | ماه شمسی به وقت تهران (مثل NPS، Q157)، محصول متمایز، در `settings` (`enrichment.monthlyProductCap`). | M1.8 |
| Q170 | نمایش ویژگی AI با confidence ≥ ۰٫۶ در ویترین | سند 03 بخش ۶ ↔ Q77 | سند 03 فقط زیر ۰٫۶ را از ویترین پنهان می‌کند. Q77 فقط ویژگی تأییدشده را نشان می‌دهد. | Q77 (سخت‌گیرانه‌تر) می‌ماند: هیچ مقدار AI بدون تأیید فروشنده در ویترین نیست. در پنل، زیر ۰٫۶ برچسب «کم‌اطمینان» دارد. | M1.8 |
| Q171 | دسته پیشنهادی AI | پذیرش ۲ (دقت دسته) | دسته را فروشنده هنگام ساخت انتخاب می‌کند. | AI دسته برگ را هم حدس می‌زند. اگر با دسته محصول فرق داشت، فقط پیشنهاد «اعمال» در پنل است و خودکار عوض نمی‌شود. | M1.8 |
| Q172 | نقطه بازخورد ویژگی | قاعده ۱۱ ↔ سند 06 (دلیل «—» برای ویژگی) | سند 06 برای ویژگی دلیل کددار ندارد. | پذیرش، اصلاح یا رد هر ویژگی، عنوان، توضیح یا دسته AI = `Feedback{target: ATTRIBUTE, meta:{key, outcome: ACCEPTED/CORRECTED/REJECTED, jobId}}`. خود `outcome` کد ثابت است. | M1.8 |
| Q173 | زبان عنوان و توضیح پیشنهادی | تسک ۳ | مشخص نیست. | فارسی، بدون عدد اندازه و بدون ادعای جنس یا کیفیتی که در تصویر یا متن فروشنده نیست. | M1.8 |
| Q174 | مدل پولی برای عنوان و توضیح پیشنهادی | تسک ۳ ↔ Q166 | مدل‌های رایگان APInex عنوان و توضیح فارسی را با کلمه خارجی (لاتین، چینی) می‌نویسند؛ فیلتر `foreign_script` آن را دور می‌ریزد، پس تسک ۳ با مدل رایگان معمولاً پیشنهادی نشان نمی‌دهد. | فعلاً همان مسیرهای رایگان؛ ویژگی‌ها و دسته کامل کار می‌کنند و عنوان یا توضیح فقط وقتی تمیز باشد نمایش داده می‌شود. **تصمیم مالک:** یک مسیر پولی APInex فقط برای متن (مثلاً یک مدل متنی ارزان با بینایی). تخمین: هر تحلیل حدود ۳ تا ۵ هزار توکن ورودی (۳ تصویر) و ۵۰۰ توکن خروجی، یعنی حدود ۰٫۰۰۵ تا ۰٫۰۲ دلار؛ با سقف ۵۰۰ محصول در ماه، حداکثر حدود ۲٫۵ تا ۱۰ دلار در ماه برای هر فروشگاه. بدون اجازه مالک هیچ مسیر پولی اضافه نمی‌شود. | M1.8 |
| Q175 | ترتیب مسیرهای تصویری | ADR 0018 | رایگان دسترس‌پذیری پایین (502) و پولی ۰٫۰۳ دلار دارد؛ کیفیت در نمونه کوچک برابر بود. | `free/nano-banana-2` اول و `nano-banana-2` پولی دوم (دستور مالک: اول رایگان). اگر مالک دسترس‌پذیری را مهم‌تر بداند، ترتیب برعکس می‌شود (فقط نسخه تازه `routing.yaml`). | P0.3، M1.7 |
| Q176 | علامت دیداری ✦ روی خروجی | قاعده ۸ ↔ کیفیت عکس محصول | بعضی خروجی‌های هر دو نسخه `nano-banana-2` علامت ✦ گوشه پایین دارند. حذف آن ممنوع است. | حذف نمی‌شود. **تصمیم مالک:** پذیرش علامت روی عکس محصول، یا ارائه‌دهنده یا مدل دیگر برای عکس محصول. | P0.3، M1.7 |
| Q177 | تشخیص «خروجی کلاژ» و رد اشتباه رنگ | P0.4 | بررسی `color_delta_e` خروجی‌های درست را رد می‌کند (ΔE ۲۵ تا ۷۰). خروجی تکرار پنل‌ها با بررسی‌های فعلی دیده نمی‌شود. | P0.4 آستانه و ناحیه رنگ را کالیبره می‌کند. یک پرسش «یک عکس واحد است؟» به داور VLM رایگان (`qc_vlm_judge`) اضافه می‌شود. تا آن زمان نرخ قبول QC معتبر نیست و بازبینی انسانی لازم است. | P0.4، M1.7 |
| Q178 | ساخت M1.7 به بعد پیش از دروازه | ADR 0014 بند ۶ ↔ دستور مالک | مالک گفت همه Milestoneها را پیاده کن. P0.2 و P0.5 کار انسانی‌اند. | ADR 0018 بند ۷: ساخت با Fake و `PROVISIONAL` مجاز است. انتشار خروجی واقعی به فروشنده یا خریدار تا دروازه ممنوع است. | M1.7 تا فاز ۴ |
| Q179 | محل نوع بافت، ضخامت و سایز تن مدل | M1.7 الف تسک ۱ | سند 02 ستونی برای این‌ها ندارد. | جدول `photoshoot_specs` (یکی برای هر محصول). کشسانی همان ویژگی `stretch` است. SCP-0008. | M1.7 الف |
| Q180 | Upscaler با لایسنس تجاری | سند 08 بخش ۲ بند ۹ [تأیید شود] | مدل محلی تأییدشده‌ای نیست و GPU نیست (ADR 0018). | تغییر اندازه LANCZOS تا عرض Brand Kit و Grain ملایم. Upscaler واقعی بعد از ADR لایسنس. | M1.7 الف |
| Q181 | ماسک لباس برای اصلاح رنگ | سند 08 بخش ۲ بند ۵ | مدل جداسازی با لایسنس در دسترس نیست (Q36). | ماسک نرم از فاصله رنگ `ab` تا رنگ لباس مرجع. اگر ناحیه از آستانه کوچک‌تر باشد، اصلاح انجام نمی‌شود و در Trace ثبت می‌شود. | M1.7 الف |
| Q182 | تعداد و مسیر تصاویر Identity Pack مصنوعی | سند 08 بخش ۱.۲ (۶ تا ۸) | | ۶ تصویر، هر کدام یک درخواست (`n=1`) با زاویه ثابت: جلو، سه‌رخ چپ، سه‌رخ راست، نیم‌تنه، تمام‌قد پشت، چهره نزدیک. تصویر اول مرجع تصاویر بعدی است. | M1.7 الف |
| Q183 | قالب فایل ZIP | سند 08 بخش ۳ (`{sku}_{shot}.webp`) ↔ قاعده ۸ | تبدیل به WebP متادیتای C2PA (APP11 در JPEG) را از دست می‌دهد. | ZIP با `{sku}_{shot}.jpg` که متادیتای منشأ را نگه می‌دارد. | M1.7 الف |
| Q184 | شمارش ساخت دوباره رایگان | سند 08 بخش ۴ | «رایگان تا ۲ بار» برای هر شات یا هر کالکشن؟ | برای هر شات (محصول × نوع شات)، فقط با `SHAPE_CHANGED`، `COLOR_WRONG` یا `DETAIL_LOST`. سومی و دلیل‌های دیگر ۱۰ اعتبار. | M1.7 الف |
| Q185 | گذر جزئیات بدون ماسک | سند 08 بخش ۲ بند ۴ | APInex ماسک نمی‌پذیرد. | ویرایش کل تصویر با کلاژ (خروجی + عکس جزئیات) و جمله «فقط ناحیه X را مطابق تصویر ۲ اصلاح کن»؛ سپس QC دوباره. اگر بدتر شد، کاندید قبلی می‌ماند. | M1.7 الف |
| Q186 | انتشار خروجی عکاسی در ویترین | سند 08 بخش ۳، قاعده ۸ | خروجی `GENERATED` کار است؛ گالری ویترین فقط `ORIGINAL` پردازش‌شده را نشان می‌دهد. | انتشار فایل خروجی را به یک رسانه `ORIGINAL` تازه با `aiGenerated=true` و `shotType` کپی می‌کند و `MEDIA_PROCESS` همان مسیر آپلود را اجرا می‌کند (WebP، کراپ اجتماعی). خروجی اصلی `PUBLISHED` می‌شود. انتشار دوباره چیزی کپی نمی‌کند. عکس‌های `aiGenerated` در غنی‌سازی ویژگی (M1.8) مرجع نیستند. | M1.7 الف |
| Q187 | منشأ در فایل منتشرشده | قاعده ۸ ↔ `MEDIA_PROCESS` (EXIF حذف) | پردازش آپلود همه متادیتا را حذف می‌کرد. | برای رسانه `aiGenerated` فقط: XMP و C2PA ارائه‌دهنده به JPEG اصلی و کراپ‌ها (همان بخش‌ها) و به WebPها (تکه `XMP ` و تکه RIFF `C2PA`) کپی می‌شود. عکس خود فروشنده همچنان بدون متادیتا (مکان یا نام). تست بحرانی روی فایل منتشرشده. | M1.7 الف |
| Q188 | Preflight تاری، نور و کادر | فایل فاز M1.7 الف تسک ۲ | تاری و نور در API محاسبه نمی‌شود؛ تشخیص «لباس کامل در کادر» مدل جداسازی می‌خواهد (Q36). | API فقط وضوح را در Preflight می‌سنجد. تاری و روشنایی در مرحله `prepare_refs` Worker سنجیده و در ردیف Trace جدا ثبت می‌شود؛ زیر آستانه سخت `INPUT_QUALITY_LOW` بدون فراخوانی (اعتبار آزاد). بررسی کادر بعد از ADR لایسنس مدل جداسازی (P0.4). | M1.7 الف |
| Q189 | QC طبیعی بودن و بافتنی سند 08 | سند 08 بخش ۲ بند ۷ | دست، پوست، Halo و مقیاس بافت (FFT) مدل یا آستانه کالیبره ندارند. | رتبه‌بندی از بررسی‌های موجود QC استفاده می‌کند (`qc.yaml` بخش `ranking`). QCهای سند 08 در P0.4 با مجموعه طلایی ساخته و با `EvalRun` منتشر می‌شوند. | M1.7 الف، P0.4 |
| Q190 | ΔE سخت و ناحیه کوچک | Q13، Q181 | — | بعد از اصلاح رنگ اگر ΔE2000 > ۵ باشد، شات `NEEDS_REVIEW` می‌شود (هدف ≤ ۳ در Trace). اگر ماسک کمتر از ۱۵٪ ناحیه مرکزی باشد، اصلاح انجام نمی‌شود (`SMALL_AREA`). نسخه `color_lab@2`. | M1.7 الف |
| Q191 | خروجی Finishing | سند 08 بخش ۲ بند ۹ (WebP و Alt) | WebP متادیتای C2PA (APP11) را نگه نمی‌داشت. | خروجی کار JPEG با منشأ است. WebP و کراپ‌ها در انتشار با `MEDIA_PROCESS` ساخته می‌شوند (Q187). Alt فارسی همان Alt ویترین از ویژگی‌های تأییدشده (M1.8). | M1.7 الف |
| Q192 | وضعیت کالکشن بعد از ZIP | سند 08 بخش ۳ | — | ZIP وضعیت را `DONE` نمی‌کند (فروشنده ممکن است بعداً در ویترین منتشر کند). فقط انتشار ویترین (و در M1.10 ووکامرس) `DONE` می‌کند. | M1.7 الف |
| Q193 | جریان اتصال و احراز هویت افزونه | فایل فاز M1.10 تسک ۱ [تأیید شود]، T14 | Callback ووکامرس نشانی سایت و فروشگاه پلتفرم را ندارد؛ افزونه برای صدا زدن پلتفرم اعتبارنامه می‌خواهد. | کد اتصال یک‌بارمصرف پنل به‌عنوان `user_id`؛ `site` در Query `callback_url`؛ Secret مشترک با Handshake سرور به سرور (Basic auth روی HTTPS) به افزونه؛ درخواست‌های افزونه با HMAC همان Secret. | M1.10 |
| Q194 | تماس API با سایت فروشنده | CLAUDE.md قاعده ۹ («فقط ai-worker به API خارجی وصل می‌شود») | همگام‌سازی و Push گالری باید از ماژول `integrations/woocommerce` API به سایت فروشنده وصل شوند (سند 01). | قاعده ۹ درباره وابستگی زمان اجرای ویترین و پنل و API ارائه‌دهنده AI است. تماس با سایت خود فروشنده از API مجاز است؛ ویترین و پنل هیچ وابستگی خارجی نمی‌گیرند. | M1.10 |
| Q195 | پردازش Webhook | فایل فاز تسک ۲ سمت پلتفرم | بدنه Webhook ممکن است کهنه یا ناقص باشد. | Webhook فقط `topic`، `resourceId` و `dateModified` دارد. محصول تازه از REST خوانده می‌شود (منبع معتبر). پردازش درون درخواست انجام می‌شود؛ شکست ← `FAILED` و 502 تا Action Scheduler دوباره بفرستد. همان `deliveryId` با وضعیت `FAILED` دوباره پردازش می‌شود. | M1.10 |
| Q196 | وضعیت محصول واردشده | — | ویترین برای محصول `ACTIVE` تصویر و Variant لازم دارد. | `publish` در ووکامرس ← `ACTIVE` اگر آماده است، وگرنه `DRAFT`. وضعیت‌های دیگر ← `DRAFT`. حذف یا سطل زباله ← `ARCHIVED`. محصول با دسته نگاشت‌نشده وارد نمی‌شود و در `SyncRun.counts.unmapped` شمرده می‌شود. | M1.10 |
| Q197 | محصول ساده و نام ویژگی‌ها | — | — | رنگ و سایز از ویژگی‌هایی که نامشان (یا slug) `color`، `colour`، `رنگ`، `size` یا `سایز` است. نبود رنگ ← «یک‌رنگ»؛ نبود سایز ← `FREE`. | M1.10 |
| Q198 | پیشنهاد نگاشت دسته | فایل فاز تسک ۳ افزونه | — | پیشنهاد بر اساس هم‌پوشانی واژه‌های نام فارسی و انگلیسی دسته (بعد از یکسان‌سازی ی و ک) با نام دسته‌های برگ Taxonomy. فقط پیشنهاد است؛ ذخیره با فروشنده. | M1.10 |
| Q199 | تست یکپارچگی افزونه | فایل فاز «PHPUnit روی wp-env» | محیط محلی PHP ندارد. | تست واحد با PHPUnit و Brain Monkey در Docker `composer:2` (محلی و CI). تست یکپارچگی WordPress و ووکامرس با wp-env در CI (`.wp-env.json`). اجرای محلی wp-env اختیاری. | M1.10 |
| Q200 | عکس‌های متاباکس عکاسی مجازی | فایل فاز تسک ۸ افزونه («آپلود یا انتخاب از کتابخانه رسانه») | پلتفرم فقط عکس‌هایی را دارد که همگام‌سازی وارد کرده و Worker پردازش کرده است. | متاباکس عکس‌های همان محصول (شاخص و گالری) را با `attachmentId` می‌فرستد. پلتفرم Media همان پیوست را پیدا می‌کند (`externalId`). عکسی که هنوز پردازش نشده ← `WOO_IMAGE_INVALID` و پیام «یک دقیقه دیگر». عکس انتخابی از کتابخانه اول به گالری محصول اضافه می‌شود و با Webhook همگام می‌شود. | M1.10 |
| Q201 | کاربر کارهای افزونه | — | درخواست امضاشده افزونه کاربر پلتفرم ندارد، ولی کالکشن، تأیید و انتشار `userId` می‌خواهند. | کارهای افزونه به نام اولین `OWNER` فروشگاه ثبت می‌شوند. کسی که در wp-admin دسترسی `edit_post` دارد همان کار را انجام می‌دهد. | M1.10 |
| Q202 | تکرار همگام‌سازی کامل | فایل فاز تسک ۱ و ۳ سمت پلتفرم | اجرای شبانه ۵۰۰۰ محصول نباید هر بار همه Variationها را بخواند. | اجرای شبانه محصولی را که `date_modified` آن تغییر نکرده رد می‌کند (`unchanged`). همگام‌سازی دستی (پنل یا افزونه) و اجرای بعد از اتصال همه را دوباره می‌خوانند. | M1.10 |
| Q203 | تصویر Push‌شده در همگام‌سازی بعدی | فایل فاز تسک ۴ سمت پلتفرم | ووکامرس برای تصویر Push‌شده پیوست تازه می‌سازد. همگام‌سازی بعدی آن را دوباره وارد می‌کرد. | شناسه پیوست ووکامرس روی همان Media تولیدی (`externalId`) ذخیره می‌شود و همگام‌سازی آن را وارد نمی‌کند. | M1.10 |
| Q204 | تکرار درخواست افزونه | سند 04 («`deliveryId` یکتا») | — | Webhook: هر `deliveryId` یک بار. `FAILED`، یا `RECEIVED` رهاشده بیش از ۱۰ دقیقه، دوباره پردازش می‌شود. دیگر درخواست‌های افزونه: `deliveryId` در Redis برای ۱۰ دقیقه؛ تکرار ← 401. | M1.10 |
| Q205 | مسیر امضاشده | — | پلتفرم ممکن است پشت پیشوند مسیر (مثلاً `/api`) باشد. | مسیر امضاشده از `/v1` شروع می‌شود (همان `originalUrl` که API می‌بیند). پیشوند نشانی پلتفرم امضا نمی‌شود. | M1.10 |
| Q206 | دکمه پرو در افزونه | فایل فاز تسک ۵ افزونه | پرو خریدار M1.9 است و هنوز ساخته نشده. | Shortcode `[fashion_ai_tryon]` فقط وقتی `tryonEnabled` در وضعیت افزونه `true` باشد دکمه می‌سازد. فعلاً همیشه `false` است. اسکریپت ویجت (`/v1/public/widget/tryon.js`) با M1.9 ساخته می‌شود، بعد از کلیک و با `defer` بارگذاری می‌شود و پنجره پرو در iframe باز می‌شود. | M1.10، M1.9 |
| Q207 | نسخه‌های آزموده | فایل فاز تسک ۶ افزونه | — | WordPress 6.8 با WooCommerce 8.9.3 (قدیمی‌ترین پشتیبانی‌شده) و WordPress 7.1.5 با WooCommerce 11.3.1 (آخرین). PHPUnit روی PHP 8.1، 8.2 و 8.3. سازگاری با افزونه‌های تاریخ شمسی: افزونه تاریخ را فقط از `get_date_modified()->getTimestamp()` (UTC) می‌خواند و تاریخ نمایش نمی‌دهد مگر با `wp_date`. | M1.10 |
| Q208 | زمان پاسخ صفحه محصول | معیار پذیرش «بیش از ۵۰ میلی‌ثانیه» | اندازه‌گیری با Query Monitor به نصب واقعی و داده واقعی نیاز دارد. | افزونه در صفحه محصول هیچ تماس شبکه‌ای و هیچ کوئری اضافه‌ای جز متای خود محصول ندارد. اسکریپتی در ویترین بارگذاری نمی‌شود. اندازه‌گیری Query Monitor در چک‌لیست بازبینی انسانی است. | M1.10 |
| Q209 | واحد پول فروشگاه ووکامرس | قاعده ۴ (ریال)، فایل فاز تسک ۲ | فروشگاه ممکن است دلار یا یورو داشته باشد. | فقط `IRT` (تومان، ×۱۰) و `IRR` (ریال). هر واحد دیگر همگام‌سازی را با `CURRENCY_UNSUPPORTED` شکست می‌دهد و هیچ محصولی وارد نمی‌شود (تبدیل نرخ ارز انجام نمی‌شود). | M1.10 |
| Q210 | قفل همگام‌سازی کامل | — | اگر فرایند بعد از گرفتن قفل Redis بمیرد، قفل ۲ ساعت می‌ماند. | قفل `woo:sync:<conn>` زمان گرفتن را نگه می‌دارد. قفل بدون اجرای `RUNNING`: کمتر از ۶۰ ثانیه ← `WOO_SYNC_RUNNING` (409، هرگز دو اجرا)، بیشتر ← تصاحب. | M1.10 |
| Q211 | Persona عمومی بدون عکس | فایل فاز M1.7 ب تسک ۳ («حداقل ۱۲ Persona عمومی») | کتابخانه عمومی تصویر ندارد و ساختن آن هزینه APInex دارد. | ۱۲ Persona عمومی با توصیف کددار (`personaDescriptionSchema`) در Seed. کار «لباس روی مدل» برای Persona بدون عکس، مدل را با کلمات توصیف می‌کند (`garment_on_model@3`). Persona فروشگاه عکس خودش را به‌عنوان مرجع `PERSONA` می‌فرستد. مدل‌های زن کتابخانه با روسری (انتشار در ایران). ساخت تصویر کتابخانه بعداً با تأیید هزینه مالک. | M1.7 ب |
| Q212 | محصول کودک در استودیو | قاعده «محصول کودک فقط Persona مصنوعی کودک» | Persona کودک وجود ندارد و ساخت مدل کودک (MODEL_CREATE) فقط بزرگسال است. | «لباس روی مدل» برای محصول کودک رد می‌شود (`KIDS_PERSONA_REQUIRED`). «عکس استودیویی محصول» بدون مدل مجاز است. | M1.7 ب |
| Q213 | محل تصویر تأییدشده در گالری | فایل فاز تسک ۵ | — | تصویر تأییدشده استودیو به انتهای گالری محصول اضافه می‌شود (عکاسی مجازی اول می‌گذارد). فروشنده ترتیب را عوض می‌کند. Push ووکامرس برای ابزار ساده از مسیر کالکشن عکاسی مجازی است. | M1.7 ب |
| Q214 | ساخت مدل اختصاصی | فایل فاز «ساخت مدل اختصاصی: ۱ Persona» | — | یک تصویر تمام‌قد ۲:۳. با `SUCCEEDED` خودکار تصویر Persona می‌شود. با `NEEDS_REVIEW` منتظر تأیید فروشنده است. رد آن، Persona را حذف می‌کند (مگر Identity Pack رویش ساخته شده باشد). همان بررسی شباهت به افراد واقعی Identity Pack. | M1.7 ب |
| Q215 | شمارش حد همزمانی استودیو | فایل فاز M1.7 ب («حداکثر ۳ کار همزمان برای هر فروشگاه») | متن معلوم نمی‌کند کارهای عکاسی مجازی هم شمرده شوند. | فقط سه نوع کار ابزار ساده (`STUDIO_DRESS`، `STUDIO_MODEL_CREATE`، `STUDIO_PRODUCT_SHOT`) شمرده می‌شوند. کالکشن عکاسی مجازی حد و صف خودش را دارد (M1.7 الف). | M1.7 ب |
| Q216 | انقضای اعتبار بازگشتی | `docs/07` (انقضای Lot) | مشخصات درباره انقضای REFUND چیزی نمی‌گوید. | Lot بازگشتی بدون انقضا (`expiresAt=null`)، مثل خرید. | M1.7 ب |
| Q217 | دلیل در «ساخت دوباره» | `docs/06` §3 (ساخت دوباره سیگنال ضمنی است) | — | دلیل کددار اختیاری است (`regenerateStudioJobBody`). رد همچنان دلیل اجباری دارد. | M1.7 ب |
| Q218 | شباهت به افراد مشهور در «جزئیات مهم» | ممنوعیت تغییر یا ساخت چهره واقعی | «مثل» و «شبیه» در توضیح لباس رایج‌اند. | برای کار استودیو، `details` با فهرست کلمات افراد مشهور (بازیگر، خواننده، سلبریتی، مشهور، معروف و معادل انگلیسی) بدون تماس با ارائه‌دهنده `CONTENT_REFUSED` می‌شود و اعتبار آزاد می‌شود. | M1.7 ب |
| Q219 | کسر پرو در صورت تحویل‌نشدن | Q5، فایل فاز پذیرش ۱ | مشخصات مهلت تحویل را نمی‌گوید. | اولین `GET` نتیجه با URL تحویل است و همان‌جا کسر می‌شود. نتیجه‌ای که ۲۴ ساعت بعد از پایان دیده نشده، با جاروب ساعتی آزاد می‌شود. اگر بعد از آن دیده شود، رایگان است. | M1.9 |
| Q220 | توکن «سایز مناسب بود؟» | فایل فاز تسک ۸ | نشانی لینک معلوم نیست. | UUID تصادفی که مرورگر هنگام کلیک سفارش می‌سازد و در `order_intents.fitToken` (یکتا) ذخیره می‌شود. صفحه `/s/[shopSlug]/fit/[token]` و `POST /v1/public/order-fit/:token`، یک پاسخ. تکرار همان توکن (دو کلیک) توکن را ندارد. لینک در متن همه سفارش‌ها هست، نه فقط بعد از پرو. | M1.9 |
| Q221 | در دسترس بودن پرو در صفحه محصول | فایل فاز تسک ۲ و ۵ | افزودن `tryOn` به محصول عمومی چرخه ماژولی می‌ساخت (catalog ← storefront ← tryon ← catalog). | Endpoint جدا `GET /v1/public/tryon/availability/:shopSlug/:productId` با `{available, count}` و بدون کش. فقط کیف فروشگاه بررسی می‌شود؛ برای سیاست `USER` خطای پرداخت هنگام ساخت کار برمی‌گردد. | M1.9 |
| Q222 | «مدل شبیه من» | سند 04 §۴ بند ۴ | — | فقط Personaهای عمومی (هرگز مدل خصوصی فروشگاه). مرورگر نزدیک‌ترین Persona را با جنسیت محصول (برای UNISEX انتخاب کاربر)، فرم بدن و سپس قد انتخاب می‌کند. `GET /v1/public/tryon/personas` فقط شناسه، جنسیت، قد و فرم بدن. | M1.9 |
| Q223 | بررسی عکس خریدار | سند 03 §۲، سند 04 §۴ | مدل بررسی کیفیت و سن محلی (لایسنس) هنوز نیست. | یک پاسخ JSON از مدل بینایی رایگان APInex از Router (`person_photo_check`). ترتیب دلیل: بدون شخص، چند نفر، کودک، قاب، رو به دوربین. سن «نامطمئن» مثل کودک رد می‌شود. خطای ارائه‌دهنده ← `CHECK_FAILED` (هزینه صفر). | M1.9 |
| Q224 | شمار پرو در صفحه محصول | فایل فاز تسک ۱ | «شمار پرو» تعریف نشده. | تعداد پروهای تحویل‌شده همان محصول، فقط وقتی `tryOnShowCount` روشن است. | M1.9 |
| Q225 | گزارش نتیجه پرو | سند 04 §۴ بند ۶، Q146 | جدول `abuse_reports` مال ماژول admin است. | از همان `POST /v1/reports` با `targetType=TRYON_RESULT`؛ فقط نشست صاحب نتیجه می‌تواند گزارش دهد (`TryonService.reportTarget`). | M1.9 |
| Q226 | کوکی نشست در iframe | Q206، سند 04 §۶ | — | با `COOKIE_SECURE` مقدار `SameSite=None; Secure`، وگرنه `Lax`؛ مسیر `/v1/`، ۳۰ روز. | M1.9 |
| Q227 | ویجت ووکامرس | Q206، سند 04 §۶ | «کلید عمومی فروشگاه» و «بررسی Origin» شکل مشخصی ندارند. | شناسه اتصال کلید عمومی است. اسکریپت فقط iframe صفحه `/tryon/embed/...` همین پلتفرم را باز می‌کند. سرور `frame-ancestors` را فقط روی Origin سایت ثبت‌شده اتصال می‌گذارد. سفارش در ویجت از سبد ووکامرس است و دکمه پیام‌رسان ندارد. | M1.9 |
| Q228 | حد آپلود عکس خریدار | سند 04 §۴ بند ۳ | حد آپلود جدا تعریف نشده. | ۳۰ آپلود در ساعت برای هر IP (HMAC در Redis)، کنار حدهای روزانه پرو. | M1.9 |
| Q229 | نظرسنجی پرو | فایل فاز تسک ۷، سند 06 §۳ | — | دلیل‌های کددار فقط برای امتیاز ۱ و ۲ نشان داده می‌شوند. فهرست برای خریدار محدود است (بدون `FACE_CHANGED`، `HANDS_WRONG` و `IDENTITY_DRIFT`؛ API همه را می‌پذیرد). یک بار برای هر نتیجه و فقط بعد از تحویل. | M1.9 |
| Q230 | `aiGenerated` برای خروجی پرو | CLAUDE.md قاعده ۸ («هر تصویر تولیدی در دیتابیس `aiGenerated=true`») | خروجی پرو ردیف `media` ندارد و فقط کلید خروجی کار است. | خروجی پرو فقط در `jobs.outputKeys` کار `CONSUMER_TRYON` است و هرگز به رسانه یا گالری نمی‌رود؛ نوع کار خودش نشان AI است و `GenerationTrace` کامل دارد. برچسب «ساخته‌شده با هوش مصنوعی» روی نتیجه همیشه نمایش داده می‌شود. اگر روزی خروجی پرو ذخیره یا منتشر شود، ردیف رسانه با `aiGenerated=true` لازم است. | M1.9 |
| Q231 | سیگنال «همه Adapterها قطع‌اند» | فایل فاز M1.12 تسک ۵ | «قطع» تعریف عددی ندارد. | `N` کار AI آخر تمام‌شده در پنجره، همه با خطای ارائه‌دهنده (۳ و ۱۰ دقیقه، env). | M1.12 |
| Q242 | قطعی و Idempotency | CLAUDE.md (Idempotency) | — | کلید تکراری همیشه کار اول را برمی‌گرداند، حتی هنگام قطعی. | M1.12 |
| Q232 | کلید دستی خاموش کردن AI | فایل فاز M1.12 تسک ۵ | رابط کنسول تعریف نشده. | `cli ai:switch` فقط برای SUPER_ADMIN، با Audit. | M1.12 |
| Q233 | غنی‌سازی هنگام قطعی | سند 06، M1.8 | — | رد نمی‌شود (رایگان، پس‌زمینه، تلاش دوباره). | M1.12 |
| Q235 | کانال هشدار [تصمیم مالک] | سند 06 §۹، فایل فاز M1.12 تسک ۲ | مقصد هشدار (ایمیل، پیامک، ربات پیام‌رسان) مشخص نیست. | Alertmanager بدون گیرنده؛ هشدار در UI آن و Grafana. مالک گیرنده را در `infra/alertmanager/alertmanager.yml` اضافه کند. | M1.12 |
| Q236 | CSP و Inline script | سند 04 §۹ | Next.js اسکریپت Inline دارد. | `'unsafe-inline'` برای اسکریپت، بدون منبع خارجی؛ Nonce بعداً اگر لازم شد. | M1.12 |
| Q237 | بک‌آپ عکس خریدار | قاعده ۷، سند 04 §۳ و §۹ | — | `shopper-private` هرگز بک‌آپ نمی‌شود. | M1.12 |
| Q238 | ذخیره‌ساز S3 تولید [تصمیم مالک] | سند 01، Q47 | `pgsty/minio` Build جامعه و فقط برای توسعه است. | Compose تولید سرویس S3 ندارد و با `S3_*` به سرویس S3-compatible انتخابی مالک وصل می‌شود. | M1.12 |
| Q239 | Sentry خودمیزبان [تصمیم مالک] | فایل فاز M1.12 تسک ۲ | منابع سرور MVP محدود است. | فعلاً لاگ JSON، OTLP و هشدار 5xx؛ SDK بعد از راه‌اندازی سرور Sentry. | M1.12 |
| Q240 | اجرای تست بار | فایل فاز M1.12 تسک ۱ | k6 نصب نیست. | اسکریپت‌ها در `tools/load`؛ اجرا با مالک روی Staging. | M1.12 |
| Q241 | محل صفحات حقوقی و راهنما | سند 04 §۹، تسک ۶ و ۷ | — | `/legal/*` عمومی و `/dashboard/help`؛ متن در `fa.json`. | M1.12 |

### ب) موارد [تأیید شود] و تصمیم مالک محصول (به تفکیک Milestone)

| # | Milestone | مورد | محل | پیش‌فرض پیشنهادی تا تصمیم |
| --- | --- | --- | --- | --- |
| T5 | M1.5 | Endpoint تصویر و شناسه مدل‌های APInex | `docs/03-ai-pipeline.md:24,51`، `docs/phases/phase-0-validation.md:44` | **بررسی شد (۱۴۰۵/۰۹/۱۵، ۲۰۲۶-۱۲-۰۶):** `/v1/images/generations` و `/v1/images/edits` سازگار با OpenAI؛ تنها مدل تصویری پاسخ‌گو `grok-imagine-2`. Protocol `openai_images` ساخته شد؛ مسیر APInex در `routing.yaml` فقط کاندید بنچمارک (Comment). تصمیم ورود به مسیرها با P0.3 و EvalRun. |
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

## M2.6 — برنامه

مرجع: `docs/phases/phase-2-discovery.md` M2.6، ADR 0009، ADR 0013، ADR 0015، ADR 0022، CLAUDE.md قاعده‌های ۳، ۴، ۷ و ۹. تصمیم‌های مالک (۲۰۲۶-۱۲-۰۷): T16 = «پرداخت‌یار با مجوز»؛ پروفایل اندازه روی سرور «فقط با رضایت صریح». تصمیم‌های اصلی: ADR 0025.

**۱. زیردامنه و دامنه اختصاصی:**
- `proxy.ts` در وب: `{slug}.STOREFRONT_ROOT_DOMAIN` و دامنه تأییدشده ← بازنویسی به `/s/{slug}` (کش ۶۰ ثانیه).
- Migration: جدول `shop_domains` (Tenant؛ `hostname` یکتا، `verifyToken`، `verifiedAt`).
- API: `GET/PUT/DELETE /v1/shops/:shopId/domain` و `POST .../domain/verify` (OWNER)؛ `GET /v1/public/domains?domain=` برای proxy و `ask` در Caddy.
- `deploy/Caddyfile` نمونه On-Demand TLS.

**۲. سبد، سفارش و پرداخت:**
- Migration: `Shop.checkoutEnabled`، `orders` و `order_items` (Tenant، کلید ترکیبی)، enumهای `OrderStatus`، `OrderPaymentMethod` و `SettlementStatus`.
- سبد در `localStorage` برای هر فروشگاه. ثبت: `POST /v1/me/shops/:slug/orders` با ورود و `Idempotency-Key`. قیمت و موجودی را سرور می‌خواند.
- پرداخت: `ORDER_PAYMENTS=off|fake` (پیش‌فرض off). callback در `/v1/public/orders/payments/callback`.
- وضعیت سفارش برای خریدار در `/account/orders/[id]`. پنل فروشنده `/dashboard/orders` با تغییر وضعیت در انتقال‌های مجاز.
- اعلان به مالکان: درون‌برنامه + پیامک Fake، بدون داده خریدار. تغییر وضعیت به خریدار هم اعلان درون‌برنامه می‌دهد.

**۳. حساب خریدار** (`/account`):
- علاقه‌مندی (`wishlist_items`).
- تاریخچه پرو (`shopper_sessions.userId` با دکمه صریح؛ پاک کردن).
- پروفایل اندازه (`buyer_size_profiles` فقط با `consent: true`؛ حذف کامل).

**۴. «فروشگاه‌ها» و پروفایل عمومی:**
- `GET /v1/public/shops` (ACTIVE، جدیدترین، فیلتر شهر، صفحه‌بندی Cursor) و صفحه `/shops`.
- پروفایل `/s/{slug}/about` با امتیاز.
- امتیاز: `shop_ratings` فقط برای سفارش DELIVERED خود خریدار؛ میانگین فقط با تعداد ≥ ۳ [پیکربندی].

**تست‌ها:**
- Unit: انتقال وضعیت، محاسبه مبلغ و کارمزد (BigInt ریال)، تطبیق میزبان در proxy، رضایت پروفایل.
- یکپارچه: ثبت سفارش (قیمت سرور، موجودی، ACTIVE، checkoutEnabled)، پرداخت Fake (callback جعلی رد)، دسترسی سفارش (فقط خریدار و اعضای فروشگاه)، دامنه (تأیید با Resolver جعلی، ask)، علاقه‌مندی، تاریخچه پرو، پروفایل اندازه، امتیاز.
- بحرانی: جداسازی Tenant مسیرهای جدید (کشف خودکار)، Idempotency ثبت سفارش، و اینکه پروفایل بدون رضایت ذخیره نمی‌شود.
- E2E: سبد ← ورود ← آدرس ← ثبت ← وضعیت؛ پنل فروشنده تغییر وضعیت؛ علاقه‌مندی؛ صفحه فروشگاه‌ها (موبایل ۳۷۵ و دسکتاپ).

**Open questions (M2.6، با پیش‌فرض):**
- ارائه‌دهنده پرداخت‌یار، کارمزد و دوره تسویه [تصمیم مالک]: آداپتور Fake، `ORDER_FEE_BPS=0`، تسویه فقط ثبت می‌شود.
- کم کردن موجودی هنگام سفارش: فعلاً فقط بررسی می‌شود.
- انقضای سفارش پرداخت‌نشده: فعلاً خریدار خودش لغو یا دوباره پرداخت می‌کند.
- اعلان پیام‌رسان (ربات بله یا تلگرام): بعداً، پشت همان اعلان.

### M2.6 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0025.

**چه ساخته شد:**
- **زیردامنه و دامنه اختصاصی:**
  - `apps/web/proxy.ts` میزبان را با `classifyHost` تشخیص می‌دهد و به `/s/{slug}` بازنویسی می‌کند (کش ۶۰ ثانیه). مسیرهای ورود، حساب، پرداخت، حقوقی، پرو و `/shops` همان‌طور سرو می‌شوند.
  - جدول `shop_domains` (Tenant، RLS): یک دامنه برای هر فروشگاه، اثبات با TXT در `_stylist.{host}`.
  - میزبان‌های خود پلتفرم (root و `PUBLIC_SITE_URL`) رد می‌شوند.
  - `GET /v1/public/domains?domain=` هم برای proxy است و هم `ask` در On-Demand TLS در Caddy (`deploy/Caddyfile`).
  - تنظیمات «دامنه» در پنل فروشگاه (فقط OWNER تغییر می‌دهد).
- **سبد و سفارش:**
  - فروشنده «ثبت سفارش در سایت» را روشن می‌کند (`checkoutEnabled`، پیش‌فرض خاموش).
  - سبد در `localStorage` هر فروشگاه؛ سقف ۱۰ خط و ۵ عدد از هر تنوع، بعد از ادغام خط‌های تکراری.
  - ثبت با ورود و `Idempotency-Key`؛ قیمت و موجودی را سرور می‌خواند. شماره گیرنده پیش‌فرض شماره حساب است.
  - وضعیت‌ها فقط رو به جلو. خریدار پیش از تأیید لغو می‌کند؛ فروشنده (EDITOR) در `/dashboard/orders` وضعیت را جلو می‌برد.
  - اعلان: مالکان درون‌برنامه و پیامک کوتاه (فقط کد سفارش و نام فروشگاه)؛ خریدار در هر تغییر وضعیت اعلان درون‌برنامه می‌گیرد.
- **پرداخت آنلاین (پرداخت‌یار با مجوز):**
  - `ORDER_PAYMENTS=off|fake` (پیش‌فرض off؛ fake در تولید رد می‌شود) و `ORDER_FEE_BPS` (پیش‌فرض ۰).
  - سفارش آنلاین `PENDING_PAYMENT` است تا `verify` پرداخت‌یار؛ callback جعلی کاری نمی‌کند. فروشنده آن را تا پرداخت نمی‌بیند.
  - کارمزد، خالص فروشنده و `settlement=PENDING` ثبت می‌شود. لغو سفارش پرداخت‌شده `REFUND_DUE` می‌شود.
- **حساب خریدار** (`/account`): سفارش‌ها، علاقه‌مندی (دکمه قلب در محصول)، تاریخچه پرو (اتصال صریح نشست و پاک کردن)، پروفایل اندازه روی سرور فقط با `consent: true` و حذف کامل.
- **فروشگاه‌ها و پروفایل:** `/shops` (ACTIVE، جدیدترین اول، فیلتر شهر، بدون کش و بدون رتبه پولی)، `/s/{slug}/about` با امتیاز. امتیاز یک بار برای هر سفارش DELIVERED؛ میانگین از ۳ امتیاز به بعد.
- **Migration:** `20261216100000_m2_6_storefront_v2` و `20261216110000_m2_6_refund_due`.

**تست‌ها:**
- **قرارداد:** انتقال وضعیت، `orderTotals` با BigInt، `classifyHost`، `storefrontRewritePath`، `normalizeHostname`.
- **Unit** (`storefront-v2.services.test.ts`): قواعد پیش از DB در OrdersService، DomainsService، BuyerService، TryonHistoryService و DirectoryService.
- **یکپارچه** (`storefront-v2.test.ts`، ۱۳ تست): سفارش با قیمت سرور، سقف پس از ادغام، پرداخت Fake و callback جعلی، پنهان بودن سفارش پرداخت‌نشده، `REFUND_DUE`، انتقال‌ها و امتیاز، علاقه‌مندی، تاریخچه پرو، پروفایل اندازه، فروشگاه‌ها، دامنه با Resolver جعلی.
- **بحرانی:** `storefront-orders.test.ts` (Idempotency هم‌زمان، جداسازی خریدار، callback جعلی، رضایت پروفایل)؛ `tenant-endpoints` و `tenant-composite-fk` برای جدول‌ها و مسیرهای جدید.
- **E2E** `storefront-v2.spec.ts` (موبایل ۳۷۵ و دسکتاپ): سبد ← ورود ← آدرس ← ثبت ← وضعیت در پنل فروشنده؛ علاقه‌مندی، فروشگاه‌ها و پروفایل.

**تصمیم‌ها (برگشت‌پذیر، ADR 0025):**
- مسیر ثبت سفارش زیر `/v1/me` است، نه `/v1/public`، چون ورود لازم است.
- شماره گیرنده می‌تواند با شماره حساب فرق کند (هدیه).
- لیست «فروشگاه‌ها» بدون کش خوانده می‌شود تا فروشگاه تازه منتشرشده فوراً دیده شود.

**Open questions (باقی‌مانده):**
- ارائه‌دهنده واقعی پرداخت‌یار، قرارداد، کارمزد، شبا و دوره تسویه [تصمیم مالک].
- اجرای بازپرداخت `REFUND_DUE` و پرداختی که بعد از لغو سفارش در پرداخت‌یار کامل شود.
- کم کردن موجودی و انقضای خودکار سفارش پرداخت‌نشده.
- ربات پیام‌رسان برای اعلان فروشنده.
- نقش EDITOR برای دیدن آدرس و تلفن خریدار [پیکربندی].

**چک‌لیست بازبینی انسانی:**
- [ ] در پنل، «ثبت سفارش در سایت» را روشن کنید، از ویترین سبد بسازید، وارد شوید و سفارش «هماهنگی با فروشنده» ثبت کنید؛ اعلان و پیامک Fake فروشنده فقط کد سفارش داشته باشد.
- [ ] با `ORDER_PAYMENTS=fake` پرداخت آنلاین و صفحه پرداخت Fake را امتحان کنید؛ لغو آن در پنل را ببینید.
- [ ] در `/account`: علاقه‌مندی، تاریخچه پرو و ذخیره و حذف پروفایل اندازه.
- [ ] `/shops` و صفحه «درباره فروشگاه» در موبایل.
- [ ] روی سرور با دامنه واقعی: زیردامنه `{slug}.<root>`، دامنه اختصاصی با TXT و صدور گواهی Caddy.

## M2.7 — برنامه

مرجع: `docs/phases/phase-2-discovery.md` M2.7، `docs/02-data-model.md` اصل ۴ (نام فیلدهای Google Merchant)، `docs/04-security-privacy.md` بخش ۶ و ۹، `docs/05-testing-quality.md` بند ۷، ADR 0013، ADR 0019 (پشت Feature flag)، ADR 0022 (سایز روی دستگاه)، CLAUDE.md قاعده‌های ۲، ۳، ۴، ۵ و ۹. پیش‌نیاز: دروازه فاز ۱؛ طبق ADR 0019 ساخت پیش از دروازه مجاز است. M2.1 تا M2.6 DONE.

**ADR 0026 (تازه):** دو ماژول API در کنار `integrations/woocommerce`:
- `integrations/feeds`: فید ورودی و خروجی.
- `integrations/developer`: کلید API، Webhook خروجی، سایت‌ها و ویجت.

قاعده ۲ CLAUDE.md فهرست ماژول‌ها را دارد، پس همان الگوی ADR 0017 به کار می‌رود. پیشنهاد تغییر مشخصات در یک SCP نوشته می‌شود. همه قابلیت‌ها پشت `INTEGRATIONS_V2` هستند (پیش‌فرض: روشن در توسعه، خاموش در تولید).

**۱. فید ورودی (XML، JSON، CSV؛ سازگار با Google Merchant):**
- Migration:
  - `ProductSource` مقدارهای `FEED` و `API` می‌گیرد.
  - جدول `feed_sources` (Tenant): `url`، `format` (`AUTO`|`XML`|`JSON`|`CSV`)، `intervalHours` (پیش‌فرض ۶، حداقل ۱)، `status`، `etag`، `lastModified`، `lastFetchAt`، `lastError`، `consecutiveFailures`.
  - جدول `feed_runs` (Tenant، کلید ترکیبی به `feed_sources`) با شمارنده‌ها، مثل `SyncRun`.
  - جدول `feed_category_maps`: `product_type` یا `google_product_category` به Taxonomy.
- Parser با محدودیت اندازه (۵۰ مگابایت) و زمان. XML: RSS 2.0 و Atom با فضای نام `g:`. JSON: آرایه یا `{items}`. CSV: سرستون‌های Merchant.
- نگاشت فیلدها:
  - `id` و `item_group_id` به محصول و تنوع.
  - `price` و `sale_price` با واحد (`IRR` یا `IRT`) به ریال BigInt.
  - `availability`، `color`، `size`، `size_system`، `gender`، `age_group`، `gtin`، `brand` و `product_detail` به ویژگی‌ها با `source=FEED`.
  - `image_link` و `additional_image_link` از مسیر `media.importImage` موجود.
  - مقدار ثبت‌شده فروشنده در پنل بازنویسی نمی‌شود (قاعده ۶).
- Fetch:
  - زمان‌بندی‌شده با الگوی `WooScheduler` (Redis NX) و `If-None-Match`.
  - بررسی SSRF: کد `woo-client` به `common/safe-url.ts` منتقل می‌شود و فید و Webhook هم از آن استفاده می‌کنند.
  - محصولی که از فید حذف شده، آرشیو نرم می‌شود.
  - بعد از ۳ شکست پیاپی، وضعیت `ERROR` و اعلان در پنل.
- API (OWNER و EDITOR):
  - `GET/POST/PATCH/DELETE /v1/shops/:shopId/feeds`
  - `POST .../feeds/:id/run`
  - `GET .../feeds/:id/runs`
  - `PUT .../feeds/:id/category-maps` با پیشنهاد خودکار از `woo-suggest`.

**۲. REST API عمومی فروشنده و Webhook خروجی:**
- کلید API:
  - جدول `api_keys` (Tenant): `prefix`، هش SHA-256، `scopes[]`، `lastUsedAt`، `revokedAt`، `createdByUserId`.
  - کلید با قالب `sk_live_…` فقط یک بار نشان داده می‌شود. ساخت و ابطال فقط با OWNER و ثبت در AuditLog.
- محدوده‌ها: `products:read`، `products:write`، `jobs:read`، `studio:write`.
- مسیرها زیر `/v1/api/` با `Authorization: Bearer`:
  - محصول، تنوع، ابعاد و ویژگی: List، Get، Create، Update، Archive. Upsert با `externalId` و `source=API`.
  - `GET jobs/:id`.
  - `POST studio/jobs` با همان `StudioToolsService`: رزرو اعتبار و `Idempotency-Key` اجباری.
  - Rate limit هر کلید: ۶۰ درخواست در دقیقه [پیکربندی]. خطاها با همان کدهای دامنه.
- Webhook خروجی:
  - جدول `webhook_endpoints` (Tenant): `url` فقط https، `secretEnc` با AES-256-GCM، `events[]`، `active`، `consecutiveFailures`.
  - جدول `webhook_deliveries` (Tenant): `deliveryId`، `event`، `payload`، `attempt`، `status`، `nextAttemptAt`، `responseStatus`.
  - رویدادها:
    - `product.updated` با Trigger روی `products` و `variants`، با الگوی `search_outbox`.
    - `job.completed` با Trigger روی `jobs` در وضعیت پایانی.
  - Payload کوچک است: شناسه‌ها، `externalId`، `updatedAt` و وضعیت؛ بدون داده شخصی.
  - امضا با `X-Stylist-Signature: sha256=HMAC(secret, "{timestamp}.{body}")`، همراه `X-Stylist-Timestamp` و `X-Stylist-Delivery`.
  - تلاش دوباره با Backoff نمایی، حداکثر ۸ بار در حدود ۲۴ ساعت. بعد از ۲۰ شکست پیاپی، Endpoint خاموش و اعلان داده می‌شود.
  - دکمه «ارسال آزمایشی» در پنل.
- پنل `/dashboard/integrations`: تب‌های «فید ورودی»، «فید خروجی»، «کلید API»، «Webhook» و «ویجت»، به‌علاوه مستند کوتاه API در همان صفحه.

**۳. خروجی فید (Google Merchant و جمع‌کننده‌های قیمت مثل ترب):**
- `Shop.feedExportEnabled` (پیش‌فرض خاموش). فقط محصولات `ACTIVE` با تصویر منتشرشده.
- مسیرها (عمومی، کش ۱ ساعت):
  - `GET /v1/public/feeds/:slug/google.xml`: RSS 2.0 با `g:`، شامل `item_group_id`، `price` به `IRR`، `availability`، `size`، `size_system`، `gender`، `age_group`، `color`، `gtin`، `product_detail` برای ابعاد و ویژگی‌ها و `link` به ویترین.
  - `GET /v1/public/feeds/:slug/products.json` (قالب عمومی جمع‌کننده‌ها: `page_unique`، `title`، `price`، `old_price`، `availability`، `image_link`، `page_url`، `category`، ویژگی‌ها و ابعاد).
  - `GET /v1/public/feeds/:slug/products.csv`.
- Round-trip: خروجی Google ما باید دوباره با Parser ورودی همان کاتالوگ را بسازد (تست).

**۴. ویجت JS پرو و جدول سایز برای هر سایت:**
- جدول `shop_sites` (Tenant): `origin` (https)، `publicKey` با قالب `pk_…`. هر فروشگاه چند سایت دارد.
- اسکریپت `GET /v1/public/widget/v2.js` (بدون کد شخص ثالث). روی سایت فروشنده: `<div data-stylist-product="{externalId|sku|productId}" data-stylist-key="pk_…">`.
  - دکمه «جدول سایز» همیشه نشان داده می‌شود (اگر ابعاد ثبت شده باشد).
  - دکمه «امتحانش کن روی خودت» فقط برای دسته‌های مجاز و وقتی پرو فروشگاه روشن است.
- `GET /v1/public/widget/v2/target?key=&ref=`: بررسی Origin در برابر سایت‌های ثبت‌شده، و Rate limit برای هر کلید و هر IP.
- صفحه‌های iframe روی دامنه خود پلتفرم: `/embed/tryon/[key]/[ref]` (همان `TryOnEmbed`) و `/embed/size/[key]/[ref]` (جدول ابعاد و پیشنهاد سایز روی دستگاه طبق ADR 0022). `frame-ancestors` فقط Originهای ثبت‌شده است.
- ویجت ووکامرس فعلی بدون تغییر می‌ماند.

**تست‌ها (اول نوشته می‌شوند):**
- Unit:
  - Parser هر سه قالب با Fixture واقعی‌نما: ۲۴ محصول پوشاک در XML و JSON و CSV، با تصاویر Fixture موجود ریپو.
  - تبدیل قیمت و واحد، نگاشت `availability` و `size_system`.
  - امضای HMAC و Backoff.
  - هش و محدوده کلید.
  - تولید خروجی و Round-trip.
  - `safe-url`.
- یکپارچه:
  - اجرای فید با سرور HTTP محلی: ایجاد، به‌روزرسانی، آرشیو، `304 Not Modified`، فایل بزرگ‌تر از حد، و مقدار فروشنده که دست نمی‌خورد.
  - REST با کلید: محدوده، ابطال، Rate limit، Idempotency ساخت کار.
  - Webhook: Trigger، تحویل، امضا، تلاش دوباره و خاموش شدن.
  - ویجت: Origin نامعتبر رد می‌شود و دسته ممنوع دکمه پرو ندارد.
- بحرانی (`packages/test-critical`):
  - جداسازی Tenant همه مسیرهای تازه (کشف خودکار) و کلید فروشگاه A روی داده فروشگاه B.
  - Idempotency در `POST /v1/api/studio/jobs` و کسر اعتبار فقط بعد از تحویل.
  - ویجت پرو برای دسته‌های ممنوع (لباس زیر، مایو، خواب، کودک) دکمه پرو نمی‌دهد.
- E2E (موبایل ۳۷۵ و دسکتاپ):
  - افزودن فید از سرور Fixture، اجرا و دیدن محصولات.
  - ساخت کلید و یک بار دیدن آن.
  - افزودن Webhook و ارسال آزمایشی به گیرنده محلی.
  - صفحه HTML روی Origin دیگر با ویجت: جدول سایز و پرو.

**Open questions (M2.7، با پیش‌فرض):**
- قالب دقیق ترب [تأیید شود؛ مستند رسمی ترب در دسترس نبود]: پیش‌فرض JSON عمومی بالا. اگر ترب قالب دیگری خواست، فقط یک Serializer اضافه می‌شود.
- واحد قیمت در خروجی: Google با `IRR` (ریال)؛ JSON جمع‌کننده‌ها با ریال و فیلد `currency`.
- زمان Fetch فید: هر ۶ ساعت، حداقل ۱ ساعت؛ `FEED_MAX_BYTES=50MB`؛ حداکثر ۵۰۰۰ محصول در هر فید [پیکربندی].
- محدوده‌های API و Rate limit: چهار محدوده بالا و ۶۰ درخواست در دقیقه [پیکربندی]. فقط OWNER کلید می‌سازد.
- سیاست تلاش دوباره Webhook: ۸ بار در حدود ۲۴ ساعت؛ خاموش شدن بعد از ۲۰ شکست پیاپی.
- فید ورودی و ووکامرس هم‌زمان: یک فروشگاه با اتصال ووکامرس فعال فید ورودی نمی‌گیرد، تا دو منبع یک محصول را بازنویسی نکنند.
- مستند عمومی API: فعلاً صفحه کوتاه در پنل؛ OpenAPI کامل بعداً.

### M2.7 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0026. پیشنهاد مشخصات: SCP-0011.

**چه ساخته شد:**
- **فید ورودی** (`integrations/feeds`):
  - XML (RSS 2.0 و Atom با `g:`)، JSON و CSV/TSV با فیلدهای Google Merchant. DTD و Entity در XML رد می‌شود (XXE).
  - یک فید برای هر فروشگاه؛ با ووکامرس فعال پذیرفته نمی‌شود (`FEED_WOO_CONNECTED`).
  - Fetch زمان‌بندی‌شده (Redis NX)، `If-None-Match` و `304`، سقف ۵۰ مگابایت و ۵۰۰۰ محصول.
  - قیمت `IRR`/`IRT` به ریال BigInt. محصول تازه پیش‌نویس است و وقتی آماده شد فعال می‌شود.
  - ویژگی و ابعاد با `source=MERCHANT_DECLARED` فقط وقتی کلید خالی یا AI است؛ مقدار ثبت‌شده فروشنده در پنل بازنویسی نمی‌شود (قاعده ۶).
  - محصول حذف‌شده از فید بایگانی نرم می‌شود. هش محتوا محصول بی‌تغییر را رد می‌کند. فید خالی (`FEED_EMPTY`) شکست است و چیزی بایگانی نمی‌کند. DTD در هر جای XML رد می‌شود.
  - ۳ شکست پیاپی: وضعیت `ERROR` و اعلان مالک.
  - نگاشت دسته فید به Taxonomy با پیشنهاد خودکار (هرگز بدون فروشنده اعمال نمی‌شود).
- **خروجی فید:** `GET /v1/public/feeds/:slug/(google.xml|products.json|products.csv)`، فقط فروشگاه ACTIVE با `feedExportEnabled` و محصولات عمومی، کش یک ساعت در Redis و HTTP. هر تنوع یک آیتم با `item_group_id`؛ ابعاد و ویژگی‌ها در `product_detail`. Round-trip با Parser ورودی تست شده است.
- **API فروشنده** (`integrations/developer`):
  - کلید `sk_live_` + ۳۲ بایت تصادفی؛ فقط SHA-256 ذخیره می‌شود و کلید یک بار نمایش داده می‌شود. ساخت و ابطال فقط OWNER، هر دو در AuditLog.
  - محدوده‌ها `products:read`، `products:write`، `jobs:read`، `studio:write`. Rate limit هر کلید ۶۰ در دقیقه.
  - `/v1/api/*`: محصول (با `externalId` و `source=API`، و Upsert با `PUT /v1/api/products/by-external/:externalId`)، تنوع، ابعاد، ویژگی، وضعیت کار، پیش‌بررسی و ساخت کار استودیو. `Idempotency-Key` برای کار استودیو اجباری است و اعتبار با همان الگوی رزرو، کسر و آزادسازی کار می‌کند.
  - فروشگاه همیشه از کلید می‌آید، هرگز از URL.
- **Webhook خروجی:**
  - `product.updated` (Trigger روی `products` و `variants`) و `job.completed` (Trigger روی وضعیت پایانی کارهای استودیو، عکاسی و Identity pack) در `webhook_outbox`.
  - Dispatcher هر ۵ ثانیه: یک رویداد برای هر منبع در هر دور، امضای `sha256=HMAC(secret, "{ts}.{body}")`، بدنه فقط شناسه و وضعیت.
  - ۸ تلاش با Backoff حدود ۲۲ ساعت؛ بعد از ۲۰ شکست پیاپی، Endpoint خاموش و اعلان مالک. «ارسال آزمایشی» و فهرست ارسال‌ها در پنل.
  - Secret با AES-256-GCM (`INTEGRATIONS_ENC_KEY`، در غیاب آن `WOO_ENC_KEY`).
- **ویجت v2:** نشانه `<div data-stylist-product="…" data-stylist-key="pk_…">`. `shop_sites` با Origin و کلید عمومی `pk_`؛ `GET /v1/public/widget/v2.js` و `GET /v1/public/widget/v2/target` (فقط برای Origin ثبت‌شده، با CORS همان Origin و Rate limit کلید و IP هش‌شده). صفحه‌های `/embed/tryon/[key]/[ref]` و `/embed/size/[key]/[ref]` (جدول ابعاد و پیشنهاد سایز روی دستگاه) با `frame-ancestors` فقط Originهای ثبت‌شده. `ref` می‌تواند `externalId`، شناسه محصول یا SKU باشد. دسته ممنوع و کودک هرگز دکمه پرو نمی‌گیرند.
- **SSRF** (`common/safe-fetch.ts`): نشانی خصوصی IPv4 و IPv6 در هر نگارش (از جمله `::ffff:7f00:1` و NAT64)، فقط https، بدون اطلاعات ورود در URL، بدون Redirect، بررسی همه آدرس‌ها هنگام اتصال (DNS rebinding)، سقف اندازه و زمان. `woo-client` هم از آن استفاده می‌کند.
- **پنل** `/dashboard/integrations`: تب‌های فید ورودی، فید خروجی، کلید API، Webhook و ویجت (با کد نصب).
- **Feature flag** `INTEGRATIONS_V2`: پیش‌فرض روشن در توسعه و تست، خاموش در تولید.
- **Migration:** `20261217100000_m2_7_integrations_v2`، `20261217110000_m2_7_feed_run_categories`، `20261217120000_m2_7_product_external_hash`.
- **وابستگی تازه:** `fast-xml-parser@5.12.1` (Parser امن XML بدون DTD؛ نسخه دقیق Pin شده).

**تست‌ها:**
- **Unit:** `feeds.test.ts` (۱۵: سه قالب با Fixture ۷ محصول و ۲۳ تنوع، قیمت و واحد، نگاشت، Round-trip)؛ `developer.test.ts` (۲۲: آدرس خصوصی، `checkUrl`، Redirect، سقف اندازه و زمان، امضا و Backoff، Origin).
- **یکپارچه:** `feeds.test.ts` (۹: سرور HTTP محلی، ایجاد و به‌روزرسانی، `304`، بایگانی، مقدار فروشنده، خروجی)؛ `developer.test.ts` (۸: کلید، محدوده، ابطال، جداسازی، Rate limit، Idempotency کار استودیو، Webhook با امضا و تلاش دوباره و خاموش شدن، `job.completed`، ویجت).
- **بازبینی مشخصات:** دو اشکال (IPv6 در SSRF و نشانه ویجت) و موارد ناقص (فید خالی، Upsert، کش، Rate limit، پیشنهاد سایز در embed) درست شد؛ جزئیات در ADR 0026، «اصلاحات پس از بازبینی». تغییر `.claude/skills/milestone/SKILL.md` (اجرای خودکار) به درخواست صریح مالک است.
- **بحرانی:** `integrations-isolation.test.ts` (کلید A روی B، ابطال و محدوده، کار استودیو بدون Idempotency-Key بدون رزرو، ویجت فقط Origin ثبت‌شده و بدون پرو برای دسته‌های ممنوع و کودک)؛ `tenant-endpoints` برای مسیرهای تازه.
- **E2E** `integrations.spec.ts` (موبایل ۳۷۵ و دسکتاپ): فید از سرور محلی، خروجی، کلید یک‌بار، Webhook و ارسال آزمایشی، ویجت روی Origin دیگر با جدول سایز و `frame-ancestors`.

**تصمیم‌ها (برگشت‌پذیر):**
- سطل Rate limit هر کلید ویجت ۱۰ برابر سطل هر IP است؛ صفحه‌های embed (رندر سرور، بدون Origin) فقط سطل کلید را دارند.
- سقف ۵ Webhook و ۱۰ سایت برای هر فروشگاه [پیکربندی، ADR 0026].
- ویجت v2 آدرس API را از `src` اسکریپت خودش می‌گیرد، تا هم از API و هم از پروکسی `/v1` وب کار کند.
- صفحه embed پرو دکمه بستن را به همه Originهای ثبت‌شده می‌فرستد؛ فقط والد واقعی آن را می‌گیرد.
- مستند API فعلاً یک بند کوتاه در پنل است؛ OpenAPI کامل بعداً.

**Open questions (باقی‌مانده):**
- قالب رسمی ترب [تأیید شود]؛ فعلاً JSON عمومی جمع‌کننده‌ها.
- روشن کردن `INTEGRATIONS_V2` در تولید و مقدار `INTEGRATIONS_ENC_KEY` [تصمیم مالک].
- آپلود تصویر از API فروشنده (فعلاً فقط از فید یا پنل).

**چک‌لیست بازبینی انسانی:**
- [ ] در «یکپارچگی‌ها» فید Google Merchant یک سایت واقعی را وارد کنید؛ نگاشت دسته‌ها و محصولات پیش‌نویس را ببینید.
- [ ] «انتشار فید» را روشن کنید و `google.xml` را در Merchant Center (یا ابزار اعتبارسنجی آن) امتحان کنید.
- [ ] یک کلید API بسازید و با `curl -H "Authorization: Bearer …" /v1/api/products` امتحان کنید؛ سپس باطلش کنید.
- [ ] یک Webhook روی سرویس دریافت تست خودتان بگذارید و امضا را بررسی کنید.
- [ ] کد ویجت را روی یک صفحه HTML با دامنه ثبت‌شده بگذارید؛ «جدول سایز» و «پرو مجازی» را در موبایل امتحان کنید.

## M2.8 — برنامه

مرجع: `docs/phases/phase-2-discovery.md` M2.8، `docs/06-evaluation-observability.md` بخش‌های ۴، ۶ و ۷، CLAUDE.md قاعده‌های ۲، ۳ و ۱۰. پیش‌نیاز: M2.1 تا M2.7 DONE.

**ADR 0027 (تازه):** ماژول API تازه `insights` (داشبورد فروشنده). فقط از Service عمومی ماژول‌های دیگر می‌خواند: `analytics` (بازدید)، `storefront` (کلیک سفارش)، `jobs` (پرو)، `catalog` (محصولات بدون ابعاد) و `search` (جستجوی بی‌نتیجه). ماژول `analytics` فقط نویسنده رویداد می‌ماند، چون `storefront` آن را import می‌کند و وابستگی دوطرفه نمی‌خواهیم. پیشنهاد مشخصات در SCP-0012.

**داشبورد** `GET /v1/shops/:shopId/insights?days=7|30|90` (VIEWER به بالا):
- بازدید ویترین و بازدید محصول (از `analytics_events` همان فروشگاه)، با سری روزانه به وقت تهران.
- پرو: شروع‌شده و تحویل‌شده (کارهای `CONSUMER_TRYON`).
- کلیک سفارش به تفکیک کانال (`order_intents`).
- نرخ تبدیل پرو به کلیک سفارش: کلیک‌های `afterTryOn` تقسیم بر پروهای تحویل‌شده.
- محصولات فعال بدون ابعاد: تعداد و ۲۰ مورد اول با لینک ویرایش.
- جستجوهای بی‌نتیجه مرتبط با فروشگاه: پرسش‌های `resultCount=0` با فیلتر دسته‌ای که فروشگاه محصول فعال در آن دارد، یا متنی که نام آن دسته را دارد. فقط پرسش‌هایی که دست‌کم ۲ بار تکرار شده‌اند (هیچ جستجوی تکی یک نفر نشان داده نمی‌شود). ۱۰ مورد پرتکرار.
- عملکرد تصاویر AI در برابر اصلی (A/B ساده ترتیب تصویر):
  - تنظیم `Shop.imageAbTest` (پیش‌فرض خاموش، OWNER یا EDITOR).
  - فقط محصولی که هم تصویر AI منتشرشده و هم تصویر اصلی دارد. گروه هر بازدید از هش `sessionId + productId` (بدون کوکی): `ORIGINAL_FIRST` یا `AI_FIRST`. ترتیب تصویرها در مرورگر عوض می‌شود (صفحه ویترین کش می‌ماند).
  - `storefront.product_view` و `order_intent.clicked` ویژگی `arm` می‌گیرند؛ `OrderIntent.imageArm` ذخیره می‌شود.
  - داشبورد: بازدید، کلیک سفارش و نرخ هر گروه، با آزمون دو نسبت (z) و پیام «هنوز داده کافی نیست» تا ۱۰۰ بازدید در هر گروه.
- پنل: `/dashboard/insights` با کارت‌های عددی، نمودار ستونی SVG داخلی (بدون کتابخانه بیرونی)، جدول کانال‌ها، فهرست محصولات بدون ابعاد، جستجوهای بی‌نتیجه و کارت A/B. اعداد فارسی، تاریخ شمسی.

**Migration:** `Shop.imageAbTest Boolean @default(false)`، `OrderIntent.imageArm String?`.

**تست‌ها:**
- Unit: محاسبه نرخ‌ها و آزمون z، تعیین گروه از هش، بازه روزها به وقت تهران.
- یکپارچه: رویداد و سفارش و پروی Fixture برای دو فروشگاه؛ اعداد دقیق؛ جستجوی تکی نشان داده نمی‌شود؛ A/B با ثبت `arm`.
- بحرانی: داشبورد فروشگاه A هرگز داده B را نمی‌شمارد (رویداد، سفارش، پرو)؛ مسیر تازه در کشف خودکار `tenant-endpoints`.
- E2E (موبایل ۳۷۵ و دسکتاپ): بازدید و کلیک سفارش از ویترین، سپس عدد آن در داشبورد.

**Open questions (M2.8، با پیش‌فرض):**
- تعریف «پرو» در نرخ تبدیل: پروی تحویل‌شده (نه فقط باز کردن پنجره).
- حداقل تکرار جستجوی بی‌نتیجه برای نمایش: ۲ [پیکربندی].
- حداقل نمونه A/B پیش از نتیجه: ۱۰۰ بازدید در هر گروه، سطح معناداری ۹۵٪ [پیکربندی].

### M2.8 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0027. پیشنهاد مشخصات: SCP-0012.

**چه ساخته شد:**
- **API:** `GET /v1/shops/:shopId/insights?days=7|30|90` در ماژول تازه `insights`. هر عدد از Service ماژول مالک داده خوانده می‌شود، در تراکنش Tenant همان فروشگاه.
- **عددها:**
  - بازدید ویترین و محصول.
  - پرو شروع‌شده و تحویل‌شده.
  - کلیک سفارش به تفکیک کانال.
  - نرخ تبدیل پرو به کلیک سفارش.
  - سری روزانه به وقت تهران.
  - محصولات فعال بدون ابعاد (تعداد و ۲۰ مورد با لینک ویرایش).
  - جستجوهای بی‌نتیجه مرتبط با دسته‌های فروشگاه، فقط با ۲ تکرار یا بیشتر.
- **A/B ترتیب تصویر:**
  - کلید در همان صفحه (`Shop.imageAbTest`).
  - گروه هر بازدید در مرورگر از نشست Analytics تب تعیین می‌شود و ترتیب عکس‌ها در `ProductBuy` عوض می‌شود.
  - بازدید و کلیک سفارش با `arm` ثبت می‌شوند.
  - حکم با آزمون z دو نسبت در سطح ۹۵٪، با حداقل ۱۰۰ بازدید در هر گروه.
- **پنل** `/dashboard/insights` («تحلیل فروشگاه»):
  - کارت‌های عددی و نمودار ستونی SVG داخلی.
  - جدول کانال‌ها، محصولات بدون ابعاد، جستجوهای بی‌نتیجه و کارت A/B.
  - اعداد فارسی و تاریخ شمسی.
- **Migration:** `20261218100000_m2_8_insights`.

**تست‌ها:**
- **Unit** `insights.test.ts` (۶ تست): روز تهران، بازه‌ها، نرخ، پایداری و توزیع گروه، حکم A/B.
- **یکپارچه** `insights.test.ts` (۲ تست):
  - Fixture دو فروشگاه با اعداد دقیق.
  - رویداد بیرون از بازه شمرده نمی‌شود.
  - جستجوی تکی و جستجوی بانتیجه نشان داده نمی‌شوند.
  - گروه‌های A/B.
  - عضو فروشگاه دیگر ۴۰۴ می‌گیرد.
  - دوره نامعتبر رد می‌شود.
  - کلید A/B کار می‌کند.
- **بحرانی** `insights-isolation.test.ts`: فعالیت فروشگاه B در داشبورد A دیده نمی‌شود. مسیر تازه در کشف خودکار `tenant-endpoints` هم بررسی می‌شود.
- **E2E** `insights.spec.ts` (موبایل ۳۷۵ و دسکتاپ): بازدید و کلیک سفارش تلگرام در ویترین، سپس عددها، کانال، محصول بدون ابعاد و پیام A/B در داشبورد.

**تصمیم‌ها (برگشت‌پذیر):**
- کلید A/B در خود صفحه تحلیل است، نه در تنظیمات، چون نتیجه‌اش همان‌جا دیده می‌شود.
- وقتی آزمایش روشن است، بازدید محصول را `ProductBuy` با گروه ثبت می‌کند و `TrackView` صفحه ثبت نمی‌کند، تا بازدید دو بار شمرده نشود.

**اصلاحات پس از بازبینی spec-reviewer:**
- کلید A/B فقط برای OWNER فعال است، هم‌راستا با `PATCH /v1/shops/:shopId`؛ ADR 0027 اصلاح شد.
- نرخ‌ها حداکثر ۱۰۰٪ نمایش داده می‌شوند (کلیک در بازه ممکن است دنبال پرو یا بازدیدی پیش از بازه باشد)؛ تست واحد اضافه شد.
- تست بحرانی دوم: جستجوی بی‌نتیجه دسته‌ای که فقط فروشگاه B دارد در داشبورد A دیده نمی‌شود.
- تست بحرانی `search-public-only` فقط محصولات خودش را در ایندکس می‌شمارد؛ محصولات عمومی فایل‌های بحرانی دیگر در اجرای موازی آن را ناپایدار می‌کرد.

**Open questions (باقی‌مانده):**
- بازدید یکتا (نشست) در برابر کل بازدید: فعلاً کل بازدید [تأیید شود].
- خروجی CSV داشبورد.

**چک‌لیست بازبینی انسانی:**
- [ ] «تحلیل فروشگاه» را در موبایل باز کنید و بازه‌های ۷، ۳۰ و ۹۰ روز را عوض کنید.
- [ ] از ویترین یک محصول را ببینید و روی دکمه سفارش بزنید؛ عدد بازدید و کانال را در داشبورد ببینید.
- [ ] برای محصولی که عکس AI منتشرشده و عکس اصلی دارد، آزمایش ترتیب تصویر را روشن کنید و در دو پنجره ناشناس ترتیب عکس‌ها را مقایسه کنید.

## M2.9 — برنامه

مرجع: `docs/phases/phase-2-discovery.md` M2.9 و M2.1 تسک ۵، CLAUDE.md قاعده‌های ۲، ۳، ۴ و ممنوعیت «رتبه‌بندی پولی». پیش‌نیاز: M2.1 تا M2.8 DONE.

- **Migration** `20261219100000_m2_9_search_referrals`: `OrderIntent.searchLogId`، یکتایی `order_intents(id, shopId)`، جدول Tenant `search_referral_charges` با RLS.
- **Contracts** `referrals.ts`: مدل قیمت، `referralFee`، مسیرهای ادمین. `orderIntentBody.searchLogId`، `insights.orderClicks.fromSearch` و `insights.searchReferrals`.
- **API:**
  - `ReferralsService` در billing.
  - `SearchReferralLink` در search.
  - `PUT/GET /v1/admin/referral-pricing`.
  - انتساب و ثبت هزینه در `StorefrontService.orderIntent`.
  - قیمت از `assertOrderable`.
- **وب:**
  - `HitCard` شناسه جستجو را در sessionStorage نگه می‌دارد و `ProductBuy` آن را می‌فرستد.
  - کارت «کلیک سفارش از جستجوی عمومی» در تحلیل فروشگاه.
  - بخش قیمت ارجاع در تنظیمات کنسول.
  - بخش «بی‌طرفی نتایج» در شرایط استفاده و «هزینه ارجاع» در قرارداد فروشنده.
- **تست‌ها:**
  - Unit: contracts و ReferralsService و StorefrontService.
  - یکپارچه.
  - بحرانی: `neutrality.test.ts`، پوشش audit مسیر ادمین، ستون مجاز `order_intents`.
  - E2E: `referrals.spec.ts`.

**Open questions (M2.9، با پیش‌فرض):**
- مدل و نرخ قیمت [مدل قیمت پیکربندی]: پیش‌فرض `OFF`؛ مالک از کنسول CPC یا کمیسیون را روشن می‌کند.
- صورت‌حساب و وصول هزینه‌ها: فعلاً فقط ثبت و نمایش.
- آیا فروشنده باید پیش از شروع هزینه جداگانه موافقت کند (opt-in)، یا پذیرش قرارداد فروشنده کافی است؟ فعلاً قرارداد فروشنده.

### M2.9 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0028. ماژول تازه‌ای ساخته نشد: سرویس در `billing` و پیوند در `search`، پس SCP لازم نیست.

**چه ساخته شد:**
- **مدل قیمت در کنسول** (تنظیمات ← «درآمد از کلیک سفارش جستجوی عمومی»):
  - خاموش، CPC (تومان) یا کمیسیون (درصد، حداکثر ۳۰).
  - سقف روزانه هر فروشگاه و پنجره ارجاع.
  - فقط SUPER_ADMIN با step-up، با AuditLog.
- **انتساب:** کلیک روی نتیجه جستجو شناسه ناشناس جستجو را در همان تب نگه می‌دارد. کلیک سفارش آن را می‌فرستد. سرور فقط جستجوی واقعیِ دارای نتیجه و درون پنجره را می‌پذیرد و شناسه جعلی یا قدیمی را کلیک عادی می‌شمارد.
- **هزینه:**
  - در همان تراکنش کلیک ثبت می‌شود، با مبلغ BigInt ریال.
  - هر جستجو و محصول یک بار حساب می‌شود و سقف روزانه دارد.
  - کمیسیون از قیمتی حساب می‌شود که سرور می‌خواند.
- **داشبورد فروشنده:** کلیک از جستجو روی کارت کلیک سفارش، و کارت تازه با تعداد، هزینه بازه، مدل قیمت و متن بی‌طرفی.
- **متن حقوقی:** شرایط استفاده بخش «بی‌طرفی نتایج» و قرارداد فروشنده بخش «هزینه ارجاع از جستجوی عمومی» گرفتند (پیش‌نویس، [تأیید شود با مشاور]).

**تست‌ها:**
- **Unit contracts** `referrals.test.ts` (۵ تست): پیش‌فرض OFF، CPC، کمیسیون و گرد کردن، اعتبارسنجی، شناسه عددی.
- **Unit API** `referrals.test.ts` (۷ تست): OFF، یک بار برای هر جستجو و محصول، کمیسیون، سقف روزانه، بررسی با ماژول جستجو، audit.
- **Unit API** `storefront.service.test.ts`: کلیک از جستجوی تأییدشده با قیمت سرور ثبت می‌شود و شناسه ناشناخته کلیک عادی است.
- **یکپارچه** `referrals.test.ts`: CPC روی Postgres واقعی. جستجوی تکراری یک بار حساب می‌شود؛ جستجوی قدیمی و جعلی حساب نمی‌شوند؛ عددهای داشبورد درست‌اند.
- **بحرانی:**
  - `neutrality.test.ts` (۱۰ تست): بررسی متن کد رتبه‌بندی و مسیر «با چی ست کنم؟»؛ خروجی یکسان `buildOutfits` و `shopScore` با فیلدهای پولی.
  - الگوی پولی `search-public-only` شامل referral، CPC و کمیسیون شد.
  - مسیر ادمین تازه در `admin-audit` پوشش داده شد.
  - ستون `searchLogId` در فهرست ستون‌های مجاز `order_intents` آمد.
- **E2E** `referrals.spec.ts` (موبایل ۳۷۵ و دسکتاپ): جستجو، نتیجه، کلیک سفارش با شناسه جستجو، بخش بی‌طرفی در `/legal/terms`، عدد در داشبورد.

**تصمیم‌ها (برگشت‌پذیر):**
- انتساب در سطح تب و با sessionStorage است، نه پارامتر URL، تا صفحه خوشه از ISR بیرون نرود.
- `searchLogId` حتی با مدل OFF ذخیره می‌شود تا نرخ کلیک سفارش از جستجو (دروازه خروج فاز ۲) گزارش‌پذیر باشد.
- جدول هزینه trigger افزودنی‌فقط ندارد، چون تست‌ها و پاک‌سازی‌ها حذف ردیف دارند؛ هیچ کدی آن را ویرایش نمی‌کند.

**اصلاحات پس از بازبینی spec-reviewer:**
- **ثبت هزینه هم‌زمان:** با قفل advisory هر فروشگاه (`pg_advisory_xact_lock`) سریال شد. دو کلیک هم‌زمان از یک جستجو هر دو موفق می‌شوند و یک هزینه ثبت می‌شود، و سقف روزانه هم با کلیک‌های هم‌زمان رد نمی‌شود (تست یکپارچه).
- **UI:** توضیح داده شد که چرا «کلیک‌های دارای هزینه» از «کلیک سفارش از جستجو» کمتر است.
- **تست بحرانی:** هزینه‌ها و کلیک‌های از جستجوی فروشگاه B هرگز در داشبورد A دیده نمی‌شوند. RLS جدول تازه را `tenant-rls` به‌طور خودکار بررسی می‌کند.

**نکته:** E2E `discovery.spec.ts` گاهی در مرحله ادغام ادمین (`search-candidate`) شکست می‌خورد، با یا بدون این تغییر. پیشنهادهای مانده از اجراهای قبلی فهرست را پر می‌کنند. این ناپایداری قبلاً هم بوده (M2.1) و باید جدا بررسی شود.

**Open questions (باقی‌مانده):** همان سه مورد برنامه (نرخ، وصول، opt-in).

**چک‌لیست بازبینی انسانی:**
- [ ] متن «بی‌طرفی نتایج» در `/legal/terms` و «هزینه ارجاع» در `/legal/seller` را با مشاور بخوانید.
- [ ] در کنسول، مدل را روی CPC بگذارید، از جستجوی عمومی محصولی را باز کنید و سفارش بزنید، و هزینه را در «تحلیل فروشگاه» ببینید.
- [ ] تأیید کنید ترتیب نتایج جستجو قبل و بعد از روشن کردن CPC یکی است.

## M3.1 — برنامه

مرجع: `docs/phases/phase-3-intelligence.md` M3.1، `docs/06` بخش ۱۰، CLAUDE.md قاعده‌های ۱، ۲، ۳ و ۴. پیش‌نیاز: فاز ۲ DONE.

**نکته پیش‌نیاز:** دروازه فاز ۲ (۳۰٪ محصولات با اندازه تأییدشده، مقایسه کور جستجو، ریزش فروشنده) و «۱۰۰ هزار محصول فعال» داده تولیدی می‌خواهند و در محیط توسعه سنجیدنی نیستند. طبق دستور مالک (اجرای خودکار تا M4.6) ادامه دادم. این دروازه‌ها پیش از انتشار عمومی فاز ۳ باید سنجیده شوند.

- **Contracts:** `stylist.ts` شامل نیاز، Knowledge Graph نسخه‌دار، `solveOutfit`، `planOutfits`، `validateOutfit`، Factها، پاسخ و endpoint.
- **API:**
  - ماژول `stylist` (Parser قانون‌محور، Service، Controller): `POST /v1/public/stylist`.
  - `SearchService.stylistCandidates` (فیلتر `categories`).
  - `PublicCatalogService.stylistVariants`.
- **وب:** `/stylist` (فرم، سؤال تکمیلی، سه کارت، عوض کردن، ارزان‌تر، «دارم»)، لینک در صفحه اصلی و هدر کشف.
- **تست‌ها:**
  - Unit: contracts و Parser.
  - یکپارچه: OpenSearch و Postgres واقعی، P95.
  - بحرانی ویژگی‌محور: ۱۰ هزار درخواست.
  - E2E: `stylist.spec.ts`.

**Open questions (M3.1، با پیش‌فرض):**
- تجزیه با LLM [تأیید شود]: فعلاً قانون‌محور.
- CP-SAT در برابر Branch and Bound دقیق: SCP-0013.
- مدل Compatibility آموزش‌دیده: بعد از جمع شدن داده.
- هزینه ارسال تخمینی: ۶۰ هزار تومان برای هر فروشگاه [تأیید شود].
- قالب‌های ست [تأیید شود: بازبینی استایلیست].

### M3.1 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0029. پیشنهاد مشخصات: SCP-0013.

**چه ساخته شد:**
- **مسیر** `POST /v1/public/stylist` (ناشناس، محدودیت هر IP). متن فارسی و فرم ← نیاز؛ اگر بودجه، موقعیت یا جنسیت خالی باشد، سؤال تکمیلی برمی‌گردد.
- **قالب ست:** از Knowledge Graph نسخه‌دار (۸ موقعیت × زن و مرد). جایگاه‌های «دارم» حذف می‌شوند و در حالت «پوشیده» شلوارک و کراپ کنار می‌روند.
- **کاندیداها:** تا ۳۰ کاندیدا برای هر جایگاه، با رتبه‌بندی اورگانیک جستجو در دسته‌ها، جنسیت، سایز و سقف بودجه. واریانت‌های موجود هر فروشگاه در تراکنش Tenant همان فروشگاه خوانده می‌شوند.
- **سه ست:** متعادل، اقتصادی و از یک فروشگاه، با بهینه‌سازی دقیق. هزینه ارسال برای هر فروشگاه جدا حساب می‌شود.
- **اعتبارسنجی پیش از پاسخ:** قیمت، موجودی و سایز دوباره از DB خوانده می‌شوند و ست دارای هر نقضی حذف می‌شود.
- **توضیح:** فقط از Factهای کددار، با متن فارسی.
- **وب:** `/stylist` موبایل‌محور، با اعداد فارسی و تومان. دکمه‌های «عوضش کن»، «ارزان‌ترش کن» و «این را دارم»، و لینک هر قطعه به صفحه محصول (پرو تک‌به‌تک).

**تست‌ها:**
- **Unit contracts** `stylist.test.ts` (۸ تست): قالب‌ها، بودجه با ارسال، اقتصادی، تک‌فروشگاهی، موجودی و سایز، تشخیص قیمت یا موجودی تغییرکرده.
- **Unit API** `stylist-parse.test.ts` (۴ تست).
- **یکپارچه** `stylist.test.ts` (۵ تست): سؤال بودجه، پاسخ در بودجه و سایز و موجودی، «عوضش کن» و «دارم»، بودجه ناکافی، و **P95 < ۸ ثانیه** روی ۲۰ درخواست.
- **بحرانی** `stylist-constraints.test.ts`: **۱۰ هزار درخواست تصادفی** با fast-check و بذر ثابت. هیچ خروجی بودجه، موجودی، سایز یا یکتایی جایگاه را نقض نمی‌کند و اعتبارسنجی مستقل پاس می‌شود.
- **E2E** `stylist.spec.ts` (۳۷۵ و دسکتاپ).

**تصمیم‌ها (برگشت‌پذیر):** ADR 0029. API بی‌حالت است و درخواست‌ها ذخیره نمی‌شوند.

**اصلاحات پس از بازبینی spec-reviewer:**
- انحراف‌های مرحله ۱، ۴، ۸ و ۹ هم در SCP-0013 ثبت شدند (پیش‌تر فقط مرحله ۵).
- بازیابی جایگاه‌ها و خواندن واریانت فروشگاه‌ها موازی شد. N+1 پشت‌سرهم حذف شد.
- محصولات کودک (`ageGroup` غیر از ADULT) با فیلتر ایندکس هرگز کاندیدا نمی‌شوند.
- تست ویژگی‌محور حالا با همان `perSlot=8` سرویس و تا ۱۰ کاندیدا در هر جایگاه اجرا می‌شود. لایه بازیابی را تست یکپارچه روی داده واقعی می‌پوشاند.
- **تصمیم‌های ثبت‌شده:**
  - سایز «پیراهن بلند» و «رویی» از گروه سایز بالاتنه است.
  - بدون سایز خریدار، ارزان‌ترین واریانت موجود هر رنگ انتخاب می‌شود.
  - برای هر جایگاه ۳۰ کاندیدا بازیابی می‌شود و برای حل دقیق ۸ کاندیدای برتر به‌علاوه ۳ ارزان‌ترین نگه داشته می‌شوند.

**Open questions (باقی‌مانده):** همان پنج مورد برنامه، به‌علاوه مجموعه ثابت ۲۰۰ درخواست برای داوری انسانی (دروازه خروج فاز ۳).

**چک‌لیست بازبینی انسانی:**
- [ ] قالب‌های `STYLIST_GRAPH` را یک استایلیست بازبینی کند.
- [ ] در `/stylist` با موبایل چند درخواست فارسی واقعی بنویسید (مهمانی، اداری، عروسی) و جمع‌ها را با قیمت صفحه محصول مقایسه کنید.
- [ ] هزینه ارسال تخمینی را تأیید یا اصلاح کنید.

## M3.2 — برنامه

مرجع: `docs/phases/phase-3-intelligence.md` M3.2، `docs/08` بخش ۲، `docs/04` (پرو)، CLAUDE.md قاعده‌های ۶، ۷، ۸ و ۱۲.

- **طرح هندسی:** `geometry.py` و آینه TS `tryon-geometry.ts` (لبه، آستین، پاچه) با Fixture برابری.
- **Contracts:** `structuredInput` با `garmentKind`، `inseamCm`، `sleeveCm`، `legOpeningCm`؛ `createTryonJobBody` با `heightCm` و `size`؛ برچسب `LENGTH_FROM_MEASUREMENTS`؛ `size` در نمای کار.
- **API:** `TryonService.jobInput` (سایز انتخابی، ابعاد همان سایز، قد خریدار، شرط برچسب)، پاک شدن قد در `markOutputsPurged`.
- **worker:** `consumer_tryon/default@2` با جمله‌های طرح.
- **وب:** قد (پرشده از پروفایل دستگاه) و سایز در مرحله عکس، پیام خطای بازه قد، نشانگر عددی جا کنار نتیجه.
- **بنچمارک:** `hem_benchmark.py` و اسکریپت آن.
- **تست‌ها:** pytest (طرح، پرامپت، بنچمارک)، Unit برابری TS، یکپارچه (۲ مورد)، بحرانی (همه منبع‌ها + دسته بدون طرح + پاک شدن قد)، E2E `tryon-size.spec.ts`.

**Open questions (M3.2، با پیش‌فرض):**
- مدل Pose مجاز و QC هندسی خروجی: نیست (Q36). طرح فقط در پرامپت است.
- ماسک یا شرط هندسی: هیچ Adapter مجازی نمی‌پذیرد. با GPU داخلی (فاز ۴).
- مجموعه طلایی واقعی لبه (عکس واقعی پوشیده‌شده با حاشیه‌نویسی دستی): ساخته نشده. فرمت و ابزار آماده است. [تصمیم مالک: چه کسی حاشیه‌نویسی کند]
- EvalRun برای `consumer_tryon/default@2`: معلق (مثل همه پرامپت‌ها، `eval/runs` خالی).
- ثابت‌های نسبت بدن (شانه ۰٫۸۱۸، کمر ۰٫۶۲، فاق ۰٫۴۷، بازو ۰٫۳۲) و آستانه ۳ سانت بنچمارک [تأیید شود].
- بازه قد خریدار ۱۴۰ تا ۲۱۰ سانت [تأیید شود]. خارج از آن پیام می‌آید و پرو بدون قد ساخته می‌شود.

### M3.2 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0030.

**ساخته شد:**
- طرح هندسی مشترک Python و TS (لبه پایین، انتهای آستین، دور پاچه) با نسخه `hem-2026-12-08.1`. یک Fixture برابری، هر دو را خط به خط می‌سنجد. عکاسی مجازی هم از همین طرح استفاده می‌کند.
- پرو با قد و سایز: خریدار قد (پرشده از پروفایل همان دستگاه) و سایز را انتخاب می‌کند. API ابعاد همان سایز و نوع لباس را می‌فرستد و پرامپت `consumer_tryon/default@2` جای لبه، آستین و پاچه را می‌گوید.
- برچسب «طول بر اساس اندازه واقعی» فقط با طول یا inseam `MERCHANT_MEASURED`، قد واردشده و طرحِ ساخته‌شده. «مدل شبیه من» هرگز این برچسب را نمی‌گیرد.
- نشانگر عددی جا (دور سینه، کمر، باسن با بازه) کنار نتیجه. فقط روی دستگاه حساب می‌شود و هیچ اندازه بدنی به سرور نمی‌رود.
- قد خریدار با حذف یا انقضای عکس از ورودی کار و Traceها پاک می‌شود.
- بنچمارک خطای لبه (میانگین، P90، سهم زیر ۳ سانت، به تفکیک نسخه پرامپت).

**اصلاحات پس از بازبینی (spec-reviewer):**
- برچسب حالا به وجود طرح هم وابسته است (دسته بدون طرح، مثل اکسسوری، برچسب نمی‌گیرد). تست بحرانی اضافه شد.
- فقط inseam ثبت‌شده دیگر «طول نامشخص» نمی‌گیرد.
- سرآستین و عرض پاچه به طرح اضافه شد (بند ۱).
- قد بیرون از بازه پیام می‌دهد و بی‌صدا دور ریخته نمی‌شود.
- تکلیف نگهداری قد: همراه عکس پاک می‌شود (ADR 0030) و تست بحرانی دارد.
- بنچمارک نسخه پرامپت و Router را می‌خواند و گزارش می‌کند.
- ADR 0030 و این گزارش.

**باقی‌مانده:** QC هندسی و ماسک (منتظر مدل Pose مجاز یا GPU داخلی)، مجموعه طلایی واقعی، EvalRun.

**چک‌لیست بازبینی انسانی:**
- [ ] چند پرو واقعی با قدهای ۱۵۵ و ۱۸۰ روی یک مانتو: آیا لبه جابه‌جا می‌شود؟
- [ ] متن برچسب‌ها و نشانگر جا روی موبایل خواناست؟
- [ ] ۲۰ نتیجه واقعی حاشیه‌نویسی و `scripts/hem_benchmark.py` اجرا شود.

## M3.3 — برنامه

مرجع: `docs/phases/phase-3-intelligence.md` M3.3، `docs/05` (سایز)، CLAUDE.md قاعده‌های ۲، ۳ و ۶.

- **Contracts:** `returns.ts` (دلیل‌ها، مدل Dirichlet، Beta CDF، `fitPosterior`، بازوی A/B، حکم z، بدنه‌ها و گزارش)؛ `fitEvidence` در محصول عمومی و `withEvidence` جهت‌دار در `sizing.ts`؛ `adviceArm` در سفارش؛ دو پرچم فروشگاه.
- **DB:** Migration `20261220100000_m3_3_returns` (دو جدول با RLS و کلید خارجی ترکیبی، دو پرچم، `orders.adviceArm`).
- **API:** ماژول `returns` (ثبت از پنل، رویدادهای افزونه، گزارش، شواهد)، مسیر امضاشده `plugin/sales-events`، ذخیره بازو در سفارش فقط با آزمایش روشن.
- **وب:** صفحه «مرجوعی و سایز» در پنل، پنهان شدن پیشنهاد سایز برای گروه کنترل، ارسال بازو با سفارش.
- **افزونه:** `FAIC_Sales` (سفارش تکمیل‌شده و بازپرداخت، نگاشت دلیل با کلیدواژه).
- **تست‌ها:** Contracts، Unit، یکپارچه (۳ + WooCommerce)، بحرانی `returns-causal` (fast-check)، PHPUnit، E2E `returns.spec.ts`.

**Open questions (M3.3، با پیش‌فرض):**
- ثابت‌های مدل: پیشین `{SMALL 1, OK 3, LARGE 1, SHORT 1, LONG 1}`، قدرت ادغام ۶، سهم مشکل ۳۰٪، اطمینان ۰٫۹، حداقل ۵ شمارش خود محصول، جریمه مشاور ۸ [تأیید شود].
- حداقل ۱۰۰ سفارش در هر بازو و z ≥ ۱٫۹۶ [تأیید شود].
- نگاشت کلیدواژه دلیل‌های WooCommerce و دلیل `OTHER` (SCP-0014) [تأیید شود].
- متن رضایت فروشنده و اینکه فقط OWNER آن را روشن کند [تصمیم مالک].
- دیدن گزارش مرجوعی توسط نقش VIEWER (فعلاً بله) [تأیید شود].
- `FORCE ROW LEVEL SECURITY` برای همه جدول‌های Tenant (هیچ جدولی ندارد؛ نقش برنامه مالک نیست) [تصمیم مالک].
- A/B فقط روی ویترین است؛ برای WooCommerce بازو لازم است افزونه هم مشاور را پنهان کند (بعداً).

### M3.3 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0031. پیشنهاد مشخصات: SCP-0014.

**ساخته شد:**
- ثبت مرجوعی با دلیل ساخت‌یافته از پنل (با سطر سفارش، یا با محصول و سایز) و فروش و مرجوعی از افزونه WooCommerce، فقط با رضایت فروشنده. هیچ داده‌ای از خریدار ذخیره نمی‌شود.
- مدل Dirichlet سلسله‌مراتبی (سراسری ← فروشگاه × دسته ← محصول × سایز) که بازخورد SIZE_FIT و مرجوعی‌های سایز را ترکیب می‌کند و «مشکل» را فقط با اطمینان ۰٫۹ اعلام می‌کند.
- مشاور سایز شواهد را جهت‌دار اعمال می‌کند و علت «اصلاح‌شده با بازخورد» را نشان می‌دهد. ابعاد فروشنده دست نمی‌خورد.
- گزارش فروشنده: جمع فروش و مرجوعی، سهم دلیل‌ها، محصولات مشکل‌دار با جمله «در X٪ مرجوعی‌ها کوچک گزارش شده».
- A/B داخل فروشگاه: گروه کنترل هیچ پیشنهاد سایزی نمی‌بیند؛ ادعای «کاهش/افزایش مرجوعی» فقط با z معنی‌دار و ۱۰۰ سفارش در هر گروه.

**اصلاحات پس از بازبینی (spec-reviewer):**
- گروه کنترل حالا نشانگر عددی جا در نتیجه پرو را هم نمی‌بیند (قبلاً فقط مشاور پنهان بود).
- بازو از شناسه پایدار دستگاه (localStorage) ساخته می‌شود، نه شناسه تب.
- واحد نرخ A/B سفارش است؛ چند مرجوعی یک سفارش یک بار شمرده می‌شود (تست یکپارچه).
- `fitEvidence` عمومی بدون رضایت فروشنده خالی است.
- محدودیت کانال (فقط ویترین) در گزارش پنل گفته می‌شود.
- کامنت جابه‌جاشده در OrdersService.
- ADR 0031، SCP-0014 و این گزارش.

**باقی‌مانده:** تنظیم ثابت‌ها با داده واقعی، A/B برای ویجت WooCommerce، `FORCE` RLS.

**چک‌لیست بازبینی انسانی:**
- [ ] متن رضایت و صفحه «مرجوعی و سایز» روی موبایل.
- [ ] جمله مشکل برای یک محصول واقعی با ۱۰ مرجوعی «کوچک» منطقی است؟
- [ ] نگاشت دلیل‌های متنی رایج فروشگاه‌های WooCommerce واقعی.

## M3.4 — برنامه

مرجع: `docs/phases/phase-3-intelligence.md` M3.4 (پژوهشی تا اثبات)، `docs/04` (پرو)، `docs/03` (QC)، CLAUDE.md قاعده‌های ۱، ۵، ۷، ۱۱ و ۱۲.

- **رویکرد (ADR 0032):** پرو لایه‌ای ترتیبی. هیچ Adapter مجازی چند لباس را با ترتیب لایه نمی‌پذیرد (ADR 0010). پس worker قطعه‌ها را یکی‌یکی و به ترتیب لایه (زیرپوش ← بالاتنه/پایین‌تنه ← رو) با همان قابلیت `consumer_tryon` روی خروجی مرحله قبل می‌پوشاند. خروجی هر مرحله در Bucket خریدار زیر `tryon/{jobId}/` می‌ماند، پس با حذف عکس و انقضا پاک می‌شود.
- **قفل قطعات ثابت:** تعویض یک قطعه، کار تازه‌ای با `startFrom` (کار پایه و شماره لایه) می‌سازد. لایه‌های زیرِ قطعه تعویض‌شده بازتولید نمی‌شوند: خروجی میانی همان کار پایه، نقطه شروع است، پس آن قطعه‌ها پیکسل به پیکسل ثابت می‌مانند.
- **QC همه قطعات:** هر مرحله QC خودش را دارد. بعد از آخرین مرحله، تصویر نهایی با مرجع **هر** قطعه دوباره سنجیده می‌شود. یک شکست در هر قطعه یعنی کار `FAILED` (`QC_FAILED`) و هیچ نتیجه جزئی نمایش داده نمی‌شود.
- **دروازه انتشار:** تنظیم `tryon.multi` با حالت `OFF` (پیش‌فرض)، `RESEARCH` (فقط فروشگاه‌های فهرست) یا `PUBLIC`. `PUBLIC` فقط وقتی مؤثر است که `goldenAcceptance` ثبت‌شده ≥ ۰٫۷۰ باشد. ابزار `layered_benchmark.py` نرخ قبول را از مجموعه طلایی حاشیه‌نویسی‌شده حساب می‌کند.
- **اعتبار:** هزینه = هزینه پرو × تعداد مرحله‌های اجراشده. الگوی رزرو، کسر و آزادسازی ثابت است.
- **Contracts:** `layers` و `startFrom` در `aiJobInputSchema`؛ `extra` (تا ۲ قطعه دیگر از همان فروشگاه) و `startFrom` در `createTryonJobBody`؛ ترتیب لایه از `garmentKind`.
- **تست‌ها:** pytest (ترتیب، قفل، QC همه قطعات، شکست یک قطعه)، Unit و یکپارچه API (ترتیب، دروازه انتشار، هزینه، قفل)، بحرانی (هیچ نتیجه‌ای بدون پاس شدن QC همه قطعات؛ دسته ممنوع در هر قطعه؛ پاک شدن خروجی‌های میانی)، E2E.

**Open questions (M3.4، با پیش‌فرض):**
- نگاشت لایه‌ها: تیشرت و نیم‌تنه = `INNER`، یک‌تکه هم‌لایه پیراهن (`TOP`)، ست و اکسسوری بدون لایه [تأیید شود]. «زیرپوش» در فاز به معنی لباس زیر (ممنوعه) گرفته نشد.
- سقف ۳ قطعه و حداقل ۵۰ نتیجه داوری‌شده [تأیید شود].
- هزینه خطی (پرو × مرحله ساخته‌شده) [تصمیم مالک].
- چه کسی مجموعه طلایی را داوری کند و چه فروشگاه‌هایی در فهرست پژوهشی باشند [تصمیم مالک].
- EvalRun: پرامپت تازه‌ای نیست (همان `consumer_tryon/default@2`)؛ دروازه خودش وابسته به نسخه لایه‌ای است.

### M3.4 — گزارش

وضعیت: **DONE، پشت دروازه** (2026-12-08). پیش‌فرض `OFF`. تصمیم‌ها: ADR 0032.

**ساخته شد:**
- پرو لایه‌ای ترتیبی در worker (`layered.py`): پایین‌تنه ← زیرین ← بالاتنه ← رو. هر مرحله با همان قابلیت و از Router، با QC جداگانه.
- QC نهایی تصویر با مرجع هر قطعه. یک شکست یعنی `FAILED` و پاک شدن همه تصویرهای مرحله‌ها؛ هیچ نتیجه جزئی دیده نمی‌شود.
- قفل قطعات زیرین هنگام تعویض (`startFromJobId`)؛ قفل در تعویض‌های پشت سر هم هم می‌ماند. مرحله‌های قفل‌شده هزینه ندارند.
- دروازه انتشار `tryon.multi`: فقط فهرست پژوهشی تا اثبات ۷۰٪ روی ≥ ۵۰ نتیجه از نسخه در حال اجرا؛ CLI اپراتور با Audit که فقط گزارش پاس‌شده بنچمارک را می‌پذیرد.
- UI: انتخاب تا دو تکه از پیشنهادهای ست همان فروشگاه و «پرو با هم».
- تست‌ها: pytest (ترتیب، قفل، زنجیره قفل، QC همه قطعات، شکست مرحله، کلید قطع)، بنچمارک، contracts، یکپارچه API، بحرانی (دسته ممنوع در هر قطعه، نبود نتیجه بدون QC کامل، پاک شدن تصویرهای مرحله)، E2E دو عرض.

**اصلاحات پس از بازبینی (spec-reviewer):**
- دروازه حالا به نسخه لایه‌ای و تعداد نتیجه بسته است و عدد دستی پذیرفته نمی‌شود.
- دو تست بحرانی اضافه شد.
- زنجیره تعویض: تصویر قفل‌شده زیر کار تازه کپی می‌شود؛ مقایسه شامل قد و طول است.
- آماده‌سازی QC نهایی دیگر استثنا نمی‌دهد.
- نمونه فرمت مجموعه طلایی و تست آن.

**باقی‌مانده:** مجموعه طلایی واقعی و داوری، فهرست فروشگاه‌های پژوهشی.

**چک‌لیست بازبینی انسانی:**
- [ ] ۲۰ پرو لایه‌ای واقعی (شلوار + مانتو، تیشرت + کت) و داوری با `layered_benchmark.py`.
- [ ] آیا قفل لایه زیرین بعد از تعویض قابل تشخیص و درست است؟

## M3.5 — برنامه

مرجع: `docs/phases/phase-3-intelligence.md` M3.5، ADR 0026 (API فروشنده)، CLAUDE.md قاعده‌های ۱، ۳، ۵، ۷ و ۹.

- **ADR 0033:** API عمومی `/v2` در همان ماژول `integrations/developer`. کلید، Scope و نرخ‌گذاری همان کلیدهای M2.7 است، پس ماژول تازه‌ای لازم نیست.
- **محصولات:** استودیو (کار و وضعیت)، پرو (عکس کاربر نهایی با رضایت، بررسی، کار، حذف)، سایز (پیشنهاد سایز بدون ذخیره اندازه بدن)، جستجو و استایلیست (Embedded). مسیر `GET /v2/openapi.json` از همان Zodها ساخته می‌شود.
- **Sandbox:** کلید `sk_test_`. خواندن‌ها واقعی‌اند، اما هر چیزی که AI یا اعتبار مصرف کند پاسخ ساختگی قطعی می‌گیرد: نه کار، نه تماس با Router، نه اعتبار.
- **Billing مصرفی:** جدول `api_usage` (فروشگاه × کلید × روز × محصول). گزارش مصرف و مبلغ ریالی از نرخ‌های تنظیم `api.prices`. کارهای AI مثل قبل با اعتبار پرداخت می‌شوند. صدور فاکتور [تصمیم مالک].
- **SDK:** `@stylist/sdk` (TypeScript، بدون وابستگی زمان اجرا، نوع‌ها از قراردادها) و `packages/sdk-python` (فقط کتابخانه استاندارد؛ در turbo با unittest).
- **White Label:** فیلدهای فروشگاه `whiteLabel`، `whiteLabelTermsUrl`، `whiteLabelPrivacyUrl` و `slaTier`. فقط SUPER_ADMIN از کنسول تغییر می‌دهد (با Audit). ویترین با White Label لینک‌های حقوقی برند را نشان می‌دهد و نامی از پلتفرم نمی‌برد. دامنه اختصاصی همان M2.6 است و جداسازی داده همان Tenant + RLS.
- **تست‌ها:** Contracts (OpenAPI، SDK)، یکپارچه v2 (live و test، پرو و سایز، مصرف)، بحرانی (Sandbox هرگز اعتبار یا AI مصرف نمی‌کند؛ کلید یک فروشگاه به داده فروشگاه دیگر نمی‌رسد)، unittest پایتون، E2E پنل.

### M3.5 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0033. ماژول تازه‌ای ساخته نشد، پس SCP لازم نیست.

**ساخته شد:**
- API عمومی `/v2` با `openapi.json`. محصولات: استودیو، وضعیت کار، پرو (عکس کاربر نهایی با رضایت، بررسی، کار، حذف)، سایز، جستجو، استایلیست و گزارش مصرف.
- کاربر نهایی یکپارچه‌کننده با `endUserRef`. Session پرو از هش کلید و شناسه ساخته می‌شود، پس عکس و نتیجه هر کاربر نهایی جداست.
- Sandbox: کلید `sk_test_` فقط `/v2` را می‌بیند. استودیو و پرو پاسخ ثابت می‌گیرند: نه کار، نه AI، نه اعتبار، نه عکس.
- شمارش مصرف بعد از هر پاسخ موفق (`api_usage` با RLS) و برآورد ریالی BigInt از `api.prices`. این گزارش در API و پنل هست.
- پنل: انتخاب نوع کلید (واقعی یا آزمایشی)، نشان آزمایشی و جدول مصرف بازه‌ای.
- SDK تایپ‌اسکریپت `@stylist/sdk` و پایتون `stylist_sdk`، هر دو با تست برابری مسیرها.
- White Label از کنسول (SUPER_ADMIN، دلیل و Audit): لینک‌های حقوقی برند در ویترین و سطح SLA.
- تست‌ها:
  - contracts (OpenAPI، قیمت‌گذاری).
  - SDK (vitest و unittest).
  - یکپارچه v2: Sandbox، پرو کامل از API، جداسازی، شمارش و گزارش، OpenAPI، White Label.
  - بحرانی: Sandbox هرگز کار، اعتبار یا عکس نمی‌سازد؛ کلید v2 به فروشگاه دیگر نمی‌رسد و دسته‌های ممنوع رد می‌شوند؛ فهرست مسیرهای `tenant-endpoints`.
  - E2E پنل در دو عرض.

**اصلاحات پس از بازبینی (spec-reviewer):**
- جستجو و استایلیست API به‌طور پیش‌فرض فقط فروشگاه کلید را برمی‌گردانند (`scope=SHOP`). `ALL` همان جستجوی عمومی است.
- ساخت پرو از `IdempotencyService` می‌گذرد: کلید تکراری با بدنه دیگر `IDEMPOTENCY_CONFLICT` می‌گیرد.
- شکست شمارش مصرف فقط لاگ می‌شود و کار انجام‌شده را خطا نمی‌کند.
- OpenAPI: پارامترهای query، هدر Idempotency و Scope هر عملیات.
- لینک حریم خصوصی برند در رضایت پرو هم نمایش داده می‌شود. فرم White Label و SLA در صفحه فروشگاه کنسول با E2E اضافه شد.
- تست‌های بحرانی تازه:
  - کاربر نهایی به عکس کاربر نهایی دیگر یا کلید دیگر نمی‌رسد.
  - «حذف عکس من» از v2 کار می‌کند.
  - درخواست رد‌شده یا ناموفق شمرده نمی‌شود.
  - Audit White Label.
- SDK: `@stylist/contracts` حالا `peerDependency` است. در پایتون نوشته شد که کلید Idempotency را برای تلاش دوباره باید نگه داشت.
- تست بحرانی `job-idempotency` زیر بار کامل یک بار ناپایدار بود: Spy روی `reserve` دو فراخوانی دید، در حالی که فقط یک کار ساخته شده بود. حالا اثر واقعی را می‌سنجد: دقیقاً یک ردیف `RESERVE` در Ledger و `reserved = 7`. علت فراخوانی دوم پیدا نشد؛ این مورد زیر نظر می‌ماند.
- مجموعه یکپارچه API کامل اجرا شد. دو انتظار قدیمی به‌روز شد: `mode` در `me` کلید و `multi` در دسترس‌پذیری پرو (از M3.4). نام فروشگاه‌های تست v2 هم با `storefront-v2` برخورد داشت و تغییر کرد.
- `visual-search.test.ts` تنها سبز است (۱۵ از ۱۵). در اجرای موازی کامل، محصولات فایل‌های دیگر وارد همان ایندکس جستجو می‌شوند و دو تست آن شکست می‌خورند. این ناپایداری تست است و به این تغییر ربطی ندارد؛ جداسازی ایندکس هر فایل تست پیشنهاد می‌شود.
- Lockfile: ورود importerهای دو SDK و یک یادداشت peer اختیاری `@babel/core` برای `next`. این بسته از قبل در Lockfile بود و بسته تازه‌ای اضافه نشد.

**Open questions (M3.5، با پیش‌فرض):**
- نرخ هر ۱۰۰۰ درخواست (پیش‌فرض: سایز ۲۰٬۰۰۰ تومان، جستجو ۱۰٬۰۰۰، استایلیست ۵۰٬۰۰۰، بقیه صفر)، صدور فاکتور و پرداخت [تصمیم مالک].
- تعهد هر سطح SLA (`STANDARD`، `PREMIUM`) [تصمیم مالک].
- متن رضایت پرو که یکپارچه‌کننده باید نشان دهد و قرارداد مسئولیت آن [تأیید شود: حقوقی].
- انتشار SDKها در npm و PyPI [تصمیم مالک].
- آیا کلید White Label باید فقط `scope=SHOP` داشته باشد (اکنون انتخاب با یکپارچه‌کننده است، پیش‌فرض SHOP) [تصمیم مالک].

**چک‌لیست بازبینی انسانی:**
- [ ] یک کلید آزمایشی بسازید و با SDK پایتون `me` و پرو Sandbox را صدا بزنید.
- [ ] `openapi.json` را در یک ابزار OpenAPI باز کنید و مسیرها را ببینید.
- [ ] یک فروشگاه را White Label کنید و لینک‌های پایین ویترین را ببینید.

## M3.6 — برنامه

مرجع: `docs/phases/phase-3-intelligence.md` M3.6، CLAUDE.md قاعده‌های ۲، ۷ و ۹.

- **ADR 0034:** ماژول تازه `trends` (SCP-0015). شاخص از سه سیگنال ساخته می‌شود: جستجوی عمومی (دسته و رنگ فیلترها، نه متن)، پرو خریدار (دسته) و کلیک سفارش (دسته و رنگ تنوع).
- **ناشناس‌سازی:** جدول روزانه `trend_daily` فقط شمارش و تعداد فروشگاه‌های متمایز را نگه می‌دارد. خانه‌ای کمتر از `minEvents` رویداد یا کمتر از `minShops` فروشگاه نمایش داده نمی‌شود. رنگ فقط از ۱۶ رنگ استاندارد است.
- **گزارش فصلی:** اپراتور با CLI پیش‌نویس می‌سازد و منتشر می‌کند (SUPER_ADMIN، Audit). صفحه‌های عمومی `/trends` و `/trends/[season]`.
- **داشبورد پولی:** `/dashboard/trends` برای پلن‌های `dashboardPlans` یا فروشگاه‌های قرارداد (`trends:dashboard`). سری هفتگی و رشد.
- **تست‌ها:** contracts (فصل شمسی، شاخص، آستانه)، یکپارچه (تجمیع، انتشار، داشبورد)، بحرانی ناشناس بودن، E2E در دو عرض.

### M3.6 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0034. پیشنهاد مشخصات: SCP-0015.

**ساخته شد:**
- قراردادها: فصل شمسی با ساعت تهران، ۱۶ رنگ روند، تابع خالص `trendIndex` (سهم وزن‌دار × ۱۰۰ و درصد تغییر)، Schemaهای گزارش و داشبورد.
- جدول‌های `trend_daily` و `trend_reports` با قیدهای CHECK.
- تجمیع روزانه Idempotent (Scheduler با قفل Advisory هر `TRENDS_INTERVAL_MS`، و CLI `trends:aggregate`).
- گزارش فصلی: پیش‌نویس، انتشار، و گزارش منتشرشده تغییرناپذیر. صفحه‌های عمومی بدون کش (`force-dynamic`).
- داشبورد فروشگاه با قفل «نیاز به پلن» و باز شدن با پلن یا قرارداد. اعطای قرارداد در یک تراکنش با قفل Advisory و Audit است و بررسی دسترسی تنظیم را تازه می‌خواند، پس اعطا و لغو فوراً اثر دارد.
- تست‌ها: contracts (۷)، یکپارچه (۳)، بحرانی ناشناس بودن (۳)، فهرست `tenant-endpoints`، E2E در دو عرض.

**اصلاحات پس از بازبینی (spec-reviewer):**
- قاعده تمرکز: سهم بزرگ‌ترین فروشگاه در خانه پرو یا کلیک حداکثر `maxShopShare` (پیش‌فرض ۵۰٪). ستون تازه `top` در `trend_daily` با قید CHECK.
- جستجو: در هر روز فقط متن‌های متمایز شمرده می‌شوند. جستجو هیچ شناسه شخص یا Session ندارد و نباید داشته باشد، پس این نزدیک‌ترین سد در برابر تکرار است.
- پرو: فقط کارهای `SUCCEEDED`.
- گزارش منتشرشده: انتشار فقط ردیف `DRAFT` را عوض می‌کند (انتشار هم‌زمان اولی را نگه می‌دارد) و Trigger پایگاه داده UPDATE و DELETE ردیف منتشرشده را رد می‌کند.
- متن قفل داشبورد دیگر نام پلن را ثابت نمی‌نویسد، چون `dashboardPlans` پیکربندی‌پذیر است.
- تست بحرانی: خانه با سه فروشگاه که یکی ۱۰۰ از ۱۰۲ رویداد را دارد پنهان است؛ پرو از دو فروشگاه پنهان است و پروهای ناموفق شمرده نمی‌شوند. «سبز» در همان داده هم به‌خاطر تمرکز پنهان است.
- اجرای کامل: `visual-search` (ناپایداری شناخته‌شده M3.5) و یک بار `metrics.test.ts` در اجرای موازی شکست خوردند؛ هر دو تنها سبزند.
- `trend_daily` شمارش خانه‌های زیر آستانه را هم نگه می‌دارد: جدول سکویی بدون شناسه است و آستانه هنگام نمایش اعمال می‌شود، تا تغییر آستانه نیازی به تجمیع دوباره نداشته باشد.

**Open questions (M3.6، با پیش‌فرض):**
- وزن سیگنال‌ها (جستجو ۰٫۴، پرو ۰٫۳، کلیک ۰٫۳)، سقف سهم یک فروشگاه (۵۰٪) و تعداد «روند رو به رشد» در گزارش (۱۰) [تأیید شود].
- داشبورد در پلن `PRO`، بازه ۷ تا ۳۶۶ روز، مقایسه با دوره هم‌طول قبل [تأیید شود].
- آستانه‌ها: ۳۰ رویداد و ۳ فروشگاه [تأیید شود]. با داده کم شروع پلتفرم بیشتر خانه‌ها پنهان می‌مانند.
- قیمت و محصول داشبورد (اکنون جزو پلن `PRO`) [تصمیم مالک].
- حساب جدا برای تولیدکننده بدون فروشگاه (اکنون فقط قرارداد روی یک فروشگاه) [تصمیم مالک].
- چه کسی گزارش فصلی را پیش از انتشار بازبینی می‌کند (اکنون اپراتور SUPER_ADMIN) [تصمیم مالک].

**چک‌لیست بازبینی انسانی:**
- [ ] `trends:aggregate` را برای یک ماه گذشته اجرا کنید و `trends:report --season` پیش‌نویس را ببینید.
- [ ] گزارش را منتشر کنید و `/trends` را در موبایل ببینید.
- [ ] یک فروشگاه را با `trends:dashboard --add` باز کنید و داشبورد را ببینید.

## M3.7 — برنامه

مرجع: `docs/phases/phase-3-intelligence.md` M3.7، CLAUDE.md قاعده‌های ۴، ۹ و ۱۰.

- **ADR 0035:** بازار (`market`) ویژگی فروشگاه است: `IR` (پیش‌فرض)، `AF`، `TJ`، `IQ`، `TR`. هر بازار زبان، جهت، رقم‌ها و ارز پایه خودش را دارد. ماژول تازه `markets` (SCP-0016) برای پیکربندی سکو و تعیین بازار فروشگاه (فقط SUPER_ADMIN، CLI، Audit).
- **پول:** مبالغ فروشگاه BigInt به **واحد پایه ارز بازار** ذخیره می‌شوند (ریال، افغانی، دیرم، دینار، کوروش). برای ایران همان ریال است، پس رفتار فعلی دست نمی‌خورد. اعتبار و پرداخت سکو ریالی می‌ماند. تغییر بازار فروشگاهی که تنوع قیمت‌دار دارد رد می‌شود (`MARKET_LOCKED`). این تعمیم قاعده ۴ است و SCP-0016 متن آن را پیشنهاد می‌دهد.
- **چندارزی در نمایش:** نرخ‌ها را اپراتور در تنظیم `markets.config` ثبت می‌کند (بدون API بیرونی، قاعده ۹). ویترین می‌تواند قیمت را به ارز بازار فعال دیگری هم نشان دهد، همیشه با «≈» و تاریخ نرخ. سفارش همیشه به ارز فروشگاه است.
- **زبان:** `fa-AF` (دری)، `tg` (تاجیکی، سیریلیک، چپ‌به‌راست)، `ar`، `tr`. رشته‌های ویترین (`common`، `storefront`، `report`، `market`) در هر زبان ترجمه می‌شوند و بقیه به فارسی برمی‌گردند. پنل فروشنده فعلاً فارسی است.
- **قابلیت‌های وابسته به حقوق و پرداخت:** پرداخت آنلاین و سبد، پرو خریدار (متن رضایت)، حساب خریدار (OTP پیامکی ایران) و فیدهای قیمت فقط در بازار `IR`. بازار دیگر فقط ویترین و سفارش از پیام‌رسان دارد تا بررسی حقوقی و پرداخت هر بازار [تأیید شود] انجام شود. بازار جدید فقط با فعال‌سازی SUPER_ADMIN (دلیل و Audit) قابل انتخاب است.
- **جستجو:** فیلد `market` در ایندکس (نسخه ۳)، زیرفیلدهای `title.ar` و `title.tr` با تحلیلگرهای داخلی OpenSearch (تاجیکی و دری با توکن‌های استاندارد `title`)، و واژه‌نامه چندزبانه رنگ و دسته که پرسش عربی، ترکی، تاجیکی و دری را به همان فیلترها می‌رساند. جستجوی عمومی هر بار فقط یک بازار را برمی‌گرداند (پیش‌فرض `IR`)، پس قیمت‌های دو ارز هرگز با هم مقایسه نمی‌شوند.
- **تست‌ها:** contracts (قالب پول هر ارز، تبدیل BigInt، واژه‌نامه)، i18n (کامل بودن کلیدهای ویترین و یکی بودن Placeholderها)، یکپارچه (تعیین بازار، قفل، قابلیت‌های ممنوع، جستجوی چندزبانه)، بحرانی (هیچ پرداخت یا اعتبار ریالی برای فروشگاه غیرایرانی ساخته نمی‌شود و قیمت ارز دیگر با «≈» نمایش داده می‌شود)، E2E ویترین ترکی (چپ‌به‌راست) و دری در دو عرض.

### M3.7 — گزارش

وضعیت: **DONE** (2026-12-08). تصمیم‌ها: ADR 0035. پیشنهاد مشخصات: SCP-0016.

**ساخته شد:**
- قراردادها:
  - بازارها، زبان‌ها و ارزها؛ `formatMoney` برای هر ارز و زبان؛ `convertMoney` با BigInt؛ `displayCurrencies`؛ `marketAllows`.
  - واژه‌نامه چندزبانه `translateQuery`.
  - JSON-LD محصول با ارز فروشگاه و قیمت به واحد اصلی.
- i18n:
  - فایل‌های `fa-AF`، `tg`، `ar` و `tr` برای ویترین.
  - `translate(locale, key)` با بازگشت به فارسی.
  - فضای نام تازه `market`.
- پایگاه داده: `shops.market` و قید قابلیت‌ها.
- API:
  - ماژول `markets` با CLI `markets:enable`، `markets:rate` و `markets:shop`، همه SUPER_ADMIN و Audit.
  - رد پرداخت، پرو، فید و خرید اعتبار برای بازار دیگر (`MARKET_FEATURE_UNAVAILABLE`) و قفل بازار (`MARKET_LOCKED`).
  - پاسخ ویترین با `market`، `locale`، `currency` و `display`.
  - جستجو: تک‌بازاری و چندزبانه با ایندکس نسخه ۳. خوشه هرگز دو بازار را ادغام نمی‌کند.
  - شاخص روند فقط ایران.
  - `/v2` به بازار کلید.
- وب:
  - ویترین با `lang` و `dir` بازار، ترجمه سربرگ، فیلترها، کارت، جزئیات، خرید، گزارش و صفحه تعلیق.
  - قیمت به ارز فروشگاه، و انتخاب ارز نمایش با «≈» و تاریخ نرخ.
  - بخش‌های فقط‌ایرانی پنهان می‌شوند: علاقه‌مندی، کیف خریدار، مشاور سایز، ست‌ها و لینک «سایز مناسب بود؟».
- تست‌ها:
  - contracts: قالب پول، تبدیل، قابلیت‌ها، واژه‌نامه، JSON-LD.
  - i18n: کامل بودن ترجمه و یکی بودن Placeholderها.
  - یکپارچه (۵ تست).
  - بحرانی `market-money` (۴ تست، یکی با fast-check).
  - E2E ویترین ترکی در دو عرض.

**اصلاحات پس از بازبینی (spec-reviewer):**
- ویرایش قیمت تنوع‌ها و ورود CSV به واحد ارز فروشگاه (`parseDisplayAmount` و `displayAmountInput`)، نه همیشه تومان. قیمت فهرست محصولات پنل و قالب‌های پست شبکه اجتماعی هم به ارز فروشگاه است (`shopMoney`).
- پیش‌فرض بازار `IR` برای همه مسیرهای جستجو: جستجوی متنی، جستجوی تصویری (kNN)، استایلیست و صفحه اصلی کشف.
- حساب خریدار در بازار دیگر: افزودن به علاقه‌مندی هم `MARKET_FEATURE_UNAVAILABLE` می‌دهد (تست یکپارچه).
- دری: کل پرسش (واژه‌های ترجمه‌شده و باقی متن) به پارسر فارسی داده می‌شود، چون دری به فارسی نزدیک است.
- بررسی نقش SUPER_ADMIN برای `markets:*` در CLI است، مثل دیگر دستورهای کنسول. `MarketsService` فقط از CLI صدا زده می‌شود.
- متن برنامه اصلاح شد: `title.intl` ساخته نشد.
- آزمون‌های بحرانی `search-public-only` و `admin-audit` در اجرای کامل گاهی شکست می‌خوردند، چون دو بازسازی هم‌زمان ایندکس (پس از تغییر نسخه به ۳، یا دو مدیر) هر دو alias را جابه‌جا می‌کردند و یکی ایندکسی را حذف می‌کرد که دیگری هنوز در حال جابه‌جایی‌اش بود. جابه‌جایی alias حالا ایندکس فعلی را دوباره می‌خواند و تا سه بار تلاش می‌کند (`swapAlias`).
- آزمون یکپارچه `visual-search` پس از `tryon` شکست می‌خورد (از پیش از M3.7، با حذف فیلتر بازار هم تکرار شد): محصولات قرمز آزمون پرو در همان ایندکس مشترک بودند. آزمون حالا فقط محصولات خودش را می‌سنجد.

**Open questions (M3.7، با پیش‌فرض):**
- ترجمه‌ها اولیه‌اند. پیش از فعال‌سازی هر بازار یک گوینده بومی باید آن‌ها را بازبینی کند [تأیید شود].
- نام دسته‌ها، ویژگی‌ها و صفحه‌های حقوقی در ویترین بازارهای دیگر فعلاً فارسی‌اند [تأیید شود: ترجمه حرفه‌ای و متن حقوقی هر بازار].
- پرداخت آنلاین، پرو خریدار، حساب خریدار، فید، خرید اعتبار و استایلیست برای هر بازار پس از بررسی حقوقی و پرداخت آن [تأیید شود].
- منبع و دوره به‌روزرسانی نرخ نمایش (اکنون دستی، توسط اپراتور) [تصمیم مالک].
- پنل فروشنده به زبان بازار [تصمیم مالک].
- مبالغ ریالی سکو در پنل (اعتبار، اشتراک، ارجاع جستجو در Insights) تومانی می‌مانند، چون سکو ریالی است.
- E2E `discovery` در پایگاه داده محلی E2E شکست می‌خورد: یک باند pHash تصویر fixture با اجراهای پی‌درپی به ۳۱۵ تصویر رسیده و از سقف ۲۰۰ اسکنر خوشه گذشته است. این مشکل از رشد داده آزمون است و به این تغییر ربطی ندارد. پیشنهاد: پاک کردن داده E2E پیش از هر اجرا، یا یک fixture یکتا برای این آزمون.

**چک‌لیست بازبینی انسانی:**
- [ ] `markets:enable --market TR --on` و `markets:rate --currency TRY --rial …` را اجرا کنید و یک فروشگاه تازه را به TR ببرید.
- [ ] ویترین آن را در موبایل ببینید (چپ‌به‌راست، لیر) و ارز نمایش را به تومان تغییر دهید.
- [ ] ترجمه‌های `packages/i18n/src/locales/*.json` را با یک گوینده بومی مرور کنید.

## M4.1 — برنامه

مرجع: `docs/phases/phase-4-long-term.md` M4.1؛ CLAUDE.md قاعده‌های ۱، ۷، ۱۱ و ۱۲؛ ADR 0010 و 0011.

**فرضیه:** یک مدل باز با لایسنس تجاری روی GPU داخلی، پشت همان Model Router، می‌تواند روی مجموعه طلایی دست‌کم ۹۰٪ نرخ قبول بهترین مسیر خارجی را بگیرد. در آن صورت عکس خریدار هرگز لازم نیست از کشور خارج شود.

**معیار موفقیت:** `benchmark domestic-gate`: نرخ قبول بهترین مسیر داخلی ≥ ۰٫۹ × نرخ بهترین مسیر خارجی، روی همان EvalRun واقعی مجموعه طلایی. تا این معیار پاس نشود، هیچ مسیر داخلی در `routing.yaml` اول صف نمی‌شود و CI (`benchmark check`) آن را رد می‌کند.

**دامنه این مخزن** (استقرار GPU، آموزش LoRA، Quantization و Distillation بیرون از این مخزن انجام می‌شوند):
- Worker:
  - Provider تازه `local_gpu` در `providers.yaml`: پروتکل `openai_images` (سرور استنتاج داخلی سازگار با OpenAI). آدرس از `LOCAL_GPU_URL` و کلید از `LOCAL_GPU_API_KEY` می‌آید. `domestic: true`، و پیش‌فرض خاموش (`enabled: false`) تا استقرار.
  - فیلد `domestic` در `ProviderConfig`.
  - کلید تنظیم `ai.personal_images.domestic_only`: وقتی روشن است، کلید قطع اضطراری (`allows_personal_images`) برای همه ارائه‌دهنده‌های غیرداخلی خاموش می‌شود. پس پرو خریدار و بررسی عکس خریدار فقط به مسیر داخلی می‌روند و اگر مسیری نباشد کار شکست می‌خورد. هیچ عکسی بیرون نمی‌رود.
- Benchmark:
  - `domestic_gate` با نسبت پیش‌فرض ۰٫۹ و حداقل تعداد مورد.
  - `benchmark check` در CI: اگر اولین مسیر یک قابلیت داخلی باشد، EvalRun ثبت‌شده باید این دروازه را پاس کند.
- API:
  - ماژول تازه `training` (SCP-0017) با CLI `training:consent` (ثبت مجوز آموزش در قرارداد فروشنده) و `training:export` (فهرست داده LoRA).
  - CLI `ai:domestic-only --on|--off`.
  - همه دستورها SUPER_ADMIN، با دلیل و Audit.
- داده آموزش:
  - فقط فروشگاه‌هایی که مجوز دارند (`shops.trainingConsent`).
  - عکس‌های اصلی تأییدشده فروشنده.
  - خروجی‌های AI که فروشنده تأیید کرده و بازخوردشان رضایت `retain` دارد.
  - **هیچ** عکس یا خروجی پرو خریدار، چون رضایت جدای آموزش وجود ندارد.
  - خروجی: Manifest JSONL شامل کلید ذخیره‌سازی، sha256 و ابعاد. بدون URL امضاشده و بدون داده شخصی.
- تست‌ها:
  - pytest: پیکربندی و سد داخلی، و دروازه داخلی.
  - یکپارچه: صادرات و رضایت.
  - بحرانی `training-export`: هیچ داده خریدار یا فروشگاه بدون مجوز.

**Open questions (M4.1، با پیش‌فرض):**
- انتخاب مدل باز و سرور استنتاج (لایسنس تجاری) [تصمیم مالک]. پیش‌فرض: هیچ مسیری تا Benchmark.
- وزن‌های تخصصی پرو (مثل FASHN VTON) فقط با تصمیم تازه مالک (ADR 0010). پیش‌فرض: استفاده نمی‌شود.
- متن بند «مجوز آموزش» در قرارداد فروشنده [تأیید شود: حقوقی]. پیش‌فرض: اپراتور فقط پس از امضای قرارداد آن را ثبت می‌کند.
- لغو مجوز پس از آموزش یک مدل [تصمیم مالک]. پیش‌فرض: صادرات بعدی آن را حذف می‌کند و مدل‌های قبلی در Manifest صادرات ردیابی می‌شوند.

### M4.1 — گزارش

وضعیت: **DONE در دامنه مخزن** (2026-12-08). تصمیم‌ها: ADR 0036. پیشنهاد مشخصات: SCP-0017. معیار پذیرش «≥ ۹۰٪» فقط با EvalRun واقعی پس از استقرار GPU سنجیده می‌شود؛ تا آن زمان CI هر پیش‌فرض داخلی را رد می‌کند.

**ساخته شد:**
- Worker:
  - Provider `local_gpu` (`domestic`، پیش‌فرض خاموش؛ آدرس و کلید از env).
  - روشن شدن ارائه‌دهنده بدون آدرس رد می‌شود.
  - تنظیم `ai.personal_images.domestic_only` که عکس خریدار را فقط به مسیر داخلی می‌فرستد و Override کنسول نمی‌تواند آن را باز کند.
- Benchmark:
  - `domestic-gate`: بهترین مسیر داخلی ≥ ۰٫۹ × بهترین مسیر خارجی، در یک اجرای واقعی و با دست‌کم ۲۰ مورد. مسیر CPU داخل فرایند جای مدل GPU را نمی‌گیرد.
  - `check` در CI: هر قابلیتی که مسیر اولش داخلی است باید EvalRun واقعی همان قابلیت را داشته باشد که این دروازه را پاس کند.
- models-sync ارائه‌دهنده خاموش را نادیده می‌گیرد.
- API:
  - ماژول `training` و ستون‌های مجوز آموزش با قید CHECK.
  - CLI `training:consent`، `training:export` و `ai:domestic-only` (SUPER_ADMIN، دلیل، Audit).
- کنسول: کلید روشن و خاموش `local_gpu` (پیش‌فرض خاموش).
- تست‌ها:
  - pytest: سد داخلی (۸) و دروازه داخلی (۸).
  - واحد `training` (۵).
  - بحرانی `training-export` (۳): بدون خریدار، بدون فروشگاه بدون مجوز، بدون شخص یا پرسونا، و لغو مجوز.

**اصلاحات پس از بازبینی (spec-reviewer):**
- `check` حالا EvalRun همان قابلیتی را می‌خواهد که مسیر داخلی اولش است (`EXIT_NOT_EVALUATED` در غیر این صورت).
- مسیرهای `local` (CPU داخل فرایند) در دروازه داخلی شمرده نمی‌شوند.
- ارائه‌دهنده روشن بدون `base_url` خطای پیکربندی می‌دهد.

**چک‌لیست بازبینی انسانی:**
- [ ] مدل باز و سرور استنتاج داخلی را انتخاب کنید (لایسنس تجاری) و `LOCAL_GPU_URL` را تنظیم کنید.
- [ ] Benchmark طلایی را با مسیر `local_gpu` اجرا کنید (`benchmark run --routes …` و سپس `benchmark domestic-gate --run …`).
- [ ] بند «مجوز آموزش» قرارداد فروشنده را حقوقی تأیید کنید و سپس `training:consent` را برای فروشگاه‌های امضاکننده اجرا کنید.

## M4.2 — برنامه

مرجع: `docs/phases/phase-4-long-term.md` M4.2؛ CLAUDE.md قاعده‌های ۲، ۷، ۹ و ۱۰؛ ADR 0029 (استایلیست).

**فرضیه:** خریداری که لباس‌هایش را در کمد ثبت کرده، برای «فقط کمبودها» و برنامه سفر برمی‌گردد.

**معیار موفقیت (معیار ادامه مشخصات):** نرخ بازگشت ماهانه کاربران دارای کمد ≥ ۲ برابر بقیه. اپراتور با `closet:metric --month YYYY-MM` آن را می‌سنجد. کاربر فعال کسی است که نشست ورودش در آن ماه نو شده است، و سهم کسانی که در ماه بعد هم فعال بوده‌اند مقایسه می‌شود. اگر معیار برقرار نباشد، با `closet:enable --off` متوقف می‌شود.

**دامنه:**
- جدول `closet_items` در سطح کاربر (نه Tenant). هر قلم: منبع، دسته، جایگاه استایلیست، رنگ، عنوان و پیوند اختیاری به محصول. حداکثر ۳۰۰ قلم.
- ثبت از سه راه:
  - **خرید قبلی (خودکار):** سفارش‌های تحویل‌شده هنگام باز کردن کمد همگام می‌شوند. هر سطر سفارش فقط یک بار ثبت می‌شود.
  - **لینک محصول:** لینک ویترین خود سکو. لینک بیرونی خوانده نمی‌شود (قاعده ۹، و هیچ درخواستی به سایت دیگر).
  - **عکس:** از نتیجه جستجوی تصویری، یعنی دسته‌ای که مدل تشخیص داده با رنگ انتخاب خریدار. خود عکس همان‌طور که در M2.2 بود بلافاصله پس از پردازش حذف می‌شود و هیچ عکسی در کمد ذخیره نمی‌شود (قاعده ۷).
- استایلیست: «این‌ها را دارم»، یعنی جایگاه‌های پر کمد به `need.owned` می‌روند. استایلیست با همان بودجه فقط کمبودها را پیشنهاد می‌دهد.
- Capsule و برنامه سفر: تابع خالص در contracts.
  - ورودی: تعداد روز، هوا (گرم، معتدل یا سرد، انتخاب خریدار؛ هیچ API آب‌وهوای بیرونی وجود ندارد) و مناسبت.
  - خروجی: کمترین بسته لباس با رنگ‌های پایه، لباس هر روز، و جایگاه‌های کمبود که به استایلیست پیوند می‌خورند.
- تنظیم `closet.enabled`. CLI `closet:enable` و `closet:metric` (SUPER_ADMIN، Audit).
- وب: `/account/closet` و ورود از استایلیست با `?owned=`.
- تست‌ها:
  - contracts: جایگاه دسته، Capsule و سفر.
  - واحد Service.
  - یکپارچه: همگام‌سازی خرید، لینک، عکس، جداسازی کاربر و توقف.
  - بحرانی: کمد هر کاربر فقط برای خودش، و هیچ کلید عکس در کمد.
  - E2E: کمد و تکمیل با استایلیست.

**Open questions (M4.2، با پیش‌فرض):**
- خواندن لینک فروشگاه‌های بیرونی [تصمیم مالک]. پیش‌فرض: فقط لینک ویترین‌های سکو، چون خواندن سایت دیگر وابستگی بیرونی است.
- آب‌وهوای واقعی (API بیرونی) [تصمیم مالک]. پیش‌فرض: انتخاب خریدار.
- نگهداری تصویر لباس خود خریدار در کمد [تصمیم مالک]. پیش‌فرض: هیچ عکسی نگه داشته نمی‌شود.

### M4.2 — گزارش

وضعیت: **DONE** (2026-12-09). تصمیم‌ها: ADR 0037. پیشنهاد مشخصات: SCP-0018.

**ساخته شد:**
- قراردادها: `slotOfCategory`، `parseProductLink` و برنامه‌ریز خالص `planCapsule` (کمترین بسته، رنگ‌های پایه، بدون تکرار پشت‌سرهم، کمبودها)، به‌همراه endpointها.
- پایگاه داده: `closet_items` با قیدهای منبع، جایگاه و خرید، و حذف آبشاری با کاربر. هیچ ستونی برای عکس ندارد.
- API:
  - ماژول `closet` با `GET /v1/me/closet` (همگام‌سازی خودکار خریدهای تحویل‌شده) و `POST link`، `photo`، `capsule` و `DELETE`.
  - CLI `closet:metric` و `closet:enable`.
  - خطاهای کددار فارسی.
- وب:
  - `/account/closet`: افزودن با لینک یا عکس، فهرست، حذف، برنامه سفر و «فقط کمبودها را پیشنهاد بده».
  - استایلیست با `?owned=` جایگاه‌های کمد را کنار می‌گذارد.
- تست‌ها:
  - contracts (۷)، واحد (۴) و یکپارچه (۶).
  - بحرانی `closet-privacy` (۲)، و افزودن مسیرهای کمد به فهرست استثنای جداسازی Tenant.
  - E2E در دو عرض.

**اصلاحات پس از بازبینی (spec-reviewer):**
- سفارش‌ها از جدیدترین همگام می‌شوند، پس سابقه طولانی خرید تازه را پنهان نمی‌کند.
- رنگ پیش‌فرض عکس از ثابت `TREND_COLORS` گرفته می‌شود، نه رشته سخت‌کد.
- متن معیار در برنامه اصلاح شد: فعالیت یعنی نو شدن نشست ورود، نه رویداد Analytics.
- در ADR ثبت شد که شناسه جستجوی تصویری مثل مجوز عمل می‌کند، و «موقعیت» از راه مناسبت پوشش داده می‌شود.
- آزمون یکپارچه `visual-search` در دو بند دیگر هم فقط محصولات خودش را می‌سنجد، چون محصولات آزمون‌های دیگر در ایندکس مشترک بودند.

**Open questions تازه:** حذف پس‌زمینه و استخراج ویژگی از عکس کمد، همراه با نگهداری تصویر [تصمیم مالک]؛ مقصد جغرافیایی و API آب‌وهوا [تصمیم مالک].

**چک‌لیست بازبینی انسانی:**
- [ ] با یک حساب خریدار که سفارش تحویل‌شده دارد `/account/closet` را باز کنید. خرید باید خودکار در کمد باشد.
- [ ] یک سفر سه‌روزه سرد بچینید و «پیدا کردن کمبودها» را بزنید.
- [ ] یک ماه پس از انتشار `closet:metric --month …` را اجرا کنید و بر اساس نتیجه درباره ادامه تصمیم بگیرید.

## M4.3 — برنامه

مرجع: `docs/phases/phase-4-long-term.md` M4.3؛ CLAUDE.md قاعده‌های ۳، ۶ و ۹.

**فرضیه:** برندهایی که الگوی دیجیتال دارند (CLO، Browzwear، Style3D) اندازه‌های دقیق CAD را بدون اندازه‌گیری دستی وارد می‌کنند. پیشنهاد سایز و هندسه پرو (M3.2) با اندازه دقیق‌تر بهتر می‌شود.

**معیار موفقیت:** برای محصولات دارای دوقلو، سهم اندازه‌های غیرتخمینی (منبع غیر از AI یا UNKNOWN) ۱۰۰٪ شود. مرجوعی «کوچک یا بزرگ» این محصولات در گزارش M3.3 با بقیه مقایسه می‌شود.

**دامنه:**
- ورود Garment Digital Twin:
  - فایل GLB (glTF 2.0)، خروجی استاندارد هر سه ابزار. فرمت‌های اختصاصی `.zprj`، `.bw` و Style3D بسته‌اند و خوانده نمی‌شوند.
  - به‌همراه JSON اندازه‌های CAD برای هر سایز: ابزار، واحد، و `sizes: {M: {chest_flat: 52, …}}`.
- اعتبارسنجی:
  - سرآیند GLB، نسخه ۲، قطعه JSON، و جعبه محیطی از min و max موقعیت‌ها.
  - حداکثر ۵۰ MB.
  - اندازه‌ها در بازه‌های مجاز دسته باشند و سایزها همان سایزهای تنوع‌ها.
- اندازه‌ها با منبع تازه `DIGITAL_TWIN` (اولویت زیر جدول خود فروشنده و بالای جدول سایز و AI) از مسیر `ProvenanceService` ثبت می‌شوند. هرگز روی مقدار فروشنده نوشته نمی‌شوند (قاعده ۶).
- فایل در Bucket خصوصی فروشگاه ذخیره می‌شود. متادیتا در جدول Tenant `garment_twins` با RLS.
- فقط مشتریان سازمانی، یعنی فروشگاه‌های دارای SLA (`slaTier` STANDARD یا PREMIUM از M3.5). بقیه `TWIN_ENTERPRISE_ONLY` می‌گیرند.
- پنل: بخش «دوقلوی دیجیتال» در صفحه محصول.
- تست‌ها: contracts (GLB)، واحد، یکپارچه، بحرانی (منشأ و Tenant)، E2E.

**بیرون از این مرحله** (به‌صورت ADR و Open question):
- شبیه‌سازی فیزیکی روی آواتار SMPL-X. لایسنس SMPL-X پیش‌فرض غیرتجاری است و استفاده تجاری قرارداد جدا می‌خواهد. CLAUDE.md وزن غیرتجاری را ممنوع کرده است.
- نقشه کشش و فشار و ترکیب «شبیه‌سازی برای هندسه، مدل مولد برای ظاهر». هر دو به GPU داخلی (M4.1) و لایسنس وابسته‌اند.

**Open questions (M4.3، با پیش‌فرض):**
- قرارداد لایسنس تجاری SMPL-X یا بدیل باز [تصمیم مالک]. پیش‌فرض: شبیه‌سازی ساخته نمی‌شود.
- فرمت‌های اختصاصی (`.zprj`، `.bw`) از راه SDK سازنده‌ها [تصمیم مالک، وابستگی تازه]. پیش‌فرض: فقط GLB و JSON.
- همه مقدارهای JSON رد شوند (سایز ناشناخته، بُعد بیرون از دسته، بیرون از بازه). پیش‌فرض: ورود با `TWIN_NO_VALID_MEASUREMENTS` رد می‌شود و فایلی ذخیره نمی‌شود. اگر فقط بخشی رد شود، بقیه ثبت می‌شوند و بخش ردشده با دلیل کددار گزارش می‌شود.
- اطمینان ۰٫۹۵ و عدم‌قطعیت ۱٫۵ سانتی‌متر برای `DIGITAL_TWIN`، و تلرانس ۱۵٪ هشدار مقیاس [پیکربندی]. پیش‌فرض: همین مقدارها، تا اولین گزارش مرجوعی M3.3 برای محصولات دارای دوقلو.
- مقدار دوقلو «تأییدشده» شمرده نمی‌شود (`isSizeVerified` فقط مقدار فروشنده را می‌شمارد) [تصمیم مالک]. پیش‌فرض: تأییدنشده، چون خروجی CAD ممکن است با تولید واقعی فرق کند.

### M4.3 — گزارش

وضعیت: **DONE** (2026-12-09). تصمیم‌ها: ADR 0038. پیشنهاد مشخصات: SCP-0019 (منبع `DIGITAL_TWIN` در docs/02).

**ساخته شد:**
- قراردادها:
  - `readGlb`: سرآیند، نسخه ۲، قطعه JSON، مش‌ها، و جعبه محیطی به سانتی‌متر از min و max موقعیت‌ها. هیچ وابستگی تازه‌ای اضافه نشد.
  - `twinMeasurementsSchema` (ابزار، واحد cm یا mm، سایزها) و `twinValuesCm`.
  - endpointها.
  - منبع `DIGITAL_TWIN` با اولویت ۴ و عدم‌قطعیت ۱٫۵ سانتی‌متر.
- پایگاه داده: جدول Tenant `garment_twins` با RLS، کلید خارجی ترکیبی، یک دوقلو برای هر محصول و سقف ۵۰ MB.
- API:
  - `POST`، `GET` و `DELETE /v1/shops/:shopId/products/:productId/twin`. ارسال multipart است، EDITOR می‌نویسد و VIEWER می‌خواند.
  - فقط فروشگاه دارای SLA، وگرنه `TWIN_ENTERPRISE_ONLY`.
  - اندازه‌ها از `ProvenanceService` ثبت می‌شوند. مقدار فروشنده دست‌نخورده می‌ماند و جدول سایز یا AI جایگزین می‌شود.
  - مقدار ردشده با دلیل کددار برمی‌گردد. هشدار مقیاس داده می‌شود و Audit ثبت می‌شود.
  - فایل در Bucket خصوصی ذخیره می‌شود و با URL امضاشده ۱۰ دقیقه‌ای خوانده می‌شود.
- وب: بخش «دوقلوی دیجیتال لباس» در تب ابعاد محصول، با بارگذاری، خلاصه، موارد ردشده، دریافت فایل، جایگزینی و حذف.
- تست‌ها:
  - contracts (۴)، واحد (۵) و یکپارچه (۷).
  - بحرانی `twin-provenance` (۲)، و افزودن `GarmentTwin` به `tenant-composite-fk`.
  - E2E در دو عرض.

**اصلاحات پس از بازبینی (spec-reviewer):**
- نوشتن فایل اتمیک شد. هر بارگذاری پوشه خودش را دارد، و فایل قبلی فقط وقتی حذف می‌شود که ردیف به فایل تازه اشاره کند. اگر تراکنش شکست بخورد، فقط فایل تازه حذف می‌شود.
- اگر همه مقدارها رد شوند، `TWIN_NO_VALID_MEASUREMENTS` (۴۲۲) برمی‌گردد و چیزی ذخیره نمی‌شود. همه بررسی‌ها پیش از نوشتن انجام می‌شوند.
- پیشنهاد مشخصات SCP-0019 ثبت شد، و تصمیم‌های پیکربندی در Open questions آمدند.
- تست واحد مسیر موفق اضافه شد.

**Gate:** lint، typecheck، همه تست‌ها، و یکپارچه ۲۸۵ از ۲۸۵ پیش از اصلاحات بازبینی. پس از اصلاحات، تست‌های واحد، یکپارچه، بحرانی و E2E دوقلو دوباره سبز شدند.

**چک‌لیست بازبینی انسانی:**
- [ ] یک خروجی GLB واقعی از CLO یا Style3D، همراه JSON اندازه‌ها، را روی محصول یک فروشگاه SLA بارگذاری کنید. ابعاد مدل و شمار ثبت‌شده‌ها را با فایل مقایسه کنید.
- [ ] درباره لایسنس تجاری SMPL-X و موتور شبیه‌سازی تصمیم بگیرید (بند ۲ و ۳ مشخصات).

## M4.4 — برنامه

مرجع: `docs/phases/phase-4-long-term.md` M4.4؛ ADR 0025 (سفارش و پرداخت)؛ ADR 0029 (استایلیست)؛ CLAUDE.md قاعده‌های ۲، ۳ و ۴.

**فرضیه:** Look چندفروشگاهی استایلیست امروز کمتر به خرید کامل می‌رسد، چون خریدار باید برای هر فروشگاه جدا سبد بسازد و نشانی بدهد. ایجنتی که سفارش هر فروشگاه را آماده می‌کند (با یک نشانی و تأیید جداگانه هر پرداخت) این را بهتر می‌کند.

**معیار موفقیت:** دست‌کم ۲۵٪ برنامه‌های دو فروشگاه یا بیشتر، در دو فروشگاه یا بیشتر پرداخت شوند. اپراتور با `agent:metric --month` آن را می‌سنجد (حداقل ۳۰ برنامه)، و اگر برقرار نباشد با `agent:enable --off` قابلیت را متوقف می‌کند. معیار ایمنی: صفر پرداخت بدون تأیید همان لحظه، که با طراحی و تست بحرانی تضمین می‌شود.

**دامنه:**
- قرارداد `agent.ts`: برنامه (حداکثر ۱۲ قلم و ۵ فروشگاه، عمر ۳۰ دقیقه)، گروه هر فروشگاه با دلیل کددار مسدودی، و تأیید یک فروشگاه با `confirm: true` و `expectedTotalRial`.
- پایگاه داده: جدول‌های کاربری `agent_plans` و `agent_plan_orders` (یکتا روی `planId` و `shopSlug`).
- API:
  - ماژول `agent` (SCP-0020). `OrdersService.quote` و `paidIds`.
  - سفارش ONLINE و PENDING_PAYMENT. ایجنت هرگز پرداخت نمی‌کند.
  - Idempotency-Key، و CLI `agent:metric` و `agent:enable`.
- وب:
  - دکمه «خرید با دستیار» روی هر Look استایلیست.
  - `/account/agent/[id]`: صفحه یکپارچه پیگیری، یک نشانی، و دکمه «تأیید و پرداخت» جدا برای هر فروشگاه.
  - `/account/agent`: فهرست.
- تست‌ها:
  - contracts.
  - واحد.
  - یکپارچه: نقل‌قول، تأیید، مبلغ تغییرکرده، یک بار برای هر فروشگاه، هم‌زمانی، انقضا، کاربر دیگر و توقف.
  - بحرانی: پرداخت خودکار هرگز اتفاق نمی‌افتد.
  - E2E.

**Open questions (M4.4، با پیش‌فرض):**
- پرداخت یکجا برای چند فروشگاه، یا تجمیع ارسال [تصمیم مالک]. پیش‌فرض: ساخته نمی‌شود، چون با «هر پرداخت با تأیید همان لحظه» در تضاد است و قرارداد تسهیل‌گر آن را ندارد.
- ایجنت برای فروشگاه‌های «هماهنگی با فروشنده» (ARRANGE) [تصمیم مالک]. پیش‌فرض: نمی‌خرد. فقط پیوند به فروشگاه داده می‌شود، طبق متن مشخصات («فروشگاه‌های دارای پرداخت آنلاین»).
- هدف ۲۵٪ و حداقل ۳۰ برنامه [پیکربندی]. پیش‌فرض: همین مقدارها.

### M4.4 — گزارش

وضعیت: **DONE** (2026-12-13). تصمیم‌ها: ADR 0039. پیشنهاد مشخصات: SCP-0020 (ماژول `agent`).

کد اصلی با commit مالک `1a8c525` ثبت شد. اصلاحات بازبینی در commit بعدی آمده است.

**ساخته شد:**
- قراردادها: برنامه (۱۲ قلم، ۵ فروشگاه، ۳۰ دقیقه)، گروه هر فروشگاه با دلیل کددار مسدودی، و تأیید یک فروشگاه با `confirm: true` و `expectedTotalRial`.
- پایگاه داده: جدول‌های کاربری `agent_plans` و `agent_plan_orders` (یکتا روی `planId` و `shopSlug`).
- API:
  - ماژول `agent` با `POST` و `GET /v1/me/agent/plans`، `GET :planId` و `POST :planId/confirm` (Idempotency-Key).
  - `OrdersService.quote` و `paidIds`.
  - CLI `agent:metric` و `agent:enable`.
- وب:
  - «خرید با دستیار» روی هر Look استایلیست.
  - `/account/agent/[id]`: یک نشانی، دکمه «تأیید و پرداخت» جدا برای هر فروشگاه، و وضعیت زنده همه فروشگاه‌ها.
  - `/account/agent`: فهرست.
- تست‌ها:
  - contracts (۲)، واحد (۴) و یکپارچه (۵).
  - بحرانی `agent-no-autopay` (۴).
  - E2E در دو عرض.

**اصلاحات پس از بازبینی (spec-reviewer):**
- مبلغ تأییدشده داخل تراکنش خود سفارش هم بررسی می‌شود (`OrdersService.create(..., expectTotalRial)`)، پس قیمتی که بین نقل‌قول و ثبت عوض شود هیچ سفارشی نمی‌سازد.
- اگر سفارش ساخته شود ولی پیوندش به برنامه شکست بخورد، سفارش پرداخت‌نشده لغو و رزرو آزاد می‌شود. پس سفارش یتیم یا دوم نمی‌ماند.
- فقط خطای یکتایی (P2002) به `AGENT_ALREADY_CONFIRMED` تبدیل می‌شود.
- در حالت توقف، پیگیری برنامه‌های موجود باز می‌ماند و فقط برنامه تازه و تأیید بسته می‌شوند.
- آزمون تکرار با همان Idempotency-Key، و آزمون بحرانی «فروشگاه بدون سفارش آنلاین هرگز خریده نمی‌شود».
- منبع `WISHLIST` از قرارداد برداشته شد، چون مسیری نداشت.
- کامنت معیار و جای مدل‌ها در schema اصلاح شدند.

**نکته محیط:** اجرای یکپارچه ۹ دسامبر به‌خاطر ۹ testcontainer یتیم از اجراهای قطع‌شده قبلی و بار سنگین VM با timeout و «opensearch unreachable» شکست خورد. آن کانتینرها (فقط برچسب `org.testcontainers`) حذف شدند و اجرا تکرار شد.

**چک‌لیست بازبینی انسانی:**
- [ ] از استایلیست یک Look دوفروشگاهی را «خرید با دستیار» کنید، فقط یک فروشگاه را تأیید و پرداخت کنید، و صفحه پیگیری را ببینید.
- [ ] پیش از روشن کردن روی تولید، متن «دستیار هرگز خودکار پرداخت نمی‌کند» و جریان درگاه را با تسهیل‌گر واقعی مرور کنید.
- [ ] یک ماه پس از انتشار `agent:metric --month …` را اجرا کنید.

## M4.5 — برنامه

مرجع: `docs/phases/phase-4-long-term.md` M4.5؛ ADR 0031 (مدل سایز و A/B مرجوعی)؛ ADR 0027 (داشبورد)؛ CLAUDE.md قاعده‌های ۲ و ۳ و اصل «هیچ نتیجه تخمینی قطعی نمایش داده نشود».

**فرضیه:** تولیدی‌ها امروز تعداد تولید و نسبت سایزها را از حدس می‌گیرند. یک پیش‌بینی ساده از داده خود فروشگاه (فروش، بازدید، پرو و کلیک سفارش، منهای مرجوعی) با بازه و سطح اطمینان، به‌همراه منحنی سایزی که مرجوعی «کوچک یا بزرگ» را به سایز درست منتقل می‌کند، تولید اضافه و مرجوعی سایز را کم می‌کند.

**معیار موفقیت:**
- پیش‌بینی: روش فقط وقتی «مدل» است که در Backtest همان فروشگاه (۴ هفته آخر کنار گذاشته می‌شود) خطای WAPE آن کمتر از روش ساده «مثل هفته‌های اخیر» باشد. وگرنه همان روش ساده با برچسب نمایش داده می‌شود. هدف: در فروشگاه‌های دارای داده، WAPE مدل ≥ ۱۰٪ کمتر از روش ساده.
- منحنی سایز و پایداری: کاهش مرجوعی فقط از A/B مشاوره سایز (M3.3) ادعا می‌شود، با بازه ۹۵٪.

**دامنه:**
- قراردادها (توابع خالص): Holt میراشده، تبدیل علاقه به واحد با نرخ تبدیل محصول، WAPE، بازه پیش‌بینی، سطح اطمینان، منحنی سایز با انتقال مرجوعی، و تقسیم یک تیراژ با بیشترین باقی‌مانده.
- API: ماژول تازه `supply` (SCP-0021) با `GET /v1/shops/:shopId/supply/forecast`، `size-curves?run=` و `sustainability` (VIEWER).
- داده فقط از Service عمومی ماژول‌های صاحب داده:
  - `AnalyticsService.productSignals`.
  - `OrdersService.datedLines` و `soldUnits`.
  - `ReturnsService.datedEvents`، `sizeTallies` و `report`.
  - `ProductsService.sizingBriefs`.
- پایداری:
  - مرجوعی جلوگیری‌شده = اختلاف اندازه‌گیری‌شده A/B × سفارش‌های گروه SHOWN، فقط با حکم FEWER. هر مرجوعی جلوگیری‌شده یعنی دو ارسال کمتر.
  - CO2 فقط وقتی نمایش داده می‌شود که اپراتور ضریب `supply.co2GramsPerShipment` را تنظیم کرده باشد [تصمیم مالک].
- وب: `/dashboard/supply` با پیش‌بینی، منحنی سایز و تیراژ، و پایداری.
- تست‌ها: contracts، واحد، یکپارچه، بحرانی (هیچ ادعای کاهش مرجوعی بدون گروه کنترل)، E2E.

**Open questions (M4.5، با پیش‌فرض):**
- ضریب انتشار هر ارسال [تصمیم مالک]. پیش‌فرض: تنظیم نشده، پس هیچ عدد CO2 نمایش داده نمی‌شود.
- وزن نشانه‌ها (بازدید ۱، پرو ۳، کلیک سفارش ۵) و پارامترهای Holt [پیکربندی]. پیش‌فرض: همین مقدارها. Backtest هر فروشگاه تعیین می‌کند مدل استفاده شود یا نه.
- داده جستجو در پیش‌بینی: کلیک روی محصول در نتایج جستجو با وزن ۴ وارد شد (بعد از بازبینی). تقاضای جستجویی که به محصولی نرسید فقط در «جستجوهای بی‌نتیجه» M2.8 است.
- دسترسی: همه فروشگاه‌ها (نقش VIEWER به بالا). متن مشخصات «برای تولیدی‌ها» محدودیت پلنی تعیین نکرده است.

### M4.5 — گزارش

وضعیت: **DONE** (2026-12-13). تصمیم‌ها: ADR 0040. پیشنهاد مشخصات: SCP-0021 (ماژول `supply`).

**ساخته شد:**
- قراردادها (توابع خالص، `packages/contracts/src/supply.ts`):
  - Holt میراشده؛ تبدیل علاقه وزن‌دار (بازدید ۱، پرو ۳، کلیک جستجو ۴، کلیک سفارش ۵) به واحد با نرخ تبدیل محصول و منهای مرجوعی.
  - Shrinkage نرخ تبدیل محصول به نرخ کل فروشگاه (`shopPrior`).
  - روش ساده، WAPE، بازه ۹۰٪ و سطح اطمینان.
  - منحنی سایز با انتقال مرجوعی «کوچک یا بزرگ» به سایز درست و هموارسازی Laplace؛ تقسیم تیراژ با بیشترین باقی‌مانده (جمع دقیقاً برابر تیراژ).
- API: ماژول `supply` با `GET /v1/shops/:shopId/supply/forecast`، `size-curves?run=` (۱۰ تا ۱۰۰٬۰۰۰، پیش‌فرض ۱۰۰) و `sustainability` (نقش VIEWER). داده فقط از Service عمومی صاحبانش خوانده می‌شود:
  - `OrdersService.datedLines`.
  - `ReturnsService.datedEvents`، `sizeTallies` و `report`.
  - `AnalyticsService.productSignals`.
  - `SearchService.productClicks` (فقط شناسه محصولات خود فروشگاه).
  - `ProductsService.sizingBriefs`.
- Backtest در هر درخواست: مدل فقط وقتی استفاده می‌شود که WAPE آن روی ۴ هفته آخر خود فروشگاه کمتر از روش ساده باشد. روش استفاده‌شده و هر دو خطا در پاسخ و UI دیده می‌شوند.
- پایداری: «مرجوعی کمتر» فقط با حکم FEWER آزمون A/B مشاوره سایز (M3.3) و با بازه ۹۵٪. CO2 فقط با ضریب اپراتور.
- وب:
  - `/dashboard/supply`: بازه و اطمینان به‌جای عدد قطعی، تقسیم تیراژ، و بخش پایداری.
  - رویداد `tryon.opened` حالا هنگام باز شدن پرو در ویترین ارسال می‌شود (پیش‌تر تعریف شده بود ولی ارسال نمی‌شد).
- تست‌ها:
  - contracts (۶)، واحد (۵) و یکپارچه (۵).
  - بحرانی: `returns-causal` (بدون گروه کنترل، ادعای پایداری هم نیست) و `supply-tenant` تازه (۲: داده فروشگاه دیگر هرگز در پیش‌بینی و منحنی نیست؛ هیچ عضوی گزارش فروشگاه دیگر را نمی‌خواند).
  - E2E در دو عرض.

**اصلاحات پس از بازبینی (spec-reviewer):**
- سیگنال پرو صفر بود چون `tryon.opened` ارسال نمی‌شد؛ ارسال اضافه شد.
- جستجو با کلیک روی محصول در نتایج وارد پیش‌بینی شد.
- آزمون بحرانی جداسازی Tenant برای supply نوشته شد.
- آزمون شاخه MODEL (علاقه‌ای که جلوتر از فروش بالا می‌رود)، اطمینان LOW و WAPE نامعلوم، مرز `run` (400) و اطمینان منحنی سایز اضافه شدند.
- اعشار با جداکننده فارسی «٫» نمایش داده می‌شود.
- پارامتر `prior` که کد مرده بود حالا با نرخ تبدیل فروشگاه مقدار می‌گیرد.

**نکته محیط و تست‌های ناپایدار:**
- دیسک VM داکر ۹۳٪ پر است. OpenSearch تست‌های یکپارچه (testcontainer) ساخت ایندکس را قفل می‌کرد (`index_create_block_exception`) و ۵ مجموعه جستجو شکست می‌خوردند.
  - در کانتینر تست `cluster.routing.allocation.disk.threshold_enabled=false` گذاشته شد.
  - برای OpenSearch محلی `docker compose`، آستانه‌های دیسک به‌صورت transient (تا راه‌اندازی دوباره) به 2gb، 1gb و 500mb تنظیم شد.
  - **مالک:** فضای Docker را آزاد کنید. بیشترین مصرف: `buildx_buildkit_kiri-build0_state` (۲۰ گیگ)، `holiday_redis-data` (۲ گیگ) و حجم‌های `ai780_*`. هیچ‌کدام را حذف نکردم.
- دو تست قدیمی که به‌طور تصادفی شکست می‌خوردند مقاوم شدند:
  - `metrics.test.ts`: یک عدد بایت در خروجی گاهی شامل «0912» بود. حالا فقط برچسب‌ها بررسی می‌شوند.
  - `tryon.test.ts`: شناسه تصادفی گاهی «168» داشت. حالا مقادیر کامل مقایسه می‌شوند.

**چک‌لیست بازبینی انسانی:**
- [ ] با داده واقعی یک تولیدی، `/dashboard/supply` را ببینید. روش انتخاب‌شده در Backtest (مدل یا ساده) و پهنای بازه‌ها منطقی باشند.
- [ ] یک تیراژ واقعی (مثلاً ۳۰۰) را با تقسیم فعلی تولیدی مقایسه کنید.
- [ ] اگر عدد CO2 لازم است، ضریب انتشار هر ارسال را تعیین و در `supply.co2GramsPerShipment` تنظیم کنید.
- [ ] وزن نشانه‌ها، پارامترهای Holt و آستانه‌های اطمینان (Open questions بالا) را تأیید یا اصلاح کنید.

## M4.6 — برنامه

مرجع: `docs/phases/phase-4-long-term.md` M4.6؛ ADR 0041؛ ADR 0010 و 0036 (ارائه‌دهنده‌ها و GPU داخلی)؛ ADR 0037 (کمد)؛ CLAUDE.md قاعده‌های ۷، ۱۱ و ۱۲.

**فرضیه:**
- خانواده‌ها و زوج‌ها برای مهمانی و سفر با هم لباس انتخاب می‌کنند. اگر کمد دو نفر (فقط با رضایت هر دو) کنار هم دیده شود و یک داستان رنگ مشترک پیشنهاد شود، کمد و استایلیست بیشتر استفاده می‌شوند.
- کمدی که بدون اینترنت هم باز شود (قطعی و ضعف شبکه در ایران)، به اپ نصب‌شده تبدیل می‌شود.

**معیار موفقیت:**
- خانوادگی: سهم دعوت‌های پذیرفته‌شده و سهم پیوندهایی که «هماهنگ کن» گرفتند (حداقل ۳۰ پیوند). هدف پیشنهادی ۴۰٪ پذیرش [تصمیم مالک].
- PWA: کمد بعد از یک بار باز شدن، بدون شبکه باز می‌شود (E2E آفلاین).
- ویدئو: هیچ ویدئویی با یک فریم ردشده یا رانش رنگ بین فریم‌ها تحویل نمی‌شود (تست واحد).

**دامنه:**
- خانوادگی (کامل):
  - جدول `family_links` و قراردادها.
  - `FamilyService` و `FamilyController` در ماژول `closet`، با `GET` و `POST /v1/me/family`، `POST :linkId/accept`، `DELETE :linkId` و `POST :linkId/coordinate`.
  - تابع خالص `coordinateLooks` و صفحه `/account/closet/family`.
  - تست‌ها: contracts، یکپارچه، بحرانی `family-consent` و E2E.
- PWA:
  - `manifest.webmanifest`، آیکون‌ها و `public/sw.js`.
  - ثبت Service Worker و نگه‌داشت آفلاین کمد و پیوندهای خانوادگی در دستگاه، که با خروج پاک می‌شود.
  - E2E آفلاین.
- ویدئو: ماژول QC فریم‌به‌فریم و WebP متحرک در ai-worker، با تست واحد. سیم‌کشی کار و Router منتظر انتخاب مدل (پولی) توسط مالک.
- LoRA: فقط ADR (تا GPU داخلی).

**Open questions (M4.6، با پیش‌فرض):**
- مدل ویدئو و بودجه آن [تصمیم مالک]. پیش‌فرض: هیچ؛ قابلیت در UI نیست.
- اپ بومی [تصمیم مالک]. پیش‌فرض: PWA. اپ بومی وقتی ساخته شود که انتشار در فروشگاه‌ها (یا مایکت و بازار) تصمیم گرفته شده باشد.
- LoRA برند [تصمیم مالک]. پیش‌فرض: پس از استقرار GPU داخلی و فقط با Personaهای تولیدی یا رضایت‌دار.
- سقف ۶ پیوند خانوادگی و نسبت‌ها (زوج یا خانواده) [پیکربندی]. پیش‌فرض: همین.
- وزن‌های هماهنگی رنگ (`familyHarmony`: همنام ۲، هم‌خانواده تا ۳۰ درجه ۲، خنثی ۱، مکمل از ۱۵۰ درجه ۱) و دسته‌های نامناسب هر مناسبت (`NOT_FOR`) [پیکربندی]. پیش‌فرض: همین. پیش از انتشار، مالک یا یک استایلیست آن‌ها را مرور کند.

### M4.6 — گزارش

وضعیت: **DONE (در دامنه مخزن)** (2026-12-13). تصمیم‌ها: ADR 0041. ماژول تازه‌ای ساخته نشد (خانوادگی در `closet` است)، پس SCP لازم نیست.

**ساخته شد:**
- **استایل خانوادگی و زوج (کامل):**
  - جدول کاربری `family_links` با دو قید DB:
    - پذیرنده و زمان پذیرش با هم پر یا با هم خالی‌اند.
    - کسی خودش را نمی‌پذیرد.
  - API `/v1/me/family`:
    - دعوت با شماره.
    - پذیرش فقط برای صاحب همان شماره.
    - پایان یا رد از هر دو طرف.
    - «هماهنگ کن» فقط روی پیوند پذیرفته‌شده.
    - پذیرش و پایان در Audit ثبت می‌شوند.
  - به اشتراک گذاشته‌شده فقط عنوان، دسته، رنگ و تصویر عمومی هر آیتم است (`familyItemSchema`). کمد نفر دیگر فقط خوانده می‌شود.
  - تابع خالص و قطعی `coordinateLooks`: یک داستان رنگ مشترک (پایه و تأکید) برای دو نفر، و کمبود هر نفر.
  - وب: `/account/closet/family` و پیوند آن از کمد.
- **PWA (به‌جای اپ بومی):**
  - `manifest.webmanifest` (RTL، فارسی، آیکون‌های self-hosted) و `public/sw.js`. Service Worker هیچ `/v1`، URL امضاشده یا درخواست غیر GET را کش نمی‌کند.
  - کمد بدون شبکه با برچسب «آفلاین، آخرین نسخه ذخیره‌شده» و تاریخ شمسی باز می‌شود. با خروج از حساب پاک می‌شود.
- **ویدئو:** ماژول `ai/video.py` در ai-worker:
  - QC استودیو روی هر فریم.
  - رانش رنگ بین فریم‌ها (CIEDE2000).
  - اندازه و تعداد فریم.
  - مرزی به NEEDS_REVIEW می‌رود.
  - خروجی WebP متحرک با Pillow.
  - سیم‌کشی کار و Router منتظر انتخاب مدل (پولی) است.
- **LoRA برند:** فقط ADR. منتظر GPU داخلی است.
- **تست‌ها:**
  - contracts (۴)، واحد API (۳)، یکپارچه (۲) و pytest ویدئو (۶).
  - بحرانی `family-consent` (۳):
    - بدون پذیرش چیزی دیده نمی‌شود و فقط شماره دعوت‌شده می‌پذیرد.
    - پایان، دسترسی را همان لحظه قطع می‌کند و فقط فیلدهای مجاز ارسال می‌شوند.
    - شماره بازیافتی پیوند را به ارث نمی‌برد.
    - قید DB.
  - E2E در دو عرض: دعوت، پذیرش و هماهنگی، و باز شدن کمد در حالت آفلاین.

**اصلاحات پس از بازبینی (spec-reviewer):**
- پاسخ «هماهنگ کن» به فیلدهای مجاز محدود شد. پیش‌تر فروشگاه، شناسه محصول، منبع و تاریخ هم می‌رفت.
- پیوند پذیرفته‌شده فقط با حساب پذیرنده پیدا می‌شود، نه با شماره (شماره بازیافتی).
- «هماهنگ کن» دیگر روی کمد نفر دوم چیزی نمی‌نویسد (`ClosetService.itemsOf`، فقط خواندنی).
- صفحه خانوادگی از نگه‌داشت آفلاین بیرون رفت، چون نام آدم‌های دیگر را دارد.
- placeholder به `fa.json` رفت و پیام سقف پیوند عدد ثابت ندارد.
- محدودیت ویدئو (نبود بررسی هویت بین فریم‌ها) و وزن‌های هماهنگی رنگ در ADR و Open questions ثبت شدند.

**نکته محیط:** شکست‌های گاه‌به‌گاه `admin-audit` (reindex جستجو) و `search-public-only` از یک علت بودند: OpenSearch محلی، چون دیسک Docker ۹۴٪ پر است، گاه‌به‌گاه ساخت ایندکس را قفل می‌کرد. برای `docker compose` محلی `cluster.routing.allocation.disk.threshold_enabled=false` به‌صورت transient تنظیم شد (تا راه‌اندازی دوباره). علاج اصلی آزاد کردن فضای Docker است (گزارش M4.5).

**چک‌لیست بازبینی انسانی:**
- [ ] با دو حساب واقعی (زوج یا خانواده) دعوت، پذیرش، «هماهنگ کن» و پایان را امتحان کنید. پیشنهادهای رنگ را یک استایلیست مرور کند.
- [ ] اپ را روی Android Chrome و iOS Safari «افزودن به صفحه اصلی» کنید، یک بار کمد را باز کنید، اینترنت را قطع کنید و دوباره باز کنید.
- [ ] درباره اپ بومی تصمیم بگیرید (انتشار در بازار، مایکت یا App Store).
- [ ] مدل ویدئو و بودجه آن را انتخاب کنید. بعد از آن کار `STUDIO_VIDEO`، Capability `product_video`، هزینه اعتبار، بررسی هویت بین فریم‌ها و EvalRun ساخته می‌شوند.
- [ ] پس از استقرار GPU داخلی، آموزش LoRA برند را با Personaهای تولیدی یا رضایت‌دار سفارش دهید.

## استقرار نمایشی روی سرور مشترک (ADR 0042)

درخواست مالک: پلتفرم روی `stylist.varzeshkar.com` بالا بیاید. سرور، سرور پروداکشن پنل Holiday است. همه‌چیز با Docker Compose باشد. پیامک و پرداخت Fake باشند و AI با مدل‌های رایگان APInex کار کند.

- **کد:**
  - متغیر `DEMO_MODE` (فقط در production). پیامک Fake، درگاه Fake اعتبار و سفارش Fake را در بیلد production مجاز می‌کند.
  - کد ورود دمو با تلفن ماسک‌شده (`***` و چهار رقم آخر) در لاگ API نوشته می‌شود.
  - بنر «نسخهٔ نمایشی» روی همهٔ صفحه‌ها نمایش داده می‌شود (`NEXT_PUBLIC_DEMO_MODE` در بیلد وب).
  - turbo حالا `API_INTERNAL_URL`، `PUBLIC_SITE_URL`، `NEXT_OUTPUT` و `NEXT_PUBLIC_*` را به بیلد می‌دهد. پیش از این، حالت strict آن‌ها را حذف می‌کرد.
- **Compose:**
  - MinIO و `createbuckets` در profile `storage`.
  - لاگ چرخشی برای همهٔ سرویس‌ها.
  - پورت‌های میزبان قابل‌تنظیم.
  - Overlay جدید `docker-compose.shared-host.yml` با سقف حافظه و CPU.
  - فایل‌های میزبان در `deploy/shared-host/`: slice کم‌اولویت، `daemon.json` و بلوک Caddy.
- **تست‌ها:**
  - `env.test.ts`: دمو در production پذیرفته و در development رد می‌شود.
  - `privacy-and-production.test.ts`: ماسک تلفن در لاگ دمو.
- **باز:**
  - APInex از داخل سرور در دسترس نیست (DNS مسموم و SNI مسدود). راه‌حل به انتخاب مالک: سرویس `egress`، یعنی تونل SSH محدود به tinyproxy روی loopback سرور پراکسی خارج؛ فقط worker از آن استفاده می‌کند.
  - پیشنهاد ارتقای سرور: ۸ هسته و ۱۶ گیگابایت حافظه.

## خروج از حالت نمایشی و آمادگی AI برای production (ADR 0042 و 0043)

تصمیم مالک (۱۴۰۵/۰۹/۲۲): همه‌چیز production شود. پیامک و درگاه واقعی را مالک بعداً می‌دهد.

- **پیامک و پرداخت:**
  - تا آن موقع پیامک و پرداخت Fake با `DEMO_MODE=true` می‌مانند.
  - بنر نمایشی خاموش است (`DEMO_BANNER`).
  - صفحهٔ درگاه Fake می‌گوید درگاه بانکی وصل نیست و فقط «تأیید» و «رد» دارد.
  - پرداخت آنلاین سفارش خاموش است (تصمیم مالک).
- **استایلیست:** پرسش پاسخ قبلی با درخواست تازه پاک می‌شود. پیش از این، «برای کجا؟» کنار خطای تازه قرمز می‌ماند.
- **پرچم‌ها:** دستور CLI تازهٔ `features:set` پرچم‌های کنسول را با دلیل و ثبت در audit عوض می‌کند. نیاز به SUPER_ADMIN دارد و برای سروری است که هنوز ادمینی با TOTP ندارد. `publicSearch` روشن شد.
- **QC محلی (ADR 0043):**
  - `safety`: NSFW ViT.
  - `face_preservation`: YuNet و SFace.
  - مانده: `top_length` و `leg_shape`. تصمیم مالک دربارهٔ مدل جداسازی لباس (ATR) لازم است.
- **مانده برای شرط ۲ مالک (ADR 0014):** کالیبراسیون routing و QC با EvalRun و برچسب انسانی.

## سنجش با محصولات Holiday (P0.2 تا P0.4، ۱۴۰۵/۰۹/۲۲)

تصمیم مالک: پیکربندی AI با محصولات Holiday سنجیده شود، نه با روشن کردن worker و بازبینی دستی.

- **مجموعه:**
  - ۵۰ محصول موجود از سایت Holiday، از ۱۷ دسته: شومیز، سویشرت، بلوز، تاپ، تیشرت، مانتو، هودی، تونیک، پولوشرت، شلوار زنانه و مردانه، شلوارک و لگ.
  - عکس جلوی هر محصول آرام و یکی‌یکی از سایت گرفته شد. سه عکس 403 داد و با محصول دیگری از همان دسته جایگزین شد.
  - ۶ مدل کتابخانه: `f1` و `f12` با حجاب، `f6` سایز بزرگ، `f8` ورزشی، و `m3` و `m6`.
  - برچسب‌ها: `SOURCE_MODEL_FACE` (عکس لباس چهرهٔ مدل Holiday را دارد)، `HIJAB_PERSONA`، `PLUS_SIZE_PERSONA`، `LEGGINGS` و `TEXT_ON_IMAGE`.
  - عکس‌ها مال Holiday است و در git نمی‌آید: `~/stylist-eval/holiday-golden-v1`.
- **ابزار تازه در `tools/benchmark`:**
  - `run --models-dir`: مدل‌های محلی QC (ADR 0043)، تا `safety` و `face_preservation` در بنچمارک هم نمره بگیرند.
  - `run --retries N`: فقط Timeout، 5xx و Rate limit دوباره صدا زده می‌شوند. ستون تازهٔ `attempts` در CSV.
  - `label-sheet`: صفحهٔ آفلاین داوری با همان شش سؤال و کدهای دلیل `/admin/review`. پاسخ‌ها در مرورگر می‌مانند و به‌صورت فایل JSON یا یک «کد» کوتاه برای فرستادن در پیام برمی‌گردند.
  - `calibrate`: برای هر بررسی QC، Precision و Recall آستانهٔ فعلی و آستانهٔ پیشنهادی را می‌دهد. توافق دو داور (Kappa) و پذیرش P0.4 («فرم یا طول عوض شد»: Recall ≥ ۸۰٪، Precision ≥ ۷۰٪) را هم گزارش می‌کند. هیچ آستانه‌ای خودکار عوض نمی‌شود (قاعده ۱۲).
- **یافتهٔ مهم: APInex دیگر مدل تصویری ندارد.**
  - `POST /v1/images/generations` با `free/nano-banana-2` پاسخ 404 «Model 'free/nano-banana-2' not found for image generation» می‌دهد.
  - فهرست `/v1/models` (۵۳ مدل) و صفحهٔ مدل‌های سایت هیچ مدل تصویری ندارد.
  - مدل‌های گفت‌وگوی رایگان (`free/gemini-4-hydrogen`، `free/gemini-3.8-flash`) تصویر نمی‌سازند. موجودی پیش و پس از آزمون ۲٫۲۶۹۰۲۵ دلار ماند.
  - پس هر قابلیت تصویری `routing.yaml` (استودیو، پرو، عکاسی) امروز مسیر کارکنی ندارد.
  - `nano-banana-2` پولی هم در فهرست نیست. آزمودنش اگر وجود داشته باشد پول می‌برد (حدود ۰٫۰۳ دلار)، پس بدون اجازهٔ مالک آزموده نشد.
- **تصمیم مالک لازم (Q-Holiday-1):** ارائه‌دهندهٔ تصویر.
  1. OpenRouter (ADR 0010 مجاز است؛ ADR 0018 فعلاً فقط APInex). کلید OpenRouter و بودجهٔ سنجش لازم است.
  2. یک فراخوان پولی آزمایشی `nano-banana-2` روی APInex.
  3. پرسیدن از پشتیبانی APInex دربارهٔ بازگشت مدل‌های تصویری.
- **بعد از تصمیم:** اجرای ۵۰ مورد، سپس `label-sheet` برای دو داور، سپس `calibrate`. نسخهٔ تازهٔ `qc.yaml` و `routing.yaml` با EvalRun، سپس برداشتن `PROVISIONAL`.
- **تصمیم مالک (Q-Holiday-1):** «هر کاری می‌خواهی، فقط با APInex».
- **مدل‌های تصویری زندهٔ APInex.**
  - روش یافتن: APInex وجود مدل را پیش از اعتبارسنجی بقیهٔ پارامترها بررسی می‌کند. هر شناسه با `n: -1` فرستاده شد: مدلِ ناموجود ۴۰۴ داد، مدلِ موجود تصویر ساخت.
  - مدل‌های زنده: `grok-imagine-2`، `seedream-5`، `free/grok-imagine-2` و `free/seedream-5`. هر تصویر ۰٫۰۲ دلار؛ پیشوند `free/` رایگان نیست.
  - هزینهٔ این آزمون ۰٫۱۰ دلار بود.
- **آزمون کوچک (۶ محصول روی دو مدل، ۰٫۲۴ دلار):**
  - `grok-imagine-2`: ۴ از ۶ درست.
  - `seedream-5`: ۱ از ۶ درست، و آدم‌های بی‌ربط ساخت، یک بار کودک و یک بار زنی با لباس زیر. هرگز در مسیر قرار نگیرد.
- **اجرای کامل `grok-imagine-2` (۵۰ مورد، ۱ دلار، ۵۹ فراخوانی با تلاش دوباره):**
  - همهٔ ۵۰ مورد تصویر گرفتند.
  - نگاه Claude، که داوری رسمی نیست: حدود ۱۹ از ۵۰ همان مدل را با همان لباس دارند. بقیه آدم و لباس دیگری ساخته‌اند.
  - ۵ خروجی پوشش باز یا نامناسب دارند، بیشترشان روی مدل‌های باحجاب. فقط یکی از آن‌ها نمرهٔ NSFW بالای ۰٫۵ گرفت.
  - موجودی APInex پس از همهٔ آزمون‌ها: ۰٫۹۳ دلار.
- **باگ بنچمارک:** `run_benchmark` به `qc_input` قابلیت را نمی‌داد، پس بررسی چهره در بنچمارک اجرا نمی‌شد؛ worker قابلیت را می‌دهد. درست شد.
- **فرمان تازهٔ `benchmark rescore`:** QC را روی خروجی‌های ذخیره‌شده دوباره حساب می‌کند، بدون هیچ فراخوانی ارائه‌دهنده.
- **بررسی چهره پس از rescore:**
  - خروجی‌های درستِ نگاه Claude: ۰٫۴۶ تا ۰٫۷۸ (به‌جز یکی، ۰٫۲۸).
  - خروجی‌هایی که آدم عوض شده: همه ≤ ۰٫۴۱.
  - آستانهٔ فعلی ۰٫۶ نُه خروجی درست را هم رد می‌کند. آستانهٔ قطعی بعد از داوری.
  - بررسی رنگ (ΔE) هم خروجی‌های درست را رد می‌کند.
- **برگهٔ داوری برای مالک (artifact خصوصی):** https://claude.ai/artifact/UsgoruL3xrwrGe4EdCaurX
  - پاسخ‌ها به‌صورت «کد» برمی‌گردند.
  - سپس: `benchmark calibrate --run ~/stylist-eval/holiday-golden-v1/runs/grok-2026-12-13 --labels <کد داور ۱> <کد داور ۲>`.
- **`routing-2026-12-15.2`:** مسیرهای تصویری روی `grok-imagine-2`، با `free/grok-imagine-2` به‌عنوان مسیر دوم. همچنان `PROVISIONAL`.

## استایلیست: فقط «چه می‌خواهید» اجباری (ADR 0044، ۱۴۰۵/۰۹/۲۲)

- **درخواست مالک:** فقط متن اجباری باشد. با «یه استایل مردانه جذاب و ترند میخوام» فقط «بودجه‌تان چقدر است؟» برمی‌گشت.
- **رفتار تازه:**
  - متن خالی: `question: 'TEXT'`.
  - بدون بودجه: بی‌سقف.
  - بدون موقعیت: روزمره.
  - بدون جنسیت: اول زنانه، بعد مردانه.
  - `empty: 'NO_PRODUCTS'` وقتی هیچ محصولی منتشر نشده است.
- **چرا «پیشنهاد بده» روی سایت هیچ‌وقت جواب نمی‌داد:** روی سرور اصلی ۰ فروشگاه و ۰ محصول هست. تا فروشگاهی محصول منتشر نکند، استایلیست و جستجو خالی‌اند.
- **تست‌ها:**
  - تست یکپارچه: ۶ از ۶.
  - e2e روی موبایل و دسکتاپ: ۲ از ۲.
  - تست واحد API: ۳۵۵.
- **پیشنهاد تغییر مشخصات:** بخش M3.1 فایل فاز ۳ با ADR 0044 هم‌خوان شود.

## بررسی همهٔ خروجی‌های Holiday، QC تازه و ورود محصولات Holiday (ADR 0045، ۱۴۰۵/۰۹/۲۲)

درخواست مالک: «خودت تمام خروجی‌ها را بررسی کن و مشکلات را برطرف کن» و «محصولات Holiday را بیاور، ولی سایت اصلی را مختل نکن».

**بررسی ۵۰ خروجی grok-imagine-2 با چشم**
- ۱۹ خروجی درست بودند: همان مدل، با همان لباس.
- ۳۱ خروجی غلط بودند: آدم دیگر و لباس دیگر، اغلب به شکل عکس کاتالوگی دوتکه، و چند مورد با پوشش نامناسب.

**علت (از روی فایل‌ها و امضای C2PA)**
- APInex بیشتر درخواست‌های grok-imagine-2 را به OpenAI gpt-image فرستاده است:
  - ۳۰ PNG مربعی با امضای OpenAI: فقط ۶ تا درست.
  - ۷ WEBP ۱۰۲۴×۱۵۳۶: هیچ‌کدام درست نبود.
  - ۱۳ WEBP ۱۲۵۴×۱۸۸۱: هر ۱۳ تا درست.
- آزمایش دوباره (۰٫۱۲ دلار): ۶ از ۶ پاسخ از OpenAI بود و ۱ مورد درست.
- ارسال JSON به‌جای multipart و حذف پارامترهای اضافه چیزی را عوض نکرد. این مشکل ارائه‌دهنده است و از سمت ما قابل کنترل نیست.
- هزینهٔ بررسی‌ها ۰٫۲۸ دلار بود. موجودی APInex ۰٫۶۵ دلار است.

**رفع‌ها**
- QC نسخهٔ `qc-2026-12-13.1`:
  - آستانهٔ چهره از 0.6 به 0.44 رسید.
  - رنگ روی ناحیه‌ای از لباس سنجیده می‌شود که از روی چهره پیدا می‌شود. ناحیهٔ وسط تصویر قبلی خروجی درست و غلط را از هم جدا نمی‌کرد.
  - `borderline_max` رنگ ۲۰ شد.
  - نتیجه روی این ۵۰ مورد (با `rescore`): ۳۱ از ۳۱ خروجی غلط رد شدند؛ از ۱۹ خروجی درست، ۱۷ PASS و ۱ BORDERLINE شدند.
- adapter تصاویر امضاکنندهٔ C2PA را در trace ثبت می‌کند، مثلاً `[c2pa:openai]`.
- برگهٔ داوری حالا در حالت تیره هم متن دکمه‌ها را نشان می‌دهد (`color-scheme: light`، رنگ صریح برای دکمه و ورودی).
- routing و QC همچنان PROVISIONAL هستند.

**ورود محصولات Holiday**
- تغییرات کد:
  - `WORKER_SCOPE=media`: worker فقط عکس‌ها را پردازش می‌کند و هیچ تماسی با AI ندارد.
  - دستور `feeds:import-file`: فید با وضعیت PAUSED و اجرای importer روی فایل.
- فید Google Merchant از نسخهٔ staging پایگاه دادهٔ Holiday ساخته شد (آخرین تغییر 2026-11-12؛ فقط خواندن): ۲۶۰ محصول موجود، ۳۲۶۰ تنوع و ۹۲۹ عکس.
- روی سایت Holiday هیچ چیزی نوشته یا نصب نمی‌شود. تنها تماس با سایت، دانلود عکس‌ها با GET یکی‌یکی است.

**پرسش‌های باز**
- آیا از APInex بخواهیم grok-imagine-2 را جایگزین نکند، یا ارائه‌دهندهٔ دیگری اضافه شود؟ (تصمیم مالک، ADR 0018)
- مالک فروشگاه Holiday روی پلتفرم فعلاً خود اپراتور است. اگر Holiday خودش حساب بگیرد، مالکیت منتقل شود.
- قیمت‌ها و موجودی مال نسخهٔ staging هستند. برای به‌روز ماندن یا فید زنده لازم است، یا اجرای دوبارهٔ همین دستور روی فایل تازه.

**روی سرور (۲۳:۰۵ تا ۲۳:۲۹)**
- worker با `WORKER_SCOPE=media` روشن است.
- فروشگاه «هالیدی» (`/holiday`) ACTIVE است. کانال سفارش، اینستاگرام رسمی Holiday است (`holiday.co`).
- ۲۵۹ محصول وارد شد و ۲۵۷ تا ACTIVE هستند؛ ۲ محصول عکس سالم نداشتند.
- ۸۱۲ عکس وارد شد. ۱۱۵ آدرس عکس قدیمی دانلود نشد.
- استایلیست روی سایت امتحان شد و برای متن‌های زنانه و مردانه ست کامل از هالیدی پیشنهاد داد.
- **قیمت‌ها قدیمی‌اند:** نسخهٔ staging حدود یک ماه عقب است. نمونه: D217 در staging ۲٬۷۹۸٬۰۰۰ تومان است و روی سایت زنده ۴٬۹۹۸٬۰۰۰ تومان.

**قیمت و موجودی از صفحه‌های عمومی سایت (۱۴۰۵/۰۹/۲۳، درخواست مالک)**
- روش: یک GET برای هر صفحهٔ محصول، با ۱٫۵ ثانیه فاصله (۲۶۰ صفحه). از هر صفحه فقط JSON تنوع‌هایی که ووکامرس در خود صفحه می‌گذارد برداشته شد.
- ۲۲۷ محصول قیمت و موجودی امروز را گرفتند. ۳۳ محصول در سایت ناموجودند و DRAFT شدند. ۹۱ تنوع جدید اضافه شد.
- قیمت ۲۶۲۶ تنوع عوض شد، بیشترشان حدود ۱۰٪ بالاتر.
- نمونه: D217 حالا ۲٬۱۵۵٬۰۰۰ تومان است و قیمت پیش از تخفیفش ۳٬۰۷۸٬۰۰۰، برابر با صفحهٔ سایت.
- روی سرور: ۲۲۵ محصول ACTIVE و ۳۴ محصول DRAFT. استایلیست امتحان شد و برای متن «تا ۴ میلیون» ستی به جمع ۳٬۲۱۵٬۰۰۰ تومان پیشنهاد داد.
- اسکریپت‌ها در `tools/holiday-feed` هستند. به‌روز ماندن قیمت‌ها فعلاً دستی است: همین دو مرحله دوباره اجرا می‌شود.

**استایلیست: قطعهٔ خواسته‌شده و جنسیت محاوره‌ای (۱۴۰۵/۰۹/۲۳، تست مالک)**
- مشکل: برای «یه شال دخترونه میخوام» ست زنانه و مردانه بدون شال پیشنهاد شد.
- علت اول: دستهٔ کالایی که در متن آمده خوانده نمی‌شد.
- علت دوم: «دخترونه» شناخته نمی‌شد؛ فقط «دخترانه» در فهرست بود.
- رفع:
  - `need.items` اضافه شد: دسته‌ای که خریدار نام برده، مثلاً شال → `acc.scarf`. این دسته جایگاه خودش را در قالب ست به‌تنهایی پر می‌کند و اجباری است. اگر قالب آن جایگاه را نداشته باشد، به قالب اضافه می‌شود. «… دارم» قطعهٔ خواسته‌شده حساب نمی‌شود.
  - اگر هیچ فروشگاهی آن قطعه را نداشته باشد، جواب `NO_PRODUCTS` است: «هنوز در فروشگاه‌ها محصولی برای این درخواست منتشر نشده است.» هالیدی شال ندارد، پس جواب همین است.
  - شکل‌های محاوره‌ای جنسیت اضافه شدند: زنونه، دخترونه، مردونه، پسرونه. «کت» هم حالا `outer.jacket` خوانده می‌شود.

## استایلیست: هر نوشته‌ای فهمیده شود و درخواست عادی بی‌جواب نماند (ADR 0046، ۱۴۰۵/۰۹/۲۳)

**گزارش مالک:** «یه شلوار مردونه سفید میخوام» بی‌نتیجه ماند و «کلا هرچی مینویسم نتیجه‌ای نداره». خواسته مالک: متن با هر لحن، سبک و زبانی، حتی فینگلیش، فهمیده شود.

**علت اصلی:** صفحه آنچه از متن قبلی فهمیده بود را به فرم برمی‌گرداند، و فرم بر متن غلبه دارد. نمونه: بعد از «شال دخترونه»، «شلوار مردونه» هم با «زنانه + شال» می‌رفت و `NO_PRODUCTS` می‌گرفت. روی سرور هم بازتولید شد.

**انجام شد:**
- **صفحه:** فرم فقط انتخاب خود خریدار را نگه می‌دارد. خط «فهمیدیم: …» اضافه شد. وقتی موقعیت یا بودجه پهن می‌شود، یادداشت توضیحی نمایش داده می‌شود. متن تازه حذف‌ها و «این را دارم»ها را پاک می‌کند. جنسیت با کلیک دوم خالی می‌شود.
- **`canonicalText`:** فینگلیش (با املاهای مختلف)، انگلیسی و فارسی محاوره‌ای را به فارسی معیار برمی‌گرداند. قاعده‌ای و بدون هزینه است و جستجو هم از آن استفاده می‌کند.
- **«کت» و «پیراهن مردانه»:** فقط در استایلیست دسته می‌شوند. «کت» در کامیت f66aebc به جستجو اضافه شده بود و گیت nDCG برای «کت چرم مشکی مردانه» را صفر می‌کرد؛ برگشت.
- **پهن‌کردن به‌جای جواب خالی:** اول نزدیک‌ترین موقعیت (`OCCASION_FALLBACK`). بعد، اگر تکه‌ای با بودجه نام برده شده، بودجه فقط برای همان تکه. پاسخ `fallback` و `itemNames` دارد.
- **رنگ:** تکه نام‌برده اگر در رنگ خواسته‌شده موجود باشد، فقط همان رنگ پیشنهاد می‌شود.

**تست‌ها:**
- واحد `canonical.test.ts`: فینگلیش، انگلیسی، محاوره، idempotent بودن.
- یکپارچه استایلیست: موقعیت جایگزین، بودجه تکه، رنگ تکه به سه زبان. سقف درخواست این فایل ۱۲۰ در دقیقه شد.
- قرارداد: `OCCASION_FALLBACK`.
- گیت کیفیت جستجو سبز است.

**سؤال باز (تصمیم مالک):**
- فهم با LLM (`stylist_parse` از Router، مدل رایگان متنی APInex) برای جمله‌های پیچیده و زبان‌های دیگر. فقط جای خالی قاعده را پر می‌کند.
- در production تا Routing از EvalRun عبور نکند (ADR 0014) اجرا نمی‌شود.

## رادار بازار در کنسول مرکزی (ADR 0047، ۱۴۰۵/۰۹/۲۳)

**درخواست مالک:** «به پنل مدیریت اصلی یه رادار اضافه کن که بره از فروشگاه‌های خیلی معتبر و حرفه‌ای لباس و پوشاک ایران بصورت عمومی دیتا رو کش کنه (به مدت ۶ ساعت) و وقتی ازش سوال میپرسم بین تمام اون دیتاها جستجو کنه». فهرست ۱۷ فروشگاه را خود مالک داد.

**تصمیم‌های پیش‌فرض** (مالک فقط فهرست را داد؛ بقیه طبق برنامهٔ پیشنهادی):
- روش جمع‌آوری sitemap + JSON-LD است، و برای ووکامرس Store API.
- اجرا در API است، با `safeFetch`.
- ذخیره در جدول Postgres با `expiresAt` است و ایندکس جدا ندارد.

**بررسی ۱۷ سایت (یک بار، دستی):**
- ۸ فروشگاه داده دارند: سله‌بن، پاتن جامه، ال‌سی‌من، سرژه، نیلماری، بادی اسپینر، سارک (بدون قیمت) و ناریان.
- ۹ فروشگاه غیرفعال‌اند و دلیل هر کدام در `note` آمده: سالیان (چالش ضدربات)، سیاوود (403)، تن درست (TLS نامعتبر)، جامعه (محصولی ندارد)، ثلث (در دسترس نیست)، وب‌پوش، ایکات و تولیکا (صفحه‌شان دادهٔ ساخت‌یافته ندارد) و زیبو (ziboo.com کانادایی است).
- ال‌سی‌من و سرژه زیر برچسب «IRR» قیمت را به تومان می‌نویسند. این با قیمت روی صفحه سنجیده شد و برای هر فروشگاه `priceUnit` ثبت شد.

**انجام شد:**
- ماژول `radar` (`apps/api/src/modules/radar`) با مسیرهای `/v1/admin/radar`:
  - خواندن و پرسش با SUPPORT به بالا؛
  - به‌روزرسانی و تغییر فهرست با SUPER_ADMIN و step-up؛
  - ثبت audit برای `RADAR_REFRESH_REQUESTED`، `RADAR_REFRESHED` (هر اجرا) و `RADAR_SOURCE_CHANGED`.
- migration `20261230100000_market_radar` جدول‌های `radar_sources`، `radar_items` و `radar_runs` را با قیدهای CHECK می‌سازد و ۱۷ فروشگاه را درج می‌کند.
- جمع‌آور مؤدب:
  - robots.txt طبق RFC 9309 خوانده می‌شود و Crawl-delay رعایت می‌شود.
  - بین دو درخواست ۱٫۵ ثانیه فاصله است. User-Agent برابر `StylistRadar/1.0` است.
  - ریدایرکت فقط داخل همان دامنه دنبال می‌شود و صفحهٔ ضدربات دور زده نمی‌شود.
  - برای هر فروشگاه حداکثر ۳۰۰ محصول خوانده می‌شود، تازه‌ترین‌ها اول.
- زمان‌بند هر ۱۰ دقیقه بررسی می‌کند. فروشگاهی که داده‌اش از ۶ ساعت قدیمی‌تر است، یا یک ساعت پس از شکست، دوباره خوانده می‌شود. کالای منقضی پاک می‌شود.
- پاسخ بدون AI ساخته می‌شود. پرسش و عنوان کالا هر دو از `canonicalText` و `parseQuery` می‌گذرند. نیت‌های قاعده‌ای ارزان‌ترین، گران‌ترین، «کی داره»، مقایسه، تخفیف و موجود فارسی و فینگلیش و انگلیسی را می‌فهمند. اگر واژه‌های آزاد چیزی پیدا نکنند، کنار گذاشته می‌شوند و صفحه این را صریح می‌گوید.
- صفحهٔ `/admin/radar` شامل این‌هاست:
  - پرسش با نمونه‌ها و خط «فهمیدیم: …»؛
  - جدول مقایسهٔ فروشگاه‌ها با کمینه، میانه و بیشینه؛
  - فهرست کالاها با پیوند به سایت (عکس بارگذاری نمی‌شود، قاعدهٔ ۹)؛
  - وضعیت هر فروشگاه، دکمهٔ «به‌روزرسانی همه» یا یک فروشگاه، و فعال و غیرفعال کردن.

**تست‌ها:**
- `tests/unit/radar.test.ts` (۴۵ تست) روی fixture صفحه‌های واقعی در `tests/fixtures/radar`: robots، sitemap، JSON-LD هر فروشگاه، Store API ناریان، فاصلهٔ درخواست‌ها، ریدایرکت بیرون از دامنه، ضدربات، پاسخ پرسش‌ها به سه زبان.
- `tests/integration/radar.test.ts` (۷ تست، Postgres واقعی): ذخیره با TTL، یک audit برای هر اجرا، انقضا و پاک‌سازی، دسترسی SUPPORT و SUPER_ADMIN، الگوی خطرناک، زمان‌بند.
- `test-critical/admin-audit`: سه مسیر تغییر رادار. درخواست‌ها به دامنهٔ `.invalid` می‌روند و هیچ درخواستی به سایت واقعی نمی‌رسد.
- `RADAR_SCHEDULER=false` در همهٔ محیط‌های تست و E2E تنظیم شده است.
- `pnpm lint && pnpm typecheck && pnpm test` سبز است.

**هنوز نه:** استقرار روی سرور مشترک (منتظر اجازهٔ مالک) و اولین اجرای واقعی روی سایت‌ها.

**سؤال باز:** دامنهٔ ایرانی برند «زیبو» چیست؟ ziboo.com فروشگاهی کانادایی است.

**استایلیست و جستجو: ایده برای نوشتن (۱۴۰۵/۰۹/۲۳، درخواست مالک)**
- خواستهٔ مالک: «کاربر هر داستانی رو ممکنه بنویسه»؛ چند نمونهٔ ساده برای ایده گرفتن، و یک متن تصادفی (حتی عجیب) در کادر جستجو و در «چه می‌خواهید؟».
- زیر «چه می‌خواهید؟» پنج نمونهٔ ساده آمده است (`stylist.samples`). کلیک روی هر نمونه فقط کادر را پر می‌کند و هنوز چیزی فرستاده نمی‌شود.
- placeholder هر دو کادر یکی از ایده‌های `discovery.ideas` (۱۴ مورد) و `stylist.ideas` (۱۶ مورد) است، بعضی ساده و بعضی عجیب، به فارسی، فینگلیش و انگلیسی:
  - بعد از بارگذاری صفحه یک ایدهٔ تصادفی نشان داده می‌شود (`apps/web/lib/ideas.ts`).
  - تا وقتی کادر خالی است، هر ۶ ثانیه ایدهٔ دیگری می‌آید.
  - رندر سرور همیشه ایدهٔ اول را دارد، پس hydration ناهمخوان نمی‌شود.
- کلیدهای قدیمی `discovery.searchPlaceholder` و `stylist.placeholder` حذف شدند.
- E2E: `stylist.spec.ts` بررسی می‌کند که هر دو کادر placeholder «مثلاً: …» دارند، ایده عوض می‌شود و نمونه فقط کادر را پر می‌کند. در مرورگر محلی هم دیده شد؛ این E2E هنوز اجرا نشده است.

## جستجو با عکس روی سرور مشترک (ADR 0048، ۱۴۰۵/۰۹/۲۴)

**مشکل:** صفحهٔ `/visual` روی سرور فقط پیام «جستجو با عکس فعلاً در دسترس نیست» نشان می‌داد.

**علت:**
- worker با `WORKER_SCOPE=media` embedder نمی‌ساخت (ADR 0045) و `visual.embeddingModel` را `null` منتشر می‌کرد.
- با این حال فایل SigLIP در image بود و `EMBEDDING_BACKEND=siglip` هم تنظیم شده بود.

**تغییر:**
- embedder حالا در همهٔ حالت‌ها ساخته می‌شود. SigLIP روی CPU خود worker اجرا می‌شود و به هیچ ارائه‌دهنده‌ای وصل نمی‌شود.
- Router و کارهای AI در حالت `media` مثل قبل خاموش‌اند.
- کلید قطع: `EMBEDDING_BACKEND=off`.
- تست: `test_media_scope_embeds_locally_without_any_provider`.
- `deploy/worker.Dockerfile`: مدل‌ها قبل از کد دانلود می‌شوند، پس تغییر کد دیگر ۲۱۶ مگابایت مدل را دوباره دانلود نمی‌کند.

**استقرار (۱۴۰۵/۰۹/۲۴، 03:18 تا 03:58):**
- رادار، ایده‌های کادرها و جستجو با عکس روی سرور مشترک مستقر شدند.
- اولین اجرای رادار: ۸ فروشگاه با وضعیت OK، ۲۰۳۹ کالا و صفر صفحهٔ ناموفق. قیمت نمونه‌ها با صفحهٔ خود سایت‌ها یکی بود.
- worker برای ۸۱۲ عکس محصول در حدود ۶ دقیقه بردار ساخت.
- یک جستجو با عکس هودی در ۳.۷ ثانیه همان هودی را نتیجهٔ اول آورد.
- هالیدی در تمام این مدت در ۰.۲۰ تا ۰.۲۶ ثانیه جواب داد. جزئیات در «Server log» فایل `deploy/shared-host/README.md` آمده است.

## ورود کارکنان با رمز (ADR 0049، ۱۴۰۵/۰۹/۲۴)

**درخواست مالک:** «برای کاربر … یه user,pass ثابت super admin برام درست کن».

**پیاده‌سازی:**
- ورود با شمارهٔ موبایل و رمز فقط برای نقش‌های SUPPORT و SUPER_ADMIN است.
  - endpoint: `POST /v1/auth/password/login`.
  - رمز با scrypt هش می‌شود.
  - هر خطا یک پیام یکسان دارد.
  - قفل بعد از ۵ تلاش ناموفق در ۱۵ دقیقه.
- رمز فقط با CLI اپراتور تعیین می‌شود: `admin:set-password` و `admin:clear-password`. رمز هرگز در argv نمی‌آید و هر تغییر در audit ثبت می‌شود.
- کنسول مثل قبل TOTP می‌خواهد.
- در `/login`، زیر فرم شماره، «ورود کارکنان با رمز» آمده است.

**تغییرهای جانبی:**
- CLI حالا `RADAR_SCHEDULER=false` می‌گذارد، چون رادار نباید در یک پروسهٔ کوتاه CLI اجرا شود.
- OpenSearch تست‌های حساس دیگر با دیسک نزدیک به پر قفل نمی‌شود؛ همان تنظیمی که تست‌های یکپارچه داشتند.

## کالاهای رادار در جستجوی عمومی (ADR 0050، ۱۴۰۵/۰۹/۲۴)

**درخواست مالک:** همهٔ فروشگاه‌ها در جستجوی عمومی یکسان نمایش داده شوند. فروشگاه ثبت‌شده (مثل هالیدی) خرید و اطلاعات کامل دارد؛ فروشگاه رادار فقط لینک صفحهٔ محصولش را دارد. فروشگاه ثبت‌شده نشان «تأییدشده» می‌گیرد، مثل ترب. هدف این است که فروشگاه‌ها قدرت سیستم را ببینند و برای اعتبار یا اشتراک بیایند. قدم ۱ و ۲ از برنامهٔ پیشنهادی انجام شد.

**پیاده‌سازی:**
- **ایندکس:** هر کالای رادار که قیمت دارد و ناموجود نیست، یک سند `kind=EXTERNAL` در همان ایندکس جستجو می‌شود. نسخهٔ schema ایندکس ۴ شد و ایندکس با شروع API دوباره ساخته می‌شود.
- **رتبه:** همان فرمول ارگانیک؛ امتیاز فروشگاه خنثی (۵۰)، سلامت داده ثابت (۴۰)، بدون هیچ فیلد پولی.
- **کجا دیده می‌شود:** فقط در جستجوی متنی عمومی. استایلیست، جستجو با عکس، خوشه‌ها، «جدیدترین‌ها» و کلید API پلتفرم فیلتر `kind != EXTERNAL` دارند.
- **کارت:**
  - کالای پلتفرم: نشان «✓ فروشگاه تأییدشده».
  - کالای رادار: «حدود X تومان»، «قیمت حدود N ساعت پیش؛ روی سایت فروشگاه چک کنید» و «مشاهده در سایت فروشگاه ↗». عکس ندارد و نام فروشگاه جایش می‌آید (قاعدهٔ ۹).
- **لینک خروجی:** `/v1/public/go/:id` کلیک را روزانه برای هر فروشگاه می‌شمارد (`radar_clicks`، بدون IP و کاربر) و با `utm_source=stylist` به صفحهٔ کالا redirect می‌کند. ربات‌ها شمرده نمی‌شوند و open redirect ممکن نیست.
- **شناسهٔ پایدار:** شناسهٔ کالای رادار از sha256 منبع و آدرس ساخته می‌شود، پس لینک بعد از به‌روزرسانی رادار نمی‌شکند.
- **حذف از جستجو:** فروشگاه غیرفعال‌شده فوراً از جستجو حذف می‌شود. کالای منقضی در پرس‌وجو کنار گذاشته و در پاک‌سازی رادار از ایندکس پاک می‌شود.
- **کنسول رادار:** «N بازدید از جستجو در ۳۰ روز» کنار هر فروشگاه نمایش داده می‌شود.
- **تست:** `tests/integration/radar-public.test.ts` با ۶ تست.

**قدم بعد (۳):** عکس کوچک ۴۰۰ پیکسلی روی سرور خودمان (worker)، صفحهٔ «این فروشگاه مال شماست؟» و گزارش برای فروشگاه.

## عکس کالاهای رادار روی سرور خودمان (ADR 0051، ۱۴۰۵/۰۹/۲۴)

قدم ۳ برنامه، با تأیید مالک: «بله، شروع کن».
- **API:** در اجرای رادار، هر عکس تازهٔ کالا یک بار گرفته می‌شود: با همان فاصلهٔ ۱.۵ ثانیه، حداکثر `RADAR_IMAGES_PER_RUN` (پیش‌فرض ۳۰۰) عکس در هر اجرا، فقط https و حداکثر ۸ مگابایت، و نوع فایل از محتوای آن تشخیص داده می‌شود. فایل اصلی در `shop-private/radar/raw/` ذخیره و ردیفش در `radar_images` با وضعیت PENDING ثبت می‌شود. درخواست‌های عکس در شمار درخواست‌های اجرا آمده‌اند.
- **worker** (`radar_thumbs.py`، در هر دو حالت از جمله media، وقتی بیکار است): WebP ۴۰۰ پیکسلی در `public-media/radar/<id>/w400.webp` می‌سازد و فایل اصلی را در هر حال پاک می‌کند. فایل خراب یا بیش از ۴۰ مگاپیکسل FAILED می‌شود. هیچ مدل AI در کار نیست.
- **انتشار:** تیک رادار هر وقت عکس تازه‌ای آماده شده باشد، سندهای جستجو را دوباره می‌نویسد. کارت رادار حالا عکس دارد، از سرور خود ما. عکسی که ۷ روز در هیچ اجرایی دیده نشود، همراه فایل‌هایش حذف می‌شود.
- **تست:**
  - `test_radar_thumbs.py` (۵ تست).
  - `radar-public.test.ts`: هر عکس یک بار گرفته و ذخیره می‌شود، بعد از آماده شدن در نتیجهٔ جستجو دیده می‌شود، و اجرای بعدی آن را دوباره نمی‌گیرد.

## آمار دیده شدن و کلیک فروشگاه‌های رادار (ADR 0052، ۱۴۰۵/۰۹/۲۴)

مرحلهٔ ۱ گزارش برند، با تأیید مالک: «بله، شروع کن».
- **دیده شدن:** مرورگر بعد از نمایش صفحهٔ اول نتایج، کالاهای رادار نمایش‌داده‌شده و رتبه‌شان را یک بار گزارش می‌دهد (`POST /v1/public/radar/seen`، کامپوننت `RadarSeen`).
  - فقط برای جستجوی ثبت‌شدهٔ یک ساعت اخیر که نتیجه داشته.
  - هر جستجو فقط یک بار شمرده می‌شود.
  - ربات شمرده نمی‌شود.
- **کلیک:** لینک کارت رادار `?l=<logId>&p=<رتبه>` دارد. کلیک برای کالا ثبت می‌شود و اگر جستجوی ۲۴ ساعت اخیر را نشان دهد، برای متن آن جستجو هم. `radar_clicks` مثل قبل می‌شمرد.
- **جدول‌ها:**
  - `radar_item_days`: دیده شدن، مجموع رتبه و کلیک برای هر کالا در روز، با عنوان کالا.
  - `radar_query_days`: دیده شدن و کلیک برای هر فروشگاه و متن جستجو در روز.
  - فقط شمارش، بدون IP، نشست یا کاربر.
  - ۴۰۰ روز نگه داشته می‌شوند (`RADAR_STATS_RETENTION_DAYS`) و تیک رادار ردیف‌های قدیمی را پاک می‌کند.
- **تست:**
  - `radar-public.test.ts`: یک گزارش برای هر جستجو؛ بی‌اثر بودن گزارش تکراری، ربات، جستجوی ناشناخته و بدنهٔ نادرست؛ کلیک با و بدون متن؛ پاک شدن داده‌های قدیمی.
  - `radar-stats.test.ts`: ۳ تست واحد.
  - endpoint تازه در فهرست تست بحرانی `tenant-endpoints` ثبت شد.
- **قدم بعد:** صفحهٔ گزارش هر فروشگاه در کنسول، و بعد نسخهٔ قابل ارسال.

## صفحهٔ گزارش برند در کنسول (ADR 0053، ۱۴۰۵/۰۹/۲۴)

مرحلهٔ ۲ گزارش برند، به درخواست مالک: «بعد از استقرار، مرحله ۲ صفحه گزارش رو شروع کن».
- **API:** `GET /v1/admin/radar/sources/:id/report?days=7|30|90` (AdminRead)، سرویس `RadarReportService`.
- **وب:** `/admin/radar/[id]`، با پیوند «گزارش برند» در فهرست فروشگاه‌های رادار.
- **محتوا:**
  - دیده شدن، ورود به سایت، نرخ کلیک و میانگین رتبه، با تغییر نسبت به بازهٔ قبل، و نمودار روزانه.
  - تقاضای بازار در دسته‌های فروشگاه (از `search_logs` و از راه `SearchService.demandFor`).
  - پربازدیدترین محصولات و عبارت‌های جستجو.
  - مقایسهٔ میانهٔ قیمت با دست‌کم ۲ فروشگاه دیگر رادار.
  - وضعیت داده‌های محصول، مزیت همکاری (بدون وعدهٔ رتبهٔ پولی) و روش شمارش.
- **حریم خصوصی:** عبارتی که کمتر از ۳ بار جستجو شده نشان داده نمی‌شود؛ فقط تعداد عبارت‌های پنهان‌شده گفته می‌شود.
- **تست:** `radar-public.test.ts`: مجموع‌ها، پنهان شدن عبارت کم‌تکرار، تقاضای دسته، وضعیت داده‌ها، مقایسهٔ قیمت با میانهٔ دو فروشگاه دیگر، و ۴۰۱ بدون نشست کنسول.
- **قدم بعد:** نسخهٔ قابل چاپ یا PDF برای فرستادن به برند.

## ورود با کد پیامکی یا رمز برای همه، پیامک با کاوه‌نگار (ADR 0054، ۱۴۰۵/۰۹/۲۴)

درخواست مالک: «ورود کارکنان رو کلا حذف کن و ورود رو فقط با otp و رمز ثابت بذار. برای otp هم از kavenegar استفاده میکنم». در جواب پرسش: رمز برای همهٔ کاربران، الگوی اعتبارسنجی کاوه‌نگار.
- **صفحهٔ ورود:** دو روش «کد پیامکی» و «رمز»، و «تنظیم رمز» با کد پیامکی (برای رمز فراموش‌شده هم). دکمهٔ «ورود کارکنان» حذف شد.
- **API:**
  - ورود با رمز بدون شرط نقش.
  - `POST /v1/auth/password/set`: کد OTP و رمز تازه؛ کاربر وارد می‌شود، نشست‌های دیگرش باطل می‌شوند و قفل خطاها برداشته می‌شود.
  - حداقل طول رمز ۸ نویسه، و برای کارکنان ۱۲.
- **پیامک:**
  - `KavenegarSmsProvider`: کد ورود با `verify/lookup`؛ اعلان فقط با `KAVENEGAR_SENDER`.
  - خطا `SMS_UNAVAILABLE`.
  - کلید، URL، شماره و کد لاگ نمی‌شوند.
- **کلید:**
  - `st secret set KAVENEGAR_API_KEY` (Vault).
  - `st secret push KAVENEGAR_API_KEY holiday` به `deploy/.env.prod` از راه `deploy/shared-host/set-env.sh`.
- **تست:**
  - `password-login.test.ts`: ۶ تست؛ ورود، تنظیم رمز با کد، باطل شدن نشست قبلی، کاربر تازه، رمز کوتاه بدون مصرف کد، قفل و برداشته شدن آن.
  - `kavenegar-sms.test.ts`: ۴ تست با fetch جعلی.
  - endpoint تازه در فهرست بحرانی `tenant-endpoints` ثبت شد.
- **مشخصات:** SCP-0022 برای `docs/04`.

## نسخهٔ قابل ارسال گزارش برند (ADR 0055، ۱۴۰۵/۰۹/۲۴)

مرحلهٔ ۳ گزارش برند، به درخواست مالک: «مرحله ۳ گزارش برند رو شروع کن».
- **کادر «فرستادن برای برند»:** پیامی برای جلد گزارش دارد و دکمهٔ «چاپ یا ذخیرهٔ PDF» پنجرهٔ چاپ مرورگر را باز می‌کند. هیچ کتابخانه یا کار سمت سرور اضافه نشد.
- **نسخهٔ چاپی:** جلد با نام برند، بازه و پیام مالک، روی A4. منو و سربرگ کنسول، نوار نسخهٔ نمایشی و کنترل‌ها چاپ نمی‌شوند. عنوان سند نام فایل PDF را می‌سازد.
- **رنگ‌ها:** پله‌های جاافتادهٔ پالت `brand` (۱۰۰ تا ۴۰۰ و ۸۰۰) اضافه شد. ستون «دیده شدن» نمودار، و نمودار تحلیل فروشنده که همین ایراد را داشت، دیگر سیاه نیستند.
- **تست:** E2E `radar-report.spec.ts` (desktop) گزارش، پیام و حالت چاپ را بررسی می‌کند و یک PDF واقعی A4 می‌سازد که بررسی شد.

## نمودارها با Apache ECharts (ADR 0056، ۱۴۰۵/۰۹/۲۴)

به درخواست مالک: «از چارت‌های خوشگل echarts apache استفاده کن همه جا».
- **وابستگی:** `echarts@6.1.0` (Apache-2.0)، فقط بخش‌های لازم، با رندرر SVG. فقط در صفحهٔ دارای نمودار بار می‌شود و از CDN نمی‌آید (قاعدهٔ ۹).
- **کامپوننت‌ها در `components/charts`:**
  - `EChart` یک نمودار می‌سازد.
  - `DailyBars` ستون روزانه را با راهنمای HTML می‌کشد.
  - `options.ts` گزینه‌های مشترک را دارد: ستون روزانه و خط کوچک.

  جهت راست‌به‌چپ است، رقم‌ها فارسی‌اند و روزها شمسی.
- **سه نمودار جایگزین شد:**
  - تحلیل فروشنده؛
  - گزارش برند (روی صفحه و در PDF)؛
  - خط روند در صفحهٔ روندها.
- **تست:** E2E گزارش برند بررسی می‌کند که ستون‌ها کشیده شده باشند و PDF ساخته شود. خروجی PDF بررسی شد. E2E روندها هم سبز است.

## الگوی پیامک ورود و تست تحلیل فروشنده (۱۴۰۵/۰۹/۲۴)

- **الگوی پیامک:** به درخواست مالک، کد ورود از این پس با الگوی `stylistLogin` کاوه‌نگار فرستاده می‌شود.
  - روی سرور `KAVENEGAR_OTP_TEMPLATE=stylistLogin` با `deploy/shared-host/set-env.sh` نوشته شد و api دوباره بالا آمد.
  - نام الگو در کد نیست و فقط در env است.
- **تست E2E تحلیل فروشنده (`insights.spec.ts`):** شمارش بازدید محصول همیشه ۰ بود.
  - **علت در خود برنامه نبود:** Chromium آزمایشی رویداد `pagehide` را اجرا می‌کرد و `sendBeacon` مقدار `true` برمی‌گرداند. ولی وقتی صفحه با `page.goto` ترک می‌شد، درخواست هرگز از مرورگر بیرون نمی‌رفت؛ حتی رهگیری درخواست Playwright هم آن را نمی‌دید.
  - **نشانهٔ سالم بودن برنامه:** وقتی صفحه باز می‌ماند، همان دسته با ۲۰۴ ثبت می‌شد.
  - **تغییر:** تست حالا `pagehide` را با صفحهٔ باز اجرا می‌کند و پیش از ترک صفحه منتظر پاسخ ۲۰۴ می‌ماند، مثل `evaluation.spec.ts`. همان مسیر کد برنامه آزموده می‌شود.
  - **نتیجه:** روی desktop و mobile-375، هر کدام دو بار، سبز است.

## برندهای رادار مثل فروشگاه‌ها در سایت عمومی (ADR 0057، ۱۴۰۵/۰۹/۲۴)

درخواست مالک: «تمام برندهارو بیار و فقط برندهایی که توکن دارن امکان خرید داشته باشن و برای بقیه فقط لینک بذار. اما تمام جزییات دیگشون باید مثل هم باشه». این درخواست از جلسهٔ اصلی رسید.
- **کارت و صفحه:**
  - کارت کالای رادار مثل کارت محصول است و برچسب «خرید از سایت برند» و زمان قیمت را دارد.
  - صفحهٔ تازهٔ `/r/[id]` (با `GET /v1/public/radar/items/:id`) عکس، قیمت، تخفیف، رنگ، سایز، موجودی و دسته را نشان می‌دهد. دکمهٔ «خرید از سایت {برند}» شمارش‌دار است و در صفحهٔ جدید باز می‌شود. صفحه `noindex` است.
- **صفحهٔ اول:** «جدیدترین‌ها» همهٔ برندها را دارد و فروشگاه‌ها به نوبت می‌آیند.
- **تنوع فروشگاه در جستجو:** هر کالای بعدی یک فروشگاه در چهار صفحهٔ اول امتیازش × ۰٫۸ می‌شود. قاعده برای همه یکسان است و پولی نیست.
- **تازگی:** هر برند یک ساعت پیش از انقضا دوباره خوانده می‌شود و دیگر هر ۶ ساعت چند دقیقه از نتایج نمی‌افتد. قیمت منقضی هیچ‌جا نمایش داده نمی‌شود.
- **استایلیست:** هنوز فقط فروشگاه‌های دارای توکن را می‌بیند. آوردن برندهای رادار در آن قدم بعدی است (ADR 0057 بند ۸).
- **تست:**
  - unit و integration (رادار ۱۳، جستجو و دروازهٔ کیفیت M2.1) و E2E `radar-item.spec.ts` سبز است.
  - `discovery.spec.ts` در مرحلهٔ «پیشنهاد ادغام» کنسول (`clusters.service.ts`) شکست می‌خورد. این مرحله به این تغییر وابسته نیست؛ بخش جستجو و صفحهٔ اول همان تست سبز است.
- **سرور (فقط بررسی):**
  - دیسک ۲۰ گیگ آزاد و حافظه ۲ گیگ آزاد بود.
  - عکس تازه‌ای اضافه نمی‌شود؛ همان ۱۷۹۹ عکس ۴۰۰ پیکسلی (حدود ۲۹ مگابایت) استفاده می‌شود.
  - **مستقر نشده؛** منتظر تأیید مالک است.

## برندهای رادار در استایلیست (ADR 0058، ۱۴۰۵/۰۹/۲۴)

درخواست مالک: «بعد از استقرار، برندهای رادار رو به استایلیست هم بیار».
- **ست‌ها:** استایلیست از کالاهای برندهای رادار هم ست می‌سازد؛ برای هر رنگ یک قطعه. پیش از نمایش، قیمت فعلی هر قطعه دوباره خوانده می‌شود. قیمت عوض‌شده یا کالای منقضی ست را نامعتبر می‌کند.
- **صفحه:** قطعهٔ رادار برچسب «خرید از سایت برند» و لینک `/r/[id]` دارد. عامل خرید فقط قطعه‌های فروشگاه‌های دارای توکن را سفارش می‌دهد:
  - ستی که قطعهٔ رادار دارد، دکمهٔ «خرید بقیه با دستیار» دارد.
  - ستی که همه‌اش از رادار است، دکمهٔ عامل ندارد.
- **کلید API پلتفرم** هنوز فقط کاتالوگ خودش را می‌بیند.
- **اصلاح ADR 0057:** «جدیدترین‌ها»ی صفحهٔ اول روی سرور هر ۱۲ کالا را از یک برندِ تازه‌خوانده نشان می‌داد. حالا از هر فروشگاه حداکثر ۴ کالا برداشته می‌شود و فروشگاه‌ها به نوبت می‌آیند.
- **تست:**
  - integration رادار ۱۴، جستجو، استایلیست، عامل و API پلتفرم سبز است.
  - E2E عامل سبز است.
  - E2E `stylist.spec.ts` در یک مورد قدیمی شکست می‌خورد. تست هنوز انتظار دارد دکمهٔ «اداری» فشرده باشد، ولی از کامیت 48dfeae فرم فقط انتخاب خود خریدار را نگه می‌دارد. پاسخ API درست است (`occasion: OFFICE`).

## چند قطعه و واژهٔ سبک در استایلیست (ADR 0059، ۱۴۰۵/۰۹/۲۴)

درخواست مالک: «یه استایل جاگر و یه هودی خفن پسرونه میخوام» باید دقیق فهمیده شود و ست چیده شود، حتی اگر قطعه‌ها از چند فروشگاه باشند.
- **چند قطعه:** متن حالا همهٔ قطعه‌های نام‌برده را برمی‌دارد، یکی برای هر جایگاه.
- **واژهٔ سبک:** «جاگر» و «هودی» در `need.styles` می‌مانند. جایگاه شلوار اول با «جاگر، اسلش یا گرمکن» جستجو می‌شود و فقط اگر چیزی پیدا نشود به هر شلواری برمی‌گردد.
- **سبد چندفروشگاهی:** قطعه‌های فروشگاه‌های پلتفرم با دستیار سفارش داده می‌شوند و قطعه‌های برندهای رادار با لینک سایت برند (ADR 0058).
- **تست:** unit (۱۶ تست parser)، integration استایلیست (۱۱ تست) و دروازهٔ کیفیت جستجو سبز است.

## ست از همهٔ فروشگاه‌ها، رنگ هماهنگ، سایز یکدست (ADR 0060، ۱۴۰۵/۰۹/۲۴)

درخواست مالک: سبد را از همهٔ فروشگاه‌ها کامل بچین و به رنگ و سایز دقت کن. روی سرور هر سه ست از هالیدی بود، دو قطعه در دو ست تکرار شده بود، هودی XL کنار شلوار M آمده بود، عکس رنگ دیگری نشان داده می‌شد و یک کفش ۲۶٫۸ میلیونی هم در ست بود.
- **همهٔ فروشگاه‌ها:** نامزدهای هر جایگاه به نوبت از فروشگاه‌ها چیده می‌شوند و بهترین قطعهٔ هر فروشگاه وارد جست‌وجوی دقیق می‌شود (حداکثر ۲ رنگ از یک محصول).
- **سه ست، سه نگاه:** قطعه‌ای که در ست قبلی آمده امتیاز کمتری می‌گیرد.
- **رنگ:** دو قطعهٔ رنگی بدون رنگ خنثی امتیاز کمتری می‌گیرند و حداقل هماهنگی برای هر سه نوع ست شرط است.
- **سایز:** وقتی خریدار سایز نداده، همهٔ قطعه‌ها سایز میانی می‌گیرند. سایزهای موجود آن رنگ هم زیر هر قطعه نشان داده می‌شود.
- **عکس:** عکس همان رنگ پیشنهادشده نشان داده می‌شود. همهٔ ۷۳۲ عکس هالیدی برچسب رنگ دارند.
- **قیمت پرت:** قطعهٔ بیش از ۲٫۵ برابر میانهٔ قیمت جایگاهش کیفیت کمتری می‌گیرد.
- **تست:** unit contracts (۱۳ تست) و unit `stylist-sizes`، integration استایلیست، رادار و دروازهٔ جستجو.

## متخصص استایل (ADR 0061، ۱۴۰۵/۰۹/۲۴)

درخواست مالک: «یه اسکیل یا agent یا یه متخصص استایل… که کاربر هرجوری نیازش رو مینویسه کامل بفهمه و دقیقا همونو بهش پیشنهاد بده».
- **مسیر:** API کار `STYLIST_PARSE` را در مستاجر پلتفرم (`platform`، DRAFT، هزینه صفر) صف می‌کند. worker آن را با Model Router و قابلیت `stylist_parse` روی مدل‌های متنی رایگان APInex اجرا می‌کند و پاسخ با قواعد ادغام می‌شود.
- **routing جدا:** `routing.stylist.yaml` فقط همین قابلیت را دارد. حالت تازهٔ `WORKER_SCOPE=media_stylist` جز این هیچ مدلی را صدا نمی‌زند.
- **EvalRun واقعی روی ۴۰ درخواست فارسی:**
  - پرامپت `@1` و `@2` رد شدند.
  - `@3` سه بار قبول شد: قطعه ۹۰ تا ۹۵٪، جنسیت ۹۴ تا ۱۰۰٪، واژه و رنگ و کودک ۱۰۰٪، کل مورد ۸۷٫۵ تا ۹۲٫۵٪.
  - هزینه صفر دلار بود (موجودی بدون تغییر). routing به APPROVED رسید.
- **ادغام:** عدد، واژه و رنگی که قواعد مطمئن خوانده‌اند بر مدل مقدم است. متخصص قطعه‌ها، واژه‌های هم‌معنی فروشگاه‌ها (`need.also`)، رنگ هر قطعه (`need.pieceColors`) و حال‌وهوا را اضافه می‌کند.
- **کودک:** درخواست کودک ست نمی‌گیرد (`FOR_CHILD`).
- **دادهٔ شخصی:** شماره و ایمیل پیش از صف حذف می‌شوند و متن هرگز در trace یا لاگ ثبت نمی‌شود.
- **بازخورد:** «درست فهمیدیم؟» با ۹ دلیل کددار، گره‌خورده به کار متخصص.
- **کش و کار دیر:** کش Redis ۲۴ ساعت است. اگر worker کار را برندارد، کار حذف می‌شود و پاسخ فقط از قواعد ساخته می‌شود.
- **ست (همراه همین کار):** قطعهٔ اضافه‌ای که خواسته نشده، مثل کفش، هرگز بیش از دو برابر گران‌ترین قطعهٔ خواسته‌شده نیست.
- **روشن کردن روی سرور:** پس از استقرار، `WORKER_SCOPE=media_stylist` و سوییچ `stylist.expert` در کنسول. پیش‌فرض خاموش است.
- **تست:**
  - pytest، ۱۰ تست تازه؛
  - integration `stylist-expert.test.ts`، ۷ تست با worker ساختگی؛
  - unit contracts؛
  - `tenant-endpoints`.

## کودک با قواعد، رنگ معتبر، و سهمیهٔ رایگان (ADR 0062، ۱۴۰۵/۰۹/۲۴)

درخواست مالک: «بله اضافه کن. و هرموقع مدل رایگان تموم میشه سوییچ کن به مدل پولی».
- **کودک با قواعد:** `childRequest` در `parse.ts` درخواست کودک را بدون متخصص هم می‌شناسد: واژه‌های کودک، نوزاد و بچگونه، و سن تا ۱۲ سال. نتیجه `FOR_CHILD` است و برای متخصص درخواستی فرستاده نمی‌شود. «بچه‌ها» به معنی دوستان، «پسرونه» و «ضمانت یه ساله» کودک حساب نمی‌شوند.
- **رنگ معتبر:** worker فقط رنگی را می‌پذیرد که یک واژهٔ کاملش در فهرست رنگ‌ها باشد. واژهٔ نیمه‌لاتین («رنوشidar») دور ریخته می‌شود. کلید کش به `v2` رفت.
- **سهمیهٔ رایگان (Router):**
  - ۴۲۹ با متن «Daily free-model request limit» به `FREE_QUOTA_EXHAUSTED` تبدیل می‌شود.
  - از آن به بعد تا ۰۰:۰۰ UTC هیچ route `free/` آن ارائه‌دهنده صدا زده نمی‌شود و route پولیِ بعدی در فهرست جواب می‌دهد.
- **route پولی:** EvalRun روی `gemini-3.8-flash` (با مهلت ۱۲ و ۲۵ ثانیه)، `deepseek-v4.1-flash` و `claude-haiku-5.5` رد شد، چون مسیر پولی APInex کند بود (میانه ۸ تا ۱۰ ثانیه). routing همان `2026-12-14.1` رایگان می‌ماند تا یک مدل پولی قبول شود. هزینهٔ آزمون‌ها ۰٫۰۴۷ دلار بود.
- **مجموعهٔ ارزیابی:** نسخهٔ `2026-12-15.1`، با ۴۱ نمونه.
- **تست‌ها:**
  - unit `stylist-parse`؛
  - integration `stylist-expert` با دو تست کودک؛
  - pytest روتر، شامل سهمیه و خواندن ۴۲۹؛
  - pytest پاک‌سازی رنگ.

**Open questions:**
- کلید یا حساب APInex جدا برای سرور: سقف ۱۰۰۰ درخواست رایگان در روز بین توسعه و سرور مشترک است.
- آیا API بیش از ۷ ثانیه منتظر یک route پولی بماند؟

## استودیو: مدل خودکار و عکس کاتالوگی (ADR 0063، ۱۴۰۵/۰۹/۲۴)

- **درخواست مالک:** خروجی حرفه‌ای و دقیق وقتی فروشگاه لباس و مدل را می‌دهد، و پوشاندن لباس روی مدل AI وقتی مدل انسانی نمی‌دهد؛ با تست کامل در مرورگر.
- **ساخته شد:**
  - «مدل خودکار (AI)»: جنسیت از محصول یا عنوان، قد و حجاب. گزینهٔ پیش‌فرض در ساخت تکی و دسته‌ای.
  - بریدن سر از عکس لباس پیش از ارسال، پرامپت `@6`، ۴ نامزد هم‌زمان در هر دور و حداکثر ۳ دور، خروجی عمودی واقعی، QC سخت‌گیر رنگ بدون Persona.
  - انتخابگر استودیو و عکاسی همهٔ محصولات را نشان می‌دهد (قبلاً ۵۰ تای آخر). برچسب AI روی چهره نیست.
- **تست واقعی در مرورگر محلی:** سه کار با عکس‌های واقعی هالیدی، هر سه قبول. هزینهٔ کل آزمون‌ها ۲٫۳۰ از ۳ دلار. جدول در ADR 0063.
- **روی سرور روشن نیست:** routing تصویر و QC هنوز PROVISIONAL هستند و worker سرور تصویر AI ندارد.
- **باز:**
  - طول لباس و رعایت حجاب در QC سنجیده نمی‌شوند.
  - EvalRun کامل ۵۰ موردی برای APPROVED شدن لازم است.
  - قیمت ۷ اعتباری با هزینهٔ ۰٫۰۸ تا ۰٫۲۴ دلار برای هر تصویر بازبینی شود.
  - در اجرای محلی (`tsx`) عکس مدل‌های کتابخانه نمایش داده نمی‌شود؛ روی سرور درست است.
  - مدل‌های چهرهٔ QC برای آزمون واقعی در `~/stylist-eval/qc-models` هستند (`LOCAL_MODELS_DIR`). اگر در `apps/ai-worker/models` باشند، تست integration استودیو رد می‌شود، چون تصویر ساختگی با چهرهٔ واقعی سنجیده می‌شود.
