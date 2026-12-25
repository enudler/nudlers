/**
 * Lists card purchases that were probably saved twice. Read only: it changes
 * nothing, and you decide what to delete in the app.
 *
 *   node scripts/find-duplicates.js   (uses the NUDLERS_DB_* variables)
 */
import pg from 'pg';
import { CREDIT_CARD_VENDORS } from '../utils/constants.js';
import { generateTransactionIdentifier } from '../pages/api/utils/transactionUtils.js';
import { PENDING_MAX_DAYS, canReplacePending, normalizeName, sameName } from '../pages/api/utils/purchaseUpdates.js';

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
    console.log(`${found.length} likely double(s). Nothing was changed.`);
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
