import { nanoid } from "nanoid";
import { stableHash, estimateTokens } from "./ai-safety.js";
import { NotFoundError, ValidationError } from "./errors.js";

const cosine = (a, b) => { let dot = 0; let aa = 0; let bb = 0; for (let i = 0; i < Math.min(a.length, b.length); i += 1) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; } return aa && bb ? dot / Math.sqrt(aa * bb) : 0; };
export class TenantVectorStore {
  constructor(client, { provider } = {}) { this.client = client; this.provider = provider; }
  async index({ organizationId, projectId, sourceType, sourceId, sourceVersion, title, classification = "INTERNAL", content, metadata = {} }) {
    if (!organizationId || !sourceId || !sourceVersion) throw new ValidationError("Tenant, source, and version are required for retrieval indexing");
    const document = await this.client.retrievalDocument.upsert({ where: { organizationId_projectId_sourceType_sourceId_sourceVersion: { organizationId, projectId: projectId || null, sourceType, sourceId, sourceVersion } }, update: { title, classification, contentHash: stableHash(content), status: "ACTIVE", staleAt: null, metadata }, create: { id: nanoid(), organizationId, projectId, sourceType, sourceId, sourceVersion, title, classification, contentHash: stableHash(content), metadata } });
    const chunks = String(content).match(/[\s\S]{1,1600}/g) || []; const embeddings = this.provider ? await this.provider.embed({ texts: chunks }) : chunks.map((chunk) => Array.from(stableHash(chunk).slice(0, 32), (char) => char.charCodeAt(0) / 255));
    await this.client.retrievalChunk.deleteMany({ where: { documentId: document.id } });
    for (let i = 0; i < chunks.length; i += 1) {
      const id = nanoid(); await this.client.retrievalChunk.create({ data: { id, documentId: document.id, organizationId, projectId, ordinal: i, content: chunks[i], contentHash: stableHash(chunks[i]), classification, tokenCount: estimateTokens(chunks[i]), embeddingModel: "tenant-safe-v1", embedding: embeddings[i], metadata } });
      if (this.client.$executeRawUnsafe) await this.client.$executeRawUnsafe("UPDATE retrieval_chunks SET vector = $1::vector WHERE id = $2 AND organization_id = $3", `[${embeddings[i].join(",")}]`, id, organizationId);
    }
    return document;
  }
  async retrieve({ organizationId, projectId, query, allowedClassifications = ["PUBLIC", "INTERNAL"], limit = 5 }) {
    const queryVector = this.provider ? (await this.provider.embed({ texts: [query] }))[0] : Array.from(stableHash(query).slice(0, 32), (char) => char.charCodeAt(0) / 255);
    if (this.client.$queryRawUnsafe) {
      try {
        return await this.client.$queryRawUnsafe("SELECT c.id, c.document_id AS \"documentId\", c.content, c.metadata, c.classification, (1 - (c.vector <=> $1::vector)) AS score FROM retrieval_chunks c JOIN retrieval_documents d ON d.id = c.document_id WHERE c.organization_id = $2 AND c.project_id = $3 AND d.organization_id = $2 AND d.project_id = $3 AND d.status = 'ACTIVE' AND c.classification = ANY($4) AND c.vector IS NOT NULL ORDER BY c.vector <=> $1::vector LIMIT $5", `[${queryVector.join(",")}]`, organizationId, projectId, allowedClassifications, limit);
      } catch { /* pgvector is optional for portable tests; tenant-scoped JSON fallback follows. */ }
    }
    const documents = await this.client.retrievalDocument.findMany({ where: { organizationId, projectId, status: "ACTIVE" }, select: { id: true } });
    const chunks = await this.client.retrievalChunk.findMany({ where: { organizationId, projectId, documentId: { in: documents.map((item) => item.id) }, classification: { in: allowedClassifications } }, take: 200 });
    return chunks.map((item) => ({ ...item, score: cosine(queryVector, item.embedding || []) })).sort((a, b) => b.score - a.score).slice(0, limit);
  }
  async remove({ organizationId, projectId, documentId }) { const document = await this.client.retrievalDocument.findFirst({ where: { id: documentId, organizationId, projectId } }); if (!document) throw new NotFoundError("Retrieval document"); await this.client.retrievalChunk.deleteMany({ where: { documentId } }); return this.client.retrievalDocument.update({ where: { id: documentId }, data: { status: "DELETED", staleAt: new Date() } }); }
}
