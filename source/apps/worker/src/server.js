import cors from "cors";
import express from "express";
import { executeTest } from "./executor.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_, res) => {
  res.json({ status: "ok", service: "worker" });
});

app.post("/execute", async (req, res) => {
  const result = await executeTest(req.body.test, req.body.variables || {});
  res.status(result.status === "invalid" ? 400 : 200).json(result);
});

const port = Number(process.env.WORKER_PORT || 4100);
app.listen(port, () => console.log(`Worker listening on ${port}`));
