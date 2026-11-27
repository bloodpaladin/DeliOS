#!/usr/bin/env bash
# Parse pending (or selected) migration SQL with psql inside a transaction that
# always ROLLBACKs. Does not leave DDL applied when the session succeeds.
#
# Usage:
#   export SUPABASE_DB_URL='postgresql://postgres:PASSWORD@db.PROJECT_REF.supabase.co:5432/postgres'
#   # or:
#   export SUPABASE_DB_PASSWORD='...'   # uses db.mstxntgpjlczxjivibeb.supabase.co
#
#   ./scripts/psql-syntax-check-migrations.sh              # pending feature files only
#   ./scripts/psql-syntax-check-migrations.sh --all          # every file in migrations/
#   ./scripts/psql-syntax-check-migrations.sh path/to/one.sql
#
# Exit 0 only if every file parses under ON_ERROR_STOP.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MIG="$ROOT/supabase/migrations"
REF="${SUPABASE_PROJECT_REF:-mstxntgpjlczxjivibeb}"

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
  echo "Set SUPABASE_DB_URL or SUPABASE_DB_PASSWORD (read-only parse still needs a DB login)." >&2
  echo "Example:" >&2
  echo "  export SUPABASE_DB_PASSWORD='from-dashboard'" >&2
  echo "  $0" >&2
  exit 2
fi

if ! command -v psql >/dev/null 2>&1; then
  echo "psql not found. Install PostgreSQL client tools." >&2
  exit 2
fi

FILES=()
if [[ "${1:-}" == "--all" ]]; then
  while IFS= read -r f; do FILES+=("$f"); done < <(ls -1 "$MIG"/*.sql | sort)
elif [[ $# -gt 0 ]]; then
  for arg in "$@"; do
    if [[ -f "$arg" ]]; then FILES+=("$arg")
    elif [[ -f "$MIG/$arg" ]]; then FILES+=("$MIG/$arg")
    else echo "File not found: $arg" >&2; exit 2
    fi
  done
else
  # Default: pending feature migrations only (not historical already on remote)
  for v in \
    20261126200000_add_rescheduled_status.sql \
    20261126210000_record_event_ownership.sql \
    20261126220000_manual_pin_on_stop.sql
  do
    FILES+=("$MIG/$v")
  done
fi

echo "psql syntax check (BEGIN … \\i … ROLLBACK) against $URI"
echo "Files: ${#FILES[@]}"
echo

failed=0
for f in "${FILES[@]}"; do
  base="$(basename "$f")"
  echo "=== $base ==="
  if ! psql "$URI" -v ON_ERROR_STOP=1 -q <<SQL
BEGIN;
\\i $f
ROLLBACK;
SQL
  then
    echo "FAIL: $base" >&2
    failed=1
  else
    echo "PASS: $base (rolled back)"
  fi
  echo
done

if [[ "$failed" -ne 0 ]]; then
  echo "One or more migrations failed to parse." >&2
  exit 1
fi

echo "All selected migrations parsed successfully (no changes committed)."
EOF
chmod +x /home/workdir/artifacts/DeliOS/scripts/psql-syntax-check-migrations.sh

# Append short pointer in reconciliation doc if not already detailed enough
python3 << 'PY'
from pathlib import Path
p = Path('/home/workdir/artifacts/DeliOS/supabase/MIGRATION_RECONCILIATION.md')
t = p.read_text()
block = """
### 2b. Scripted `psql` parse (recommended)

```bash
export SUPABASE_DB_PASSWORD='from-dashboard-database-settings'
# or: export SUPABASE_DB_URL='postgresql://...'

# Pending feature migrations only (default)
./scripts/psql-syntax-check-migrations.sh

# Or every migration file
./scripts/psql-syntax-check-migrations.sh --all

# Or a single file
./scripts/psql-syntax-check-migrations.sh supabase/migrations/20261126200000_add_rescheduled_status.sql
```

Each file is run under `BEGIN` / `\\i` / `ROLLBACK` with `ON_ERROR_STOP=1`.  
A successful run prints `PASS: … (rolled back)` and leaves no applied DDL.
"""
if 'psql-syntax-check-migrations.sh' not in t:
    t = t.replace(
        '### 2. Optional: parse with `psql` inside a rolled-back transaction',
        '### 2. Optional: parse with `psql` inside a rolled-back transaction\n' + block + '\n### 2a. Manual one-file pattern',
    )
    # Fix numbering if awkward - actually insert before section 2 content
    p.write_text(t)
    print('doc updated')
else:
    print('doc already references script')
PY

# Verify script is executable and dry-run without credentials shows usage
cd /home/workdir/artifacts/DeliOS && ./scripts/psql-syntax-check-migrations.sh 2>&1 | head -15
node scripts/verify-migration-sql.mjs 2>&1 | tail -5
