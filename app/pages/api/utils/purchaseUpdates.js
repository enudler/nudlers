/**
 * Recognises a card purchase that the company sends again in another form: with a
 * date one day away, or completed after it was pending. The stored row is then
 * updated, so that what the user set on it survives.
 *
 * Banks have pending copies too: a completed movement can arrive a day later or
 * under another name. Their references are not trusted and their names say
 * little, so a pending row is taken only when exactly one fits. Moving a
 * completed row to another date (redating) is for credit cards only.
 */
import { BANK_VENDORS, CREDIT_CARD_VENDORS } from '../../../utils/constants.js';
import { generateTransactionIdentifier } from './transactionUtils.js';
import { direction } from './providerIdentity.js';
import { effectiveAmount } from './amounts.js';

/** How far a completed purchase may be dated from its pending row. */
export const PENDING_MAX_DAYS = 3;

/** How far a completed bank movement may be dated from its pending row. */
export const BANK_PENDING_MAX_DAYS = 5;

export function updatesPurchases(vendor) {
  return CREDIT_CARD_VENDORS.includes(vendor);
}

/** Whether a completed transaction of this vendor can take the place of a pending row. */
export function completesPendingRows(vendor) {
  return updatesPurchases(vendor) || BANK_VENDORS.includes(vendor);
}

export function normalizeName(name) {
  return (name || '').trim().toLowerCase();
}

/** The shortest cut name that may stop in the middle of a word. */
const CUT_NAME_MIN_LENGTH = 10;

/**
 * Whether two names can be of one purchase. The company cuts some names short, in
 * either the pending or the completed copy.
 */
export function sameName(a, b) {
  const [short, long] = [normalizeName(a), normalizeName(b)].sort((x, y) => x.length - y.length);
  if (!short || !long.startsWith(short)) return false;
  return short === long || short.length >= CUT_NAME_MIN_LENGTH || !/[\p{L}\p{N}]/u.test(long[short.length]);
}

/** The name of a completed row: the stored one, unless the company now sends a longer one. */
function keptName(stored, sent) {
  return sameName(stored, sent) && normalizeName(stored).length >= normalizeName(sent).length ? stored : sent;
}

export function daysApart(a, b) {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
}

function sameAmount(a, b) {
  return a != null && b != null && Math.abs(Math.abs(Number(a)) - Math.abs(Number(b))) <= 0.01;
}

function samePrice(a, b) {
  return a != null && b != null && Math.abs(Number(a) - Number(b)) <= 0.01;
}

/**
 * A pending row and a completed purchase, in either order, that move money in
 * opposite directions: a refund and what it refunds, never one purchase.
 */
export function isPendingOpposite(row, purchase) {
  return (row.status === 'pending') !== (purchase.status === 'pending') && isOtherDirection(row, purchase);
}

function isOtherDirection(row, purchase) {
  return direction(row.original_amount, row.price) * direction(purchase.originalAmount, purchase.price) < 0;
}

const movementKey = (date, name, price) => `${date}|${normalizeName(name)}|${Number(price).toFixed(2)}`;

/** Whether the company still sends this stored pending row as pending. */
function isStillSent(row, context) {
  return !!context && (context.stillPending.has(row.identifier) ||
    context.stillSent.has(movementKey(row.date, row.name, row.price)));
}

/**
 * Whether a pending bank row and a completed movement of the same account are
 * one and the same: equal date, name and signed amount, and no longer sent as
 * pending. `row.date` is the calendar day as text.
 */
export function isSameBankMovement(row, purchase, context) {
  return String(row.account_number || '') === String(purchase.accountNumber || '') &&
    row.date === purchase.date && normalizeName(row.name) === purchase.name &&
    Math.abs(Number(row.price) - Number(purchase.price)) < 0.005 && !isStillSent(row, context);
}

/**
 * The pending rows that a completed bank movement could be, whatever their name:
 * same account and signed amount, at most BANK_PENDING_MAX_DAYS away.
 */
export async function findBankPendingRows(client, purchase) {
  const result = await client.query(
    `SELECT identifier, name, price, date::text AS date, category, category_source, original_amount, original_currency, installments_total, provider_id, account_number
     FROM transactions
     WHERE vendor = $1 AND COALESCE(account_number, '') = $2 AND status = 'pending'
       AND ABS(price - $3::float) < 0.005
       AND (original_currency IS NULL OR $4::text IS NULL OR original_currency = $4::text)
       AND ABS(date - $5::date) <= ${BANK_PENDING_MAX_DAYS}
     ORDER BY ABS(date - $5::date), date, identifier`,
    [purchase.vendor, purchase.accountNumber || '', purchase.price, purchase.originalCurrency || null, purchase.date]
  );
  return result.rows;
}

/**
 * Pair completed bank movements with pending rows only where nothing else fits:
 * the movement has one candidate, no other movement wants that row, and the bank
 * no longer sends the row as pending.
 * @param {{ purchase: any, candidates: any[] }[]} waiting
 * @returns {{ item: any, row: any }[]} every item, those with a row first
 */
export function pairBankPending(waiting, context) {
  const wanted = new Map(); // row identifier -> number of movements that could be it
  for (const { candidates } of waiting) {
    for (const row of candidates) wanted.set(row.identifier, (wanted.get(row.identifier) || 0) + 1);
  }
  return waiting.map(item => {
    const [row, ...others] = item.candidates;
    const clear = !!row && others.length === 0 && wanted.get(row.identifier) === 1 && !isStillSent(row, context);
    return { item, row: clear ? row : null };
  }).sort((a, b) => Number(!a.row) - Number(!b.row));
}

/**
 * What the company sent for one account in this sync.
 * @param {any[]} txns
 * @param {string} vendor
 * @param {string} accountNumber
 * @param {(value: any) => string} dayOf - the calendar day a row is stored under
 */
export function buildSyncContext(txns, vendor, accountNumber, dayOf) {
  const context = { references: [], stillPending: new Set(), stillSent: new Set(), sent: [] };
  if (!Array.isArray(txns)) return context;

  // For every company: what it still sends, at the price it would be stored with.
  context.sent = txns.filter(txn => txn?.date).map(txn => ({
    date: dayOf(txn.date),
    name: normalizeName(txn.description),
    price: effectiveAmount(txn, vendor),
    reference: txn.identifier ? String(txn.identifier) : null
  }));
  if (!completesPendingRows(vendor)) return context;

  for (const txn of txns) {
    if (!txn?.date) continue;
    const entry = {
      date: dayOf(txn.date),
      name: normalizeName(txn.description),
      price: effectiveAmount(txn, vendor)
    };
    if (txn.identifier) context.references.push({ ...entry, reference: String(txn.identifier) });
    if (txn.status === 'pending') {
      // A pending row is stored under its reference, or under the hash if it has none.
      if (txn.identifier) context.stillPending.add(String(txn.identifier));
      context.stillPending.add(generateTransactionIdentifier(txn, vendor, accountNumber));
      context.stillSent.add(movementKey(entry.date, entry.name, entry.price));
    }
  }
  return context;
}

/**
 * Whether a row that collides on its reference only by date is that same purchase,
 * moved by a day. The caller has checked that the reference is the issuer's own.
 */
export function isRedated(row, purchase, context) {
  if (daysApart(row.date, purchase.date) !== 1) return false;
  if (String(row.account_number || '') !== String(purchase.accountNumber || '')) return false;
  // The stored name may be the longer one, kept when the row was completed.
  if (!sameName(row.name, purchase.name) || normalizeName(row.name).length < purchase.name.length) return false;
  // Signed, so that a refund does not qualify.
  if (!samePrice(row.price, purchase.price)) return false;
  if ((row.installments_number || 1) !== (purchase.installmentsNumber || 1)) return false;
  // Still sent with the stored date too: two purchases share the reference.
  return !context?.references.some(sent =>
    sent.reference === purchase.reference && sent.date === row.date &&
    sameName(sent.name, purchase.name) && samePrice(sent.price, row.price));
}

/** Whether the amounts allow `purchase`, a completed one, to be what a pending row became. */
export function canReplacePending(row, purchase) {
  // Later payments are charges of their own.
  if ((purchase.installmentsNumber || 1) > 1) return false;
  if (isOtherDirection(row, purchase)) return false;

  const sameForeignAmount = !!row.original_currency && row.original_currency === purchase.originalCurrency &&
    sameAmount(row.original_amount, purchase.originalAmount);
  const rowTotal = row.installments_total || 1;

  if (purchase.installmentsTotal > 1) {
    // Pending holds the full price, payment 1 a part of it.
    return (rowTotal <= 1 || rowTotal === purchase.installmentsTotal) &&
      (sameAmount(row.price, purchase.originalAmount) || sameAmount(row.price, purchase.price) || sameForeignAmount);
  }
  // A fee that was pending at its full amount and was then waived.
  const waived = Number(purchase.price) === 0 && sameAmount(row.price, purchase.originalAmount);
  return rowTotal <= 1 && (sameAmount(row.price, purchase.price) || sameForeignAmount || waived);
}

/**
 * The pending rows that a completed purchase could replace. Equal names first,
 * then the nearest date.
 */
export async function findPendingRows(client, purchase, context) {
  const result = await client.query(
    `SELECT identifier, name, price, date::text AS date, category, category_source, original_amount, original_currency, installments_total, provider_id, account_number
     FROM transactions
     WHERE vendor = $1 AND COALESCE(account_number, '') = $2 AND status = 'pending'
       AND ABS(date - $3::date) <= ${PENDING_MAX_DAYS}
     ORDER BY ABS(date - $3::date), date, identifier`,
    [purchase.vendor, purchase.accountNumber || '', purchase.date]
  );

  const isCut = row => normalizeName(row.name) !== purchase.name;
  return result.rows.filter(row =>
    sameName(row.name, purchase.name) &&
    // Not claimed by another purchase's reference.
    (!row.provider_id || row.provider_id === purchase.providerId) &&
    canReplacePending(row, purchase) &&
    !context?.stillPending.has(row.identifier)
  // Stable, so the nearest date stays first among equals.
  ).sort((a, b) => Number(isCut(a)) - Number(isCut(b)));
}

/**
 * Share an account's pending rows among its new completed purchases: as many
 * pairs as possible, then as many equal names as possible, then the smallest
 * total distance in days. Ties are settled by date and reference, never by the
 * order the company sent.
 * @param {{ purchase: any, candidates: any[] }[]} waiting
 * @returns {{ item: any, row: any }[]} every item, those with a row first
 */
export function pairPending(waiting) {
  const keyOf = ({ purchase }) => [purchase.date, purchase.identifier, purchase.price, purchase.name].join('|');
  const sorted = [...waiting].sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  // The same purchase listed twice may take one row only.
  const items = sorted.filter((item, i) => i === 0 || keyOf(item) !== keyOf(sorted[i - 1]));

  const rowOf = new Map(); // item index -> row
  const holder = new Map(); // row identifier -> item index
  // A cut name weighs more than any total distance.
  const distance = (i, row) => daysApart(items[i].purchase.date, row.date) +
    (normalizeName(row.name) === items[i].purchase.name ? 0 : 1e6);

  // Each round adds one pair along the cheapest path, which may move earlier pairs.
  for (;;) {
    const cost = items.map((_, i) => rowOf.has(i) ? Infinity : 0);
    const previous = [];
    let best = null;
    for (let changed = true; changed;) {
      changed = false;
      items.forEach(({ candidates }, i) => {
        if (cost[i] === Infinity) return;
        for (const row of candidates) {
          if (rowOf.get(i)?.identifier === row.identifier) continue;
          const total = cost[i] + distance(i, row);
          const other = holder.get(row.identifier);
          if (other === undefined) {
            if (!best || total < best.total) best = { i, row, total };
          } else if (total - distance(other, rowOf.get(other)) < cost[other]) {
            cost[other] = total - distance(other, rowOf.get(other));
            previous[other] = { i, row };
            changed = true;
          }
        }
      });
    }
    if (!best) break;
    for (let step = best; step; step = previous[step.i]) {
      rowOf.set(step.i, step.row);
      holder.set(step.row.identifier, step.i);
    }
  }

  const paired = items.flatMap((item, i) => rowOf.has(i) ? [{ item, row: rowOf.get(i) }] : []);
  const used = new Set(paired.map(({ item }) => item));
  return [...paired, ...sorted.filter(item => !used.has(item)).map(item => ({ item, row: null }))];
}

/**
 * Turn a pending row into the completed purchase, in place. Notes, favourite and
 * category stay; an empty category is filled.
 * False if the row is no longer pending, or another row holds the new key.
 */
export async function promotePending(client, row, purchase) {
  const update = name => client.query(
    `UPDATE transactions AS t SET
       identifier = $3, date = $4, processed_date = $5, price = $6, original_amount = $7,
       original_currency = $8, charged_currency = $9, type = $10, memo = $11, status = 'completed',
       installments_number = $12, installments_total = $13,
       provider_id = COALESCE($14, t.provider_id),
       name = $18::text,
       category = CASE WHEN COALESCE(LOWER(t.category), '') IN ('', 'n/a', 'uncategorized') THEN $15 ELSE t.category END,
       category_source = CASE WHEN COALESCE(LOWER(t.category), '') IN ('', 'n/a', 'uncategorized') THEN $16 ELSE t.category_source END,
       rule_matched = CASE WHEN COALESCE(LOWER(t.category), '') IN ('', 'n/a', 'uncategorized') THEN $17 ELSE t.rule_matched END
     WHERE t.identifier = $1 AND t.vendor = $2 AND t.status = 'pending'
       -- A unique violation would abort the whole sync.
       AND NOT EXISTS (SELECT 1 FROM transactions o WHERE o.vendor = t.vendor AND o.identifier <> t.identifier
         AND (o.identifier = $3 OR (o.date = $4::date AND LOWER(TRIM(o.name)) = LOWER(TRIM($18::text)) AND o.price = $6::numeric
           AND COALESCE(o.account_number, '') = COALESCE(t.account_number, '')
           AND COALESCE(o.provider_id, '') = COALESCE($14, t.provider_id, ''))))
     RETURNING category, category_source`,
    [row.identifier, purchase.vendor, purchase.identifier, purchase.rawDate, purchase.processedDate, purchase.price,
      purchase.originalAmount, purchase.originalCurrency, purchase.chargedCurrency, purchase.type, purchase.memo,
      purchase.installmentsNumber, purchase.installmentsTotal, purchase.providerId,
      purchase.category, purchase.categorySource, purchase.ruleMatched, name || '']
  );
  // A bank row is found again by its name, so it takes the one that was sent.
  let name = updatesPurchases(purchase.vendor) ? keptName(row.name, purchase.description) : purchase.description;
  let stored = (await update(name)).rows?.[0];
  // The longer name may be the key of a twin that is still pending.
  if (!stored && name !== purchase.description) {
    name = purchase.description;
    stored = (await update(name)).rows?.[0];
  }
  return stored ? { ...stored, name: normalizeName(name) } : null;
}

/**
 * Move a stored row to the date the company sends now. A completed row stays completed.
 */
export async function redate(client, identifier, purchase) {
  await client.query(
    `UPDATE transactions SET date = $1, processed_date = $2,
       status = CASE WHEN status = 'completed' THEN status ELSE $3 END
     WHERE identifier = $4 AND vendor = $5`,
    [purchase.rawDate, purchase.processedDate, purchase.status, identifier, purchase.vendor]
  );
}

export const businessKey = (date, name, price, accountNumber) =>
  `${date}|${normalizeName(name)}|${Math.abs(Number(price) || 0).toFixed(2)}|${accountNumber || ''}`;

/**
 * Replace what the history cache says about a row that moved. An old key left
 * behind would swallow a later purchase on the old date.
 */
export function moveCachedRow(historyCache, row, identifier, purchase, category, categorySource) {
  if (!historyCache) return;
  historyCache.idMap.delete(row.identifier);
  historyCache.businessKeys.delete(businessKey(row.date, row.name, row.price, row.account_number));

  const info = {
    category,
    category_source: categorySource,
    installments_number: purchase.installmentsNumber,
    installments_total: purchase.installmentsTotal,
    status: purchase.status
  };
  historyCache.idMap.set(identifier, {
    ...info,
    account_number: purchase.accountNumber,
    name: purchase.name,
    price: purchase.price,
    date: purchase.date,
    provider_id: purchase.providerId ?? row.provider_id,
    original_amount: purchase.originalAmount,
    original_currency: purchase.originalCurrency
  });
  historyCache.businessKeys.set(businessKey(purchase.date, purchase.name, purchase.price, purchase.accountNumber),
    { ...info, price: purchase.price });
}
