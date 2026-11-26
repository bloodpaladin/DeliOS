-- Harden record_delivery_event: require authenticated actor and run ownership.
-- Does not weaken RLS; strengthens SECURITY DEFINER path.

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

  SELECT user_id INTO v_owner FROM public.delivery_runs WHERE id = p_run_id;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'delivery run not found';
  END IF;
  IF v_owner <> v_uid THEN
    RAISE EXCEPTION 'not authorized for this delivery run';
  END IF;

  -- Prefer authenticated user as actor
  IF p_actor_id IS NULL THEN
    p_actor_id := v_uid;
  ELSIF p_actor_id <> v_uid THEN
    RAISE EXCEPTION 'actor must be the authenticated user';
  END IF;

  INSERT INTO public.delivery_events (
    delivery_stop_id, delivery_run_id, event_type, metadata, idempotency_key, actor_id
  ) VALUES (
    p_stop_id, p_run_id, p_event_type, p_metadata, p_idempotency_key, p_actor_id
  )
  ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL AND p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_id FROM public.delivery_events WHERE idempotency_key = p_idempotency_key;
  END IF;

  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_delivery_event TO authenticated;
REVOKE ALL ON FUNCTION public.record_delivery_event FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_delivery_event FROM anon;
