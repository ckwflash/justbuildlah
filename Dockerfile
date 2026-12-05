# syntax=docker/dockerfile:1

# ==========================================================================
# JioSync — multi-stage build for Google Cloud Run
#   client: vite build -> dist/
#   server: esbuild bundle -> dist-server/index.mjs
# The runtime image ships both: Express serves the API and the static client.
# ==========================================================================

# --------------------------- base ----------------------------------------
FROM node:22-slim AS base
WORKDIR /app
ENV NODE_ENV=development
# Faster, more reliable installs in CI/containers.
ENV npm_config_update_notifier=false

# --------------------------- deps ----------------------------------------
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci || npm install

# --------------------------- build ---------------------------------------
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Client bundle + server bundle.
RUN npm run build

# --------------------------- runtime -------------------------------------
FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

# Only the server bundle plus production dependencies.
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY --from=build /app/dist-server ./dist-server
COPY --from=build /app/dist ./dist
COPY shared ./shared

# Session store lives on a writable volume; mounted disk or emptyDir on Cloud Run.
# server/services/storage.ts resolves JIOSYNC_DATA_DIR first and falls back to
# DATA_DIR, so both names point at the same directory.
ENV JIOSYNC_DATA_DIR=/app/data/sessions
ENV DATA_DIR=/app/data/sessions

# Create + hand the data dir to the unprivileged user BEFORE dropping privileges:
# `USER node` first and `mkdir` after means "permission denied" on docker build.
RUN mkdir -p /app/data/sessions && chown -R node:node /app/data

# Non-root user, per Cloud Run best practice.
USER node

EXPOSE 8080

CMD ["node", "dist-server/index.mjs"]