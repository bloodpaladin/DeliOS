# Delivery map & status configuration

## Google Maps Platform

Frontend env (client-safe, **HTTP referrer restricted**):

| Variable | Required APIs |
|----------|----------------|
| `VITE_GOOGLE_MAPS_API_KEY` | Maps **JavaScript** API (map tiles), Geocoding API, Places API, Routes API / Route Matrix (optimization) |

Restrict the key by HTTP referrer (e.g. `https://your-domain/*`, `http://localhost:5173/*`).  
Never put a **service-role** or unrestricted server key in `VITE_*`.

If the key is missing or Maps JS fails to load, the UI shows an explicit error and a coordinate list fallback. Stops are never invented or dropped.

## Status colours (persisted `delivery_status`)

| Colour | Statuses |
|--------|----------|
| Green | `pending`, `in_progress`, `navigating`, `arrived`, `skipped` |
| Blue | `delivered` only |
| Red | `rescheduled`, `cancelled`, `failed` |

`skipped` is **not** completed — it stays green and optimizable until the driver marks delivered/cancelled/rescheduled.

## Migrations (apply in order on remote)

See `supabase/MIGRATION_RECONCILIATION.md` for remote history mapping.

Historical (already on project `mstxntgpjlczxjivibeb`):

1. `20261020000247_routepilot_initial_schema.sql`
2. `20261020000251_routepilot_delivery_status_expand.sql`
3. `20261020000303_routepilot_harden_function_permissions.sql`

Pending feature migrations:

4. `20261126200000_add_rescheduled_status.sql` — `rescheduled` + columns
5. `20261126210000_record_event_ownership.sql` — run + stop ownership on RPC
6. `20261126220000_manual_pin_on_stop.sql` — manual pin columns

Do not apply blindly: probe remote schema first (tables present, existing CHECK values).

## Idempotency

Status writes use `status-{stopId}-{status}-{actionId}` with `crypto.randomUUID()` when available.  
Duplicate `delivered` on an already-delivered stop is a no-op.  
UI updates only after the stop row update succeeds.

## Manual pin correction

- Stored on `delivery_stops` (`manual_latitude` / `manual_longitude`), not by rewriting OCR fields.
- Snapshot of prior geocode kept in `geocode_*_snapshot`.
- Map, bounds, optimize, and navigation use `getStopCoords` (manual wins).
- Event type `pin_corrected` with actor + previous coords.
- Migration: `20261126220000_manual_pin_on_stop.sql`

