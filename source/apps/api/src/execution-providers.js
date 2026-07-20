import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { context, propagation, trace } from "@opentelemetry/api";
import { isNeverAllowlistable, classifyEgressAddress } from "./egress.js";
const tracer = trace.getTracer("aqp-isolation");

const digestPattern = /@sha256:[a-f0-9]{64}$/;
const dnsPolicy = { protocol: "UDP", port: 53 };
const safeName = (value) => value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);
export const sha256 = (value) => createHash("sha256").update(value).digest("hex");

export function signExecutionEnvelope(payload, secret) {
  if (!secret || secret.length < 32) throw new Error("EXECUTION_ENVELOPE_SECRET must be at least 32 characters");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}
export function verifyExecutionEnvelope(envelope, secret) {
  const [body, signature] = String(envelope).split("."); const expected = createHmac("sha256", secret).update(body).digest(); const actual = Buffer.from(signature || "", "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error("Invalid execution envelope signature");
  return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
}

export function validateEgressPolicy(policy, { restrictedProduction = process.env.NODE_ENV === "production" } = {}) {
  const allowlist = policy?.egressAllowlist || [];
  if (restrictedProduction && allowlist.some((entry) => entry === "*" || entry.cidr === "0.0.0.0/0" || entry.cidr === "::/0")) throw new Error("Wildcard internet egress is forbidden in restricted production mode");
  for (const entry of allowlist) {
    if (typeof entry === "object" && entry.cidr && !/^([0-9a-f:.]+)\/\d+$/i.test(entry.cidr)) throw new Error("Egress entries must use explicit CIDR blocks");
    // Config-time half of the T4 denylist: an allowlist may never open a link-local /
    // metadata / loopback / CGNAT range (an explicit RFC1918/ULA internal target is
    // still permitted). The resolve-time half — resolveEgressTarget on the dispatched
    // IP — is the DNS-rebinding defense applied when a run is dispatched.
    if (typeof entry === "object" && entry.cidr && isNeverAllowlistable(entry.cidr.split("/")[0])) {
      const { reason } = classifyEgressAddress(entry.cidr.split("/")[0]);
      throw new Error(`Egress allowlist entry ${entry.cidr} targets a disallowed range: ${reason}`);
    }
  }
  return { restricted: policy?.restricted !== false, allowDns: policy?.allowDns !== false, egressAllowlist: allowlist, controlPlaneEndpoints: policy?.controlPlaneEndpoints || [], artifactEndpoints: policy?.artifactEndpoints || [] };
}

export function buildNetworkPolicy({ namespace, runId, policy }) {
  const effective = validateEgressPolicy(policy);
  const egress = [];
  if (effective.allowDns) egress.push({ to: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "kube-system" } }, podSelector: { matchLabels: { "k8s-app": "kube-dns" } } }], ports: [dnsPolicy] });
  for (const entry of effective.egressAllowlist.filter((item) => item.cidr)) egress.push({ to: [{ ipBlock: { cidr: entry.cidr, ...(entry.except ? { except: entry.except } : {}) } }], ...(entry.ports ? { ports: entry.ports } : {}) });
  return { apiVersion: "networking.k8s.io/v1", kind: "NetworkPolicy", metadata: { name: safeName(`run-${runId}-egress`), namespace, labels: { "aqp.io/run-id": runId } }, spec: { podSelector: { matchLabels: { "aqp.io/run-id": runId } }, policyTypes: ["Ingress", "Egress"], ingress: [], egress } };
}

export function buildKubernetesJob({ runId, attempt, namespace, image, envelope, resources, pullPolicy = "IfNotPresent", serviceAccountName = "aqp-execution" }) {
  if (!digestPattern.test(image) && process.env.NODE_ENV === "production") throw new Error("Production worker images must use an immutable sha256 digest");
  const name = safeName(`aqp-${runId}-${attempt}`); const limits = { cpu: resources.cpuLimit, memory: resources.memoryLimit, "ephemeral-storage": resources.ephemeralStorageLimit };
  return {
    apiVersion: "batch/v1", kind: "Job", metadata: { name, namespace, labels: { "app.kubernetes.io/name": "aqp-execution", "aqp.io/run-id": runId, "aqp.io/attempt": String(attempt) } },
    spec: { backoffLimit: 0, activeDeadlineSeconds: resources.activeDeadlineSeconds, ttlSecondsAfterFinished: resources.ttlSecondsAfterFinished, template: {
      metadata: { labels: { "app.kubernetes.io/name": "aqp-execution", "aqp.io/run-id": runId } },
      spec: { restartPolicy: "Never", serviceAccountName, automountServiceAccountToken: false, hostNetwork: false, hostPID: false, hostIPC: false, securityContext: { runAsNonRoot: true, seccompProfile: { type: "RuntimeDefault" } }, containers: [{ name: "worker", image, imagePullPolicy: pullPolicy, command: ["node", "src/cli.js"], args: ["execute-envelope"], env: [{ name: "AQP_EXECUTION_ENVELOPE", value: envelope }, { name: "EXECUTION_ENVELOPE_SECRET", valueFrom: { secretKeyRef: { name: "aqp-execution-envelope", key: "secret" } } }], resources: { requests: { cpu: resources.cpuRequest, memory: resources.memoryRequest }, limits }, securityContext: { allowPrivilegeEscalation: false, privileged: false, readOnlyRootFilesystem: true, runAsNonRoot: true, runAsUser: 10001, capabilities: { drop: ["ALL"] }, seccompProfile: { type: "RuntimeDefault" } }, volumeMounts: [{ name: "tmp", mountPath: "/tmp" }] }], volumes: [{ name: "tmp", emptyDir: { medium: "Memory", sizeLimit: "64Mi" } }] }
    } }
  };
}

export class KubernetesExecutionProvider {
  constructor({ apiUrl = process.env.KUBERNETES_API_URL || "https://kubernetes.default.svc", tokenPath = "/var/run/secrets/kubernetes.io/serviceaccount/token", fetchImpl = fetch, pollMs = 1000 } = {}) { Object.assign(this, { apiUrl, tokenPath, fetchImpl, pollMs }); }
  async headers() { return { Authorization: `Bearer ${await readFile(this.tokenPath, "utf8")}`, "Content-Type": "application/json" }; }
  async request(path, options = {}) { return tracer.startActiveSpan("kubernetes.api", { attributes: { "http.request.method": options.method || "GET", "url.path": path } }, async (span) => { try { const headers = { ...(await this.headers()), ...options.headers }; propagation.inject(context.active(), headers); const response = await this.fetchImpl(`${this.apiUrl}${path}`, { ...options, headers }); if (!response.ok) throw new Error(`Kubernetes API ${response.status}`); return response.status === 204 ? null : response.json(); } finally { span.end(); } }); }
  async requestText(path) { const headers = await this.headers(); propagation.inject(context.active(), headers); const response = await this.fetchImpl(`${this.apiUrl}${path}`, { headers }); if (!response.ok) throw new Error(`Kubernetes API ${response.status}`); return response.text(); }
  async create({ job, networkPolicy }) { await this.request(`/apis/networking.k8s.io/v1/namespaces/${job.metadata.namespace}/networkpolicies`, { method: "POST", body: JSON.stringify(networkPolicy) }); return this.request(`/apis/batch/v1/namespaces/${job.metadata.namespace}/jobs`, { method: "POST", body: JSON.stringify(job) }); }
  async cancel({ namespace, jobName }) { return this.request(`/apis/batch/v1/namespaces/${namespace}/jobs/${jobName}?propagationPolicy=Background`, { method: "DELETE" }); }
  async status({ namespace, jobName }) { return this.request(`/apis/batch/v1/namespaces/${namespace}/jobs/${jobName}`); }
  async list({ namespace }) { return this.request(`/apis/batch/v1/namespaces/${namespace}/jobs?labelSelector=app.kubernetes.io%2Fname%3Daqp-execution`); }
  async result({ namespace, jobName }) { const pods = await this.request(`/api/v1/namespaces/${namespace}/pods?labelSelector=job-name%3D${encodeURIComponent(jobName)}`); const pod = pods.items?.[0]; if (!pod) return null; const output = await this.requestText(`/api/v1/namespaces/${namespace}/pods/${pod.metadata.name}/log?container=worker`); const line = output.trim().split("\n").at(-1); try { return JSON.parse(line); } catch { return null; } }
  async wait({ namespace, jobName, signal }) { while (!signal?.aborted) { const job = await this.status({ namespace, jobName }); if (job.status?.succeeded || job.status?.failed) return await this.result({ namespace, jobName }) || { status: job.status?.succeeded ? "passed" : "failed", externalId: job.metadata.uid, reason: job.status.conditions?.at(-1)?.reason }; await delay(this.pollMs, undefined, { signal }); } throw signal.reason; }
}

export class LocalDockerExecutionProvider {
  constructor({ spawnImpl = spawn, image = process.env.WORKER_IMAGE || "aqp-worker:local", network = "none" } = {}) { this.spawn = spawnImpl; this.image = image; this.network = network; }
  execute({ envelope, timeoutMs = 300000 }) {
    return new Promise((resolve, reject) => { const child = this.spawn("docker", ["run", "--rm", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", `--network=${this.network}`, "--memory=512m", "--cpus=1", "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m", "-i", this.image, "execute-envelope"], { stdio: ["pipe", "pipe", "pipe"] }); let output = ""; let error = ""; const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs); child.stdout.on("data", (chunk) => { output += chunk; }); child.stderr.on("data", (chunk) => { error += chunk; }); child.on("error", reject); child.on("close", (code) => { clearTimeout(timer); if (code) reject(new Error(`Docker execution failed: ${error.slice(0, 500)}`)); else { try { resolve(JSON.parse(output)); } catch { reject(new Error("Docker worker returned invalid JSON")); } } }); child.stdin.end(envelope); });
  }
}

export function verifyArtifactIntegrity(content, expectedDigest) { const actual = Buffer.from(sha256(content)); const expected = Buffer.from(String(expectedDigest)); return actual.length === expected.length && timingSafeEqual(actual, expected); }
