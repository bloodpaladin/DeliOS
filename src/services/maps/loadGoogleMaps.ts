/**
 * Load the Google Maps JavaScript API once (Maps JavaScript API).
 * Uses the same VITE_GOOGLE_MAPS_API_KEY as Geocoding / Places.
 * Never invents a map when the key is missing.
 */

export type GoogleMapsNamespace = typeof google.maps;

let loadPromise: Promise<GoogleMapsNamespace> | null = null;

export function getMapsApiKey(): string | undefined {
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  return key?.trim() || undefined;
}

export function loadGoogleMaps(): Promise<GoogleMapsNamespace> {
  const key = getMapsApiKey();
  if (!key) {
    return Promise.reject(
      new Error(
        'VITE_GOOGLE_MAPS_API_KEY is not configured. Enable Maps JavaScript API on a restricted browser key.'
      )
    );
  }

  if (typeof window !== 'undefined' && window.google?.maps) {
    return Promise.resolve(window.google.maps);
  }

  if (loadPromise) return loadPromise;

  loadPromise = new Promise<GoogleMapsNamespace>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-rp-google-maps]'
    );
    if (existing) {
      existing.addEventListener('load', () => {
        if (window.google?.maps) resolve(window.google.maps);
        else reject(new Error('Google Maps script loaded but google.maps is missing'));
      });
      existing.addEventListener('error', () =>
        reject(new Error('Failed to load Google Maps script'))
      );
      return;
    }

    const script = document.createElement('script');
    script.dataset.rpGoogleMaps = '1';
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly`;
    script.onload = () => {
      if (window.google?.maps) resolve(window.google.maps);
      else reject(new Error('Google Maps script loaded but google.maps is missing'));
    };
    script.onerror = () => {
      loadPromise = null;
      reject(new Error('Failed to load Google Maps JavaScript API'));
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}

declare global {
  interface Window {
    google?: typeof google;
  }
}
