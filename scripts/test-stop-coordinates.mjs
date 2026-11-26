/** Unit checks for stop coordinate precedence. Run: node scripts/test-stop-coordinates.mjs */

function getStopCoords(stop) {
  const mLat = stop.manual_latitude;
  const mLng = stop.manual_longitude;
  if (mLat != null && mLng != null && Number.isFinite(mLat) && Number.isFinite(mLng)) {
    return { lat: mLat, lng: mLng, source: 'manual', isManual: true };
  }
  const gLat = stop.business?.latitude;
  const gLng = stop.business?.longitude;
  if (gLat != null && gLng != null && Number.isFinite(gLat) && Number.isFinite(gLng)) {
    return { lat: gLat, lng: gLng, source: 'geocode', isManual: false };
  }
  return null;
}

const cases = [
  {
    name: 'manual wins over geocode',
    stop: {
      manual_latitude: 10.7,
      manual_longitude: -61.5,
      business: { latitude: 10.1, longitude: -61.1 },
    },
    expect: { lat: 10.7, lng: -61.5, isManual: true },
  },
  {
    name: 'geocode when no manual',
    stop: { manual_latitude: null, manual_longitude: null, business: { latitude: 10.2, longitude: -61.2 } },
    expect: { lat: 10.2, lng: -61.2, isManual: false },
  },
  {
    name: 'null when unresolved',
    stop: { business: { latitude: null, longitude: null } },
    expect: null,
  },
  {
    name: 'OCR fields irrelevant',
    stop: {
      address_raw: 'LP 1 Somewhere',
      manual_latitude: 10.3,
      manual_longitude: -61.3,
      business: { latitude: 1, longitude: 1 },
    },
    expect: { lat: 10.3, lng: -61.3, isManual: true },
  },
];

let failed = 0;
for (const c of cases) {
  const r = getStopCoords(c.stop);
  const ok =
    (c.expect === null && r === null) ||
    (r &&
      c.expect &&
      r.lat === c.expect.lat &&
      r.lng === c.expect.lng &&
      r.isManual === c.expect.isManual);
  if (!ok) {
    failed++;
    console.error('FAIL', c.name, r);
  } else console.log('PASS', c.name);
}
if (failed) process.exit(1);
console.log(`\nAll ${cases.length} passed`);
