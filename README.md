# استایلیست

پلتفرم هوشمند تجارت پوشاک. مشخصات کامل: [`docs/README.md`](docs/README.md)؛ قواعد کار: [`CLAUDE.md`](CLAUDE.md)؛ وضعیت: [`docs/PROGRESS.md`](docs/PROGRESS.md).

## پیش‌نیازها

- Node 24 (`.nvmrc`) و pnpm 11.5.1 (`corepack enable`)
- Docker با Compose (Docker Desktop یا Kiri)
- uv (برای `apps/ai-worker`؛ Python 3.12 را خودش نصب می‌کند)

## راه‌اندازی روی ماشین تازه

```bash
cp .env.example .env
```

```bash
pnpm install
```

```bash
pnpm db:up
```

```bash
pnpm db:migrate && pnpm db:seed
```

```bash
pnpm dev
```

- وب: http://localhost:3000/login — پنل: `/dashboard`
- API: http://localhost:4000/v1/health
- کد OTP در توسعه: در لاگ API (`fake SMS (development only)`) یا `GET http://localhost:4000/v1/dev/sms-outbox?phone=09…`
- کنسول MinIO: http://localhost:9001

`pnpm db:up` همان `docker compose -f infra/docker-compose.yml up` است، با این تفاوت که منتظر سالم شدن سرویس‌ها می‌ماند و Bucketها را می‌سازد.

## تست

| دستور                                      | چه چیزی                                                       |
| ------------------------------------------ | ------------------------------------------------------------- |
| `pnpm lint && pnpm typecheck && pnpm test` | Lint، Typecheck، تست‌های Unit، تست‌های بحرانی و pytest        |
| `pnpm test:integration`                    | API روی Postgres و Redis واقعی (Testcontainers)               |
| `pnpm test:critical`                       | تست‌های بحرانی (`packages/test-critical`)؛ هرگز skip نمی‌شوند |
| `pnpm test:e2e`                            | Playwright (۳۷۵px و دسکتاپ)؛ نیاز به `pnpm db:up` و Migration |

روی Kiri، Testcontainers مقدار `DOCKER_HOST` را خودش از `docker context` می‌خواند. اگر CDN مرورگرهای Playwright در دسترس نبود، `PW_CHROMIUM_EXECUTABLE` را به یک Chromium نصب‌شده بدهید (`.env.example`).
