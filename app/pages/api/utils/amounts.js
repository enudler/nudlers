/** Which amount of a scraped transaction counts as spending. */

/** The name of the row Isracard adds to a bill for a charge that was not paid earlier. */
export const CARRIED_CHARGE_NAME = 'חיוב ממועד קודם';

/** Amex shares Isracard's scraper and wording. */
export const CARRIED_CHARGE_VENDORS = ['isracard', 'amex'];

/** A row that repeats purchases already saved. */
export function isCarriedCharge(vendor, name) {
  return CARRIED_CHARGE_VENDORS.includes(vendor) &&
    String(name || '').trim().replace(/\s+/g, ' ') === CARRIED_CHARGE_NAME;
}

/** What was stored as the price before a charge of zero was kept. */
export function previousAmount(txn) {
  return txn.chargedAmount || txn.originalAmount || 0;
}

/** What is stored as the price. */
export function effectiveAmount(txn, vendor) {
  // Outside every spending total, since they all sum the price.
  if (isCarriedCharge(vendor, txn.description)) return 0;
  // A pending 0 can mean "not known yet".
  if (txn.status === 'pending') return previousAmount(txn);
  const { chargedAmount, originalAmount } = txn;
  // A completed 0 is real, for example a waived fee.
  const missing = chargedAmount == null || Number.isNaN(chargedAmount);
  return (missing ? originalAmount : chargedAmount) || 0;
}
