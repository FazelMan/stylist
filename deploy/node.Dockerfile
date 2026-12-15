# syntax=docker/dockerfile:1
# Node services (M1.12 deploy): one install of the pnpm workspace, a build stage per target
# (1405/09/24: the api target no longer builds the web app, and a code change reinstalls nothing).
#   docker build -f deploy/node.Dockerfile --target api -t stylist-api .
#   docker build -f deploy/node.Dockerfile --target web -t stylist-web \
#     --build-arg API_INTERNAL_URL=http://api:4000 --build-arg PUBLIC_SITE_URL=https://example.ir .
# Next.js compiles the /v1 rewrite at build time, hence the build arguments of the web target.
FROM node:22.22.3-alpine3.22@sha256:cd7807368cf24826297cbad5dca1a44972ccfd770647db52a8c7589eb4599ac8 AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
# The workspace belongs to `node` from the start: the api target runs as node with no
# `COPY --chown` of the whole tree (48 s and a second copy of node_modules on 1405/09/24).
RUN corepack enable && mkdir -p /pnpm /app /home/node/.cache \
    && chown node:node /pnpm /app /home/node/.cache
WORKDIR /app
USER node

# Dependencies from the manifests only (no workspace package has an install script of its own):
# a change of source reuses this layer, the install runs only when a package.json or the lockfile
# changes. One stage for both targets, so both images share it.
FROM base AS deps
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY --chown=node:node --parents apps/*/package.json packages/*/package.json tools/*/package.json ./
# The store and pnpm's metadata cache (467 MB under ~/.cache/pnpm) are cache mounts: neither is
# in the image, and both are reused by the next install.
RUN --mount=type=cache,id=pnpm-node,target=/pnpm/store,uid=1000,gid=1000 \
    --mount=type=cache,id=pnpm-meta-node,target=/home/node/.cache/pnpm,uid=1000,gid=1000 \
    pnpm install --frozen-lockfile

# The source, without build arguments: shared by both targets.
FROM deps AS source
COPY --chown=node:node . .

# Turbo's cache stays between deploys (a cache mount, never in an image): packages whose inputs
# did not change are restored instead of built. `locked`: the two builds take turns, so the api
# and web builds never use the build slice's memory at the same time. Entries older than 7 days
# are dropped, so the mount stays small on the shared host.
FROM source AS build-api
RUN --mount=type=cache,id=turbo-node,target=/app/.turbo/cache,uid=1000,gid=1000,sharing=locked \
    find .turbo/cache -type f -mtime +7 -delete; \
    pnpm turbo run build --filter=@stylist/api

FROM source AS build-web
ARG API_INTERNAL_URL=http://api:4000
ARG PUBLIC_SITE_URL=http://localhost:3000
ARG NEXT_PUBLIC_DEMO_MODE=false
RUN --mount=type=cache,id=turbo-node,target=/app/.turbo/cache,uid=1000,gid=1000,sharing=locked \
    find .turbo/cache -type f -mtime +7 -delete; \
    NEXT_OUTPUT=standalone NODE_ENV=production API_INTERNAL_URL=$API_INTERNAL_URL \
    PUBLIC_SITE_URL=$PUBLIC_SITE_URL NEXT_PUBLIC_DEMO_MODE=$NEXT_PUBLIC_DEMO_MODE \
    pnpm turbo run build --filter=@stylist/web

# API, and the one-shot migration job (`pnpm db:migrate`, needs the prisma CLI of packages/db).
# The build stage itself, so no copy: the web app is never built for this target.
FROM build-api AS api
ENV NODE_ENV=production
EXPOSE 4000
CMD ["node", "apps/api/dist/main.js"]

# Web: the standalone server only (no workspace, no dev dependencies).
FROM node:22.22.3-alpine3.22@sha256:cd7807368cf24826297cbad5dca1a44972ccfd770647db52a8c7589eb4599ac8 AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build-web --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build-web --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build-web --chown=node:node /app/apps/web/public ./apps/web/public
RUN rm -f apps/web/.env apps/web/.env.production
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
