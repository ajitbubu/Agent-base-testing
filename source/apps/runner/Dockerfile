FROM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/controller/package.json apps/controller/package.json
COPY apps/runner/package.json apps/runner/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/test-schema/package.json packages/test-schema/package.json
RUN npm ci --omit=dev --ignore-scripts -w @aqp/customer-runner -w @aqp/worker -w @aqp/test-schema

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=dependencies /app/node_modules ./node_modules
COPY apps/api/src/execution-providers.js apps/api/src/execution-providers.js
COPY apps/runner apps/runner
COPY apps/worker/src apps/worker/src
COPY packages/test-schema packages/test-schema
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
USER 10001:10001
ENTRYPOINT ["node", "apps/runner/src/runner.js"]
CMD ["start"]
