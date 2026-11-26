-- Manual map pin correction per delivery stop.
-- Does not overwrite OCR address/name or business_locations geocode history.
-- Coordinates used for map + navigation: COALESCE(manual_*, business lat/lng).

ALTER TABLE public.delivery_stops
  ADD COLUMN IF NOT EXISTS manual_latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS manual_longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS manual_pin_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS manual_pin_confirmed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS manual_pin_notes TEXT,
  -- Snapshot of geocoded coords at confirmation time (audit; not used for display when manual set)
  ADD COLUMN IF NOT EXISTS geocode_latitude_snapshot DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS geocode_longitude_snapshot DOUBLE PRECISION;

COMMENT ON COLUMN public.delivery_stops.manual_latitude IS
  'Driver-confirmed pin latitude; takes precedence over business_locations for this stop.';
COMMENT ON COLUMN public.delivery_stops.manual_longitude IS
  'Driver-confirmed pin longitude; takes precedence over business_locations for this stop.';
COMMENT ON COLUMN public.delivery_stops.geocode_latitude_snapshot IS
  'Latitude from geocoder (or prior value) at the moment a manual pin was saved.';
COMMENT ON COLUMN public.delivery_stops.geocode_longitude_snapshot IS
  'Longitude from geocoder (or prior value) at the moment a manual pin was saved.';

-- Expand event types for pin correction audit (safe additive)
ALTER TABLE public.delivery_events
  DROP CONSTRAINT IF EXISTS delivery_events_event_type_check;

ALTER TABLE public.delivery_events
  ADD CONSTRAINT delivery_events_event_type_check
  CHECK (event_type IN (
    'created',
    'status_changed',
    'arrived',
    'delivered',
    'failed',
    'skipped',
    'recalculated',
    'note_added',
    'navigation_started',
    'pin_corrected'
  ));
