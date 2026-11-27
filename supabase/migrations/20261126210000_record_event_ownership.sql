-- Ensure record_delivery_event ownership checks remain at least as strong
-- as historical 20261020000303 (routepilot_harden_function_permissions).
--
-- Live requirements (must all hold):
--   1. auth.uid() is present
--   2. delivery_runs.user_id = auth.uid()
--   3. delivery_stops.id belongs to the supplied delivery_run_id
--   4. actor_id is always auth.uid()
--   5. idempotency via unique partial index on idempotency_key
--   6. SECURITY DEFINER with fixed search_path = public
--
-- This migration does NOT weaken grants or RLS. It is safe to apply on a
-- project that already has 20261020000303 applied (CREATE OR REPLACE).

CREATE OR REPLACE FUNCTION public.record_delivery_event(
  p_stop_id UUID,
  p_run_id UUID,
  p_event_type TEXT,
  p_metadata JSONB DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_actor_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_uid UUID := auth.uid();
  v_owner UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT user_id INTO v_owner
  FROM public.delivery_runs
  WHERE id = p_run_id;

  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'delivery run not found';
  END IF;

  IF v_owner <> v_uid THEN
    RAISE EXCEPTION 'not authorized for this delivery run';
  END IF;

  -- Stop must belong to the claimed run (prevents cross-run event injection)
  IF NOT EXISTS (
    SELECT 1
    FROM public.delivery_stops s
    WHERE s.id = p_stop_id
      AND s.delivery_run_id = p_run_id
  ) THEN
    RAISE EXCEPTION 'delivery stop does not belong to this run';
  END IF;

  -- Actor is exclusively the authenticated user
  p_actor_id := v_uid;

  INSERT INTO public.delivery_events (
    delivery_stop_id,
    delivery_run_id,
    event_type,
    metadata,
    idempotency_key,
    actor_id
  ) VALUES (
    p_stop_id,
    p_run_id,
    p_event_type,
    p_metadata,
    p_idempotency_key,
    p_actor_id
  )
  ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL AND p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_id
    FROM public.delivery_events
    WHERE idempotency_key = p_idempotency_key;
  END IF;

  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_delivery_event(
  UUID, UUID, TEXT, JSONB, TEXT, UUID
) TO authenticated;

REVOKE ALL ON FUNCTION public.record_delivery_event(
  UUID, UUID, TEXT, JSONB, TEXT, UUID
) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.record_delivery_event(
  UUID, UUID, TEXT, JSONB, TEXT, UUID
) FROM anon;
