-- Add rescheduled status without breaking existing rows.
-- delivered remains the completed state (maps to BLUE); do not rename historical data.

ALTER TABLE public.delivery_stops
  DROP CONSTRAINT IF EXISTS delivery_stops_delivery_status_check;

ALTER TABLE public.delivery_stops
  ADD CONSTRAINT delivery_stops_delivery_status_check
  CHECK (delivery_status IN (
    'pending',
    'in_progress',
    'navigating',
    'arrived',
    'delivered',
    'failed',
    'skipped',
    'cancelled',
    'rescheduled'
  ));

-- Optional columns for reschedule metadata (nullable; safe for existing rows)
ALTER TABLE public.delivery_stops
  ADD COLUMN IF NOT EXISTS rescheduled_for TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reschedule_reason TEXT;

COMMENT ON COLUMN public.delivery_stops.rescheduled_for IS
  'When set, the stop was moved to a later attempt; delivery_status should be rescheduled.';
COMMENT ON COLUMN public.delivery_stops.reschedule_reason IS
  'Driver- or dispatcher-provided reason for reschedule.';
