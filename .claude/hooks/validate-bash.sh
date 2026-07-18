#!/usr/bin/env bash
# PreToolUse(Bash) guardrail for the API Quality Platform.
#
# Contract: Claude Code pipes the tool call as JSON on stdin
#   { "tool_name": "Bash", "tool_input": { "command": "...", ... } }
# Exit 0 = allow. Exit 2 = BLOCK (stderr is shown to the model).
#
# Philosophy: FAIL OPEN. This blocks only a tiny set of unambiguous, catastrophic commands.
# Anything it can't parse or isn't certain about is allowed — a guardrail must never become the
# thing that stops normal work. Add patterns sparingly; over-blocking is worse than the risk.

set -u
payload="$(cat 2>/dev/null || true)"

# Extract the command. Prefer jq; fall back to a permissive grep; fail open if neither yields one.
cmd=""
if command -v jq >/dev/null 2>&1; then
  cmd="$(printf '%s' "$payload" | jq -r '.tool_input.command // empty' 2>/dev/null || true)"
fi
if [ -z "$cmd" ]; then
  cmd="$(printf '%s' "$payload" | grep -oE '"command"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed -E 's/.*:[[:space:]]*"(.*)"/\1/' || true)"
fi
[ -z "$cmd" ] && exit 0   # nothing to inspect → allow

block() { echo "BLOCKED by .claude/hooks/validate-bash.sh: $1" >&2; exit 2; }

# --- Catastrophic, unambiguous patterns only ---
case "$cmd" in
  *"rm -rf /"|*"rm -rf /"*|*"rm -rf ~"*|*"rm -fr /"*)          block "recursive delete of / or ~" ;;
  *"prisma migrate reset"*)                                    block "migrate reset drops the dev database — use the migrate diff + db execute workflow (.claude/rules/testing.md)" ;;
  *"DROP DATABASE"*|*"DROP SCHEMA"*|*"drop database"*|*"drop schema"*) block "dropping a database/schema" ;;
  *"git push --force"*|*"git push -f "*|*"git push -f"|*" --force-with-lease"*) block "force push — history rewrite" ;;
  *"mkfs"*|*"dd if="*"of=/dev/"*)                              block "filesystem/device write" ;;
  *"chmod -R 777 /"*|*"chown -R"*" /"*)                        block "recursive permission/ownership change on /" ;;
  *":(){ :|:& };:"*)                                           block "fork bomb" ;;
esac

exit 0
