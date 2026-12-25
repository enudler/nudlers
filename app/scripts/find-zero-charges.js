/**
 * Lists stored rows that count as spending although nothing was charged: a waived
 * card fee saved at its full amount, and an Isracard charge carried over from an
 * earlier bill. Read only: it changes nothing, and you repair the rows in the app.
 *
 *   node scripts/find-zero-charges.js   (uses the NUDLERS_DB_* variables)
 */
import pg from 'pg';
import { CREDIT_CARD_VENDORS } from '../utils/constants.js';
import { CARRIED_CHARGE_VENDORS, isCarriedCharge } from '../pages/api/utils/amounts.js';

/** Whether the memo of a fee states a discount of all of it. */
function statesFullDiscount(memo, price) {
  if (!memo.includes('הנחה')) return false;
  if (/(?<![\d.])100(\.0+)?\s*%/.test(memo)) return true;
  const numbers = memo.match(/\d{1,3}(,\d{3})+(\.\d+)?|\d+(\.\d+)?/g) || [];
  return numbers.some(n => Math.abs(Number(n.replace(/,/g, '')) - Math.abs(price)) <= 0.01);
}

function kindOf({ vendor, name, price, original_amount, memo }) {
  if (isCarriedCharge(vendor, name)) return 'carried charge';
  const isFee = CREDIT_CARD_VENDORS.includes(vendor) && /דמי|עמל/.test(name);
  // A waived fee was saved at its full amount. A lower price means a partial discount that was paid.
  const atFullAmount = Math.abs(Number(price) - Number(original_amount)) < 0.005;
  return isFee && atFullAmount && statesFullDiscount(memo || '', Number(price)) ? 'waived fee' : null;
}

/** @param {any} client */
export async function findAffected(client) {
  await client.query('BEGIN READ ONLY');
  try {
    const result = await client.query(
      `SELECT identifier, vendor, date::text AS date, name, price, original_amount, account_number, memo
       FROM transactions
       WHERE vendor = ANY($1) AND price <> 0
       ORDER BY date, vendor, identifier`,
      [[...new Set([...CREDIT_CARD_VENDORS, ...CARRIED_CHARGE_VENDORS])]]
    );
    return result.rows.flatMap(row => {
      const kind = kindOf(row);
      return kind ? [{ kind, row }] : [];
    });
  } finally {
    await client.query('ROLLBACK');
  }
}

export function describeAffected({ kind, row }) {
  return `${kind}: ${row.date}  ${row.name}  ${row.price}  card ${row.account_number || '-'} (${row.vendor})\n` +
    `  identifier: ${row.identifier}\n` +
    `  memo: ${row.memo || '-'}`;
}

/** How many rows each company has, and what they add up to. */
export function summarize(found) {
  const companies = new Map();
  for (const { row } of found) {
    const { count, sum } = companies.get(row.vendor) ?? { count: 0, sum: 0 };
    // In agorot, so that the sum does not drift.
    companies.set(row.vendor, { count: count + 1, sum: sum + Math.round(Number(row.price) * 100) });
  }
  return [...companies].sort(([a], [b]) => a.localeCompare(b))
    .map(([vendor, { count, sum }]) => `${vendor}: ${count} affected row(s), sum ${(sum / 100).toFixed(2)}`);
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
    const found = await findAffected(client);
    for (const item of found) console.log(describeAffected(item));
    for (const line of summarize(found)) console.log(line);
    console.log(`${found.length} affected row(s). Nothing was changed. Set the price of a confirmed row to 0 in the app.`);
    if (found.length > 0) console.log('Edit the row rather than delete it: a deleted row can return on the next sync.');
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
