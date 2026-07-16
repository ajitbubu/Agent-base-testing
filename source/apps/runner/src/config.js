import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const key = () => { if (!process.env.RUNNER_CONFIG_KEY || process.env.RUNNER_CONFIG_KEY.length < 32) throw new Error("RUNNER_CONFIG_KEY must be at least 32 characters"); return createHash("sha256").update(process.env.RUNNER_CONFIG_KEY).digest(); };
export async function saveConfig(path, value) { const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", key(), iv); const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]); await writeFile(path, JSON.stringify({ iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64") }), { mode: 0o600 }); }
export async function loadConfig(path) { const stored = JSON.parse(await readFile(path, "utf8")); const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(stored.iv, "base64")); decipher.setAuthTag(Buffer.from(stored.tag, "base64")); return JSON.parse(Buffer.concat([decipher.update(Buffer.from(stored.ciphertext, "base64")), decipher.final()]).toString("utf8")); }
