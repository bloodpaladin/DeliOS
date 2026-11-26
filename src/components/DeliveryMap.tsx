/**
 * Interactive Google Map for a delivery run.
 * Shows every stop with coordinates; list selection ↔ marker selection.
 * Missing API key → clear config message (no broken map).
 */
import { useEffect, useRef, useCallback, useMemo, useState } from 'react';
import type { EnrichedStop } from '../stores/deliveryStore';
import {
  MARKER_COLOUR_HEX,
  MAP_LEGEND,
  markerColourForStatus,
} from '../services/statusDisplay';
import { getMapsApiKey, loadGoogleMaps } from '../services/maps/loadGoogleMaps';

export interface DeliveryMapProps {
  stops: EnrichedStop[];
  selectedStopId: string | null;
  onSelectStop: (stopId: string | null) => void;
  className?: string;
  height?: string;
}

interface MarkerEntry {
  stopId: string;
  marker: google.maps.Marker;
}

function pinIcon(
  maps: typeof google.maps,
  colour: string,
  selected: boolean
): google.maps.Symbol {
  return {
    path: maps.SymbolPath.CIRCLE,
    fillColor: colour,
    fillOpacity: 1,
    strokeColor: selected ? '#ffffff' : '#0f172a',
    strokeWeight: selected ? 3 : 1.5,
    scale: selected ? 11 : 8,
  };
}

function hasCoords(s: EnrichedStop): boolean {
  const lat = s.business?.latitude;
  const lng = s.business?.longitude;
  return lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
}

/** Stable signature so markers rebuild only when positions/status change. */
function stopsSignature(stops: EnrichedStop[]): string {
  return stops
    .map(
      (s) =>
        `${s.id}:${s.delivery_status}:${s.business?.latitude ?? ''}:${s.business?.longitude ?? ''}`
    )
    .join('|');
}

export function DeliveryMap({
  stops,
  selectedStopId,
  onSelectStop,
  className,
  height = '280px',
}: DeliveryMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markersRef = useRef<MarkerEntry[]>([]);
  const infoRef = useRef<google.maps.InfoWindow | null>(null);
  const onSelectRef = useRef(onSelectStop);
  onSelectRef.current = onSelectStop;
  const key = getMapsApiKey();
  const [loadError, setLoadError] = useState<string | null>(null);

  const signature = useMemo(() => stopsSignature(stops), [stops]);
  const geocoded = useMemo(() => stops.filter(hasCoords), [stops]);
  const unresolved = useMemo(() => stops.filter((s) => !hasCoords(s)), [stops]);

  const clearMarkers = useCallback(() => {
    for (const m of markersRef.current) m.marker.setMap(null);
    markersRef.current = [];
  }, []);

  useEffect(() => {
    if (!key || !containerRef.current) return;
    let cancelled = false;

    void (async () => {
      try {
        const maps = await loadGoogleMaps();
        if (cancelled || !containerRef.current) return;
        setLoadError(null);

        if (!mapRef.current) {
          mapRef.current = new maps.Map(containerRef.current, {
            center: { lat: 10.5, lng: -61.3 },
            zoom: 10,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: true,
            zoomControl: true,
            gestureHandling: 'greedy',
          });
          infoRef.current = new maps.InfoWindow();
        }

        const map = mapRef.current;
        clearMarkers();
        const bounds = new maps.LatLngBounds();
        let hasPoint = false;

        for (const s of geocoded) {
          const lat = s.business!.latitude!;
          const lng = s.business!.longitude!;
          const colour = MARKER_COLOUR_HEX[markerColourForStatus(s.delivery_status)];
          const selected = s.id === selectedStopId;
          const marker = new maps.Marker({
            map,
            position: { lat, lng },
            title:
              s.business?.canonical_business_name ||
              s.customer_name_raw ||
              'Stop',
            icon: pinIcon(maps, colour, selected),
            zIndex: selected ? 1000 : 1,
          });
          marker.addListener('click', () => {
            onSelectRef.current(s.id);
            const name =
              s.business?.canonical_business_name ||
              s.customer_name_raw ||
              'Stop';
            infoRef.current?.setContent(
              `<div style="color:#0f172a;font:12px system-ui;max-width:200px"><strong>${escapeHtml(
                name
              )}</strong><br/>${escapeHtml(
                s.business?.normalized_address || s.address_raw || ''
              )}</div>`
            );
            infoRef.current?.open({ map, anchor: marker });
          });
          markersRef.current.push({ stopId: s.id, marker });
          bounds.extend({ lat, lng });
          hasPoint = true;
        }

        if (hasPoint) {
          map.fitBounds(bounds, 48);
          const z = map.getZoom();
          if (z != null && z > 15) map.setZoom(15);
        }
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : String(e));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // signature captures stop positions/status; selectedStopId handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, signature, clearMarkers]);

  useEffect(() => {
    const maps = typeof window !== 'undefined' ? window.google?.maps : undefined;
    if (!maps) return;
    for (const { stopId, marker } of markersRef.current) {
      const stop = stops.find((s) => s.id === stopId);
      if (!stop) continue;
      const colour = MARKER_COLOUR_HEX[markerColourForStatus(stop.delivery_status)];
      const selected = stopId === selectedStopId;
      marker.setIcon(pinIcon(maps, colour, selected));
      marker.setZIndex(selected ? 1000 : 1);
    }
  }, [selectedStopId, stops]);

  if (!key) {
    return (
      <div className={className} style={{ minHeight: height }}>
        <div className="rp-alert rp-alert-error" role="status">
          Maps JavaScript API key missing. Set{' '}
          <code>VITE_GOOGLE_MAPS_API_KEY</code> with Maps JavaScript API enabled
          (HTTP referrer restricted). Geocoding and list view still work.
        </div>
        <CoordinateFallback
          stops={stops}
          selectedStopId={selectedStopId}
          onSelectStop={onSelectStop}
        />
      </div>
    );
  }

  return (
    <div className={className}>
      {loadError && (
        <div className="rp-alert rp-alert-error" role="alert">
          Map failed to load: {loadError}. Coordinate list remains available.
        </div>
      )}
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: loadError ? '0px' : height,
          borderRadius: '0.75rem',
          display: loadError ? 'none' : 'block',
        }}
        className="border border-slate-700 overflow-hidden"
        role="application"
        aria-label="Delivery map"
      />
      {loadError && (
        <CoordinateFallback
          stops={stops}
          selectedStopId={selectedStopId}
          onSelectStop={onSelectStop}
        />
      )}
      <div
        className="rp-row"
        style={{ marginTop: '0.5rem', flexWrap: 'wrap', gap: '0.75rem' }}
      >
        {MAP_LEGEND.map((item) => (
          <span
            key={item.colour}
            className="text-xs text-slate-400 flex items-center gap-1"
          >
            <span
              aria-hidden
              style={{
                width: 10,
                height: 10,
                borderRadius: '50%',
                background: MARKER_COLOUR_HEX[item.colour],
                display: 'inline-block',
              }}
            />
            {item.label}
          </span>
        ))}
      </div>
      {unresolved.length > 0 && (
        <p className="text-xs text-amber-300 mt-2">
          {unresolved.length} stop{unresolved.length === 1 ? '' : 's'} without
          coordinates — still listed below; retry geocoding from import or edit
          address.
        </p>
      )}
      <p className="text-[11px] text-slate-500 mt-1">
        {geocoded.length} on map · {stops.length} total in run
      </p>
    </div>
  );
}

function CoordinateFallback({
  stops,
  selectedStopId,
  onSelectStop,
}: {
  stops: EnrichedStop[];
  selectedStopId: string | null;
  onSelectStop: (id: string | null) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-400 space-y-1 max-h-40 overflow-auto mt-2">
      {stops.map((s) => {
        const lat = s.business?.latitude;
        const lng = s.business?.longitude;
        const has = lat != null && lng != null;
        return (
          <button
            key={s.id}
            type="button"
            className={`block w-full text-left ${
              s.id === selectedStopId ? 'text-emerald-400' : ''
            }`}
            onClick={() => onSelectStop(s.id)}
          >
            {has ? `${lat!.toFixed(4)}, ${lng!.toFixed(4)}` : 'No coordinates'} —{' '}
            {s.business?.canonical_business_name || s.customer_name_raw || 'Stop'}
          </button>
        );
      })}
      {stops.length === 0 && <div>No stops in this run.</div>}
    </div>
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default DeliveryMap;
