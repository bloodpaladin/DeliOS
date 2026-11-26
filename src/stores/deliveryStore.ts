/**
 * Active delivery run: load, optimize, complete/fail/skip, resume.
 * Completed stops never re-enter the pending optimization set.
 */
import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import type { DeliveryRun, DeliveryStop, BusinessLocation } from '../types/database';
import type {
  OptimizedRoute,
  RouteObjective,
  RouteStopInput,
  StartPosition,
  StopDeliveryStatus,
  VehicleProfile,
  NavigationTarget,
} from '../types/routing';
import { optimizeDeliveryRun } from '../services/routing/optimizer';
import { getCurrentPosition, getCachedPosition } from '../services/geolocation';
import { getStopCoords } from '../services/stopCoordinates';

export interface EnrichedStop extends DeliveryStop {
  business?: BusinessLocation | null;
}

interface DeliveryState {
  run: DeliveryRun | null;
  stops: EnrichedStop[];
  startPosition: StartPosition | null;
  optimizedRoute: OptimizedRoute | null;
  activeStopId: string | null;
  objective: RouteObjective;
  vehicle: VehicleProfile;
  isOptimizing: boolean;
  isPersisting: boolean;
  error: string | null;
  lastOptimizedAt: string | null;

  // actions
  loadRun: (runId: string) => Promise<void>;
  setStartPosition: (pos: StartPosition) => void;
  acquireGps: () => Promise<void>;
  setObjective: (o: RouteObjective) => void;
  setVehicle: (v: Partial<VehicleProfile>) => void;
  optimize: (opts?: { force?: boolean }) => Promise<void>;
  setActiveStop: (stopId: string | null) => void;
  markStatus: (
    stopId: string,
    status: StopDeliveryStatus,
    opts?: {
      failureReason?: string;
      rescheduledFor?: string;
      rescheduleReason?: string;
      /** Unique per user intent; required for safe retries. Prefer crypto.randomUUID(). */
      actionId?: string;
      /** @deprecated use actionId */
      idempotencySuffix?: string;
    }
  ) => Promise<void>;
  selectNextPending: () => void;
  getNavigationTarget: (stopId?: string | null) => NavigationTarget | null;
  /** Persist driver-confirmed map pin without changing OCR address/name. */
  confirmManualPin: (
    stopId: string,
    lat: number,
    lng: number,
    opts?: { notes?: string; actionId?: string }
  ) => Promise<void>;
  pendingStops: () => EnrichedStop[];
  reset: () => void;
}

function toRouteInput(s: EnrichedStop): RouteStopInput | null {
  const coords = getStopCoords(s);
  if (!coords) return null;
  return {
    stopId: s.id,
    businessLocationId: s.business_location_id,
    name:
      s.business?.canonical_business_name ||
      s.customer_name_raw ||
      'Stop',
    address:
      s.business?.normalized_address ||
      s.business?.original_address ||
      s.address_raw ||
      '',
    lat: coords.lat,
    lng: coords.lng,
    placeId: s.business?.place_id,
    verificationStatus: coords.isManual
      ? 'confirmed'
      : s.business?.verification_status,
    priority: s.priority,
    status: s.delivery_status as StopDeliveryStatus,
  };
}

/** Stops that participate in remaining-route optimization (default set). */
function optimizable(stops: EnrichedStop[]): EnrichedStop[] {
  return stops.filter((s) =>
    ['pending', 'in_progress', 'navigating', 'arrived', 'skipped'].includes(
      s.delivery_status
    )
  );
}

const initial = {
  run: null as DeliveryRun | null,
  stops: [] as EnrichedStop[],
  startPosition: null as StartPosition | null,
  optimizedRoute: null as OptimizedRoute | null,
  activeStopId: null as string | null,
  objective: 'time' as RouteObjective,
  vehicle: { type: 'car' as const },
  isOptimizing: false,
  isPersisting: false,
  error: null as string | null,
  lastOptimizedAt: null as string | null,
};

/** In-flight idempotency keys — blocks concurrent duplicate submissions. */
const inflightStatusKeys = new Set<string>();

function newActionToken(opts?: { actionId?: string; idempotencySuffix?: string }): string {
  if (opts?.actionId) return opts.actionId;
  if (opts?.idempotencySuffix) return opts.idempotencySuffix;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const useDeliveryStore = create<DeliveryState>((set, get) => ({
  ...initial,

  pendingStops: () => optimizable(get().stops),

  reset: () => set({ ...initial }),

  loadRun: async (runId) => {
    set({ error: null });
    const { data: run, error: runErr } = await supabase
      .from('delivery_runs')
      .select('*')
      .eq('id', runId)
      .single();
    if (runErr || !run) {
      set({ error: runErr?.message ?? 'Run not found' });
      return;
    }

    const { data: stops, error: stopErr } = await supabase
      .from('delivery_stops')
      .select('*')
      .eq('delivery_run_id', runId)
      .order('stop_number', { ascending: true, nullsFirst: false });

    if (stopErr) {
      set({ error: stopErr.message });
      return;
    }

    const bizIds = [
      ...new Set(
        (stops ?? [])
          .map((s) => s.business_location_id)
          .filter(Boolean) as string[]
      ),
    ];
    let bizMap = new Map<string, BusinessLocation>();
    if (bizIds.length) {
      const { data: biz } = await supabase
        .from('business_locations')
        .select('*')
        .in('id', bizIds);
      for (const b of biz ?? []) bizMap.set(b.id, b);
    }

    const enriched: EnrichedStop[] = (stops ?? []).map((s) => ({
      ...s,
      business: s.business_location_id
        ? bizMap.get(s.business_location_id) ?? null
        : null,
    }));

    // Restore active stop: first pending/navigating/arrived in optimized order or sheet order
    const active =
      enriched.find((s) =>
        ['navigating', 'arrived'].includes(s.delivery_status)
      ) ??
      enriched.find((s) => s.delivery_status === 'pending') ??
      enriched.find((s) => s.delivery_status === 'skipped') ??
      null;

    // Start position: run start coords or cache
    let start: StartPosition | null = null;
    if (run.starting_latitude != null && run.starting_longitude != null) {
      start = {
        lat: run.starting_latitude,
        lng: run.starting_longitude,
        address: run.starting_address,
        source: 'manual_pin',
        capturedAt: run.updated_at,
        isStale: true,
      };
    } else {
      start = getCachedPosition();
    }

    // Restore last route snapshot if present
    let optimized: OptimizedRoute | null = null;
    const { data: snap } = await supabase
      .from('route_snapshots')
      .select('*')
      .eq('delivery_run_id', runId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (snap?.ordered_stop_ids) {
      const ids = snap.ordered_stop_ids as string[];
      optimized = {
        orderedStopIds: ids,
        legs: [],
        totalDistanceMeters: Number(snap.estimated_distance_meters) || 0,
        totalDurationSeconds: Number(snap.estimated_duration_seconds) || 0,
        provider: snap.route_provider,
        objective: (snap.optimization_objective as RouteObjective) || 'time',
        trafficAware: false,
        computedAt: snap.created_at,
        isEstimate: true,
        limitations: ['Restored from last snapshot; re-optimize for live traffic.'],
        warnings: [],
      };
    }

    set({
      run,
      stops: enriched,
      startPosition: start,
      activeStopId: active?.id ?? null,
      optimizedRoute: optimized,
      objective: (run.optimization_objective as RouteObjective) || 'time',
    });
  },

  setStartPosition: (pos) => set({ startPosition: pos }),

  acquireGps: async () => {
    try {
      const pos = await getCurrentPosition({ highAccuracy: true });
      set({ startPosition: pos });
      const run = get().run;
      if (run) {
        await supabase
          .from('delivery_runs')
          .update({
            starting_latitude: pos.lat,
            starting_longitude: pos.lng,
          })
          .eq('id', run.id);
      }
    } catch (e) {
      const cached = getCachedPosition();
      if (cached) {
        set({
          startPosition: { ...cached, isStale: true },
          error: `GPS unavailable (${e instanceof Error ? e.message : String(e)}). Using last known position.`,
        });
      } else {
        set({
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
  },

  setObjective: (objective) => set({ objective }),
  setVehicle: (v) => set({ vehicle: { ...get().vehicle, ...v } }),

  optimize: async (opts) => {
    const { startPosition, stops, objective, vehicle, run, activeStopId } = get();
    if (!startPosition) {
      set({ error: 'Set a starting position (GPS or map pin) before optimizing.' });
      return;
    }

    const pool = optimizable(stops);
    const inputs = pool
      .map(toRouteInput)
      .filter(Boolean) as RouteStopInput[];

    if (!inputs.length) {
      set({
        optimizedRoute: {
          orderedStopIds: [],
          legs: [],
          totalDistanceMeters: 0,
          totalDurationSeconds: 0,
          provider: 'none',
          objective,
          trafficAware: false,
          computedAt: new Date().toISOString(),
          isEstimate: true,
          limitations: ['No unfinished stops with coordinates'],
          warnings: [],
        },
      });
      return;
    }

    // Do not reorder away from the currently active destination unless forced
    let preferFirst: string | undefined;
    if (!opts?.force && activeStopId && inputs.some((i) => i.stopId === activeStopId)) {
      preferFirst = activeStopId;
    }

    set({ isOptimizing: true, error: null });
    try {
      let ordered = inputs;
      if (preferFirst) {
        ordered = [
          inputs.find((i) => i.stopId === preferFirst)!,
          ...inputs.filter((i) => i.stopId !== preferFirst),
        ];
      }

      const route = await optimizeDeliveryRun({
        origin: { lat: startPosition.lat, lng: startPosition.lng },
        stops: ordered,
        objective,
        vehicle,
      });

      // If we locked the active stop first, ensure it stays first when not forcing
      if (preferFirst && route.orderedStopIds[0] !== preferFirst) {
        route.orderedStopIds = [
          preferFirst,
          ...route.orderedStopIds.filter((id) => id !== preferFirst),
        ];
        route.warnings.push(
          'Active destination kept first; remaining stops re-ordered.'
        );
      }

      // Persist stop_number on pending set
      const updates = route.orderedStopIds.map((id, idx) =>
        supabase
          .from('delivery_stops')
          .update({ stop_number: idx + 1 })
          .eq('id', id)
      );
      await Promise.all(updates);

      // Snapshot
      if (run) {
        await supabase.from('route_snapshots').insert({
          delivery_run_id: run.id,
          ordered_stop_ids: route.orderedStopIds,
          route_provider: route.provider,
          optimization_objective: objective,
          estimated_distance_meters: route.totalDistanceMeters,
          estimated_duration_seconds: route.totalDurationSeconds,
          provider_response_metadata: {
            limitations: route.limitations,
            warnings: route.warnings,
            trafficAware: route.trafficAware,
          },
        });
      }

      // Local stop order for UI
      const byId = new Map(get().stops.map((s) => [s.id, s]));
      const reordered = [
        ...route.orderedStopIds.map((id) => byId.get(id)).filter(Boolean),
        ...get().stops.filter((s) => !route.orderedStopIds.includes(s.id)),
      ] as EnrichedStop[];

      set({
        optimizedRoute: route,
        stops: reordered,
        lastOptimizedAt: route.computedAt,
        activeStopId:
          get().activeStopId &&
          route.orderedStopIds.includes(get().activeStopId!)
            ? get().activeStopId
            : route.orderedStopIds[0] ?? null,
      });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      set({ isOptimizing: false });
    }
  },

  setActiveStop: (stopId) => set({ activeStopId: stopId }),

  markStatus: async (stopId, status, opts) => {
    const { run, stops, isPersisting } = get();
    if (!run) return;

    const current = stops.find((s) => s.id === stopId);
    // Already delivered — never re-apply delivered (blocks duplicate completion)
    if (current?.delivery_status === 'delivered' && status === 'delivered') {
      return;
    }
    // Same status already persisted — no-op (except pending reopen paths use explicit action)
    if (
      current?.delivery_status === status &&
      status !== 'pending' &&
      status !== 'rescheduled'
    ) {
      return;
    }
    // Global lock: one status write at a time for this client session
    if (isPersisting) return;

    const actionToken = newActionToken(opts);
    const idempotencyKey = `status-${stopId}-${status}-${actionToken}`;
    if (inflightStatusKeys.has(idempotencyKey)) return;
    inflightStatusKeys.add(idempotencyKey);

    set({ isPersisting: true, error: null });

    try {
      const nowIso = new Date().toISOString();
      const patch: Record<string, unknown> = {
        delivery_status: status,
        updated_at: nowIso,
      };
      if (status === 'delivered' || status === 'failed' || status === 'cancelled') {
        patch.completed_at = nowIso;
      }
      if (status === 'arrived') {
        patch.arrived_at = nowIso;
      }
      if ((status === 'failed' || status === 'cancelled') && opts?.failureReason) {
        patch.failure_reason = opts.failureReason;
      }
      if (status === 'rescheduled') {
        patch.rescheduled_for = opts?.rescheduledFor
          ? new Date(opts.rescheduledFor).toISOString()
          : null;
        patch.reschedule_reason =
          opts?.rescheduleReason || opts?.failureReason || null;
        patch.completed_at = null;
      }
      if (status === 'pending') {
        patch.completed_at = null;
        patch.rescheduled_for = null;
        patch.reschedule_reason = null;
      }

      const { error } = await supabase
        .from('delivery_stops')
        .update(patch)
        .eq('id', stopId);
      if (error) throw error;

      const eventType =
        status === 'delivered'
          ? 'delivered'
          : status === 'failed'
            ? 'failed'
            : status === 'skipped'
              ? 'skipped'
              : status === 'arrived'
                ? 'arrived'
                : 'status_changed';

      const { error: eventErr } = await supabase.rpc('record_delivery_event', {
        p_stop_id: stopId,
        p_run_id: run.id,
        p_event_type: eventType,
        p_metadata: {
          previous_status: current?.delivery_status ?? null,
          new_status: status,
          status,
          failure_reason: opts?.failureReason ?? null,
          rescheduled_for: opts?.rescheduledFor ?? null,
          reschedule_reason: opts?.rescheduleReason ?? null,
        },
        p_idempotency_key: idempotencyKey,
        p_actor_id: (await supabase.auth.getUser()).data.user?.id ?? null,
      });
      // Event failure after stop update: surface error but keep status (source of truth is stop row)
      if (eventErr) {
        console.warn('[markStatus] event record failed', eventErr.message);
      }

      // Only update UI after stop row write succeeded
      const nextStops = stops.map((s) => {
        if (s.id !== stopId) return s;
        return {
          ...s,
          delivery_status: status,
          failure_reason:
            status === 'pending'
              ? null
              : opts?.failureReason ?? s.failure_reason,
          completed_at:
            status === 'delivered' ||
            status === 'failed' ||
            status === 'cancelled'
              ? nowIso
              : status === 'pending' || status === 'rescheduled'
                ? null
                : s.completed_at,
          rescheduled_for:
            status === 'rescheduled'
              ? opts?.rescheduledFor
                ? new Date(opts.rescheduledFor).toISOString()
                : null
              : status === 'pending'
                ? null
                : s.rescheduled_for,
          reschedule_reason:
            status === 'rescheduled'
              ? opts?.rescheduleReason || opts?.failureReason || null
              : status === 'pending'
                ? null
                : s.reschedule_reason,
        };
      });
      set({ stops: nextStops, isPersisting: false });

      if (status === 'delivered' || status === 'cancelled' || status === 'rescheduled') {
        get().selectNextPending();
        await get().optimize({ force: true });
      } else if (status === 'skipped') {
        // Skipped remains outstanding (green) and optimizable — advance selection only
        get().selectNextPending();
        await get().optimize({ force: true });
      } else if (status === 'navigating' || status === 'arrived' || status === 'pending') {
        set({ activeStopId: stopId });
      }
    } catch (e) {
      // Do not mutate stops on failure — UI stays on previous status
      set({
        isPersisting: false,
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      inflightStatusKeys.delete(idempotencyKey);
    }
  },

  selectNextPending: () => {
    const { stops, optimizedRoute, activeStopId } = get();
    const pending = optimizable(stops);
    if (!pending.length) {
      set({ activeStopId: null });
      return;
    }
    const order = optimizedRoute?.orderedStopIds ?? pending.map((s) => s.id);
    // Next after current in order, else first pending
    let next: string | null = null;
    if (activeStopId) {
      const idx = order.indexOf(activeStopId);
      for (let i = idx + 1; i < order.length; i++) {
        if (pending.some((p) => p.id === order[i])) {
          next = order[i];
          break;
        }
      }
    }
    if (!next) {
      next = order.find((id) => pending.some((p) => p.id === id)) ?? pending[0].id;
    }
    set({ activeStopId: next });
  },

  getNavigationTarget: (stopId) => {
    const id = stopId ?? get().activeStopId;
    if (!id) return null;
    const s = get().stops.find((x) => x.id === id);
    if (!s) return null;
    const coords = getStopCoords(s);
    return {
      stopId: s.id,
      name:
        s.business?.canonical_business_name ||
        s.customer_name_raw ||
        'Stop',
      address:
        s.business?.normalized_address ||
        s.business?.original_address ||
        s.address_raw ||
        '',
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      placeId: s.business?.place_id,
    };
  },

  confirmManualPin: async (stopId, lat, lng, opts) => {
    const { run, stops, isPersisting } = get();
    if (!run) return;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      set({ error: 'Invalid coordinates' });
      return;
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      set({ error: 'Coordinates out of range' });
      return;
    }
    if (isPersisting) return;

    const current = stops.find((s) => s.id === stopId);
    if (!current) {
      set({ error: 'Stop not found' });
      return;
    }

    const actionToken =
      opts?.actionId ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `pin-${Date.now()}`);
    const idempotencyKey = `pin-${stopId}-${actionToken}`;
    if (inflightStatusKeys.has(idempotencyKey)) return;
    inflightStatusKeys.add(idempotencyKey);

    set({ isPersisting: true, error: null });
    const nowIso = new Date().toISOString();
    const prior = getStopCoords(current);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('Authentication required to save pin');

      const patch: Record<string, unknown> = {
        manual_latitude: lat,
        manual_longitude: lng,
        manual_pin_confirmed_at: nowIso,
        manual_pin_confirmed_by: user.id,
        manual_pin_notes: opts?.notes?.trim() || null,
        updated_at: nowIso,
      };
      // Snapshot geocode (or previous display) once for audit; do not overwrite OCR fields
      if (
        current.geocode_latitude_snapshot == null &&
        current.geocode_longitude_snapshot == null
      ) {
        patch.geocode_latitude_snapshot = prior?.lat ?? current.business?.latitude ?? null;
        patch.geocode_longitude_snapshot = prior?.lng ?? current.business?.longitude ?? null;
      }

      const { error } = await supabase
        .from('delivery_stops')
        .update(patch)
        .eq('id', stopId);
      if (error) throw error;

      await supabase.rpc('record_delivery_event', {
        p_stop_id: stopId,
        p_run_id: run.id,
        p_event_type: 'pin_corrected',
        p_metadata: {
          lat,
          lng,
          previous_lat: prior?.lat ?? null,
          previous_lng: prior?.lng ?? null,
          previous_source: prior?.source ?? null,
          notes: opts?.notes ?? null,
          // OCR fields intentionally not modified
          address_raw_unchanged: current.address_raw,
          customer_name_raw_unchanged: current.customer_name_raw,
        },
        p_idempotency_key: idempotencyKey,
        p_actor_id: user.id,
      });

      const nextStops = stops.map((s) =>
        s.id === stopId
          ? {
              ...s,
              manual_latitude: lat,
              manual_longitude: lng,
              manual_pin_confirmed_at: nowIso,
              manual_pin_confirmed_by: user.id,
              manual_pin_notes: opts?.notes?.trim() || null,
              geocode_latitude_snapshot:
                s.geocode_latitude_snapshot ??
                prior?.lat ??
                s.business?.latitude ??
                null,
              geocode_longitude_snapshot:
                s.geocode_longitude_snapshot ??
                prior?.lng ??
                s.business?.longitude ??
                null,
            }
          : s
      );
      set({ stops: nextStops, isPersisting: false });
    } catch (e) {
      set({
        isPersisting: false,
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      inflightStatusKeys.delete(idempotencyKey);
    }
  },
}));
