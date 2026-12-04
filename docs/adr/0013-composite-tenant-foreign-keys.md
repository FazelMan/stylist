# ADR 0013 — `shopId` در همه جدول‌های Tenant و کلید خارجی ترکیبی والد و فرزند

- **وضعیت:** پذیرفته‌شده
- **تاریخ:** 2026-12-04
- **تصمیم‌گیرنده:** مالک محصول (Q18 در `docs/PROGRESS.md`)
- **مرتبط:** `CLAUDE.md` قاعده معماری ۳، `docs/04-security-privacy.md` بخش ۲، `docs/02-data-model.md` بخش ۳

## زمینه

قاعده Tenant isolation می‌گوید هر کوئری روی داده فروشنده باید `shopId` داشته باشد؛ لایه اول یک Prisma extension است که کوئری بدون `shopId` را رد می‌کند و لایه دوم Row-Level Security در Postgres با `SET app.shop_id`.

در Schema سند 02، چند جدول فرزند ستون `shopId` ندارند و Tenant آن‌ها فقط از راه والد معلوم می‌شود: `Variant`، `ProductAttribute`، `GarmentMeasurement` (والد: `Product`) و `ShopperPhoto`. در نتیجه:

1. Prisma extension نمی‌تواند روی این مدل‌ها `shopId` را اجباری کند.
2. Policy RLS برای آن‌ها به Join یا Subquery روی والد نیاز دارد که کند، پیچیده و مستعد خطاست.

اگر فقط `shopId` را Denormalize کنیم، خطر تازه‌ای پیدا می‌شود: ردیف فرزند ممکن است `shopId` متفاوت از والدش داشته باشد (باگ کد، Import گروهی، Webhook ووکامرس)؛ آن‌وقت RLS ردیف را به فروشگاه اشتباه نشان می‌دهد.

## تصمیم

1. **`shopId` در همه جدول‌های Tenant:** هر جدولی که داده یک فروشگاه را نگه می‌دارد ستون `shopId String` (NOT NULL) دارد، از جمله `Variant`، `ProductAttribute`، `GarmentMeasurement`، `GarmentPhoto` و `ShopperPhoto`.
2. **کلید یکتای ترکیبی روی والدها:** روی هر مدل Tenant که فرزند Tenant دارد (`Product`، `Variant`، `Media`، `IdentityPack`، `PhotoshootBatch` و هر والد بعدی) `@@unique([id, shopId])` گذاشته می‌شود.
3. **کلید خارجی ترکیبی در فرزندها:** رابطه فرزند با والد Tenant همیشه ترکیبی است:

   ```prisma
   model Product {
     id     String @id @default(cuid())
     shopId String
     shop   Shop   @relation(fields: [shopId], references: [id])
     variants Variant[]
     // ...
     @@unique([id, shopId])
   }

   model Variant {
     id        String  @id @default(cuid())
     shopId    String
     productId String
     product   Product @relation(fields: [productId, shopId], references: [id, shopId], onDelete: Cascade)
     shop      Shop    @relation(fields: [shopId], references: [id])
     // ...
     @@unique([id, shopId])
     @@index([shopId, productId])
   }
   ```

   به این ترتیب Postgres هر درج یا تغییری را که `shopId` فرزند را با والد ناسازگار کند رد می‌کند؛ ناسازگاری در سطح دیتابیس غیرممکن است، نه فقط در کد.
4. **کلید خارجی اختیاری:** اگر کلید والد اختیاری باشد (مثل `Media.productId`)، رابطه باز هم ترکیبی است. Postgres با `MATCH SIMPLE` وقتی `productId` خالی است بررسی را انجام نمی‌دهد و وقتی پر است سازگاری `shopId` را اجبار می‌کند.
5. **والد غیر Tenant:** اگر والد خودش متعلق به یک فروشگاه نیست (مثل `ShopperSession` برای `ShopperPhoto`، یا `Category`)، رابطه با آن والد ساده می‌ماند و `shopId` فقط با کلید خارجی ساده به `Shop` وصل است.
6. **RLS و Prisma extension:** چون همه جدول‌های Tenant ستون `shopId` دارند، Policy RLS برای همه یکسان است (`shop_id = current_setting('app.shop_id')`) و extension روی همه این مدل‌ها `shopId` را اجباری می‌کند.

## تست اجباری

در `packages/test-critical` (هرگز skip نمی‌شود)، روی Postgres واقعی:

- درج `Variant` با `productId` یک محصول فروشگاه A و `shopId` فروشگاه B ← دیتابیس خطای Foreign key می‌دهد (کد Prisma `P2003`، یا SQLSTATE `23503`).
- تغییر `shopId` یک `Variant` موجود به فروشگاه دیگر ← همان خطا.
- همین دو حالت برای هر جدول فرزند Tenant دیگر به‌صورت پارامتری تکرار شود.

## پیامدها

**مثبت**
- جداسازی Tenant در سه لایه: Prisma extension، RLS، و قید کلید خارجی.
- Policy RLS یکسان و ساده برای همه جدول‌ها، بدون Join.
- کوئری‌های فیلترشده با `shopId` روی جدول‌های فرزند ایندکس مستقیم دارند.

**منفی**
- یک ستون و یک ایندکس یکتای اضافه روی هر جدول Tenant.
- کد ساخت فرزند باید `shopId` را صریح بدهد (Prisma اجبارش می‌کند، پس فراموش شدنی نیست).
- جابه‌جایی محصول بین فروشگاه‌ها پشتیبانی نمی‌شود (در مشخصات هم وجود ندارد).

## جایگزین‌های ردشده

- **بدون `shopId` در فرزند و RLS با Subquery روی والد:** کند و پیچیده؛ Prisma extension هم نمی‌تواند اجبارش کند.
- **`shopId` بدون کلید خارجی ترکیبی:** ساده‌تر، ولی ناسازگاری والد و فرزند فقط با تست کد قابل تشخیص است، نه با دیتابیس.
- **Trigger برای بررسی سازگاری:** همان نتیجه با منطق دست‌نویس بیشتر؛ قید کلید خارجی استاندارد و اعلانی است.
