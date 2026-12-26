/**
 * Which bank rows are not money in or out of the household, for the forecast and
 * the recurring payments: transfers between its own accounts, and card bills
 * whose purchases are stored already. Computed on read; nothing is changed.
 */
import { classifyFee } from './bankFees';
import { BILL_VENDOR, PAYMENT_NAME_PATTERN } from './cardBillPayments.js';
import { CREDIT_CARD_VENDORS } from './constants.js';

/** How far apart the two legs of an own transfer may be dated. */
const TRANSFER_MAX_DAYS = 3;
/** How far a card's billing date may be from the bank debit that pays it. */
const BILL_MAX_DAYS = 5;
/** Amounts below are in agorot. */
const EXACT_BILL_TOLERANCE = 100;
/** A bill named by card brand may differ by 10% of the debit, or by this. */
const BRAND_MIN_TOLERANCE = 30000;
/** How far apart two debits of one bill series may fall within the month. */
const SERIES_MAX_DAYS = 5;

const TRANSFER_NAME = /העבר|העב['׳]|הע['׳.]|transfer/i;
const TRANSFER_CATEGORIES = ['Bank', 'העברות'];

const words = list => new RegExp(`(?<!\\p{L})(?:${list})(?!\\p{L})`, 'iu');

const ISSUERS = {
  isracard: words('ישראכרט|isracard'),
  amex: words('אמריקן אקספרס|american express'),
  visaCal: words('כאל|cal'),
  max: words('מקס איט|לאומי קארד|max it')
};
const CARD_BRAND = words('ויזה|visa|מאסטרקרד|מאסטרקארד|מסטרקרד|מסטרקארד|mastercard|דיינרס|diners');
/** Wording of a fee that `classifyFee` may not know. */
const FEE_WORD = /(?<!\p{L})(?:דמי(?!\p{L})|עמל)/u;

const agorot = value => Math.round(Number(value) * 100);
const daysApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
const keyOf = row => `${row.identifier}|${row.vendor}`;
const accountOf = row => `${row.vendor}|${row.account_number ?? ''}`;
const last4 = row => String(row.account_number ?? '').slice(-4);
const compare = (a, b) => String(a ?? '').localeCompare(String(b ?? ''));
const byDate = (a, b) => compare(a.date, b.date) || compare(a.identifier, b.identifier) || compare(a.vendor, b.vendor);

/** Days between the days of the month of two dates, across month ends: the 30th and the 2nd are near. */
function monthDaysApart(a, b) {
  const day = date => Number(date.slice(8, 10));
  const [low, high] = day(a) <= day(b) ? [a, b] : [b, a];
  const apart = day(high) - day(low);
  const monthLength = new Date(Date.UTC(Number(high.slice(0, 4)), Number(high.slice(5, 7)), 0)).getUTCDate();
  return Math.min(apart, monthLength - apart);
}

/** A bill that says so by name; a match on amount alone may be a coincidence. */
const namesCardBill = name => Object.values(ISSUERS).some(issuer => issuer.test(name)) ||
  (CARD_BRAND.test(name) && !FEE_WORD.test(name));

/** Rule A: opposite amounts in two accounts, paired one to one, nearest first. */
function ownTransfers(bankRows) {
  const looksLikeTransfer = row => TRANSFER_NAME.test(row.name || '') || TRANSFER_CATEGORIES.includes(row.category);
  const credits = new Map(); // amount in agorot -> rows
  for (const row of bankRows) {
    const amount = agorot(row.price);
    if (amount <= 0) continue;
    if (!credits.has(amount)) credits.set(amount, []);
    credits.get(amount).push(row);
  }

  const pairs = [];
  for (const debit of bankRows) {
    for (const credit of credits.get(-agorot(debit.price)) ?? []) {
      const distance = daysApart(debit.date, credit.date);
      if (distance <= TRANSFER_MAX_DAYS && accountOf(debit) !== accountOf(credit) &&
        (looksLikeTransfer(debit) || looksLikeTransfer(credit))) pairs.push({ debit, credit, distance });
    }
  }
  pairs.sort((a, b) => a.distance - b.distance || byDate(a.debit, b.debit) || byDate(a.credit, b.credit));

  const skip = new Set();
  for (const { debit, credit } of pairs) {
    if (skip.has(keyOf(debit)) || skip.has(keyOf(credit))) continue;
    skip.add(keyOf(debit)).add(keyOf(credit));
  }
  return skip;
}

/** Each debit takes one total and each total serves one debit, closest amounts first. */
function assign(pairs, taken, onMatch) {
  pairs.sort((a, b) => a.difference - b.difference || a.distance - b.distance || byDate(a.debit, b.debit) ||
    compare(a.total.vendor, b.total.vendor) || compare(a.total.account_number, b.total.account_number) ||
    compare(a.total.processed_date, b.total.processed_date));
  const done = new Set();
  for (const { debit, total } of pairs) {
    if (done.has(keyOf(debit)) || taken.has(total)) continue;
    done.add(keyOf(debit));
    taken.add(total);
    onMatch(debit, total);
  }
}

/** Rule B: debits that pay for stored card purchases. */
function cardBills({ debits, cardTotals, cards, linkedCredentialIds }) {
  const skip = new Set();
  const taken = new Set(); // card totals that already stand for a debit
  const matched = new Set(); // debits that matched, skipped or not

  const linked = linkedCredentialIds && new Set(linkedCredentialIds);
  const isLinked = total => cards.some(card => card.vendor === total.vendor && last4(card) === last4(total) &&
    linked.has(card.linked_bank_account_id));
  // With `linked` set, a bill stays unless the forecast counts every card behind it.
  const match = (debit, totals) => {
    matched.add(keyOf(debit));
    if (!linked || totals.every(isLinked)) skip.add(keyOf(debit));
  };

  const pairsFor = (rows, fits) => rows.flatMap(debit => cardTotals.map(total => ({
    debit,
    total,
    difference: Math.abs(agorot(total.total) - agorot(debit.price)),
    distance: daysApart(debit.date, total.processed_date)
  })).filter(pair => pair.distance <= BILL_MAX_DAYS && !taken.has(pair.total) && fits(pair)));
  const open = () => debits.filter(debit => !matched.has(keyOf(debit)));

  // 1. The amount of one card's billing day
  assign(pairsFor(open(), pair => pair.difference <= EXACT_BILL_TOLERANCE), taken,
    (debit, total) => match(debit, [total]));

  // 2. The name of the issuer
  for (const debit of open().sort(byDate)) {
    const near = cardTotals.filter(total => ISSUERS[total.vendor]?.test(debit.name || '') &&
      daysApart(debit.date, total.processed_date) <= BILL_MAX_DAYS);
    if (near.length === 0) continue;
    match(debit, near);
    // So that a brand debit cannot use it again.
    assign(pairsFor([debit], pair => near.includes(pair.total)), taken, () => {});
  }

  // 3. The brand of the card, whoever issued it
  const branded = open().filter(debit => CARD_BRAND.test(debit.name || '') && !FEE_WORD.test(debit.name || ''));
  assign(pairsFor(branded, ({ total, difference, debit }) => agorot(total.total) < 0 &&
    difference <= Math.max(Math.abs(agorot(debit.price)) * 0.1, BRAND_MIN_TOLERANCE)), taken,
  (debit, total) => match(debit, [total]));

  return skip;
}

/**
 * The latest debit of a card bill series (one account and name, about the same day of the
 * month) decides for the earlier ones; another day is another series, as with several
 * cards under one name. Left out: older bills without stored purchases would else recur
 * beside the card's own purchases. Kept, as when a card is no longer synced: the series
 * stays whole, so it is still predicted. Two latest debits that differ change nothing.
 */
function followLatestBill(debits, skip) {
  const names = new Map();
  for (const debit of debits) {
    if (!namesCardBill(debit.name || '')) continue;
    const key = `${accountOf(debit)}|${debit.name.toLowerCase().trim()}`;
    if (!names.has(key)) names.set(key, []);
    names.get(key).push(debit);
  }
  for (const debitsOfName of names.values()) {
    let rows = debitsOfName.sort(byDate);
    while (rows.length > 0) {
      const latest = rows[rows.length - 1].date;
      const series = rows.filter(row => monthDaysApart(row.date, latest) <= SERIES_MAX_DAYS);
      rows = rows.filter(row => !series.includes(row));
      const verdicts = new Set(series.filter(row => row.date === latest).map(row => skip.has(keyOf(row))));
      if (verdicts.size > 1) continue;
      const leftOut = verdicts.has(true);
      for (const row of series) {
        if (leftOut) skip.add(keyOf(row));
        else skip.delete(keyOf(row));
      }
    }
  }
}

/**
 * @param {object} data
 * @param {any[]} data.bankRows - identifier, vendor, account_number, name, category, price, date
 * @param {any[]} data.cardTotals - vendor, account_number, processed_date, total
 * @param {any[]} data.cards - vendor, account_number, linked_bank_account_id
 * @param {number[] | null} [data.linkedCredentialIds] - Count a bill as internal only
 *   when its cards are linked to one of these bank logins; null for any card.
 * @returns {Set<string>} `identifier|vendor` of the bank rows to leave out
 */
export function findInternalMovements({ bankRows, cardTotals, cards, linkedCredentialIds = null }) {
  const transfers = ownTransfers(bankRows);
  const debits = bankRows.filter(row =>
    Number(row.price) < 0 && !transfers.has(keyOf(row)) && !classifyFee(row.name));
  const bills = cardBills({ debits, cardTotals, cards, linkedCredentialIds });
  followLatestBill(debits, bills);
  return new Set([...transfers, ...bills]);
}

/**
 * @param {any} client
 * @param {number} sinceDays - The window of the report
 * @param {number[] | null} linkedCredentialIds
 */
export async function loadInternalMovements(client, sinceDays, linkedCredentialIds) {
  // Read further back, so that pairs across the start of the window are found.
  const bank = await client.query(
    `SELECT identifier, vendor, account_number, name, category, price, date::text AS date
     FROM transactions
     WHERE transaction_type = 'bank' AND date >= CURRENT_DATE - $1::int`,
    [sinceDays + BILL_MAX_DAYS]
  );
  // Card companies only: a manual expense is stored as 'credit_card' too.
  // The company debits the bank for a bill payment in full, whatever it counts
  // as spending (cardBillPayments.js), so its total takes the sent amount.
  const totals = await client.query(
    `SELECT vendor, account_number, processed_date::date::text AS processed_date, SUM(
       CASE WHEN vendor = $3 AND name ~ $4 AND COALESCE(installments_total, 1) <= 1
           AND COALESCE(original_currency, 'ILS') IN ('ILS', '₪', 'NIS') AND original_amount IS NOT NULL
         THEN CASE WHEN price < 0 THEN -ABS(original_amount) WHEN price > 0 THEN ABS(original_amount) ELSE original_amount END
         ELSE price END) AS total
     FROM transactions
     WHERE transaction_type = 'credit_card' AND vendor = ANY($2) AND processed_date >= CURRENT_DATE - $1::int
     GROUP BY vendor, account_number, processed_date::date`,
    [sinceDays + 2 * BILL_MAX_DAYS, CREDIT_CARD_VENDORS, BILL_VENDOR, PAYMENT_NAME_PATTERN]
  );
  const cards = await client.query('SELECT vendor, account_number, linked_bank_account_id FROM card_ownership');
  return findInternalMovements({
    bankRows: bank.rows, cardTotals: totals.rows, cards: cards.rows, linkedCredentialIds
  });
}
