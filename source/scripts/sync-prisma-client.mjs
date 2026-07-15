// Ensures every workspace that imports `@prisma/client` can resolve the generated
// client. `prisma generate` only emits into the workspace that owns the schema
// (apps/api). Because npm may or may not hoist `@prisma/client` to the repo root,
// the execution controller can otherwise resolve a `@prisma/client` package whose
// generated `.prisma/client` sibling is missing, failing at startup with
// "Cannot find module '@prisma/client/runtime/library.js'". Copying the generated
// client into each consumer's tree makes resolution deterministic and survives
// `npm install` (this runs as a postinstall step).
import { cp, access, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "apps/api/node_modules/.prisma");
// Any workspace that imports @prisma/client but does not own the schema.
const consumers = ["apps/controller"];

async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}

if (!(await exists(source))) {
  console.warn(`[sync-prisma-client] no generated client at ${source}; run \`npm run db:generate\` first. Skipping.`);
  process.exit(0);
}

for (const consumer of consumers) {
  const target = join(root, consumer, "node_modules/.prisma");
  await rm(target, { recursive: true, force: true });
  await cp(source, target, { recursive: true });
  console.log(`[sync-prisma-client] synced generated client -> ${consumer}/node_modules/.prisma`);
}
