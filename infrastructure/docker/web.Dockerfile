# SaAnMi APP – Webanwendung + Caddy.
# Stufe 1 baut die Expo-Webversion (statische Dateien). Sie läuft immer auf der
# Plattform des Build-Rechners ($BUILDPLATFORM), denn das Ergebnis ist reines
# HTML/JS und damit architekturunabhängig. Stufe 2 ist das multi-arch Caddy-Image.
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS web-build

WORKDIR /repo
ENV EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1

COPY package.json package-lock.json ./
COPY apps/client/package.json apps/client/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/validation/package.json packages/validation/
COPY packages/design-system/package.json packages/design-system/
RUN npm ci --no-audit --no-fund

COPY packages/ packages/
COPY apps/client/ apps/client/

# Öffentliche API-Adresse (kein Geheimnis). Standard: gleicher Ursprung.
ARG EXPO_PUBLIC_API_URL=/api
ENV EXPO_PUBLIC_API_URL=$EXPO_PUBLIC_API_URL
RUN npm run build:web --workspace @saanmi/client

FROM caddy:2-alpine
COPY infrastructure/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /repo/apps/client/dist /srv/web
