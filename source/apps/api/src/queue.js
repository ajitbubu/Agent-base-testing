import { createClient } from "redis";

export class ExecutionQueue {
  async enqueue(_jobId) { throw new Error("Not implemented"); }
  async dequeue(_timeoutSeconds) { throw new Error("Not implemented"); }
  async depth() { throw new Error("Not implemented"); }
  async close() {}
}

export class RedisExecutionQueue extends ExecutionQueue {
  constructor({ url = process.env.REDIS_URL || "redis://localhost:6379", key = "aqp:execution:ready", client } = {}) {
    super(); this.key = key; this.client = client || createClient({ url }); this.ownsClient = !client;
    const onError = (error) => process.stderr.write(`${JSON.stringify({ level: "error", component: "execution-queue", message: error.message })}\n`);
    this.client.on?.("error", onError); this.onError = onError;
  }
  async connect() {
    if (!this.client.isOpen) await this.client.connect();
    // Dedicated connection for the blocking BRPOP. Sharing one connection for both
    // the blocking dequeue and the non-blocking enqueue/depth causes head-of-line
    // blocking: a BRPOP on an empty list stalls every other command (enqueue,
    // depth, health checks) queued behind it on the same socket.
    if (!this.blockingClient) { this.blockingClient = this.client.duplicate(); this.blockingClient.on?.("error", this.onError); }
    if (!this.blockingClient.isOpen) await this.blockingClient.connect();
    return this;
  }
  // De-dup against the list itself (LPOS), not a side set. A separate SADD/SREM
  // set can drift out of sync with the list — if a consumer dies between BRPOP
  // and SREM, the id stays in the set and every future enqueue silently no-ops,
  // stranding the job forever. LPOS checks the single source of truth atomically.
  async enqueue(jobId) { await this.client.eval("if redis.call('LPOS', KEYS[1], ARGV[1]) == false then return redis.call('LPUSH', KEYS[1], ARGV[1]) else return 0 end", { keys: [this.key], arguments: [jobId] }); }
  async dequeue(timeoutSeconds = 1) { const value = await (this.blockingClient || this.client).brPop(this.key, timeoutSeconds); return value?.element || null; }
  async depth() { return this.client.lLen(this.key); }
  async close() { if (!this.ownsClient) return; if (this.blockingClient?.isOpen) await this.blockingClient.quit().catch(() => {}); if (this.client.isOpen) await this.client.quit().catch(() => {}); }
}

export class InMemoryExecutionQueue extends ExecutionQueue {
  constructor(items = []) { super(); this.items = [...new Set(items)]; this.members = new Set(items); this.waiters = []; }
  async enqueue(jobId) { if (this.members.has(jobId)) return; this.members.add(jobId); const waiter = this.waiters.shift(); if (waiter) { this.members.delete(jobId); waiter(jobId); } else this.items.push(jobId); }
  async dequeue(timeoutSeconds = 0) {
    if (this.items.length) { const value = this.items.shift(); this.members.delete(value); return value; }
    if (!timeoutSeconds) return null;
    return new Promise((resolve) => { const done = (value) => { clearTimeout(timer); resolve(value); }; const timer = setTimeout(() => { this.waiters = this.waiters.filter((w) => w !== done); resolve(null); }, timeoutSeconds * 1000); this.waiters.push(done); });
  }
  async depth() { return this.items.length; }
}
