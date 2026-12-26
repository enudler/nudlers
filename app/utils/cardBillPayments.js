/**
 * A Cal card can pay the bill of another card company. Cal lists one large row for
 * it, while that bill's purchases are stored from the other company, so the month
 * would count them twice. Once they are stored, such a row counts only what it
 * holds above them (a collection fee). Until then it counts in full.
 *
 * As with a carried charge (pages/api/utils/amounts.js), `price` is what counts
 * and `original_amount` is what was sent, and is never changed.
 *
 * - The row: vendor visaCal, in shekels, not in installments, and its whole name
 *   is one of PAYMENT_NAMES.
 * - The bill: the completed rows of the named company billed on one day, of one
 *   card or of all its cards, dated from BILL_DAYS_BEFORE days before the row to
 *   BILL_DAYS_AFTER days after it.
 * - The match: the row is the bill or more, by at most FEE_MAX_ILS and
 *   FEE_MAX_SHARE of the bill. Its price becomes minus that fee. One bill serves
 *   one row.
 * - A reversal of such a row counts what the row counts, the other way.
 *
 * Only a row that still counts in full and was never settled is changed, so a
 * price corrected by hand stays.
 *
 * Pure: the sync, the forecast, the transaction list and the scripts use it.
 */
import { isCarriedCharge } from '../pages/api/utils/amounts.js';

export const BILL_VENDOR = 'visaCal';

export const BILL_DAYS_BEFORE = 25;
export const BILL_DAYS_AFTER = 5;
export const FEE_MAX_ILS = 100;
export const FEE_MAX_SHARE = 0.10;

/** Only the Isracard wording has been seen; the others are assumed. */
const COMPANIES = [
    ['ישראכרט', ['isracard', 'amex']],
    ['אמריקן אקספרס', ['amex']],
    ['מקס', ['max']],
    ['מקס איט', ['max']],
    ['לאומי קארד', ['max']]
];

/** Name of the row -> the companies whose bill it can pay. */
export const PAYMENT_NAMES = new Map(COMPANIES.flatMap(([company, vendors]) =>
    ['גביה', 'גבייה'].map(word => [`${company} ${word}`, vendors])));

/** The names as a Postgres regular expression over the whole stored name. */
export const PAYMENT_NAME_PATTERN =
    `^\\s*(${[...PAYMENT_NAMES.keys()].map(name => name.replace(/ /g, '\\s+')).join('|')})\\s*$`;

const SHEKELS = ['ILS', '₪', 'NIS'];

/**
 * SQL for the amount the card company debits for a row of `transactions`, signed
 * like `price`. It debits a bill payment in full, whatever the row counts as
 * spending, so sums of a bank debit use this and sums of spending use `price`.
 *
 * @param {string} [prefix] - The table alias with its dot, as in 't.'
 */
export function debitedAmountSql(prefix = '') {
    const price = `${prefix}price`;
    const sent = `${prefix}original_amount`;
    return `CASE WHEN ${prefix}vendor = '${BILL_VENDOR}' AND ${prefix}name ~ '${PAYMENT_NAME_PATTERN}'
            AND COALESCE(${prefix}installments_total, 1) <= 1
            AND COALESCE(${prefix}original_currency, 'ILS') IN (${SHEKELS.map(code => `'${code}'`).join(', ')})
            AND ${sent} IS NOT NULL
        THEN CASE WHEN ${price} < 0 THEN -ABS(${sent}) WHEN ${price} > 0 THEN ABS(${sent}) ELSE ${sent} END
        ELSE ${price} END`;
}

export function billVendorsOf(name) {
    return PAYMENT_NAMES.get(String(name || '').trim().replace(/\s+/g, ' ')) ?? [];
}

export function isCardBillPayment(vendor, name) {
    return vendor === BILL_VENDOR && billVendorsOf(name).length > 0;
}

const agorot = value => Math.round(Number(value) * 100);
const dayNumber = date => Date.parse(date) / 86400000;
const compare = (a, b) => String(a ?? '').localeCompare(String(b ?? ''));

/** A bill-named row that the rule applies to. */
function isRuled(row) {
    return isCardBillPayment(row.vendor, row.name) &&
        (!row.original_currency || SHEKELS.includes(row.original_currency)) &&
        (row.installments_total ?? 1) <= 1 &&
        row.original_amount != null && agorot(row.original_amount) !== 0;
}

const countsInFull = row => Math.abs(Math.abs(agorot(row.price)) - Math.abs(agorot(row.original_amount))) < 1;
const countsLess = row => Math.abs(agorot(row.price)) < Math.abs(agorot(row.original_amount));
// The price gives the direction; a price of 0 leaves only the sent amount to tell.
const isCharge = row => agorot(row.price) < 0 || (agorot(row.price) === 0 && Number(row.original_amount) < 0);
/** Whether the automatic settlement may write this row. */
const isOpen = row => row.status !== 'pending' && !row.bill_settled_at && countsInFull(row);

/**
 * The bills that can be paid: one per card and billing day, and one per company
 * and billing day where it has several cards.
 */
function storedBills(rows, today) {
    const cards = new Map(); // vendor|account|day -> card bill
    for (const row of rows) {
        const day = String(row.processed_date || '').slice(0, 10);
        if (row.status === 'pending' || !day || day > today) continue;
        const key = `${row.vendor}|${row.account_number ?? ''}|${day}`;
        if (!cards.has(key)) cards.set(key, { key, vendor: row.vendor, day, amount: 0, members: [key] });
        // A carried charge counts 0, but the bill asks for it.
        const billed = isCarriedCharge(row.vendor, row.name) ? row.original_amount : row.price;
        cards.get(key).amount -= agorot(billed || 0);
    }

    const companies = new Map();
    for (const card of cards.values()) {
        const key = `${card.vendor}|${card.day}`;
        if (!companies.has(key)) companies.set(key, { key, vendor: card.vendor, day: card.day, amount: 0, members: [] });
        const company = companies.get(key);
        company.amount += card.amount;
        company.members.push(card.key);
    }
    return [...cards.values(), ...[...companies.values()].filter(company => company.members.length > 1)]
        .filter(bill => bill.amount > 0);
}

/** Give each row at most one bill, and each bill to one row: smallest fee first, then nearest. */
function assignBills(rows, bills, used) {
    const pairs = [];
    for (const row of rows) {
        const vendors = billVendorsOf(row.name);
        const amount = Math.abs(agorot(row.original_amount));
        for (const bill of bills) {
            if (!vendors.includes(bill.vendor)) continue;
            const offset = dayNumber(bill.day) - dayNumber(row.date);
            if (offset < -BILL_DAYS_BEFORE || offset > BILL_DAYS_AFTER) continue;
            const fee = amount - bill.amount;
            if (fee < 0 || fee > FEE_MAX_ILS * 100 || fee > bill.amount * FEE_MAX_SHARE) continue;
            pairs.push({ row, bill, fee, distance: Math.abs(offset) });
        }
    }
    pairs.sort((a, b) => a.fee - b.fee || a.distance - b.distance || compare(a.row.date, b.row.date) ||
        compare(a.row.identifier, b.row.identifier) || compare(a.bill.key, b.bill.key));

    const assigned = new Map(); // row -> fee in agorot
    for (const { row, bill, fee } of pairs) {
        if (assigned.has(row) || bill.members.some(member => used.has(member))) continue;
        assigned.set(row, fee);
        for (const member of bill.members) used.add(member);
    }
    return assigned;
}

/** Whether `credit` can be the reversal of `charge`. */
function reverses(credit, charge) {
    const offset = dayNumber(credit.date) - dayNumber(charge.date);
    return String(credit.account_number ?? '') === String(charge.account_number ?? '') &&
        Math.abs(agorot(credit.original_amount)) === Math.abs(agorot(charge.original_amount)) &&
        offset >= 0 && offset <= BILL_DAYS_BEFORE;
}

/**
 * @param {object} data
 * @param {any[]} data.rows - The bill-named Cal rows: identifier, vendor, account_number, name,
 *   date (YYYY-MM-DD), price, original_amount, original_currency, installments_total, status, bill_settled_at
 * @param {any[]} data.bills - Rows of the other companies: vendor, account_number, name,
 *   processed_date (YYYY-MM-DD), price, original_amount, status
 * @param {string} data.today - YYYY-MM-DD
 * @returns {{ row: any, price: number }[]} only the rows to write, charges before reversals
 */
export function matchCardBills({ rows, bills, today }) {
    const ruled = rows.filter(isRuled);
    const stored = storedBills(bills, today);
    const used = new Set(); // card bills that stand for a row already

    // Settled or corrected charges take their bills first.
    assignBills(ruled.filter(row => isCharge(row) && !countsInFull(row)), stored, used);
    const open = ruled.filter(row => agorot(row.price) < 0 && isOpen(row));
    const settled = new Map([...assignBills(open, stored, used)].map(([row, fee]) => [row, (0 - fee) / 100]));

    // Reversals: what each charge that counts less than sent will count.
    const charges = ruled.filter(row => settled.has(row) || (isCharge(row) && countsLess(row)))
        .map(row => ({ row, price: settled.get(row) ?? Number(row.price) }));
    const taken = new Set(); // charges that have their reversal
    const pair = credits => {
        const pairs = credits.flatMap(credit => charges.filter(charge => reverses(credit, charge.row))
            .map(charge => ({ credit, charge, distance: dayNumber(credit.date) - dayNumber(charge.row.date) })));
        pairs.sort((a, b) => a.distance - b.distance || compare(a.credit.date, b.credit.date) ||
            compare(a.credit.identifier, b.credit.identifier) || compare(a.charge.row.identifier, b.charge.row.identifier));
        const done = new Map(); // credit -> charge
        for (const { credit, charge } of pairs) {
            if (done.has(credit) || taken.has(charge)) continue;
            done.set(credit, charge);
            taken.add(charge);
        }
        return done;
    };
    pair(ruled.filter(row => !isCharge(row) && !countsInFull(row)));
    const reversals = pair(ruled.filter(row => agorot(row.price) > 0 && isOpen(row)));

    return [
        ...[...settled].map(([row, price]) => ({ row, price })),
        ...[...reversals].map(([row, charge]) => ({ row, price: (0 - agorot(charge.price)) / 100 }))
    ];
}
