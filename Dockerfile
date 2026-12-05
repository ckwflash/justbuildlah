# Single-container build: Node serves the built React client.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts vitest.config.ts ./
COPY client ./client
COPY server ./server
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY package.json package-lock.json ./
# Runtime needs no dependencies beyond Node built-ins (server is bundled).
EXPOSE 8080
CMD ["node", "dist/server/index.js"]
