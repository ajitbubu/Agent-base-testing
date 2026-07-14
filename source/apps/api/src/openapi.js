export function summarizeOpenApi(document) {
  if (!document || typeof document !== "object") throw new Error("OpenAPI document must be JSON.");
  const version = document.openapi || document.swagger;
  if (!version) throw new Error("Missing openapi or swagger version.");

  const operations = [];
  for (const [path, pathItem] of Object.entries(document.paths || {})) {
    for (const method of ["get", "post", "put", "patch", "delete", "options", "head"]) {
      if (pathItem?.[method]) {
        operations.push({
          path,
          method: method.toUpperCase(),
          operationId: pathItem[method].operationId,
          summary: pathItem[method].summary,
          tags: pathItem[method].tags || []
        });
      }
    }
  }

  return {
    title: document.info?.title || "Imported API",
    version: document.info?.version || "unknown",
    specificationVersion: version,
    servers: document.servers || [],
    operationCount: operations.length,
    operations
  };
}
