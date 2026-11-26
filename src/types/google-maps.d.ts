/**
 * Minimal Google Maps JS API typings used by DeliveryMap.
 * Full @types/google.maps can replace this when installed.
 */
declare namespace google.maps {
  class Map {
    constructor(el: HTMLElement, opts?: object);
    fitBounds(bounds: LatLngBounds, padding?: number | object): void;
    getZoom(): number | undefined;
    setZoom(z: number): void;
    getCenter(): LatLng | undefined;
    setCenter(latLng: { lat: number; lng: number } | LatLng): void;
  }
  class LatLng {
    lat(): number;
    lng(): number;
  }
  class Marker {
    constructor(opts?: object);
    setMap(map: Map | null): void;
    setIcon(icon: Symbol | string | object): void;
    setZIndex(z: number): void;
    getPosition(): LatLng | undefined;
    addListener(event: string, handler: () => void): void;
  }
  class InfoWindow {
    setContent(html: string): void;
    open(opts: { map: Map; anchor: Marker }): void;
  }
  class LatLngBounds {
    extend(latLng: { lat: number; lng: number }): void;
  }
  enum SymbolPath {
    CIRCLE = 0,
  }
  interface Symbol {
    path: SymbolPath | string;
    fillColor?: string;
    fillOpacity?: number;
    strokeColor?: string;
    strokeWeight?: number;
    scale?: number;
  }
}

declare const google: { maps: typeof google.maps };
