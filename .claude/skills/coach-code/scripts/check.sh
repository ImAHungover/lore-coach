#!/usr/bin/env bash
# Every check Coach has: typecheck, then all Vitest tests in the Workers runtime (local D1, no network).
# Run from anywhere; it uses the repository this script lives in.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
npx wrangler types >/dev/null
npm run check
# Secrets must never be tracked.
if git ls-files --error-unmatch .dev.vars >/dev/null 2>&1; then
  echo "FAIL: .dev.vars is tracked by git" >&2
  exit 1
fi
echo "check.sh: all green"
