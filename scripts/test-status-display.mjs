/**
 * Unit checks for status → marker colour and route eligibility.
 * Run: node scripts/test-status-display.mjs
 */

const OPTIMIZABLE = new Set([
  'pending',
  'in_progress',
  'navigating',
  'arrived',
  'skipped',
]);
const COMPLETED = new Set(['delivered']);
const EXCLUDED = new Set(['cancelled', 'delivered', 'failed']);

function markerColourForStatus(status) {
  const s = (status || '').toLowerCase();
  if (COMPLETED.has(s)) return 'blue';
  if (s === 'rescheduled' || s === 'cancelled' || s === 'failed') return 'red';
  return 'green';
}

function isOptimizableStatus(status) {
  return OPTIMIZABLE.has((status || '').toLowerCase());
}

const cases = [
  { status: 'pending', colour: 'green', optimizable: true },
  { status: 'navigating', colour: 'green', optimizable: true },
  { status: 'arrived', colour: 'green', optimizable: true },
  { status: 'in_progress', colour: 'green', optimizable: true },
  { status: 'skipped', colour: 'green', optimizable: true },
  { status: 'delivered', colour: 'blue', optimizable: false },
  { status: 'cancelled', colour: 'red', optimizable: false },
  { status: 'rescheduled', colour: 'red', optimizable: false },
  { status: 'failed', colour: 'red', optimizable: false },
  { status: 'unknown_xyz', colour: 'green', optimizable: false },
  { status: null, colour: 'green', optimizable: false },
];

let failed = 0;
for (const c of cases) {
  const colour = markerColourForStatus(c.status);
  const opt = isOptimizableStatus(c.status);
  const problems = [];
  if (colour !== c.colour) problems.push(`colour ${colour} !== ${c.colour}`);
  if (opt !== c.optimizable) problems.push(`optimizable ${opt} !== ${c.optimizable}`);
  if (problems.length) {
    failed++;
    console.error(`FAIL  ${c.status}`, problems);
  } else {
    console.log(`PASS  ${String(c.status)} → ${colour} optimizable=${opt}`);
  }
}

// Bounds helper: all valid coords included
function boundsStops(stops) {
  return stops.filter(
    (s) =>
      s.lat != null &&
      s.lng != null &&
      Number.isFinite(s.lat) &&
      Number.isFinite(s.lng)
  );
}
const sample = [
  { id: '1', lat: 10.6, lng: -61.4 },
  { id: '2', lat: null, lng: null },
  { id: '3', lat: 10.7, lng: -61.5 },
];
const geo = boundsStops(sample);
if (geo.length !== 2) {
  failed++;
  console.error('FAIL bounds filter');
} else {
  console.log('PASS bounds includes only valid coordinates');
}

// Duplicate completion guard simulation
function shouldBlockDuplicate(current, next) {
  return current === 'delivered' && next === 'delivered';
}
if (!shouldBlockDuplicate('delivered', 'delivered')) {
  failed++;
  console.error('FAIL duplicate delivered block');
} else {
  console.log('PASS duplicate delivered blocked');
}
if (shouldBlockDuplicate('pending', 'delivered')) {
  failed++;
  console.error('FAIL pending→delivered should not block');
} else {
  console.log('PASS pending→delivered allowed');
}

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log(`\nAll checks passed (${cases.length + 3})`);
