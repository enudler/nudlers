/**
 * Lists card purchases that were probably saved twice (also a payment of another
 * card company's bill, saved again in full beside the corrected row), and the pending bank rows
 * that are left: those that have a completed copy, and those that have none.
 * Read only: it changes nothing, and you decide what to delete in the app.
 *
 *   node scripts/find-duplicates.js   (uses the NUDLERS_DB_* variables)
 */
import pg from 'pg';
import { BANK_VENDORS, CREDIT_CARD_VENDORS } from '../utils/constants.js';
import { generateTransactionIdentifier } from '../pages/api/utils/transactionUtils.js';
import { BILL_VENDOR, PAYMENT_NAME_PATTERN } from '../utils/cardBillPayments.js';
import { BANK_PENDING_MAX_DAYS, PENDING_MAX_DAYS, canReplacePending, normalizeName, sameName } from '../pages/api/utils/purchaseUpdates.js';

const COLUMNS = `identifier, vendor, date::text AS date, name, price, original_amount, original_currency,
  installments_number, installments_total, account_number, status`;

const sameCard = `a.vendor = b.vendor AND COALESCE(a.account_number, '') = COALESCE(b.account_number, '')`;

/** Row B is stored under the hash that row A's reference gives at B's date. */
function isHashOf(b, a) {
  const days = [b.date];
  // Isracard hashes the instant it sends, which is the previous day in UTC.
  if (b.vendor === 'isracard') days.push(new Date(Date.parse(b.date) - 86400000).toISOString().slice(0, 10));
  return days.some(date => generateTransactionIdentifier(
    { identifier: a.identifier, date, description: b.name, chargedAmount: Number(b.price) },
    b.vendor, b.account_number
  ) === b.identifier);
}

/** @param {any} client */
export async function findDuplicates(client) {
  const found = [];
  await client.query('BEGIN READ ONLY');
  try {
    // A bill payment whose price was changed, sent again and saved in full.
    const bills = await client.query(
      `SELECT row_to_json(a) AS a, row_to_json(b) AS b
       FROM (SELECT ${COLUMNS} FROM transactions WHERE vendor = $1 AND name ~ $2) a
       JOIN (SELECT ${COLUMNS} FROM transactions WHERE vendor = $1 AND name ~ $2) b
         ON ${sameCard} AND a.original_amount = b.original_amount
           AND ABS(a.price) < ABS(a.original_amount) - 0.005 AND ABS(ABS(b.price) - ABS(b.original_amount)) < 0.005
       ORDER BY a.date, a.identifier, b.identifier`,
      [BILL_VENDOR, PAYMENT_NAME_PATTERN]
    );
    for (const { a, b } of bills.rows) {
      if (isHashOf(b, a) && !found.some(({ double }) => double.identifier === b.identifier)) {
        found.push({ kind: 'card bill saved twice', keep: a, double: b });
      }
    }

    const nextDay = await client.query(
      `SELECT row_to_json(a) AS a, row_to_json(b) AS b
       FROM (SELECT ${COLUMNS} FROM transactions WHERE vendor = ANY($1)) a
       JOIN (SELECT ${COLUMNS} FROM transactions WHERE vendor = ANY($1)) b
         ON ${sameCard} AND a.price = b.price AND ABS(a.date::date - b.date::date) = 1
       ORDER BY a.date, a.identifier, b.identifier`,
      [CREDIT_CARD_VENDORS]
    );
    for (const { a, b } of nextDay.rows) {
      if (sameName(a.name, b.name) && isHashOf(b, a)) found.push({ kind: 'same reference, new date', keep: a, double: b });
    }

    const pending = await client.query(
      `SELECT row_to_json(a) AS a, row_to_json(b) AS b
       FROM (SELECT ${COLUMNS} FROM transactions WHERE vendor = ANY($1) AND status = 'pending') a
       JOIN (SELECT ${COLUMNS} FROM transactions WHERE vendor = ANY($1) AND status = 'completed') b
         ON ${sameCard} AND ABS(a.date::date - b.date::date) <= ${PENDING_MAX_DAYS}
       ORDER BY ABS(a.date::date - b.date::date), a.date, a.identifier, b.identifier`,
      [CREDIT_CARD_VENDORS]
    );
    // One completion replaces one pending row, so each side is listed once. Equal
    // names come first, then the nearest pairs. A proven double is neither.
    const listed = new Set(found.map(({ double }) => `${double.vendor}|${double.identifier}`));
    const kept = new Set(listed);
    const isCut = ({ a, b }) => Number(normalizeName(a.name) !== normalizeName(b.name));
    const candidates = pending.rows.filter(({ a, b }) => sameName(a.name, b.name))
      .sort((x, y) => isCut(x) - isCut(y));
    for (const { a, b } of candidates) {
      const key = `${a.vendor}|${a.identifier}`;
      const keptKey = `${b.vendor}|${b.identifier}`;
      const completed = {
        price: b.price, originalAmount: b.original_amount, originalCurrency: b.original_currency,
        installmentsNumber: b.installments_number, installmentsTotal: b.installments_total
      };
      if (listed.has(key) || kept.has(keptKey) || !canReplacePending(a, completed)) continue;
      listed.add(key);
      kept.add(keptKey);
      found.push({ kind: 'pending left over', keep: b, double: a });
    }
  } finally {
    await client.query('ROLLBACK');
  }
  return found;
}

/**
 * The pending bank rows. A copy is a completed row of the same account and signed
 * amount, dated near. One completed row serves one pending row. `check` marks a
 * row for which more than one assignment was possible.
 * @param {any} client
 * @returns {Promise<{ withCopy: { pending: any, completed: any }[], withoutCopy: any[] }>}
 */
export async function findPendingBankRows(client) {
  let pending, pairs;
  await client.query('BEGIN READ ONLY');
  try {
    pending = (await client.query(
      `SELECT ${COLUMNS} FROM transactions WHERE vendor = ANY($1) AND status = 'pending'
       ORDER BY date, identifier, vendor`,
      [BANK_VENDORS]
    )).rows;
    pairs = (await client.query(
      `SELECT row_to_json(a) AS a, row_to_json(b) AS b
       FROM (SELECT ${COLUMNS} FROM transactions WHERE vendor = ANY($1) AND status = 'pending') a
       JOIN (SELECT ${COLUMNS} FROM transactions WHERE vendor = ANY($1) AND status = 'completed') b
         ON ${sameCard} AND ABS(a.price - b.price) < 0.005 AND ABS(a.date::date - b.date::date) <= ${BANK_PENDING_MAX_DAYS}
       ORDER BY ABS(a.date::date - b.date::date), a.date, a.identifier, b.date, b.identifier`,
      [BANK_VENDORS]
    )).rows;
  } finally {
    await client.query('ROLLBACK');
  }

  const key = row => `${row.vendor}|${row.identifier}`;
  const count = side => pairs.reduce((counts, pair) =>
    counts.set(key(pair[side]), (counts.get(key(pair[side])) ?? 0) + 1), new Map());
  const [ofPending, ofCompleted] = [count('a'), count('b')];
  const several = new Set(pairs.filter(({ a, b }) => ofPending.get(key(a)) > 1 || ofCompleted.get(key(b)) > 1)
    .map(({ a }) => key(a)));

  const copyOf = new Map();
  const used = new Set();
  const isOther = ({ a, b }) => Number(!sameName(a.name, b.name));
  // Stable, so the nearest date stays first among equals.
  for (const { a, b } of [...pairs].sort((x, y) => isOther(x) - isOther(y))) {
    if (copyOf.has(key(a)) || used.has(key(b))) continue;
    copyOf.set(key(a), b);
    used.add(key(b));
  }

  const rows = pending.map(row => ({ ...row, check: several.has(key(row)) }));
  return {
    withCopy: rows.filter(row => copyOf.has(key(row))).map(row => ({ pending: row, completed: copyOf.get(key(row)) })),
    withoutCopy: rows.filter(row => !copyOf.has(key(row)))
  };
}

const describeRow = row =>
  `${row.date}  ${row.name}  ${row.price}  account ${row.account_number || '-'} (${row.vendor})  ${row.identifier}`;

/** The two groups of pending bank rows, one line per row. */
export function describePendingBankRows({ withCopy, withoutCopy }) {
  const mark = row => row.check ? '  CHECK: several candidates' : '';
  return [
    'Pending bank rows with a completed copy',
    ...withCopy.map(({ pending, completed }) =>
      `  ${describeRow(pending)}${mark(pending)}\n    completed copy: ${describeRow(completed)}`),
    'Pending bank rows with no completed copy',
    ...withoutCopy.map(row => `  ${describeRow(row)}${mark(row)}`)
  ];
}

export function describeDouble({ kind, keep, double }) {
  // Foreign currency and installment pairs are matched on another amount than the price.
  const differs = Math.abs(Number(keep.price) - Number(double.price)) > 0.01
    ? `\n  CHECK, amounts differ: probable double ${double.price}, kept purchase ${keep.price}`
    : '';
  return `${kind}: ${double.date}  ${double.name}  ${double.price}  card ${double.account_number || '-'} (${double.vendor})\n` +
    `  probable double: ${double.identifier}\n` +
    `  kept purchase:   ${keep.identifier} (${keep.date})` + differs;
}

/** How many doubles each company has, and what they add up to. */
export function summarize(found) {
  const companies = new Map();
  for (const { double } of found) {
    const { count, sum } = companies.get(double.vendor) ?? { count: 0, sum: 0 };
    // In agorot, so that the sum does not drift.
    companies.set(double.vendor, { count: count + 1, sum: sum + Math.round(Number(double.price) * 100) });
  }
  return [...companies].sort(([a], [b]) => a.localeCompare(b))
    .map(([vendor, { count, sum }]) => `${vendor}: ${count} likely double(s), sum ${(sum / 100).toFixed(2)}`);
}

async function main() {
  const client = new pg.Client({
    user: process.env.NUDLERS_DB_USER,
    host: process.env.NUDLERS_DB_HOST,
    database: process.env.NUDLERS_DB_NAME,
    password: process.env.NUDLERS_DB_PASSWORD,
    port: process.env.NUDLERS_DB_PORT ? parseInt(process.env.NUDLERS_DB_PORT, 10) : 5432,
    ssl: false,
  });
  await client.connect();
  try {
    const found = await findDuplicates(client);
    for (const item of found) console.log(describeDouble(item));
    for (const line of summarize(found)) console.log(line);
    console.log(`${found.length} likely double(s).`);
    for (const line of describePendingBankRows(await findPendingBankRows(client))) console.log(line);
    console.log('Nothing was changed.');
  } finally {
    await client.end();
  }
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
