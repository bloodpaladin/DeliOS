/**
 * Trinidad & Tobago address normalization for geocoding.
 *
 * Strips common informal landmark phrases (lamp-post numbers, lot markers,
 * mile markers, "corner of", opposite/beside/behind, etc.) that confuse
 * global geocoders, while preserving street names, building numbers,
 * communities, and postcodes.
 *
 * Never invents an address. Empty input stays empty.
 */

export interface NormalizeAddressOptions {
  /** When true, also drop trailing pure landmark clauses more aggressively. Default true. */
  stripTrailingLandmarks?: boolean;
  /** Append country if missing. Default false — geocoder already biases to TT. */
  appendCountry?: boolean;
}

export interface NormalizeAddressResult {
  /** Cleaned string suitable for geocoding APIs */
  normalized: string;
  /** Original input (trimmed) */
  original: string;
  /** Phrases / patterns that were removed */
  removed: string[];
  /** True when normalization changed the string */
  changed: boolean;
}

/** Case-insensitive token match helpers */
const LP_PATTERN =
  /\b(?:l\.?\s*p\.?|lamp\s*-?\s*post|lamppost|light\s*-?\s*pole|lightpole)\s*(?:#|no\.?|number)?\s*[\dA-Za-z/-]+\b/gi;

const LOT_PATTERN =
  /\b(?:lot|lt\.?)\s*(?:#|no\.?|number)?\s*[\dA-Za-z/-]+\b/gi;

const MILE_PATTERN =
  /\b(?:mile|mi\.?)\s*(?:marker|mark|post)?\s*(?:#|no\.?|number)?\s*[\d./-]+\b/gi;

/** "corner of X and Y" / "cnr of" / "c/o" (careful: c/o can mean care-of for mail) */
const CORNER_PATTERN =
  /\b(?:corner\s+of|cnr\.?\s+of|jct\.?\s+of|junction\s+of)\s+/gi;

/**
 * Relational landmark phrases: opposite / opp. / beside / behind / near /
 * next to / in front of / across from / by the …
 * Match the preposition + following 1–6 tokens, stopping at punctuation or
 * strong separators (comma, semicolon, "Trinidad", community-like cues).
 */
const RELATIONAL_PATTERN =
  /\b(?:opposite|opp\.?|beside|behind|near|next\s+to|in\s+front\s+of|across\s+from|by\s+the|adj\.?(?:\s+to)?|adjacent\s+to)\s+(?:the\s+)?[^,;|/]{2,48}(?=,|;|\||$|\s+(?:trinidad|tobago|tt\b))/gi;

/** Standalone "opp." style at end without clear target already covered above */
const TRAILING_LANDMARK_PATTERN =
  /(?:,\s*)?\b(?:opp\.?|opposite|beside|behind|near|next\s+to)\s*$/gi;

/** Collapse "and" after corner removal leftovers like " X and Y Road" is kept */
const MULTI_SPACE = /\s{2,}/g;
const EDGE_PUNCT = /^[\s,;|/.-]+|[\s,;|/.-]+$/g;
const SPURIOUS_AND = /\b(?:and|&)\s+(?=,|$)/gi;

/**
 * Normalize a raw TT delivery-sheet address for geocoding.
 */
export function normalizeTtAddress(
  input: string | null | undefined,
  options: NormalizeAddressOptions = {}
): NormalizeAddressResult {
  const stripTrailing = options.stripTrailingLandmarks !== false;
  const original = (input ?? '').trim();
  if (!original) {
    return { normalized: '', original: '', removed: [], changed: false };
  }

  const removed: string[] = [];
  let s = original;

  const apply = (re: RegExp, label: string) => {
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

  if (stripTrailing) {
    apply(TRAILING_LANDMARK_PATTERN, 'trailing_landmark');
  }

  // Clean artefacts
  s = s.replace(SPURIOUS_AND, ' ');
  s = s.replace(MULTI_SPACE, ' ');
  s = s.replace(EDGE_PUNCT, '');
  s = s.replace(/\s*,\s*,+/g, ','); // double commas
  s = s.replace(MULTI_SPACE, ' ').trim();

  // Optional country suffix (usually unnecessary with components=country:TT)
  if (options.appendCountry) {
    const lower = s.toLowerCase();
    if (
      s &&
      !lower.includes('trinidad') &&
      !lower.includes('tobago') &&
      !/\btt\b/i.test(s)
    ) {
      s = `${s}, Trinidad and Tobago`;
    }
  }

  const changed = s !== original;
  return {
    normalized: s,
    original,
    removed,
    changed,
  };
}

/**
 * Convenience: return only the normalized string (empty if input empty).
 */
export function normalizeAddressForGeocode(
  input: string | null | undefined,
  options?: NormalizeAddressOptions
): string {
  return normalizeTtAddress(input, options).normalized;
}
