# Dividend Compass web — Next.js production image.
FROM node:22-bookworm-slim AS build

WORKDIR /workspace
COPY apps/web/package.json apps/web/package-lock.json ./apps/web/
COPY packages/shared ./packages/shared
WORKDIR /workspace/apps/web
RUN npm ci --no-audit --no-fund

COPY apps/web ./
ARG NEXT_PUBLIC_API_URL=/api
ARG NEXT_BASE_PATH=
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_BASE_PATH=${NEXT_BASE_PATH} \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /workspace/apps/web
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=build /workspace/apps/web/.next ./.next
COPY --from=build /workspace/apps/web/node_modules ./node_modules
COPY --from=build /workspace/apps/web/public ./public
COPY apps/web/package.json apps/web/next.config.ts apps/web/tsconfig.json ./
COPY --from=build /workspace/packages/shared /workspace/packages/shared

RUN useradd --create-home --uid 10002 nextuser \
    && chown -R nextuser:nextuser /workspace/apps/web
USER nextuser
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
