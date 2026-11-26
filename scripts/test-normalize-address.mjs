/**
 * Pure unit checks for TT landmark phrase normalization.
 * Run: node scripts/test-normalize-address.mjs
 *
 * Uses dynamic import of the TypeScript source via a minimal inline reimplementation
 * that mirrors normalizeTtAddress so we do not require a TS loader in CI.
 * Keep patterns in sync with src/services/geocoding/normalizeAddress.ts.
 */

const LP_PATTERN =
  /\b(?:l\.?\s*p\.?|lamp\s*-?\s*post|lamppost|light\s*-?\s*pole|lightpole)\s*(?:#|no\.?|number)?\s*[\dA-Za-z/-]+\b/gi;
const LOT_PATTERN =
  /\b(?:lot|lt\.?)\s*(?:#|no\.?|number)?\s*[\dA-Za-z/-]+\b/gi;
const MILE_PATTERN =
  /\b(?:mile|mi\.?)\s*(?:marker|mark|post)?\s*(?:#|no\.?|number)?\s*[\d./-]+\b/gi;
const CORNER_PATTERN =
  /\b(?:corner\s+of|cnr\.?\s+of|jct\.?\s+of|junction\s+of)\s+/gi;
const RELATIONAL_PATTERN =
  /\b(?:opposite|opp\.?|beside|behind|near|next\s+to|in\s+front\s+of|across\s+from|by\s+the|adj\.?(?:\s+to)?|adjacent\s+to)\s+(?:the\s+)?[^,;|/]{2,48}(?=,|;|\||$|\s+(?:trinidad|tobago|tt\b))/gi;
const TRAILING_LANDMARK_PATTERN =
  /(?:,\s*)?\b(?:opp\.?|opposite|beside|behind|near|next\s+to)\s*$/gi;
const MULTI_SPACE = /\s{2,}/g;
const EDGE_PUNCT = /^[\s,;|/.-]+|[\s,;|/.-]+$/g;
const SPURIOUS_AND = /\b(?:and|&)\s+(?=,|$)/gi;

function normalizeTtAddress(input) {
  const original = (input ?? '').trim();
  if (!original) return { normalized: '', original: '', removed: [], changed: false };
  const removed = [];
  let s = original;
  const apply = (re, label) => {
    re.lastIndex = 0;
    s = s.replace(re, (match) => {
      const t = match.trim();
      if (t) removed.push(`${label}: ${t}`);
      return ' ';
    });
  };
  apply(LP_PATTERN, 'lamp_post');
  apply(LOT_PATTERN, 'lot');
  apply(MILE_PATTERN, 'mile_marker');
  apply(CORNER_PATTERN, 'corner_of');
  apply(RELATIONAL_PATTERN, 'relational_landmark');
  apply(TRAILING_LANDMARK_PATTERN, 'trailing_landmark');
  s = s.replace(SPURIOUS_AND, ' ');
  s = s.replace(MULTI_SPACE, ' ');
  s = s.replace(EDGE_PUNCT, '');
  s = s.replace(/\s*,\s*,+/g, ',');
  s = s.replace(MULTI_SPACE, ' ').trim();
  return { normalized: s, original, removed, changed: s !== original };
}

const cases = [
  {
    name: 'LP number stripped',
    input: 'LP 47 Eastern Main Road, San Juan',
    expectIncludes: ['Eastern Main Road', 'San Juan'],
    expectExcludes: ['LP 47', 'lp 47'],
  },
  {
    name: 'Lamp post variant',
    input: 'Lamp Post #12 Southern Main Road Chaguanas',
    expectIncludes: ['Southern Main Road', 'Chaguanas'],
    expectExcludes: ['Lamp Post'],
  },
  {
    name: 'Lot number stripped',
    input: 'Lot 23, Boundary Road, Diego Martin',
    expectIncludes: ['Boundary Road', 'Diego Martin'],
    expectExcludes: ['Lot 23'],
  },
  {
    name: 'Mile marker stripped',
    input: 'Mile 4.5, Uriah Butler Highway',
    expectIncludes: ['Uriah Butler Highway'],
    expectExcludes: ['Mile 4.5'],
  },
  {
    name: 'Corner of phrase stripped, streets kept',
    input: 'Corner of Independence Ave and Park Street, Port of Spain',
    expectIncludes: ['Independence Ave', 'Park Street', 'Port of Spain'],
    expectExcludes: ['Corner of'],
  },
  {
    name: 'Opposite landmark stripped',
    input: 'Opposite the mosque, Saddle Road, Maraval, Trinidad',
    expectIncludes: ['Saddle Road', 'Maraval'],
    expectExcludes: ['Opposite the mosque'],
  },
  {
    name: 'Beside / behind',
    input: 'Beside the gas station, Main Road, Penal',
    expectIncludes: ['Main Road', 'Penal'],
    expectExcludes: ['Beside the gas station'],
  },
  {
    name: 'Clean urban address unchanged',
    input: '11C Maraval Road, Port of Spain',
    expectIncludes: ['11C Maraval Road', 'Port of Spain'],
    expectExcludes: [],
    expectUnchanged: true,
  },
  {
    name: 'Empty input',
    input: '   ',
    expectIncludes: [],
    expectExcludes: [],
    expectEmpty: true,
  },
  {
    name: 'Only landmark → empty or minimal',
    input: 'LP 99',
    expectExcludes: ['LP 99'],
  },
];

let failed = 0;
for (const c of cases) {
  const r = normalizeTtAddress(c.input);
  const lower = r.normalized.toLowerCase();
  const problems = [];
  if (c.expectEmpty && r.normalized !== '') {
    problems.push(`expected empty, got "${r.normalized}"`);
  }
  if (c.expectUnchanged && r.changed) {
    problems.push(`expected unchanged, got "${r.normalized}"`);
  }
  for (const frag of c.expectIncludes || []) {
    if (!lower.includes(frag.toLowerCase())) {
      problems.push(`missing "${frag}" in "${r.normalized}"`);
    }
  }
  for (const frag of c.expectExcludes || []) {
    if (lower.includes(frag.toLowerCase())) {
      problems.push(`still contains "${frag}" in "${r.normalized}"`);
    }
  }
  if (problems.length) {
    failed++;
    console.error(`FAIL  ${c.name}`);
    for (const p of problems) console.error(`      ${p}`);
    console.error(`      removed: ${JSON.stringify(r.removed)}`);
  } else {
    console.log(`PASS  ${c.name} → "${r.normalized}"`);
  }
}

if (failed) {
  console.error(`\n${failed} case(s) failed`);
  process.exit(1);
}
console.log(`\nAll ${cases.length} cases passed`);
