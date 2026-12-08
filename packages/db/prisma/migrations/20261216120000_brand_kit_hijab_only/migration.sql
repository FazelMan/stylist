-- Owner request 2026-12-08: default of «فقط تصاویر با حجاب» for the studio's people tools.
ALTER TABLE "brand_kits" ADD COLUMN "hijabOnly" BOOLEAN NOT NULL DEFAULT false;
