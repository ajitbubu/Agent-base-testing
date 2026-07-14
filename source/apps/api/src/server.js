import cors from "cors";
import express from "express";
import { repository } from "./repository.js";
import { summarizeOpenApi } from "./openapi.js";
import { getAiProvider } from "./ai.js";
import { validateTestDefinition } from "@aqp/test-schema";

const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" }));

app.get("/health", (_, res) => res.json({ status: "ok", service: "api" }));

app.get("/api/projects", (_, res) => res.json(repository.listProjects()));

app.get("/api/projects/:projectId", (req, res) => {
  const project = repository.getProject(req.params.projectId);
  if (!project) return res.status(404).json({ error: "Project not found" });
  res.json(project);
});

app.get("/api/projects/:projectId/tests", (req, res) => {
  res.json(repository.listTests(req.params.projectId));
});

app.post("/api/tests", (req, res) => {
  const validation = validateTestDefinition(req.body);
  if (!validation.valid) return res.status(400).json({ errors: validation.errors });
  res.status(201).json(repository.saveTest(req.body));
});

app.post("/api/openapi/import", (req, res) => {
  try {
    res.json(summarizeOpenApi(req.body));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/ai/generate-tests", async (req, res) => {
  const provider = getAiProvider();
  res.json(await provider.generateTests(req.body));
});

app.post("/api/tests/:testId/run", async (req, res) => {
  const test = repository.getTest(req.params.testId);
  if (!test) return res.status(404).json({ error: "Test not found" });

  const workerUrl = process.env.WORKER_URL || "http://localhost:4100";
  try {
    const response = await fetch(`${workerUrl}/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ test, variables: req.body?.variables || {} })
    });
    const result = await response.json();
    const run = repository.addRun({ projectId: test.projectId, testId: test.id, result });
    res.status(response.ok ? 200 : 400).json(run);
  } catch (error) {
    res.status(503).json({ error: "Worker unavailable", detail: error.message });
  }
});

app.get("/api/projects/:projectId/runs", (req, res) => {
  res.json(repository.listRuns(req.params.projectId));
});

const port = Number(process.env.API_PORT || 4000);
app.listen(port, () => console.log(`API listening on ${port}`));
