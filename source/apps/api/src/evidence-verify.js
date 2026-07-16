import { readFile } from "node:fs/promises";
import { digest, verifySignature } from "./audit.js";

const path = process.argv[2];
if (!path) throw new Error("Usage: npm run evidence:verify -w @aqp/api -- <bundle.json>");
const bundle = JSON.parse(await readFile(path, "utf8"));
const artifacts = new Map((bundle.artifacts || []).map((artifact) => [artifact.name, artifact]));
const corruptedArtifacts = (bundle.manifest?.artifacts || []).filter((entry) => !artifacts.has(entry.name) || digest(artifacts.get(entry.name).content) !== entry.digest).map((entry) => entry.name);
const manifestValid = digest(bundle.manifest) === bundle.bundleDigest;
const signatureValid = bundle.signature ? verifySignature(bundle.bundleDigest, bundle.signature, process.env.EVIDENCE_SIGNING_KEY) : null;
const result = { verified: manifestValid && !corruptedArtifacts.length && signatureValid !== false, manifestValid, signatureValid, corruptedArtifacts, signingKeyId: bundle.signingKeyId };
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (!result.verified) process.exitCode = 1;
