---
description: Start an autonomous agent run for a project and watch it to completion
argument-hint: "[projectId] (default project-demo)"
---

Start an agentic orchestration run and report its progress. Target project: `$ARGUMENTS`
(default `project-demo`).

1. Confirm the stack is up (api :4000 healthy) and get a dev token
   (`npm run --silent auth:dev-token -w @aqp/api -- dev-owner org-demo`).
2. Find the dedicated agent service account for the project:
   `GET /api/projects/<projectId>/service-accounts` — prefer the one whose name contains "Agent"
   (`service-agent-demo` in the demo).
3. Start a run: `POST /api/projects/<projectId>/agent-runs` with `{ "serviceAccountId": "<id>" }`
   (omit `testIds` to let the deterministic planner select the suite). Expect `202 { id, status }`.
4. Poll `GET /api/agent-runs/<id>` every ~1.5s until status is `DONE` or `FAILED`. Report the state
   transitions (PLANNING → GENERATING → DISPATCHED → ANALYZING → DONE), the planner used, and the
   dispatched test runs with their outcomes.
5. Remember: the agent can never publish — it proposes and runs, humans approve. Do not expect it
   to author new canonical tests.

Also viewable in the UI: the "Autonomous agent runs" panel at `/ai`.
