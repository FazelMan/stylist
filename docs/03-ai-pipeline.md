# خط لوله AI و کنترل کیفیت

## ۱. Model Router

ماژول `apps/ai-worker/router`. هر نوع کار یک **قابلیت** (Capability) است و هر قابلیت فهرست مرتبی از «مسیر» (Route = Provider + Model) دارد.

**تصمیم مالک محصول (ثبت در ADR 0010):** هیچ API تخصصی پوشاک یا VTON (مثل FASHN، Kling Try-On و مشابه) استفاده نمی‌شود. همه قابلیت‌ها با **مدل‌های عمومی** (Claude، Gemini، OpenAI، Seedream، FLUX و هر مدل دیگر) از طریق دو Aggregator ساخته می‌شوند: **OpenRouter** و **APInex**.

### ۱.۱ ارائه‌دهنده‌ها (Providers)

```yaml
# apps/ai-worker/config/providers.yaml  [پیکربندی؛ کلیدها فقط از env]
providers:
  openrouter:
    base_url: https://openrouter.ai/api/v1
    api_key_env: OPENROUTER_API_KEY
    protocols: [openai_chat, openrouter_images]   # /chat/completions و /images
    allows_personal_images: true    # کلید قطع اضطراری؛ با false فوراً هیچ عکس خریداری به این Provider نمی‌رود
    extra_headers: {HTTP-Referer: "${APP_PUBLIC_URL}", X-Title: "<app-name>"}
  apinex:
    base_url: https://api.apinex.bond/v1
    api_key_env: APINEX_API_KEY
    protocols: [openai_chat, anthropic_messages]  # Claude روی /v1/messages؛ بقیه روی /v1/chat/completions
    image_endpoint: <from-docs>     # [تأیید شود از مستندات APInex] — بعد از تأیید، مسیرهای تصویری APInex به routing.yaml اضافه شوند
    allows_personal_images: true    # کلید قطع اضطراری؛ مثل OpenRouter
```

### ۱.۲ قابلیت‌ها و مسیرها

شناسه مدل‌ها **نمونه** هستند و قبل از استفاده باید با `GET /api/v1/images/models` و `GET /api/v1/models` در OpenRouter و صفحه مدل‌های APInex تأیید شوند (اسکریپت `tools/models-sync`، بخش ۱.۵).

```yaml
# apps/ai-worker/config/routing.yaml  [پیکربندی، قابل تغییر از ادمین]
capabilities:
  garment_on_model:      # STUDIO_DRESS — ویرایش تصویر چندمرجعی (Persona + لباس)
    - {provider: openrouter, protocol: openrouter_images, model: google/gemini-3.1-flash-image, timeout_s: 120}
    - {provider: openrouter, protocol: openrouter_images, model: openai/gpt-image-2.6, timeout_s: 180, use_markup_mask: true}
    - {provider: openrouter, protocol: openrouter_images, model: <seedream-latest>, timeout_s: 120}   # [تأیید شود]
  consumer_tryon:        # CONSUMER_TRYON — همان مدل‌ها؛ فقط مسیرهای allows_personal_images=true برای عکس واقعی
    - {provider: openrouter, protocol: openrouter_images, model: google/gemini-3.1-flash-image, timeout_s: 120}
    - {provider: openrouter, protocol: openrouter_images, model: openai/gpt-image-2.6, timeout_s: 180, use_markup_mask: true}
  model_create:          # STUDIO_MODEL_CREATE — متن به تصویر (مدل مجازی)
    - {provider: openrouter, protocol: openrouter_images, model: google/gemini-3.1-flash-image}
    - {provider: openrouter, protocol: openrouter_images, model: <flux-latest>}                      # [تأیید شود]
  product_shot:          # STUDIO_PRODUCT_SHOT — جداسازی محلی + پس‌زمینه با مدل ویرایش
    - {provider: local, model: background_removal_onnx}   # بخش ۵
    - {provider: openrouter, protocol: openrouter_images, model: google/gemini-3.1-flash-image}
  photoshoot_shot:       # PHOTOSHOOT_SHOT — سند 08؛ N کاندید روی ۱ تا ۲ مسیر برتر بنچمارک
    - {provider: openrouter, protocol: openrouter_images, model: google/gemini-3.1-flash-image, candidates: 3, timeout_s: 150}
    - {provider: openrouter, protocol: openrouter_images, model: openai/gpt-image-2.6, candidates: 2, use_markup_mask: true, timeout_s: 200}
    - {provider: apinex, protocol: images, model: <from-docs>}                                         # [تأیید شود]
  photoshoot_detail_fix: # گذر بازیابی جزئیات؛ فقط مدل‌های دارای ماسک
    - {provider: openrouter, protocol: openrouter_images, model: openai/gpt-image-2.6, use_markup_mask: true}
  identity_pack_create:  # IDENTITY_PACK_CREATE — ۶ تا ۸ نما از یک هویت ثابت
    - {provider: openrouter, protocol: openrouter_images, model: google/gemini-3.1-flash-image}
  realism_vlm_judge:     # سیگنال نرم «کجای تصویر غیرواقعی است»
    - {provider: openrouter, protocol: openai_chat, model: anthropic/claude-sonnet-5.5}
    - {provider: apinex, protocol: anthropic_messages, model: claude-sonnet-5.5}
  attribute_extraction:  # ENRICH_ATTRIBUTES — Vision LLM با خروجی JSON
    - {provider: openrouter, protocol: openai_chat, model: anthropic/claude-sonnet-5.5, response_format: json_schema}
    - {provider: openrouter, protocol: openai_chat, model: google/gemini-<flash-latest>}             # [تأیید شود]
    - {provider: apinex,     protocol: anthropic_messages, model: claude-sonnet-5.5}
  qc_vlm_judge:          # فقط یک سیگنال QC در کنار معیارهای عددی؛ هرگز داور تنها
    - {provider: openrouter, protocol: openai_chat, model: anthropic/claude-sonnet-5.5}
    - {provider: openrouter, protocol: openai_chat, model: openai/<gpt-latest-vision>}               # [تأیید شود]
  # فاز ۲ و ۳:
  query_understanding:   # تبدیل جستجوی فارسی به فیلتر ساخت‌یافته
    - {provider: apinex, protocol: openai_chat, model: <cheap-fast-model>}
    - {provider: openrouter, protocol: openai_chat, model: google/gemini-<flash-latest>}
  stylist_intent:        # نیت، بودجه، مناسبت ← JSON
    - {provider: openrouter, protocol: openai_chat, model: anthropic/claude-sonnet-5.5}
  stylist_explanation:   # توضیح فارسی ست انتخاب‌شده توسط بهینه‌ساز
    - {provider: openrouter, protocol: openai_chat, model: anthropic/claude-sonnet-5.5}
    - {provider: apinex,     protocol: anthropic_messages, model: claude-sonnet-5.5}
fallback_policy:
  on: [TIMEOUT, PROVIDER_5XX, RATE_LIMITED, CONTENT_REFUSED, QC_HARD_FAIL]
  max_total_attempts: 3
experiments:             # تقسیم ترافیک برای A/B (سند 06)
  garment_on_model: {split: {route_0: 0.8, route_1: 0.2}, until: null}
```

### ۱.۳ Adapterها

فقط سه Adapter عمومی + یک Fake + محلی؛ **بدون SDK واسط** (LiteLLM و مشابه ممنوع، CLAUDE.md). کلاینت HTTP مستقیم با `httpx`.

| Adapter | Endpoint | کاربرد |
| --- | --- | --- |
| `OpenRouterImagesAdapter` | `POST {base}/images` (مدل + prompt + تصاویر مرجع؛ خروجی base64) | تولید و ویرایش تصویر |
| `OpenAIChatAdapter` | `POST {base}/chat/completions` (هم OpenRouter هم APInex) | متن، Vision، JSON؛ و برای مدل‌های تصویری قدیمی که فقط از Chat با `modalities` پشتیبانی می‌شوند |
| `AnthropicMessagesAdapter` | `POST {base}/messages` (APInex) | Claude با Prompt caching |
| `LocalOnnxAdapter` | درون‌پردازه | جداسازی پس‌زمینه، Pose، Parsing |
| `FakeAdapter` | — | تست‌ها؛ تصویر ثابت، خطا، Timeout، امتناع محتوایی، خروجی با شکل اشتباه |

```python
class GenerationAdapter(Protocol):
    name: str
    def run(self, req: GenerationRequest, route: Route) -> GenerationResult: ...
    # این APIها همزمان (Sync) هستند؛ Job در صف خودمان async است، پس submit/poll لازم نیست.
```

- همه درخواست‌ها و پاسخ‌ها با Pydantic اعتبارسنجی شوند.
- هزینه واقعی از پاسخ یا API مصرف ارائه‌دهنده خوانده و در `GenerationTrace.costUsd` ثبت شود (سند 06). هزینه را از روی جدول قیمت حدس نزنید.
- امتناع محتوایی مدل (Refusal یا تصویر خالی) خطای `CONTENT_REFUSED` است، نه `PROVIDER_ERROR`؛ در داشبورد جدا شمرده شود چون ویرایش عکس افراد واقعی ممکن است توسط برخی مدل‌ها رد شود.
- خروجی هر مدل به ابعاد استاندارد پلتفرم (۲:۳، حداقل ۱۰۲۴×۱۵۳۶) Resize یا Pad شود؛ نسبت ابعاد از پارامترهای پشتیبانی‌شده همان مدل گرفته شود.
- اعتبار (Credit) خریدار/فروشنده فقط بعد از QC موفق Capture می‌شود؛ هزینه ارائه‌دهنده برای تلاش‌های ناموفق در هزینه پلتفرم حساب می‌شود و در قیمت‌گذاری اعتبار لحاظ شود.

### ۱.۴ حریم خصوصی و Aggregatorها

- **تصمیم مالک محصول (ADR 0011):** OpenRouter و APInex هر دو **بدون محدودیت نوع داده** استفاده می‌شوند: متن، تصاویر فروشنده، Persona و **عکس خریدار**. هر دو می‌توانند مسیر اول یا Fallback هر قابلیتی باشند؛ ترتیب فقط با نتیجه بنچمارک، هزینه و پایداری تعیین می‌شود.
- `allows_personal_images` فقط **کلید قطع اضطراری** است (پیش‌فرض `true` برای هر دو). اگر ادمین آن را برای یک Provider خاموش کند، Router عکس خریدار را فقط به مسیرهای دیگر می‌فرستد و اگر مسیری نماند خطای `PROVIDER_ERROR` با آزادسازی اعتبار می‌دهد.
- متن رضایت پرو در UI همچنان باید بگوید عکس برای پردازش به سرویس AI خارج از ایران ارسال می‌شود (رضایت آگاهانه خریدار)؛ حذف ۳۰ روزه عکس در فضای ذخیره‌سازی خودمان پابرجاست.
- در OpenRouter، اگر تنظیمات عدم نگهداری داده (ZDR) بدون افت کیفیت یا افزایش زیاد هزینه در دسترس بود، برای `consumer_tryon` فعال شود [تأیید شود؛ اختیاری، محدودیت نیست].
- متادیتای ارسالی به Aggregator شامل شناسه کاربر یا فروشگاه نباشد (فقط `job_id` هش‌شده).

### ۱.۵ کشف و همگام‌سازی مدل‌ها

`tools/models-sync` (پایتون) روزانه:
1. فهرست مدل‌های تصویری و متنی را از OpenRouter (`/images/models`، `/models?output_modalities=image`) و APInex می‌خواند.
2. پارامترهای پشتیبانی‌شده (تصاویر مرجع، ماسک، نسبت ابعاد، وضوح) و قیمت را در جدول `ModelCatalog` ذخیره می‌کند.
3. اگر مدلی در `routing.yaml` حذف یا بازنشسته شده باشد، هشدار ادمین می‌دهد. **هیچ مسیری خودکار عوض نمی‌شود**؛ مدل جدید فقط بعد از عبور از بنچمارک (سند 05) و EvalRun وارد Routing می‌شود.

## ۲. پیش‌پردازش

| مرحله | ابزار | خروجی |
| --- | --- | --- |
| اعتبارسنجی فایل | Pillow | MIME واقعی، حداقل ۵۱۲px ضلع کوتاه، حداکثر ۱۵MB، حذف EXIF |
| کیفیت عکس لباس | Laplacian variance (تاری)، روشنایی میانگین | هشدار به فروشنده قبل از مصرف اعتبار |
| کیفیت عکس خریدار | تشخیص یک نفر، تمام‌قد یا نیم‌تنه، ایستاده رو به دوربین (Pose) | رد با پیام راهنما قبل از مصرف اعتبار |
| نوع لباس | دسته محصول + تأیید Pose | ورودی `category` برای ارائه‌دهنده |
| تشخیص احتمالی کودک | آشکارساز چهره/سن سبک ONNX | فقط لایه دوم؛ رد در صورت شک |

## ۳. پرامپت و ورودی ساخت‌یافته

هر جا ارائه‌دهنده ورودی متنی دارد، متن از **داده ساخت‌یافته** ساخته می‌شود، نه دستی:

```
{category_en}. Keep exact garment silhouette: {length_class}, {fit}, {leg_shape}.
{if length_cm and model_height_cm: "Garment total length {length_cm} cm on a {model_height_cm} cm model."}
Preserve color, fabric texture, logos, buttons, pockets and stitching exactly.
Do not change the person's face, body shape or skin tone.
```

قالب‌ها در `config/prompts/*.j2` نسخه‌دار باشند و نسخه در `job.qc.promptVersion` ثبت شود.

### ۳.۱ ساخت درخواست برای مدل‌های عمومی ویرایش تصویر

مدل‌های عمومی برای پرو آموزش ندیده‌اند و همان خطر BeforeAI (تغییر فرم و طول لباس) را دارند؛ پس ورودی باید تا حد ممکن مقید باشد:

1. **تصاویر مرجع به ترتیب ثابت:** (۱) تصویر شخص یا Persona، (۲) تصویر اصلی لباس روی پس‌زمینه ساده، (۳) در صورت وجود، نمای نزدیک بافت یا جزئیات. نقش هر تصویر در متن صریح گفته شود («Image 1 is the person, Image 2 is the garment»).
2. **ماسک ناحیه** (برای مدل‌هایی که ماسک یا Markup می‌پذیرند، مثل `use_markup_mask`): ماسک از **طرح هندسی لباس جدید** ساخته شود، نه از لباس فعلی شخص؛ با Pose و طول ثبت‌شده لباس، ناحیه‌ای به اندازه طول و عرض واقعی لباس هدف (سند 02، `GarmentMeasurement`).
3. **پرامپت از داده ساخت‌یافته** (قالب بالا) + جمله منفی ثابت درباره حفظ چهره، بدن و پس‌زمینه.
4. **دو گذر برای موارد دشوار** [آزمایش در فاز ۰]: گذر اول حذف لباس فعلی در ناحیه هدف به لباس ساده خنثی، گذر دوم پوشاندن لباس جدید. هزینه دو برابر؛ فقط اگر بنچمارک بهبود معنادار نشان داد.
5. پرامپت‌ها برای هر مدل جدا نسخه‌دار باشند (`config/prompts/{capability}/{model_family}.j2`)؛ یک پرامپت برای همه مدل‌ها فرض نشود.

## ۴. کنترل کیفیت (QC) پس از تولید

| بررسی | روش | آستانه پیش‌فرض [پیکربندی] | نوع |
| --- | --- | --- | --- |
| خروجی معتبر | ابعاد، فایل سالم، یک نفر در تصویر | — | سخت |
| رنگ لباس | ΔE2000 میانگین ناحیه لباس خروجی در برابر ورودی (بعد از نرمال‌سازی نور) | ≤ ۱۰ پاس، ۱۰ تا ۱۶ مرزی، > ۱۶ رد | سخت |
| شباهت ظاهری لباس | شباهت کسینوسی Embedding برش لباس (DINOv2 یا SigLIP) | ≥ ۰.۷۵ پاس، ۰.۶۵ تا ۰.۷۵ مرزی | نرم |
| طول بالاتنه | `(y_hem − y_shoulder) / (y_hip − y_shoulder)` از Pose + Parsing در خروجی، مقایسه با `length_class` یا طول ثبت‌شده | خطای ≤ ۱۵٪ | سخت اگر طول ثبت شده؛ نرم اگر نه |
| فرم پاچه | `leg_opening_width / hip_width` در خروجی در برابر همان نسبت در تصویر محصول | خطای ≤ ۲۰٪ | سخت برای `leg_shape ∈ {WIDE, FLARED, BAGGY, STRAIGHT}` |
| حفظ چهره (فقط پرو و Persona) | شباهت Embedding چهره ورودی و خروجی | ≥ ۰.۶ [تأیید شود با مدل انتخابی] | سخت |
| لوگو و متن | OCR روی ورودی و خروجی؛ مقایسه رشته | اگر ورودی متن خوانا دارد، خروجی باید همان را داشته باشد | نرم |
| ایمنی | طبقه‌بند NSFW روی خروجی | امتیاز بالا = رد | سخت |

**تصمیم نهایی:**

| حالت | استودیو | پرو خریدار |
| --- | --- | --- |
| همه سخت پاس، نرم پاس | `SUCCEEDED` | `SUCCEEDED` |
| سخت پاس، نرم مرزی | `NEEDS_REVIEW` با توضیح | `SUCCEEDED` + برچسب «جزئیات ممکن است دقیق نباشد» |
| سخت رد | تلاش مجدد با Adapter بعدی | تلاش مجدد |
| رد بعد از `max_total_attempts` | `FAILED`، آزادسازی اعتبار | `FAILED`، پیام صادقانه، آزادسازی اعتبار |

قابلیت `qc_vlm_judge` فقط یک سیگنال نرم است (مثلاً «آیا طول و فرم لباس خروجی با تصویر ۲ یکسان است؟» با پاسخ JSON) و وزن آن با کالیبراسیون تعیین می‌شود.

QC را با مجموعه برچسب‌خورده انسانی کالیبره کنید (`05-testing-quality.md`). Precision و Recall هر بررسی در داشبورد ادمین دیده شود. یک VLM هرگز تنها داور نیست.

## ۵. مدل‌های محلی مجاز (CPU، ONNX)

فقط با لایسنس تجاری‌مجاز. **قبل از استفاده، لایسنس کد و وزن هر مدل در `docs/adr/` ثبت شود.**

| کاربرد | گزینه‌ها | وضعیت لایسنس |
| --- | --- | --- |
| Pose | DWPose یا MediaPipe Pose | [تأیید شود] |
| Human parsing | SegFormer آموزش‌دیده روی برچسب لباس، یا SAM 2 با Prompt از Pose | [تأیید شود؛ لایسنس وزن‌ها] |
| جداسازی پس‌زمینه | BiRefNet یا RMBG (فقط نسخه با لایسنس تجاری) | [تأیید شود] |
| Embedding تصویر | DINOv2، SigLIP | [تأیید شود] |
| Embedding چهره | مدلی با لایسنس تجاری صریح | [تأیید شود؛ وزن‌های پیش‌آموخته InsightFace را با دقت بررسی کنید] |
| OCR | PaddleOCR یا Tesseract | [تأیید شود] |
| NSFW | طبقه‌بند با لایسنس باز | [تأیید شود] |

**ممنوع در تولید:** CatVTON، IDM-VTON، OOTDiffusion، StableVITON و هر وزن آموزش‌دیده روی VITON-HD یا DressCode (غیرتجاری). استفاده فقط در `tools/benchmark` برای مقایسه داخلی.

## ۶. غنی‌سازی ویژگی (ENRICH_ATTRIBUTES)

ورودی: تصاویر اصلی + عنوان + توضیح. خروجی JSON با Schema ثابت (`packages/contracts/attributes.ts`) شامل هر ویژگی، مقدار و `confidence`. ذخیره با `source=AI_EXTRACTED`. ویژگی با confidence < ۰.۶ در پنل به‌صورت «پیشنهادی» نمایش داده می‌شود و تا تأیید فروشنده در ویترین نمی‌آید. AI **هرگز** اندازه سانتی‌متری تولید نمی‌کند.

## ۷. هزینه

- هزینه اعتباری هر نوع کار در جدول `settings` [پیکربندی]: `STUDIO_DRESS=7`، `STUDIO_MODEL_CREATE=6`، `STUDIO_PRODUCT_SHOT=4`، `CONSUMER_TRYON=4`، `ENRICH_ATTRIBUTES=0` (در MVP رایگان، سقف ۵۰۰ محصول در ماه).
- Cache: کلید `sha256(inputs + model + promptVersion)`؛ اگر خروجی موفق قبلی وجود دارد، بدون فراخوانی برگردانده شود. هزینه Cache-hit برای فروشنده = ۱ اعتبار [پیکربندی].
- پیش‌نمایش: برای مدل‌هایی که وضوح یا کیفیت قابل تنظیم دارند، در فاز ۲ پیش‌نمایش کم‌وضوح ارزان سپس نهایی بررسی شود. در MVP یک خروجی در هر کار.
- هزینه هر مدل متفاوت و با واحدهای مختلف (هر تصویر، هر توکن، هر مگاپیکسل) است؛ داشبورد هزینه باید «هزینه هر تصویر تأییدشده» را برای هر مسیر نشان دهد، نه قیمت اسمی.
