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
COPY apps/api/prisma apps/api/prisma
COPY apps/api/src apps/api/src
COPY packages/test-schema packages/test-schema
RUN npm run db:generate -w @aqp/api && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api ./apps/api
COPY --from=build /app/packages/test-schema ./packages/test-schema
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
USER 10001:10001
WORKDIR /app/apps/api
EXPOSE 4000
ENTRYPOINT ["node", "src/server.js"]
