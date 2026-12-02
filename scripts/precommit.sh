#!/usr/bin/env bash
# Pre-commit: sync vendor/ from the factory, then the quick gates. The full gates
# (build, budget, a11y, …) run in CI (.github/workflows/pages.yml).
# Skip in an emergency with: git commit --no-verify
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

# First: bring vendor/ up to date with the factory and stage it with this commit
# (no-op when the factory is not on this machine; blocks on a hand-edited vendor/).
# Before the first sync that brings it into vendor/, the factory's own copy is used.
echo "pre-commit: vendor sync"
if [ -f vendor/scripts/vendor-sync.mjs ]; then node vendor/scripts/vendor-sync.mjs
elif [ -f ../scripts/vendor-sync.mjs ]; then node ../scripts/vendor-sync.mjs
else echo "vendor-sync: not available yet, skipped."
fi

echo "pre-commit: nothing private in the public repo"; pnpm repo:check

# Nothing that affects the build is staged -> nothing more to check.
if ! git diff --cached --name-only | grep -qE '^(site/|app/|backend/|vendor/|package\.json|pnpm-(lock|workspace)\.yaml)'; then
  exit 0
fi

echo "pre-commit: vendor check";  pnpm vendor:check
echo "pre-commit: check";         pnpm check
echo "pre-commit: test";          pnpm test
