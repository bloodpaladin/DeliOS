/**
 * Compact stop detail + status actions for map/list selection.
 * Status is only shown as saved after deliveryStore.markStatus succeeds.
 */
import { useState } from 'react';
import type { EnrichedStop } from '../stores/deliveryStore';
import {
  buildWazeUrl,
  buildGoogleMapsNavUrl,
  openExternalNav,
} from '../services/navigation';
import {
  canCancel,
  canMarkDelivered,
  canReopenCancelled,
  canReschedule,
  canReturnToPending,
  statusLabel,
} from '../services/statusDisplay';
import { StatusBadge } from './StatusBadge';
import type { StopDeliveryStatus } from '../types/routing';

export interface StopInfoPanelProps {
  stop: EnrichedStop;
  isPersisting: boolean;
  onMarkStatus: (
    stopId: string,
    status: StopDeliveryStatus,
    opts?: {
      failureReason?: string;
      rescheduledFor?: string;
      rescheduleReason?: string;
      actionId?: string;
    }
  ) => Promise<void>;
  onCorrectLocation?: (stopId: string) => void;
  onClose?: () => void;
}

export function StopInfoPanel({
  stop,
  isPersisting,
  onMarkStatus,
  onCorrectLocation,
  onClose,
}: StopInfoPanelProps) {
  const [confirmDeliver, setConfirmDeliver] = useState(false);
  const [showReschedule, setShowReschedule] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [when, setWhen] = useState('');

  const name =
    stop.business?.canonical_business_name ||
    stop.customer_name_raw ||
    'Stop';
  const original =
    stop.business?.original_address || stop.address_raw || '';
  const normalized = stop.business?.normalized_address || '';
  const showNormalized =
    normalized &&
    normalized.trim().toLowerCase() !== original.trim().toLowerCase();

  const navTarget = {
    stopId: stop.id,
    name,
    address: normalized || original,
    lat: stop.business?.latitude ?? null,
    lng: stop.business?.longitude ?? null,
    placeId: stop.business?.place_id,
  };

  const actionId = () =>
    `${stop.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return (
    <section
      className="rounded-xl border border-slate-700 bg-slate-900/90 p-3 space-y-2"
      aria-label="Stop details"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold truncate">{name}</h3>
          <p className="text-xs text-slate-400">{original || 'No address'}</p>
          {showNormalized && (
            <p className="text-xs text-slate-500">Normalized: {normalized}</p>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            className="rp-btn rp-btn-ghost rp-btn-sm"
            onClick={onClose}
          >
            Close
          </button>
        )}
      </div>

      <div className="rp-row" style={{ gap: '0.35rem', flexWrap: 'wrap' }}>
        <StatusBadge status={stop.delivery_status} />
        {stop.business?.verification_status && (
          <StatusBadge status={stop.business.verification_status} />
        )}
        {stop.business?.geocoding_confidence != null && (
          <span className="text-[11px] text-slate-500">
            Confidence {(Number(stop.business.geocoding_confidence) * 100).toFixed(0)}%
          </span>
        )}
      </div>

      {stop.delivery_notes && (
        <p className="text-xs text-slate-300">Notes: {stop.delivery_notes}</p>
      )}
      {stop.failure_reason && (
        <p className="text-xs text-red-300">Reason: {stop.failure_reason}</p>
      )}
      {stop.delivery_status === 'rescheduled' && (
        <div className="text-xs text-amber-300 space-y-0.5">
          <p>
            Rescheduled
            {stop.reschedule_reason ? `: ${stop.reschedule_reason}` : ''}
          </p>
          {stop.rescheduled_for && (
            <p>For: {new Date(stop.rescheduled_for).toLocaleString()}</p>
          )}
        </div>
      )}


      {onCorrectLocation && (
        <button
          type="button"
          className="rp-btn rp-btn-secondary rp-btn-block"
          disabled={isPersisting}
          onClick={() => onCorrectLocation(stop.id)}
        >
          Correct map location
        </button>
      )}
      {stop.manual_latitude != null && stop.manual_longitude != null && (
        <p className="text-xs text-emerald-400">
          Verified pin: {stop.manual_latitude.toFixed(5)}, {stop.manual_longitude.toFixed(5)}
          {stop.manual_pin_confirmed_at
            ? ` · ${new Date(stop.manual_pin_confirmed_at).toLocaleString()}`
            : ''}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="rp-btn rp-btn-sky rp-btn-sm"
          disabled={navTarget.lat == null}
          onClick={() => openExternalNav(buildWazeUrl(navTarget))}
        >
          Waze
        </button>
        <button
          type="button"
          className="rp-btn rp-btn-secondary rp-btn-sm"
          onClick={() => openExternalNav(buildGoogleMapsNavUrl(navTarget))}
        >
          Google Maps
        </button>
      </div>

      {canMarkDelivered(stop.delivery_status) && (
        <div className="space-y-2">
          {!confirmDeliver ? (
            <button
              type="button"
              className="rp-btn rp-btn-primary rp-btn-block"
              disabled={isPersisting}
              onClick={() => setConfirmDeliver(true)}
            >
              Mark delivered
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                className="rp-btn rp-btn-primary"
                style={{ flex: 1 }}
                disabled={isPersisting}
                onClick={async () => {
                  await onMarkStatus(stop.id, 'delivered', {
                    actionId: actionId(),
                  });
                  setConfirmDeliver(false);
                }}
              >
                {isPersisting ? 'Saving…' : 'Confirm delivered'}
              </button>
              <button
                type="button"
                className="rp-btn rp-btn-ghost"
                disabled={isPersisting}
                onClick={() => setConfirmDeliver(false)}
              >
                Back
              </button>
            </div>
          )}
        </div>
      )}

      {stop.delivery_status === 'delivered' && (
        <p className="text-xs text-slate-500">
          Delivered — duplicate completion is blocked.
        </p>
      )}

      {canReschedule(stop.delivery_status) && (
        <div>
          {!showReschedule ? (
            <button
              type="button"
              className="rp-btn rp-btn-secondary rp-btn-block"
              disabled={isPersisting}
              onClick={() => setShowReschedule(true)}
            >
              Reschedule
            </button>
          ) : (
            <div className="space-y-2">
              <input
                type="datetime-local"
                className="w-full rounded-lg bg-slate-800 border border-slate-600 px-2 py-2 text-sm"
                value={when}
                onChange={(e) => setWhen(e.target.value)}
              />
              <textarea
                className="w-full rounded-lg bg-slate-800 border border-slate-600 px-2 py-2 text-sm min-h-[48px]"
                placeholder="Reason (optional)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rp-btn rp-btn-primary"
                  style={{ flex: 1 }}
                  disabled={isPersisting}
                  onClick={async () => {
                    await onMarkStatus(stop.id, 'rescheduled' as StopDeliveryStatus, {
                      rescheduledFor: when || undefined,
                      rescheduleReason: reason.trim() || undefined,
                      actionId: actionId(),
                    });
                    setShowReschedule(false);
                    setReason('');
                    setWhen('');
                  }}
                >
                  {isPersisting ? 'Saving…' : 'Save reschedule'}
                </button>
                <button
                  type="button"
                  className="rp-btn rp-btn-ghost"
                  onClick={() => setShowReschedule(false)}
                >
                  Back
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {canCancel(stop.delivery_status) && (
        <div>
          {!showCancel ? (
            <button
              type="button"
              className="rp-btn rp-btn-ghost rp-btn-block text-red-300"
              disabled={isPersisting}
              onClick={() => setShowCancel(true)}
            >
              Cancel stop
            </button>
          ) : (
            <div className="space-y-2">
              <textarea
                className="w-full rounded-lg bg-slate-800 border border-slate-600 px-2 py-2 text-sm min-h-[48px]"
                placeholder="Cancellation reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rounded-lg bg-red-800 py-2 px-3 text-sm"
                  style={{ flex: 1 }}
                  disabled={isPersisting || !reason.trim()}
                  onClick={async () => {
                    await onMarkStatus(stop.id, 'cancelled', {
                      failureReason: reason.trim(),
                      actionId: actionId(),
                    });
                    setShowCancel(false);
                    setReason('');
                  }}
                >
                  {isPersisting ? 'Saving…' : 'Confirm cancel'}
                </button>
                <button
                  type="button"
                  className="rp-btn rp-btn-ghost"
                  onClick={() => setShowCancel(false)}
                >
                  Back
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {canReturnToPending(stop.delivery_status) && (
        <button
          type="button"
          className="rp-btn rp-btn-secondary rp-btn-block"
          disabled={isPersisting}
          onClick={() =>
            onMarkStatus(stop.id, 'pending', { actionId: actionId() })
          }
        >
          Return to pending
        </button>
      )}

      {canReopenCancelled(stop.delivery_status) && (
        <button
          type="button"
          className="rp-btn rp-btn-secondary rp-btn-block"
          disabled={isPersisting}
          onClick={() =>
            onMarkStatus(stop.id, 'pending', { actionId: actionId() })
          }
        >
          Reopen (set pending)
        </button>
      )}

      <p className="text-[11px] text-slate-500">
        Status: {statusLabel(stop.delivery_status)}. Changes save only after
        the server confirms.
      </p>
    </section>
  );
}

export default StopInfoPanel;
