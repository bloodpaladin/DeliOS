/**
 * Delivery status → map marker colour and route eligibility.
 * Colours are derived from persisted delivery_status only.
 *
 * Product colours:
 *   GREEN  — not yet served (pending and active intermediates)
 *   BLUE   — delivered / completed
 *   RED    — rescheduled, cancelled, or failed
 */

export type MarkerColour = 'green' | 'blue' | 'red';

export const MARKER_COLOUR_HEX: Record<MarkerColour, string> = {
  green: '#22c55e',
  blue: '#3b82f6',
  red: '#ef4444',
};

/** Statuses that still need a delivery attempt (eligible for optimization by default). */
const OPTIMIZABLE = new Set([
  'pending',
  'in_progress',
  'navigating',
  'arrived',
  'skipped',
]);

/** Terminal success */
const COMPLETED = new Set(['delivered']);

/** Explicitly out of the remaining route unless user opts in */
const EXCLUDED_FROM_ROUTE = new Set(['cancelled', 'delivered', 'failed']);

export function markerColourForStatus(status: string | null | undefined): MarkerColour {
  const s = (status || '').toLowerCase();
  if (COMPLETED.has(s)) return 'blue';
  if (s === 'rescheduled' || s === 'cancelled' || s === 'failed') return 'red';
  // pending, in_progress, navigating, arrived, skipped, unknown → unserved
  return 'green';
}

export function statusLabel(status: string | null | undefined): string {
  const s = (status || '').toLowerCase();
  const labels: Record<string, string> = {
    pending: 'Pending',
    in_progress: 'In progress',
    navigating: 'Navigating',
    arrived: 'Arrived',
    delivered: 'Delivered',
    failed: 'Failed',
    skipped: 'Skipped',
    cancelled: 'Cancelled',
    rescheduled: 'Rescheduled',
  };
  return labels[s] ?? (status || 'Unknown');
}

export function isOptimizableStatus(status: string | null | undefined): boolean {
  return OPTIMIZABLE.has((status || '').toLowerCase());
}

export function isCompletedStatus(status: string | null | undefined): boolean {
  return COMPLETED.has((status || '').toLowerCase());
}

export function isExcludedFromDefaultRoute(status: string | null | undefined): boolean {
  return EXCLUDED_FROM_ROUTE.has((status || '').toLowerCase());
}

/** Whether rescheduled stops may be included when the user opts in. */
export function isRescheduledStatus(status: string | null | undefined): boolean {
  return (status || '').toLowerCase() === 'rescheduled';
}

export function canMarkDelivered(status: string | null | undefined): boolean {
  const s = (status || '').toLowerCase();
  return s !== 'delivered' && s !== 'cancelled';
}

export function canReschedule(status: string | null | undefined): boolean {
  const s = (status || '').toLowerCase();
  return s === 'pending' || s === 'in_progress' || s === 'navigating' || s === 'arrived' || s === 'skipped' || s === 'failed';
}

export function canCancel(status: string | null | undefined): boolean {
  const s = (status || '').toLowerCase();
  return s !== 'cancelled' && s !== 'delivered';
}

export function canReturnToPending(status: string | null | undefined): boolean {
  const s = (status || '').toLowerCase();
  return s === 'rescheduled' || s === 'skipped' || s === 'failed';
}

export function canReopenCancelled(status: string | null | undefined): boolean {
  return (status || '').toLowerCase() === 'cancelled';
}

export const MAP_LEGEND: Array<{ colour: MarkerColour; label: string }> = [
  { colour: 'green', label: 'Pending / not yet served' },
  { colour: 'blue', label: 'Delivered' },
  { colour: 'red', label: 'Rescheduled, cancelled, or failed' },
];
