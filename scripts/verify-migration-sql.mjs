#!/usr/bin/env node
/**
 * Static SQL syntax / safety checks for supabase/migrations/*.sql
 * Does NOT connect to the database and does NOT apply migrations.
 *
 * Usage:
 *   node scripts/verify-migration-sql.mjs
 *
 * Optional (requires network + credentials; still does not apply DDL):
 *   SUPABASE_DB_URL='postgresql://...' node scripts/verify-migration-sql.mjs --parse
 *   # runs: psql -v ON_ERROR_STOP=1 -c "SELECT 1" then for each file:
 *   # psql ... -c "DO \$\$ BEGIN RAISE NOTICE 'parse-only'; END \$\$;" is insufficient;
 *   # use --parse only when psql is available: EXPLAIN is not valid for DDL.
 *   # For true parse: psql with a transaction that ROLLBACKs (see docs).
 *
 * Exit 0 if all static checks pass.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const migDir = join(root, 'supabase', 'migrations');

const REQUIRED_ORDER = [
  '20261020000247',
  '20261020000251',
  '20261020000303',
  '20261126200000',
  '20261126210000',
  '20261126220000',
];

const FORBIDDEN_PATTERNS = [
  { re: /\bDROP\s+SCHEMA\b/i, msg: 'DROP SCHEMA is forbidden in feature migrations' },
  { re: /\bDROP\s+DATABASE\b/i, msg: 'DROP DATABASE is forbidden' },
  { re: /\bTRUNCATE\b/i, msg: 'TRUNCATE is forbidden in migrations' },
  { re: /\bDELETE\s+FROM\s+public\./i, msg: 'DELETE FROM public.* is forbidden in migrations' },
];

function versionOf(name) {
  const m = name.match(/^(\d{14})_/);
  return m ? m[1] : null;
}

function checkDollarQuotes(sql, file) {
  const errors = [];
  // Count $$ pairs (simplified; ignores $tag$)
  const parts = sql.split('$$');
  if ((parts.length - 1) % 2 !== 0) {
    errors.push(`${file}: unbalanced $$ dollar-quoting`);
  }
  return errors;
}

function checkFunctionOwnershipContract(sql, file) {
  const errors = [];
  if (!file.includes('harden_function') && !file.includes('record_event_ownership')) {
    return errors;
  }
  const required = [
    { re: /auth\.uid\s*\(\s*\)/, msg: 'must reference auth.uid()' },
    { re: /delivery_runs/, msg: 'must check delivery_runs ownership' },
    { re: /delivery_stops/, msg: 'must check delivery_stops belongs to run' },
    { re: /SECURITY\s+DEFINER/i, msg: 'must be SECURITY DEFINER' },
    { re: /search_path\s*=\s*public/i, msg: 'must set search_path = public' },
    { re: /ON\s+CONFLICT/i, msg: 'must preserve idempotency (ON CONFLICT)' },
    {
      re: /does not belong to this run|delivery_run_id\s*=\s*p_run_id/i,
      msg: 'must verify stop belongs to p_run_id',
    },
  ];
  for (const r of required) {
    if (!r.re.test(sql)) errors.push(`${file}: ${r.msg}`);
  }
  // Must not grant to anon
  if (/GRANT\s+EXECUTE[\s\S]*TO\s+anon/i.test(sql) && !/REVOKE[\s\S]*FROM\s+anon/i.test(sql)) {
    errors.push(`${file}: EXECUTE granted to anon without revoke`);
  }
  return errors;
}

function checkRescheduled(sql, file) {
  if (!file.includes('rescheduled')) return [];
  const errors = [];
  if (!/rescheduled/.test(sql)) errors.push(`${file}: expected rescheduled status`);
  if (!/ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS/i.test(sql)) {
    errors.push(`${file}: prefer IF NOT EXISTS for additive columns`);
  }
  return errors;
}

function checkManualPin(sql, file) {
  if (!file.includes('manual_pin')) return [];
  const errors = [];
  for (const col of ['manual_latitude', 'manual_longitude', 'pin_corrected']) {
    if (!sql.includes(col)) errors.push(`${file}: missing ${col}`);
  }
  return errors;
}

const files = (await readdir(migDir))
  .filter((f) => f.endsWith('.sql'))
  .sort();

const errors = [];
const versions = files.map(versionOf).filter(Boolean);

for (let i = 1; i < versions.length; i++) {
  if (versions[i] <= versions[i - 1]) {
    errors.push(`Version order broken: ${versions[i - 1]} then ${versions[i]}`);
  }
}

for (const expected of REQUIRED_ORDER) {
  if (!versions.includes(expected)) {
    errors.push(`Missing required migration version ${expected}`);
  }
}

for (const file of files) {
  const sql = await readFile(join(migDir, file), 'utf8');
  if (!sql.trim()) errors.push(`${file}: empty file`);
  errors.push(...checkDollarQuotes(sql, file));
  for (const f of FORBIDDEN_PATTERNS) {
    if (f.re.test(sql)) errors.push(`${file}: ${f.msg}`);
  }
  errors.push(...checkFunctionOwnershipContract(sql, file));
  errors.push(...checkRescheduled(sql, file));
  errors.push(...checkManualPin(sql, file));

  // Parentheses balance (ignore inside dollar quotes roughly)
  const stripped = sql.replace(/\$\$[\s\S]*?\$\$/g, "''");
  let depth = 0;
  for (const ch of stripped) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth < 0) {
      errors.push(`${file}: unmatched closing parenthesis`);
      break;
    }
  }
  if (depth > 0) errors.push(`${file}: unmatched opening parenthesis (depth ${depth})`);
}

console.log('Migration files:');
for (const f of files) console.log(`  ${f}`);

if (errors.length) {
  console.error('\nFAILED checks:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log('\nAll static SQL migration checks passed.');
console.log('Optional live parse (does not apply) — see supabase/MIGRATION_RECONCILIATION.md § SQL syntax verification.');
