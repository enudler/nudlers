/**
 * The one definition of card spending: rows from card companies only, minus the
 * price as signed (charges are stored negative, refunds positive, so a refund
 * lowers the total). Bank and manual rows never count; the category is not a
 * filter. A negative total is a net refund: never ABS or clamp it.
 *
 * The SQL fragments inline constant vendor names, so callers keep their own
 * parameter numbering. Never pass user input into them.
 */
import { CREDIT_CARD_VENDORS } from './constants.js';

export const UNCATEGORIZED = 'Uncategorized';

export const isCardVendor = (vendor) => CREDIT_CARD_VENDORS.includes(vendor);

/**
 * @param {Array<{vendor?: string|null, price: number|string}>} rows
 * @returns {number} positive = spent, negative = net refund
 */
export function cardSpend(rows) {
    return 0 - rows.reduce((sum, row) => sum + (isCardVendor(row.vendor) ? Number(row.price) || 0 : 0), 0);
}

export function cardRowSql(alias = '') {
    return `${alias}vendor IN (${CREDIT_CARD_VENDORS.map((vendor) => `'${vendor}'`).join(', ')})`;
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
        WHERE (${whereSql}) AND ${cardRowSql()}
        GROUP BY 1
        ORDER BY actual_spent DESC
    `;
}
