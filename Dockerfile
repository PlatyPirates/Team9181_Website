# syntax=docker/dockerfile:1.7
FROM node:24-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Public values only: they are baked into the browser bundle.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SITE_URL
RUN npm run build

FROM base
LABEL org.opencontainers.image.title=team9181-website
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# Which build this is, for Admin > Deployments. Last, so it doesn't spoil the build cache.
ARG APP_TAG
ARG APP_TITLE_B64
ARG APP_BUILT_AT
ENV APP_TAG=$APP_TAG APP_TITLE_B64=$APP_TITLE_B64 APP_BUILT_AT=$APP_BUILT_AT
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server.js"]
