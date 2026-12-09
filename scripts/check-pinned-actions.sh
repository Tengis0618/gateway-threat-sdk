#!/usr/bin/env bash
# Fails if any workflow uses an action by tag or branch instead of a full commit SHA.
# A tag can be moved to point at different code; a 40-character SHA can't (T14).
set -euo pipefail
cd "$(dirname "$0")/.."

bad=$(grep -RhnE '^\s*-?\s*uses:\s*' .github/workflows \
    | grep -vE 'uses:\s*\./' \
    | grep -vE 'uses:\s*[^@[:space:]]+@[0-9a-f]{40}(\s|$)' || true)

if [ -n "$bad" ]; then
    echo "Actions not pinned to a commit SHA:"
    echo "$bad"
    exit 1
fi
echo "All actions are pinned to commit SHAs."
