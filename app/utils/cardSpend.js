/**
 * The one definition of card spending: rows from card companies, plus expenses
 * entered by hand (vendor 'manual' with a price below 0, such as cash), minus the
 * price as signed (charges are stored negative, refunds positive, so a card refund
 * lowers the total). Manual rows with a price above 0 are income: they never
 * count, neither as spending nor as a refund. Bank rows never count. The category
 * is not a filter. A negative total is a net refund: never ABS or clamp it.
 *
 * The SQL fragments inline constant vendor names, so callers keep their own
 * parameter numbering. Never pass user input into them.
 */
import { CREDIT_CARD_VENDORS } from './constants.js';

export const UNCATEGORIZED = 'Uncategorized';

export const MANUAL_VENDOR = 'manual';

export const isCardVendor = (vendor) => CREDIT_CARD_VENDORS.includes(vendor);

/**
 * Whether a row counts in spending: the JavaScript twin of spendRowSql.
 * @param {{vendor?: string|null, price: number|string}} row
 */
export const isSpendRow = ({ vendor, price }) =>
    isCardVendor(vendor) || (vendor === MANUAL_VENDOR && Number(price) < 0);

/**
 * @param {Array<{vendor?: string|null, price: number|string}>} rows
 * @returns {number} positive = spent, negative = net refund
 */
export function cardSpend(rows) {
    return 0 - rows.reduce((sum, row) => sum + (isSpendRow(row) ? Number(row.price) || 0 : 0), 0);
}

export function spendRowSql(alias = '') {
    const cards = CREDIT_CARD_VENDORS.map((vendor) => `'${vendor}'`).join(', ');
    return `(${alias}vendor IN (${cards}) OR (${alias}vendor = '${MANUAL_VENDOR}' AND ${alias}price < 0))`;
}

/** NULL, '' and 'N/A' are all shown as one category. */
export function categorySql(alias = '') {
    return `COALESCE(NULLIF(NULLIF(${alias}category, ''), 'N/A'), '${UNCATEGORIZED}')`;
}

/**
 * Card spending per category, rounded to whole shekels.
 * @param {string} whereSql the caller's period condition
 */
export function categorySpendSql(whereSql) {
    return `
        SELECT
          ${categorySql()} as category,
          ROUND(0 - SUM(price)) as actual_spent,
          COUNT(*) as count,
          ROUND(0 - AVG(price)) as average
        FROM transactions
        WHERE (${whereSql}) AND ${spendRowSql()}
        GROUP BY 1
        ORDER BY actual_spent DESC
    `;
}
