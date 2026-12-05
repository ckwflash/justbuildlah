# HDB Checker ticket-02 slice: one container serving the static browser build
# and the analysis server, with ffmpeg/ffprobe available to the pipeline.
#
# The compiled dist JS cannot resolve sibling-classifier TS imports, so the
# container runs the TS sources through tsx (same as local start).
FROM node:24-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first for layer caching.
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# Sources (server TS + sibling classifier TS it imports at runtime) and the
# prebuilt browser bundle from the host (npm run build before docker build).
COPY src ./src
COPY tsconfig.json ./
COPY docker/hdb-classifier /hdb-classifier-tmp
RUN mkdir -p /hdb-classifier/src && cp /hdb-classifier-tmp/* /hdb-classifier/src/ && rm -rf /hdb-classifier-tmp
RUN ln -s /app/node_modules /hdb-classifier/node_modules
COPY dist/public ./dist/public

ENV PORT=8080
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/server.ts"]
