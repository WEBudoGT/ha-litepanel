FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-alpine AS runtime-base
FROM runtime-base AS runtime-arm64
LABEL io.hass.arch="aarch64"
FROM runtime-base AS runtime-amd64
LABEL io.hass.arch="amd64"
FROM runtime-${TARGETARCH:-amd64}
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
EXPOSE 8080
CMD ["node","dist/main.js"]
ARG TARGETARCH
ARG BUILD_VERSION=0.5.1
LABEL io.hass.type="app" io.hass.version="${BUILD_VERSION}"
COPY Apache-2.0.txt MDI-LICENSE.txt ./
