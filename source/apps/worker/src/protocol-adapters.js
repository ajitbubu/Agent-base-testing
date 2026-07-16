import amqp from "amqplib";
import { Kafka } from "kafkajs";
import pg from "pg";

const parseMaterial = (value) => {
  if (!value) return {};
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return { connectionString: String(value) }; }
};
const bounded = (value, fallback, maximum) => Math.max(1, Math.min(Number(value || fallback), maximum));

export function createProtocolAdapters(configuration = {}) {
  return {
    postgresql: {
      async query({ query, parameters, maxRows, timeoutMs, signal }) {
        const secret = parseMaterial(configuration.connection); const connectionString = secret.connectionString || secret.url;
        if (!connectionString) throw new Error("PostgreSQL connection secret is unavailable");
        const client = new pg.Client({ connectionString, application_name: "aqp-readonly-validation", statement_timeout: bounded(timeoutMs, 5000, 30000), query_timeout: bounded(timeoutMs, 5000, 30000) });
        const abort = () => client.end().catch(() => {}); signal?.addEventListener("abort", abort, { once: true });
        try { await client.connect(); await client.query("BEGIN READ ONLY"); await client.query(`SET LOCAL statement_timeout = '${bounded(timeoutMs, 5000, 30000)}ms'`); const sql = `SELECT * FROM (${String(query).replace(/;\s*$/, "")}) AS aqp_validation_result LIMIT ${bounded(maxRows, 100, 1000)}`; const result = await client.query(sql, parameters || []); await client.query("ROLLBACK"); return result.rows; }
        finally { signal?.removeEventListener("abort", abort); await client.end().catch(() => {}); }
      }
    },
    kafka: {
      async execute(input) {
        const secret = parseMaterial(configuration.connection); const kafka = new Kafka({ clientId: `aqp-${input.connectionId}`.slice(0, 64), brokers: configuration.endpoints || [], ssl: secret.ssl !== false, sasl: secret.username ? { mechanism: secret.mechanism || "plain", username: secret.username, password: secret.password } : undefined, connectionTimeout: bounded(input.timeoutMs, 5000, 30000), requestTimeout: bounded(input.timeoutMs, 5000, 30000) });
        if (input.type === "publish" || input.action === "publish" || input.payload !== undefined) { const producer = kafka.producer({ allowAutoTopicCreation: false }); try { await producer.connect(); await producer.send({ topic: input.destination, messages: [{ key: input.key, value: typeof input.payload === "string" ? input.payload : JSON.stringify(input.payload), headers: input.headers }] }); return { status: "passed", summary: { published: 1 } }; } finally { await producer.disconnect().catch(() => {}); } }
        const consumer = kafka.consumer({ groupId: input.groupId || `aqp-${input.connectionId}-${Date.now()}`, allowAutoTopicCreation: false }); const messages = []; let timer;
        try { await consumer.connect(); await consumer.subscribe({ topic: input.destination, fromBeginning: input.fromBeginning === true }); await Promise.race([consumer.run({ eachMessage: async ({ message, partition }) => { if (messages.length >= input.maxMessages) return; messages.push({ partition, key: message.key?.toString(), value: message.value?.toString(), headers: Object.fromEntries(Object.entries(message.headers || {}).map(([key, value]) => [key, value?.toString()])) }); if (messages.length >= input.maxMessages) await consumer.stop(); } }), new Promise((resolve) => { timer = setTimeout(resolve, bounded(input.timeoutMs, 5000, 30000)); })]); return { status: messages.length ? "passed" : "failed", summary: { consumed: messages.length }, steps: [{ id: "consume", status: messages.length ? "passed" : "failed", response: { messages } }] }; }
        finally { clearTimeout(timer); await consumer.disconnect().catch(() => {}); }
      }
    },
    rabbitmq: {
      async execute(input) {
        const secret = parseMaterial(configuration.connection); const connection = await amqp.connect(secret.url || secret.connectionString, { timeout: bounded(input.timeoutMs, 5000, 30000) }); const channel = await connection.createChannel();
        try { if (input.type === "publish" || input.action === "publish" || input.payload !== undefined) { const sent = channel.publish(input.exchange || "", input.destination, Buffer.from(typeof input.payload === "string" ? input.payload : JSON.stringify(input.payload)), { headers: input.headers, correlationId: input.correlationId, persistent: input.persistent === true }); return { status: sent ? "passed" : "failed", summary: { published: sent ? 1 : 0 } }; } const messages = []; await channel.prefetch(Math.min(input.maxMessages, 100)); await new Promise(async (resolve) => { const timer = setTimeout(resolve, bounded(input.timeoutMs, 5000, 30000)); await channel.consume(input.destination, (message) => { if (!message) return; messages.push({ value: message.content.toString(), headers: message.properties.headers, correlationId: message.properties.correlationId }); channel.ack(message); if (messages.length >= input.maxMessages) { clearTimeout(timer); resolve(); } }, { noAck: false }); }); return { status: messages.length ? "passed" : "failed", summary: { consumed: messages.length }, steps: [{ id: "consume", status: messages.length ? "passed" : "failed", response: { messages } }] }; }
        finally { await channel.close().catch(() => {}); await connection.close().catch(() => {}); }
      }
    }
  };
}
