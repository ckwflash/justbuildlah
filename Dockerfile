# Agak-Agak — Family Recipe Preserver
# Node 22 slim + ffmpeg for server-side keyframe & voice-clip extraction

FROM node:22-slim

# ffmpeg for multimodal media processing (gracefully skipped if absent,
# but we always install it here for full Cloud Run capability)
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first for better layer caching
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Copy source and build
COPY . .
RUN npm run build

# Writable data dirs for uploaded videos/extracted media and recipe JSON store
RUN mkdir -p data/uploads data/recipes

ENV PORT=8080 \
    NODE_ENV=production

EXPOSE 8080

CMD ["npm", "start"]