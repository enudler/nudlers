/**
 * The database side of utils/cardBillPayments.js: finds the stored row of a bill
 * payment that is sent again, and settles the rows whose bill is stored.
 */
import {
  BILL_DAYS_AFTER, BILL_DAYS_BEFORE, BILL_VENDOR, PAYMENT_NAMES, PAYMENT_NAME_PATTERN, matchCardBills
} from '../../../utils/cardBillPayments.js';
import { PENDING_MAX_DAYS, daysApart, sameName } from './purchaseUpdates.js';

/**
 * The stored row that a bill payment already is, when its price was changed (settled,
 * or corrected by hand). The price no longer matches what is sent, so the normal
 * path would take it for another transaction and save the full amount beside it.
 *
 * @param {any} client
 * @param {any} incoming - The transaction as it would be stored
 * @param {string[]} identifiers - The identifiers it can be stored under
 * @param {{ stillPending: Set<string> } | null} syncContext
 * @returns {Promise<any>} the row, or null to take the normal path
 */
export async function findHeldBillRow(client, incoming, identifiers, syncContext) {
  const result = await client.query(
    `SELECT identifier, name, price, date::text AS date, status, provider_id, category, category_source, account_number
     FROM transactions
     WHERE vendor = $1 AND COALESCE(account_number, '') = $2 AND ABS(original_amount - $3::float) < 0.005
       AND ABS(date - $4::date) <= ${PENDING_MAX_DAYS}
     ORDER BY ABS(date - $4::date), date, identifier`,
    [incoming.vendor, incoming.accountNumber || '', incoming.originalAmount ?? null, incoming.date]
  );
  const { providerId } = incoming;
  const rows = result.rows.filter(row => sameName(row.name, incoming.description));
  const isOwn = row => identifiers.includes(row.identifier) || (!!providerId && row.provider_id === providerId);
  const isAsSent = row => Math.abs(Number(row.price) - Number(incoming.price)) < 0.005;
  // Another reference is a second real payment.
  const changed = rows.filter(row => !isAsSent(row) && (!row.provider_id || row.provider_id === providerId));

  const own = changed.find(row => isOwn(row) && daysApart(row.date, incoming.date) <= 1);
  if (own) return own;
  // It is stored as sent, so a changed row beside it is another payment.
  if (rows.some(row => isAsSent(row) && isOwn(row))) return null;

  return changed.find(row => !row.provider_id && row.date === incoming.date && row.status === incoming.status) ??
    changed.find(row => row.status === 'pending' && incoming.status !== 'pending' &&
      !syncContext?.stillPending.has(row.identifier)) ??
    null;
}

/**
 * Set to the fee (usually 0) every bill payment whose bill is stored. Covers either
 * sync order and rows of any age. Writes nothing when run again.
 * @param {any} client
 * @returns {Promise<number>} how many rows were settled
 */
export async function settleCardBills(client) {
  const { rows } = await client.query(
    `SELECT identifier, vendor, account_number, name, date::text AS date, price, original_amount,
       original_currency, installments_total, status, bill_settled_at
     FROM transactions WHERE vendor = $1 AND name ~ $2`,
    [BILL_VENDOR, PAYMENT_NAME_PATTERN]
  );
  if (rows.length === 0) return 0;

  const days = rows.map(row => row.date).sort();
  const bills = await client.query(
    `SELECT vendor, account_number, name, processed_date::text AS processed_date, price, original_amount, status
     FROM transactions
     WHERE vendor = ANY($1) AND processed_date BETWEEN $2::date - ${BILL_DAYS_BEFORE} AND $3::date + ${BILL_DAYS_AFTER}`,
    [[...new Set([...PAYMENT_NAMES.values()].flat())], days[0], days[days.length - 1]]
  );
  const today = (await client.query('SELECT CURRENT_DATE::text AS today')).rows[0].today;

  let settled = 0;
  for (const { row, price } of matchCardBills({ rows, bills: bills.rows, today })) {
    const result = await client.query(
      `UPDATE transactions AS t SET price = $3, bill_settled_at = CURRENT_TIMESTAMP
       WHERE t.vendor = $4 AND t.identifier = $1 AND t.bill_settled_at IS NULL
         AND ABS(ABS(t.price) - ABS(t.original_amount)) < 0.005 AND t.price = $2
         -- A unique violation would abort the whole sync.
         AND NOT EXISTS (SELECT 1 FROM transactions o WHERE o.vendor = t.vendor AND o.identifier <> t.identifier
           AND o.date = t.date AND LOWER(TRIM(o.name)) = LOWER(TRIM(t.name)) AND o.price = $3
           AND COALESCE(o.account_number, '') = COALESCE(t.account_number, '')
           AND COALESCE(o.provider_id, '') = COALESCE(t.provider_id, ''))`,
      [row.identifier, row.price, price, BILL_VENDOR]
    );
    settled += result.rowCount;
  }
  return settled;
}
