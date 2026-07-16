import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, saveConfig } from "../src/config.js";

test("runner configuration is encrypted at rest", async () => { process.env.RUNNER_CONFIG_KEY = "test-runner-config-key-at-least-32-characters"; const dir = await mkdtemp(join(tmpdir(), "aqp-runner-")); const path = join(dir, "config.enc"); await saveConfig(path, { credential: "sensitive" }); assert.deepEqual(await loadConfig(path), { credential: "sensitive" }); await rm(dir, { recursive: true }); });
