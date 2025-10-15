// src/tools/compare.js
function sanitizeName(s = '') {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function num(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Compare a user-provided field value against DB record.
 * - Names: case/punct/spacing-insensitive equality
 * - DOB: exact string equality (YYYY-MM-DD)
 * - Employment: case-insensitive equality
 * - Money fields: match if within ±₹1,000 OR within ±10%
 */
export function compareField(field, userValue, dbRecord) {
  if (!dbRecord) return { status: 'no_db' };

  const dbVal = dbRecord?.[field];
  if (dbVal === undefined || dbVal === null || dbVal === '') {
    return { status: 'not_in_db' };
  }

  switch (field) {
    case 'full_name': {
      const a = sanitizeName(userValue);
      const b = sanitizeName(dbVal);
      return { status: a === b ? 'match' : 'mismatch' };
    }
    case 'dob': {
      const ok = String(userValue) === String(dbVal);
      return { status: ok ? 'match' : 'mismatch' };
    }
    case 'employment_status': {
      const ok = String(userValue).toLowerCase() === String(dbVal).toLowerCase();
      return { status: ok ? 'match' : 'mismatch' };
    }
    case 'monthly_salary':
    case 'annual_turnover':
    case 'existing_emis': {
      const u = num(userValue);
      const d = num(dbVal);
      const diff = Math.abs(u - d);
      const pct = d === 0 ? (diff === 0 ? 0 : 1) : diff / d;
      const ok = diff <= 1000 || pct <= 0.10;
      return { status: ok ? 'match' : 'mismatch' };
    }
    default: {
      const ok = String(userValue) === String(dbVal);
      return { status: ok ? 'match' : 'mismatch' };
    }
  }
}

export function feedbackFor(field, compareStatus) {
  if (compareStatus === 'match') return '✓ This matches our records.';
  if (compareStatus === 'mismatch') return '⚠ This differs from our records. If this is your latest info, we will proceed with your entered value.';
  // no_db or not_in_db → stay silent
  return null;
}
