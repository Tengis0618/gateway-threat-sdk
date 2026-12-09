#!/usr/bin/env bash
# Fails if any banned identifier appears in the tracked files, in any commit's files, or in any
# commit message. The list comes from the IDENTIFIER_DENYLIST environment variable (one entry
# per line, matched case-insensitively as plain text). It is never printed: committing or logging
# it would publish the very names it exists to keep out.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${IDENTIFIER_DENYLIST:-}" ]; then
    echo "IDENTIFIER_DENYLIST is not set." >&2
    exit 2
fi

patterns=$(mktemp)
trap 'rm -f "$patterns"' EXIT
printf '%s\n' "$IDENTIFIER_DENYLIST" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$' > "$patterns" || true
count=$(wc -l < "$patterns" | tr -d ' ')
if [ "$count" -eq 0 ]; then
    echo "IDENTIFIER_DENYLIST has no entries." >&2
    exit 2
fi
# In GitHub Actions, make sure no entry can appear in the log, even by accident.
if [ -n "${GITHUB_ACTIONS:-}" ]; then
    while IFS= read -r entry; do echo "::add-mask::$entry"; done < "$patterns"
fi

failed=0

files=$(git grep -I -i -F -l -f "$patterns" HEAD -- . 2>/dev/null | sed 's/^HEAD://' || true)
if [ -n "$files" ]; then
    echo "Banned identifiers in tracked files:"
    echo "$files" | sed 's/^/  /'
    failed=1
fi

commits=""
for commit in $(git rev-list --all); do
    if git grep -q -I -i -F -f "$patterns" "$commit" -- . 2>/dev/null \
        || git log -1 --format=%B "$commit" | grep -q -i -F -f "$patterns"; then
        commits="$commits $(git rev-parse --short "$commit")"
    fi
done
if [ -n "$commits" ]; then
    echo "Banned identifiers in the history of commits:$commits"
    failed=1
fi

if [ "$failed" -eq 1 ]; then
    echo "Found banned identifiers ($count entries checked). The entries themselves are not shown."
    exit 1
fi
echo "No banned identifiers ($count entries checked across $(git rev-list --all | wc -l | tr -d ' ') commits)."
