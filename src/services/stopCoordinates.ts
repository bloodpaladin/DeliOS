/**
 * Display / navigation coordinates for a delivery stop.
 * Manual pin always wins over business geocode; never invents coords.
 */

export interface StopCoordSource {
  manual_latitude?: number | null;
  manual_longitude?: number | null;
  business?: {
    latitude?: number | null;
    longitude?: number | null;
    verification_status?: string | null;
  } | null;
}

export interface StopCoords {
  lat: number;
  lng: number;
  source: 'manual' | 'geocode';
  isManual: boolean;
}

export function getStopCoords(stop: StopCoordSource): StopCoords | null {
  const mLat = stop.manual_latitude;
  const mLng = stop.manual_longitude;
  if (
    mLat != null &&
    mLng != null &&
    Number.isFinite(mLat) &&
    Number.isFinite(mLng)
  ) {
    return { lat: mLat, lng: mLng, source: 'manual', isManual: true };
  }
  const gLat = stop.business?.latitude;
  const gLng = stop.business?.longitude;
  if (
    gLat != null &&
    gLng != null &&
    Number.isFinite(gLat) &&
    Number.isFinite(gLng)
  ) {
    return { lat: gLat, lng: gLng, source: 'geocode', isManual: false };
  }
  return null;
}

export function hasManualPin(stop: StopCoordSource): boolean {
  return getStopCoords(stop)?.isManual === true;
}
