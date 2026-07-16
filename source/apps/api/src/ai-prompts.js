import { NotFoundError, ValidationError } from "./errors.js";
import { delimitUntrusted } from "./ai-safety.js";

export class AiPromptManager {
  constructor(client) { this.client = client; }
  async active(key) {
    const template = await this.client.aiPromptTemplate.findUnique({ where: { key } });
    if (!template?.active) throw new NotFoundError("AI prompt template");
    const version = await this.client.aiPromptVersion.findFirst({ where: { templateId: template.id, active: true, evaluationStatus: "PASSED" }, orderBy: { version: "desc" } });
    if (!version) throw new ValidationError("No evaluated active prompt version is available");
    return { template, version };
  }
  render(version, input, retrieved = []) {
    const replace = (text) => String(text).replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (_match, key) => JSON.stringify(key === "input" ? input : key.split(".").reduce((value, part) => value?.[part], input) ?? ""));
    const context = retrieved.length ? `\n${delimitUntrusted("retrieval_context", retrieved.map(({ content, metadata }) => ({ content, metadata })))}` : "";
    return { system: replace(version.systemTemplate), prompt: `${replace(version.userTemplate)}${context}`, schema: version.expectedOutputSchema };
  }
}
