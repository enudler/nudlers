/** Which amount of a scraped transaction counts as spending. */

/** What was stored as the price before a charge of zero was kept. */
export function previousAmount(txn) {
  return txn.chargedAmount || txn.originalAmount || 0;
}

/** What is stored as the price. */
export function effectiveAmount(txn, vendor) {
  // A pending 0 can mean "not known yet".
  if (txn.status === 'pending') return previousAmount(txn);
  const { chargedAmount, originalAmount } = txn;
  // A completed 0 is real, for example a waived fee.
  const missing = chargedAmount == null || Number.isNaN(chargedAmount);
  return (missing ? originalAmount : chargedAmount) || 0;
}
