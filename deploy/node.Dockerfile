# syntax=docker/dockerfile:1
# Node services (M1.12 deploy): one build of the pnpm workspace, two targets.
#   docker build -f deploy/node.Dockerfile --target api -t stylist-api .
#   docker build -f deploy/node.Dockerfile --target web -t stylist-web \
#     --build-arg API_INTERNAL_URL=http://api:4000 --build-arg PUBLIC_SITE_URL=https://example.ir .
# Next.js compiles the /v1 rewrite at build time, hence the build arguments of the web target.
FROM node:22.22.3-alpine3.22@sha256:cd7807368cf24826297cbad5dca1a44972ccfd770647db52a8c7589eb4599ac8 AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

FROM base AS build
ARG API_INTERNAL_URL=http://api:4000
ARG PUBLIC_SITE_URL=http://localhost:3000
ARG NEXT_PUBLIC_DEMO_MODE=false
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@stylist/api
RUN NEXT_OUTPUT=standalone NODE_ENV=production API_INTERNAL_URL=$API_INTERNAL_URL \
    PUBLIC_SITE_URL=$PUBLIC_SITE_URL NEXT_PUBLIC_DEMO_MODE=$NEXT_PUBLIC_DEMO_MODE pnpm turbo run build --filter=@stylist/web

# API, and the one-shot migration job (`pnpm db:migrate`, needs the prisma CLI of packages/db).
FROM base AS api
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app /app
RUN rm -rf /app/apps/web/.next/cache
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/main.js"]

# Web: the standalone server only (no workspace, no dev dependencies).
FROM node:22.22.3-alpine3.22@sha256:cd7807368cf24826297cbad5dca1a44972ccfd770647db52a8c7589eb4599ac8 AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
RUN rm -f apps/web/.env apps/web/.env.production
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
