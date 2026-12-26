/**
 * Decides when an issuer's own reference proves that two otherwise identical
 * transactions are different purchases. Stored in transactions.provider_id:
 *   NULL  row from before #146, or a vendor whose reference is not trusted
 *   ''    trusted vendor, no usable reference yet (e.g. pending)
 *   value trusted reference
 */

// Banks are left out: their reference is reused, changes between scrapes,
// or has not been shown to be unique.
const TRUSTED_VENDORS = new Set(['visaCal', 'max', 'isracard', 'amex', 'onezero']);

export function isTrustedVendor(vendor) {
  return TRUSTED_VENDORS.has(vendor);
}

/** The reference to identify a transaction by, or null if there is none to rely on. */
export function getProviderId(vendor, status, rawIdentifier) {
  if (!isTrustedVendor(vendor) || status === 'pending') return null;

  const value = String(rawIdentifier ?? '').trim();
  if (!value || value === 'NaN' || value === '0' || value === 'null' || value.includes('undefined')) return null;

  if (vendor === 'isracard' || vendor === 'amex') {
    return /^[1-9]\d*$/.test(value) ? value : null;
  }
  if (vendor === 'max') {
    // The installment suffix can appear or disappear between scrapes.
    const match = value.match(/^([A-Za-z0-9]+)(_\d+)?$/);
    return match ? match[1] : null;
  }
  return value;
}

/**
 * 1 for money in one direction, -1 for the other, 0 if unknown. The charged
 * price decides: visaCal can send the original amount with the other sign.
 */
export function direction(originalAmount, chargedAmount) {
  // A charged price of 0 is a value: a waived fee moves no money.
  const missing = chargedAmount == null || Number.isNaN(chargedAmount);
  return Math.sign((missing ? originalAmount : chargedAmount) || 0);
}

export function isOppositeDirection(row, incomingDirection) {
  return direction(row.original_amount, row.price) * incomingDirection < 0;
}

/**
 * Of the rows that share a business key, the one the incoming transaction
 * duplicates, or null if every one of them is a different purchase.
 */
export function pickBusinessMatch(rows, providerId, incomingDirection) {
  if (providerId === null) return rows[0] ?? null;

  const candidates = rows.filter(row =>
    row.provider_id == null ||
    ((row.provider_id === '' || row.provider_id === providerId) && !isOppositeDirection(row, incomingDirection))
  );
  return candidates.find(row => row.provider_id === providerId) ??
    candidates.find(row => row.provider_id === '') ??
    candidates[0] ?? null;
}
