import { AppError } from "./errors.js";

export const TERMINAL_STATUSES = new Set(["PASSED", "FAILED", "CANCELED", "TIMED_OUT", "DEAD_LETTERED"]);
export const TRANSITIONS = Object.freeze({
  QUEUED: new Set(["ASSIGNED", "CANCELED"]),
  ASSIGNED: new Set(["RUNNING", "RETRYING", "CANCELED", "TIMED_OUT"]),
  RUNNING: new Set(["PASSED", "FAILED", "RETRYING", "CANCELED", "TIMED_OUT"]),
  RETRYING: new Set(["ASSIGNED", "CANCELED", "DEAD_LETTERED"]),
  PASSED: new Set(), FAILED: new Set(), CANCELED: new Set(), TIMED_OUT: new Set(), DEAD_LETTERED: new Set()
});

export function assertTransition(from, to) {
  if (!TRANSITIONS[from]?.has(to)) throw new AppError(`Invalid execution transition: ${from} -> ${to}`, { status: 409, code: "INVALID_STATE_TRANSITION" });
}

export const retryDelayMs = (attempt, baseMs = 1000, maxMs = 60000) => Math.min(maxMs, baseMs * (2 ** Math.max(0, attempt - 1)));
