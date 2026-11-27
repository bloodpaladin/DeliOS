# Migration reconciliation — project `mstxntgpjlczxjivibeb`

**Date:** 2026-11-26  
**Branch:** `feat/routepilot-mobile-ux`  
**Do not run `ALL_MIGRATIONS.sql` against this existing project.**

## Remote history (already applied)

| Version | Name |
|---------|------|
| `20261020000247` | routepilot_initial_schema |
| `20261020000251` | routepilot_delivery_status_expand |
| `20261020000303` | routepilot_harden_function_permissions |

## Repository mapping

| Remote version | Repository file |
|----------------|-----------------|
| `20261020000247` | `migrations/20261020000247_routepilot_initial_schema.sql` |
| `20261020000251` | `migrations/20261020000251_routepilot_delivery_status_expand.sql` |
| `20261020000303` | `migrations/20261020000303_routepilot_harden_function_permissions.sql` |

Former local names `20261019220000_*` and `20261019230000_*` were **renamed** to the remote version identifiers so Supabase CLI history can align without duplicate applies.

## Pending feature migrations (not applied remotely as of reconciliation)

| Version | File | Notes |
|---------|------|--------|
| `20261126200000` | `add_rescheduled_status.sql` | Adds `rescheduled` + columns; additive CHECK replace |
| `20261126210000` | `record_event_ownership.sql` | Same security posture as 20000303 (run + stop ownership); safe re-apply |
| `20261126220000` | `manual_pin_on_stop.sql` | Manual pin columns + `pin_corrected` event type |

## Live `record_delivery_event` contract

Must enforce:

1. `auth.uid()` present  
2. `delivery_runs.user_id = auth.uid()`  
3. `delivery_stops.id` belongs to `p_run_id`  
4. `actor_id` set exclusively to `auth.uid()`  
5. Idempotency on `idempotency_key` (partial unique index)  
6. `SECURITY DEFINER` + `SET search_path = public`  
7. Execute granted to `authenticated` only (not `anon` / `PUBLIC`)

## Recommended apply plan (when approved)

```bash
# Link (once)
supabase link --project-ref mstxntgpjlczxjivibeb

# Dry-check which versions are pending
supabase migration list

# Apply ONLY pending versions after the three historical ones
# Prefer: supabase db push   (applies missing versions in order)
# Or SQL Editor: paste ONE file at a time in version order:
#   20261126200000 → 20261126210000 → 20261126220000
```

**Do not:**

- Paste `ALL_MIGRATIONS.sql` into an existing project  
- Reset / re-run `20261020000247` / `00251` / `00303`  
- Weaken RLS policies to make the app work  

## Compatibility notes

- **Rescheduled:** Replaces status CHECK with an expanded list; existing rows (`delivered`, etc.) remain valid.  
- **Manual pin:** New nullable columns on `delivery_stops`; expands event_type CHECK to include `pin_corrected`.  
- **Ownership function:** CREATE OR REPLACE; does not drop tables or change RLS policies.

## SQL syntax verification

Run these **before** applying any pending migration. None of these steps modify production data when used as written.

### 1. Static checks (no database)

```bash
node scripts/verify-migration-sql.mjs
```

Asserts:

- Required version files exist and are sorted ascending
- Balanced `$$` dollar-quoting
- Balanced parentheses (outside dollar quotes)
- No `DROP SCHEMA` / `DROP DATABASE` / `TRUNCATE` / bulk `DELETE FROM public.*`
- Harden / ownership migrations include `auth.uid()`, run ownership, **stop-to-run** check, `SECURITY DEFINER`, `search_path = public`, `ON CONFLICT`
- Rescheduled / manual-pin migrations include expected columns and event type

### 2. Optional: parse with `psql` inside a rolled-back transaction

#### Scripted (recommended)

```bash
export SUPABASE_DB_PASSWORD='from-dashboard-database-settings'
# or: export SUPABASE_DB_URL='postgresql://postgres:PASSWORD@db.mstxntgpjlczxjivibeb.supabase.co:5432/postgres'

bash scripts/psql-syntax-check-migrations.sh
# pending only: 20261126200000, 20261126210000, 20261126220000

bash scripts/psql-syntax-check-migrations.sh --all
bash scripts/psql-syntax-check-migrations.sh supabase/migrations/20261126200000_add_rescheduled_status.sql
```

Each file runs under `BEGIN` / `\\i` / `ROLLBACK` with `ON_ERROR_STOP=1`. Success prints `PASS: … (rolled back)`.

#### Manual one-file pattern

Requires Dashboard → Database connection string. **Still does not commit** if the session ends with `ROLLBACK`.

```bash
export SUPABASE_DB_URL='postgresql://postgres:[password]@db.mstxntgpjlczxjivibeb.supabase.co:5432/postgres'

psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
\i supabase/migrations/20261126200000_add_rescheduled_status.sql
ROLLBACK;
SQL
```

Repeat for:

- `20261126210000_record_event_ownership.sql`
- `20261126220000_manual_pin_on_stop.sql`

If `psql` reports a syntax error, fix the file before any real apply.  
`ROLLBACK` discards DDL from that session (Postgres transactional DDL).

### 3. Optional: verify live function contract (read-only)

```sql
SELECT pg_get_functiondef('public.record_delivery_event'::regproc);
```

Confirm the definition includes:

- `auth.uid()` null check
- `delivery_runs.user_id` comparison
- `delivery_stops` / `delivery_run_id = p_run_id`
- actor bound to authenticated uid
- `ON CONFLICT` on `idempotency_key`

### 4. After approved apply only

```bash
supabase migration list
```

Do **not** use `scripts/apply-migrations-psql.sh` against this project (it refuses `ALL_MIGRATIONS.sql`).
