import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

if (process.env.NODE_ENV === "production" || process.env.ALLOW_LOCAL_DR_EXERCISE !== "true") {
  throw new Error("Local restore exercise is disabled; set ALLOW_LOCAL_DR_EXERCISE=true outside production");
}

const source = new URL(process.env.DATABASE_URL || "");
if (source.protocol !== "postgresql:" && source.protocol !== "postgres:") throw new Error("DATABASE_URL must be PostgreSQL");
const sourceDatabase = decodeURIComponent(source.pathname.slice(1));
if (!sourceDatabase) throw new Error("DATABASE_URL must name a source database");

const suffix = `${Date.now()}_${process.pid}`;
const targetDatabase = `aqp_restore_${suffix}`.replace(/[^a-zA-Z0-9_]/g, "");
const directory = mkdtempSync(join(tmpdir(), "aqp-restore-"));
const dockerService = process.env.LOCAL_DR_DOCKER_SERVICE;
if (dockerService && !/^[a-zA-Z0-9_-]+$/.test(dockerService)) throw new Error("LOCAL_DR_DOCKER_SERVICE is invalid");
const archive = dockerService ? `/tmp/aqp-restore-${suffix}.dump` : join(directory, "backup.dump");
const commandEnvironment = { ...process.env, PGPASSWORD: decodeURIComponent(source.password), PGSSLMODE: source.searchParams.get("sslmode") || process.env.PGSSLMODE || "prefer" };
const common = ["--host", dockerService ? "127.0.0.1" : source.hostname, "--port", dockerService ? "5432" : source.port || "5432", "--username", decodeURIComponent(source.username)];
const execute = (command, args) => {
  const result = spawnSync(command, args, { env: commandEnvironment, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (result.error?.code === "ENOENT") throw new Error(`${command} is required for the restore exercise`);
  if (result.status !== 0) throw new Error(`${command} failed with exit code ${result.status}`);
  return String(result.stdout || "").trim();
};
const databaseCommand = (command, args) => dockerService ? execute("docker", ["compose", "exec", "-T", "-e", "PGPASSWORD", dockerService, command, ...args]) : execute(command, args);

let created = false;
const startedAt = Date.now();
try {
  databaseCommand("pg_dump", [...common, "--format=custom", "--no-owner", "--no-acl", "--file", archive, sourceDatabase]);
  databaseCommand("createdb", [...common, "--maintenance-db", sourceDatabase, targetDatabase]);
  created = true;
  databaseCommand("pg_restore", [...common, "--dbname", targetDatabase, "--no-owner", "--no-acl", archive]);
  const tableCount = Number(databaseCommand("psql", [...common, "--dbname", targetDatabase, "--tuples-only", "--no-align", "--command", "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';"]));
  const migrationCount = Number(databaseCommand("psql", [...common, "--dbname", targetDatabase, "--tuples-only", "--no-align", "--command", "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;"]));
  if (!(tableCount > 0) || !(migrationCount > 0)) throw new Error("Restored database integrity check failed");
  process.stdout.write(`${JSON.stringify({ event: "local_restore_exercise_passed", target: "isolated-temporary-database", sourceDatabaseHash: createHash("sha256").update(sourceDatabase).digest("hex"), tableCount, migrationCount, observedRtoSeconds: Math.ceil((Date.now() - startedAt) / 1000), productionTrafficSwitched: false })}\n`);
} finally {
  if (created) {
    try { databaseCommand("dropdb", [...common, "--maintenance-db", sourceDatabase, "--if-exists", "--force", targetDatabase]); } catch { process.stderr.write("Restore exercise cleanup requires operator attention\n"); }
  }
  if (dockerService) { try { execute("docker", ["compose", "exec", "-T", dockerService, "rm", "-f", archive]); } catch { process.stderr.write("Restore archive cleanup requires operator attention\n"); } }
  rmSync(directory, { recursive: true, force: true });
}
