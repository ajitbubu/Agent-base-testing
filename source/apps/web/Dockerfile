FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/controller/package.json apps/controller/package.json
COPY apps/runner/package.json apps/runner/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/test-schema/package.json packages/test-schema/package.json
RUN npm ci --ignore-scripts
COPY apps/web apps/web
RUN npm run build -w @aqp/web && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/web ./apps/web
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx && mkdir -p /app/apps/web/.next/cache && chown -R 10001:10001 /app/apps/web/.next/cache
USER 10001:10001
WORKDIR /app/apps/web
EXPOSE 3000
ENTRYPOINT ["node", "../../node_modules/next/dist/bin/next", "start", "-p", "3000"]
