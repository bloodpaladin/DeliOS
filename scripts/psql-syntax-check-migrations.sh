#!/usr/bin/env bash
# Parse pending (or selected) migration SQL with psql inside a transaction that
# always ROLLBACKs. Does not leave DDL applied when the session succeeds.
#
# Usage:
#   export SUPABASE_DB_URL='postgresql://postgres:PASSWORD@db.PROJECT_REF.supabase.co:5432/postgres'
#   # or:
#   export SUPABASE_DB_PASSWORD='...'   # uses db.mstxntgpjlczxjivibeb.supabase.co
#
#   bash scripts/psql-syntax-check-migrations.sh              # pending feature files only
#   bash scripts/psql-syntax-check-migrations.sh --all          # every file in migrations/
#   bash scripts/psql-syntax-check-migrations.sh path/to/one.sql
#
# Exit 0 only if every migration parses under ON_ERROR_STOP.
# Credentials are never printed.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MIG="$ROOT/supabase/migrations"
REF="${SUPABASE_PROJECT_REF:-mstxntgpjlczxjivibeb}"

redact_uri() {
  local u="$1"
  if [[ "$u" =~ ^(.*://[^:/@]+:)[^@]+(@.*)$ ]]; then
    printf '%s' "${BASH_REMATCH[1]}***${BASH_REMATCH[2]}"
  else
    printf '%s' "$u"
  fi
}

if [[ -n "${SUPABASE_DB_URL:-}" ]]; then
  URI="$SUPABASE_DB_URL"
elif [[ -n "${SUPABASE_DB_PASSWORD:-}" ]]; then
  HOST="${SUPABASE_DB_HOST:-db.${REF}.supabase.co}"
  PORT="${SUPABASE_DB_PORT:-5432}"
  USER="${SUPABASE_DB_USER:-postgres}"
  DB="${SUPABASE_DB_NAME:-postgres}"
  export PGPASSWORD="$SUPABASE_DB_PASSWORD"
  URI="postgresql://${USER}@${HOST}:${PORT}/${DB}?sslmode=require"
else
  echo "Set SUPABASE_DB_URL or SUPABASE_DB_PASSWORD (parse still needs a DB login)." >&2
  echo "Example:" >&2
  echo "  export SUPABASE_DB_PASSWORD='from-dashboard'" >&2
  echo "  bash scripts/psql-syntax-check-migrations.sh" >&2
  echo "  bash scripts/psql-syntax-check-migrations.sh --all" >&2
  echo "  bash scripts/psql-syntax-check-migrations.sh supabase/migrations/20261126200000_add_rescheduled_status.sql" >&2
  exit 2
fi

if ! command -v psql >/dev/null 2>&1; then
  echo "psql not found. Install PostgreSQL client tools." >&2
  exit 2
fi

FILES=()
if [[ "${1:-}" == "--all" ]]; then
  while IFS= read -r f; do
    FILES+=("$f")
  done < <(ls -1 "$MIG"/*.sql | sort)
elif [[ $# -gt 0 ]]; then
  for arg in "$@"; do
    if [[ -f "$arg" ]]; then
      FILES+=("$arg")
    elif [[ -f "$MIG/$arg" ]]; then
      FILES+=("$MIG/$arg")
    else
      echo "File not found: $arg" >&2
      exit 2
    fi
  done
else
  for v in \
    20261126200000_add_rescheduled_status.sql \
    20261126210000_record_event_ownership.sql \
    20261126220000_manual_pin_on_stop.sql
  do
    if [[ ! -f "$MIG/$v" ]]; then
      echo "Expected migration missing: $MIG/$v" >&2
      exit 2
    fi
    FILES+=("$MIG/$v")
  done
fi

echo "psql syntax check (BEGIN → migration → ROLLBACK) target=$(redact_uri "$URI")"
echo "Files: ${#FILES[@]}"
echo

failed=0
for f in "${FILES[@]}"; do
  base="$(basename "$f")"
  echo "=== $base ==="
  # Stream BEGIN + file body + ROLLBACK in one session so DDL stays transactional.
  # ON_ERROR_STOP=1 aborts on first error; session end without COMMIT discards work.
  set +e
  {
    printf '%s\n' 'BEGIN;'
    cat "$f"
    printf '%s\n' 'ROLLBACK;'
  } | psql "$URI" -v ON_ERROR_STOP=1 -q
  status=$?
  set -e
  if [[ "$status" -eq 0 ]]; then
    echo "PASS: $base (rolled back)"
  else
    echo "FAIL: $base (psql exit $status)" >&2
    failed=1
  fi
  echo
done

if [[ "$failed" -ne 0 ]]; then
  echo "One or more migrations failed to parse." >&2
  exit 1
fi

echo "All selected migrations parsed successfully (no changes committed)."
