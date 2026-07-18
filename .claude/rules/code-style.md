# Code style

Match the surrounding code. This repo has a distinctive, consistent style — follow it rather
than imposing a generic one.

## Backend (`source/apps/*`, `source/packages/*`)

- **ESM only**, no TypeScript. `import ... from "./x.js"` with the `.js` extension.
- **Dense single-line style.** Route handlers and service methods are frequently written as one
  long line (see `apps/api/src/app.js`). Don't reformat existing lines; when adding, match the
  local density rather than forcing multi-line.
- **Explicit over clever.** A 10-line obvious implementation beats a 200-line abstraction. Bias
  toward the smallest diff that cleanly expresses the change.
- **Errors are named classes** from `./errors.js`: `ValidationError`, `NotFoundError`,
  `AuthorizationError`, `AppError` (with `{ status, code }`). Throw these, never bare `Error` in
  request paths. No catch-all `catch (e) {}` that swallows.
- **IDs:** `nanoid()` for record ids. Idempotency keys are deterministic where they must dedupe
  (e.g. `agent:<runId>:<testId>`).
- **Comments earn their place.** ASCII diagrams for state machines and pipelines (see
  `agent-run.js`). No decorative comments; explain the non-obvious "why".
- **No em dashes in code comments or docs.** Avoid AI-tell vocabulary (delve, robust,
  comprehensive, seamless, ...).

## Web (`source/apps/web`)

- Next.js App Router, React 19, client components (`"use client"`).
- Data via the `useApi` hook + `lib/api.js` (`apiFetch`/`apiPost`) — never hand-roll `fetch` with
  auth in a component. Project id comes from `useProjectId()` (reads `?projectId=`).
- Compose the shared primitives in `components/console.jsx` (`Panel`, `Row`, `Metric`,
  `StatusBadge`, `Muted`, ...) and `components/ui/*` (shadcn). Don't invent one-off styled divs
  when a primitive exists.
- Tailwind classes inline; use the design tokens (`text-muted-foreground`, `bg-card`, `border`,
  `text-brand-600`) not raw hex.

## General

- Prefer the smallest right-sized diff. If the existing foundation is genuinely broken, say
  "scrap it and do this instead" rather than compressing a rewrite into a patch.
- Keep ASCII diagrams next to the code they describe up to date — a stale diagram is worse than none.
