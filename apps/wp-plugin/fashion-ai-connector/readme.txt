=== Fashion AI Connector ===
Requires at least: 6.4
Tested up to: 7.1
Requires PHP: 8.1
WC requires at least: 8.0
WC tested up to: 11.3
Stable tag: 0.1.0
License: GPL-2.0-or-later

اتصال فروشگاه ووکامرس به پلتفرم هوشمند پوشاک.

== Description ==

* همگام‌سازی محصولات، تنوع‌ها، قیمت (تومان یا ریال) و موجودی با پلتفرم؛ تغییرات با Webhook امضاشده و صف Action Scheduler ارسال می‌شوند.
* ثبت ابعاد لباس روی هر تنوع (کلیدها بر اساس دسته نگاشت‌شده) و قد مدل.
* نگاشت دسته‌های فروشگاه به دسته‌های پلتفرم با پیشنهاد خودکار.
* متاباکس «عکاسی مجازی» در صفحه ویرایش محصول و Bulk action «عکاسی مجازی برای محصولات انتخاب‌شده».
* جدول سایز: شورت‌کد `[fashion_ai_size_table]` یا درج خودکار. هیچ تماسی با پلتفرم هنگام نمایش صفحه محصول انجام نمی‌شود.

== Installation ==

1. افزونه را نصب و فعال کنید. پیوندهای یکتا باید غیر از «ساده» باشند (REST در /wp-json).
2. در پنل فروشنده «اتصال ووکامرس» کد اتصال بسازید.
3. در «ووکامرس ← Fashion AI» کد را وارد کنید و دسترسی خواندن و نوشتن را تأیید کنید (سایت باید HTTPS باشد).
4. در زبانه «نگاشت دسته‌ها» دسته‌ها را نگاشت کنید؛ محصولات دسته‌های بدون نگاشت همگام نمی‌شوند.

== Development ==

* Unit tests (no WordPress): `composer install && vendor/bin/phpunit`
* Real WordPress + WooCommerce smoke test (Docker): `tests/smoke/run.sh`
* wp-env: `npx @wordpress/env@12.3.0 start`, then
  `npx @wordpress/env@12.3.0 run tests-cli --env-cwd=wp-content/plugins/fashion-ai-connector vendor/bin/phpunit`
