# «تغییر ژست و پس‌زمینه» در تولید با کلید جدا، ۳۰ آذر ۱۴۰۵

وضعیت: **پذیرفته‌شده؛ آمادهٔ انتشار بعد از EvalRun** (درخواست مالک، ۲۱ دسامبر ۲۰۲۶).

## زمینه

- مالک خواست ابزار «تغییر ژست و پس‌زمینه» (`STUDIO_RESTYLE`) هم در تولید کار کند.
- ADR 0074 فقط `STUDIO_DRESS` را به worker تولید (`WORKER_SCOPE=media_stylist`) داده بود.
- `STUDIO_RESTYLE` زیر کلید مشترک `studio.tools` (NOT_READY) بود.
- مسیر آن در `routing.yaml` روی `grok-imagine-2` بود. این مدل در سنجش‌های استودیو اغلب مرجع را نادیده گرفت.

## تصمیم

1. **کلید قابلیت جدا:** `studio.restyle` با وضعیت BETA و `enforced=true`، فقط برای فروشگاه.
   - تابع `studioFeature` به `packages/contracts` منتقل شد تا API و پنل از یک نگاشت استفاده کنند:
     - `DRESS` ← `studio.dress`
     - `RESTYLE` ← `studio.restyle`
     - بقیهٔ ابزارها ← `studio.tools`
   - کلید جدید برای همهٔ فروشگاه‌ها خاموش شروع می‌شود تا مدیر ارشد روشنش کند.
2. **کلید worker:** `WORKER_STUDIO_RESTYLE` (پیش‌فرض false). API و worker همین متغیر را می‌خوانند.
   - worker با `media_stylist` نوع `STUDIO_RESTYLE` را فقط وقتی برمی‌دارد که این کلید روشن باشد.
   - این کار را با `routing.studio.yaml` اجرا می‌کند.
   - `ai-status?type=STUDIO_RESTYLE` فقط در همین حالت available است. ai-status عمومی همچنان DISABLED می‌ماند.
3. **مسیر:** `routing.studio.yaml` (نسخهٔ `routing-studio-2026-12-21.1`) مسیر `restyle` را اضافه کرد.
   - مسیر همان مسیر سنجیدهٔ لباس روی مدل است: nano-banana-3، یک بار دیگر nano، سپس gpt-image-2.6-flare.
   - هر درخواست یک تصویر برمی‌گرداند. بدترین هزینه ۱۱ سنت برای هر کار است.
4. **بررسی شروع:** `assert_studio_ready` برای هر نوع روشن، مسیر خودش را می‌خواهد.
   - فایل studio فقط قابلیت‌های `garment_on_model` و `restyle` را می‌پذیرد.
   - نوع ناشناخته یا مسیرِ کم‌شده باعث `CONFIG_INVALID` می‌شود.

## انتشار (قاعدهٔ ۱۲)

- فایل مسیر PROVISIONAL است. همان استثنای ADR 0074 برقرار است:
  - کار فقط برای فروشگاهی اجرا می‌شود که کلیدش روشن است.
  - هر خروجی از QC عبور می‌کند.
  - انتشار فقط بعد از تأیید فروشنده انجام می‌شود.
- این تغییر همراه با پرامپت‌های `garment_on_model@8` و `restyle@3` فقط بعد از EvalRun منتشر می‌شود.
- EvalRun پولی است و با کلید APInex روی دستگاه مالک اجرا می‌شود.
- تا آن زمان `WORKER_STUDIO_RESTYLE` در سرور false می‌ماند.

## پیامدها

- در کنسول `/admin/features` یک ردیف تازه دیده می‌شود: «تغییر ژست و پس‌زمینه (استودیو)».
- کارهای دسته‌ای RESTYLE هم با همین کلید کنترل می‌شوند.
- برای برگرداندن کافی است `WORKER_STUDIO_RESTYLE=false` شود. worker آن نوع را دیگر برنمی‌دارد و API ساخت کار را با `AI_UNAVAILABLE` رد می‌کند.
