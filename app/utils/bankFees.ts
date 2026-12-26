/**
 * What the bank and the cards cost: card fees, account fees, currency fees and
 * interest, recognised by the wording of a row. Computed on read, from the
 * stored transactions. No server imports: the API route and the UI share it.
 *
 * Signs follow the `transactions` table (charges negative, credits positive).
 * In the report a cost is positive; a discount or refund lowers it. Interest
 * received is kept apart and is positive when received. `price` is taken as ILS.
 */

export type Kind = 'card_fee' | 'account_fee' | 'fx_fee' | 'interest' | 'interest_received';

export type CostKind = Exclude<Kind, 'interest_received'>;

export const COST_KINDS: CostKind[] = ['card_fee', 'account_fee', 'fx_fee', 'interest'];

/** Broad SQL `LIKE` patterns that only narrow the read; `classifyFee` decides. */
export const FEE_NAME_PATTERNS = ['%דמי%', '%עמל%', '%ריבית%'];

/** How far apart the card row and the bank row of one fee may be. */
export const DUPLICATE_WINDOW_DAYS = 3;

/** Read this far before the period, so pairs that straddle its start are found. */
const READ_AHEAD_DAYS = 40;

const BANKS = [
    'ה?פועלים', 'לאומי(?: לישראל)?', 'דיסקונט', 'מזרחי(?:(?: ?- ?| )טפחות)?', 'ה?בינלאומי',
    'מרכנתיל', 'יהב', 'מסד', 'פאגי', 'אוצר החייל', 'ירושלים', 'איגוד',
];

const BANK = `(?:(?:בנק )?(?:${BANKS.join('|')})|וואן זירו|ONE ZERO|פפר)`;

const CARD_BRANDS = [
    'מסטרקארד', 'מאסטרקארד', 'מסטרכארד', 'מסטרקרד', 'מאסטרקרד', 'ויזה', 'ישראכרט', 'אמריקן אקספרס', 'דיינרס',
];

// A row's name can be cut short, so any start of a brand (two letters or more) counts.
const CARD_BRAND = CARD_BRANDS
    .flatMap((brand) => Array.from({ length: brand.length - 1 }, (_, i) => brand.slice(0, i + 2).trim()))
    .join('|');

const WORDINGS: [Kind, string][] = [
    ['card_fee', `דמי כרטיס(?: הנחה| ?/ ?הנפקה| ${BANK}(?: (?:${CARD_BRAND}))?| (?:${CARD_BRANDS.join('|')}))?`],
    ['fx_fee', 'עמלת עסקאות מט"ח'],
    ['account_fee', 'עמל\\.ערוץ(?: ישיר| יש)?(?: \\d{1,3})?|דמי ניהול(?: חשבון)?'],
    ['interest', 'ריבית חובה'],
    ['interest_received', 'ריבית מפקדון'],
];

// The whole name has to match, never a part of it: that is what keeps out a shop
// whose name happens to contain a fee word.
const PATTERNS: [Kind, RegExp][] = WORDINGS.map(([kind, wording]) => [
    kind,
    new RegExp(`^(?:${BANK} ?- ?)?(?:${wording})(?: \\d{1,2}[/.]\\d{2,4})?$`),
]);

function normalizeName(name: string): string {
    return name
        .normalize('NFKC')
        .replace(/[״“”]|''/g, '"')
        .replace(/[–—]/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
}

export function classifyFee(name: string | null | undefined): Kind | null {
    if (!name) return null;
    const normalized = normalizeName(name);
    return PATTERNS.find(([, pattern]) => pattern.test(normalized))?.[0] ?? null;
}

export interface FeeDbRow {
    identifier: string;
    vendor: string;
    name: string;
    price: number;
    date: string;
    processed_date: string | null;
    account_number: string | null;
    transaction_type: string | null;
    credential_id: number | null;
    linked_bank_account_id: number | null;
    custom_bank_account_number: string | null;
    is_hidden: boolean | null;
    vendor_nickname: string | null;
}

export interface Totals {
    card_fee: number;
    account_fee: number;
    fx_fee: number;
    interest: number;
    total: number;
    interestReceived: number;
}

export type MonthTotals = { month: string } & Totals;

export interface FeeAccount extends Totals {
    key: string;
    vendor: string;
    accountNumber: string | null;
    transactionType: 'bank' | 'credit_card';
    nickname: string | null;
    months: MonthTotals[];
}

export interface FeeRow {
    identifier: string;
    vendor: string;
    accountKey: string;
    date: string;
    name: string;
    price: number;
    kind: Kind;
    amount: number;
    /** Set on a bank row that is the same fee as this card row; it is not summed. */
    duplicateOf: { identifier: string; vendor: string } | null;
}

export interface FeeReport {
    period: { from: string; to: string };
    totals: Totals;
    months: MonthTotals[];
    accounts: FeeAccount[];
    rows: FeeRow[];
    hiddenRowsExcluded: number;
}

export interface RowFilter {
    month?: string;
    accountKey?: string;
    kind?: Kind;
}

const DAY_MS = 86_400_000;

const dayNumber = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;

const isoDay = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** The 12 calendar months that end with the month of `today`, ascending. */
function periodMonths(today: string): string[] {
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7)) - 1;
    return Array.from({ length: 12 }, (_, i) =>
        new Date(Date.UTC(year, month - 11 + i, 1)).toISOString().slice(0, 7));
}

/** The dates the report needs from the database for a given day. */
export function readRange(today: string): { from: string; to: string } {
    const periodStart = `${periodMonths(today)[0]}-01`;
    return { from: isoDay(dayNumber(periodStart) - READ_AHEAD_DAYS), to: today };
}

const toAgorot = (shekels: number): number => Math.round(shekels * 100);

interface Candidate {
    source: FeeDbRow;
    kind: Kind;
    agorot: number;
}

const isBank = (row: FeeDbRow): boolean => row.transaction_type === 'bank';

const transactionType = (row: FeeDbRow) => (isBank(row) ? 'bank' : 'credit_card');

const accountKey = (row: FeeDbRow): string =>
    `${transactionType(row)}|${row.vendor}|${row.account_number ?? ''}`;

const rowKey = (row: FeeDbRow): string => JSON.stringify([row.identifier, row.vendor]);

const digits = (value: string | null): string => (value ?? '').replace(/\D/g, '');

/** Does what is recorded about the card allow this bank account to be its bank? */
function linkAllows(card: FeeDbRow, bank: FeeDbRow): boolean {
    if (card.linked_bank_account_id != null) {
        return card.linked_bank_account_id === bank.credential_id;
    }
    if (card.custom_bank_account_number) {
        const custom = digits(card.custom_bank_account_number);
        const actual = digits(bank.account_number);
        return custom !== '' && actual !== '' && (custom.endsWith(actual) || actual.endsWith(custom));
    }
    return true;
}

function dayDistance(bank: FeeDbRow, card: FeeDbRow): number {
    const bankDay = dayNumber(bank.date);
    return Math.min(...[card.date, card.processed_date]
        .filter((date): date is string => !!date)
        .map((date) => Math.abs(bankDay - dayNumber(date))));
}

/**
 * Pairs the bank row and the card row of one fee, one to one, closest first.
 * Returns the card row of every bank row that must not be counted again.
 */
function findDuplicates(candidates: Candidate[]): Map<string, FeeDbRow> {
    const banks = candidates.filter((c) => isBank(c.source));
    const cards = candidates.filter((c) => !isBank(c.source));

    const pairs = banks.flatMap((bank) => cards
        .filter((card) =>
            card.kind === bank.kind &&
            card.agorot === bank.agorot &&
            linkAllows(card.source, bank.source))
        .map((card) => ({
            bank: bank.source,
            card: card.source,
            distance: dayDistance(bank.source, card.source),
        }))
        .filter((pair) => pair.distance <= DUPLICATE_WINDOW_DAYS));

    pairs.sort((a, b) =>
        a.distance - b.distance ||
        a.card.date.localeCompare(b.card.date) ||
        a.card.identifier.localeCompare(b.card.identifier) ||
        a.bank.identifier.localeCompare(b.bank.identifier) ||
        a.card.vendor.localeCompare(b.card.vendor) ||
        a.bank.vendor.localeCompare(b.bank.vendor));

    const duplicates = new Map<string, FeeDbRow>();
    const usedCards = new Set<string>();
    for (const { bank, card } of pairs) {
        if (duplicates.has(rowKey(bank)) || usedCards.has(rowKey(card))) continue;
        duplicates.set(rowKey(bank), card);
        usedCards.add(rowKey(card));
    }
    return duplicates;
}

/** Sum of the rows that are counted (duplicates are not), in shekels. */
export function sumRows(rows: FeeRow[]): number {
    return rows.reduce((sum, row) => sum + (row.duplicateOf ? 0 : toAgorot(row.amount)), 0) / 100;
}

/** The rows behind a total. Without a `kind`: the four cost kinds. */
export function selectRows(rows: FeeRow[], { month, accountKey, kind }: RowFilter = {}): FeeRow[] {
    return rows.filter((row) =>
        (month === undefined || row.date.startsWith(month)) &&
        (accountKey === undefined || row.accountKey === accountKey) &&
        (kind === undefined ? row.kind !== 'interest_received' : row.kind === kind));
}

function totalsOf(rows: FeeRow[]): Totals {
    const of = (kind?: Kind) => sumRows(selectRows(rows, { kind }));
    return {
        card_fee: of('card_fee'),
        account_fee: of('account_fee'),
        fx_fee: of('fx_fee'),
        interest: of('interest'),
        total: of(),
        interestReceived: of('interest_received'),
    };
}

const monthlyTotals = (rows: FeeRow[], months: string[]): MonthTotals[] =>
    months.map((month) => ({ month, ...totalsOf(rows.filter((row) => row.date.startsWith(month))) }));

export function buildFeeReport(dbRows: FeeDbRow[], today: string): FeeReport {
    const months = periodMonths(today);
    const from = `${months[0]}-01`;
    const inPeriod = (row: FeeDbRow) => row.date >= from && row.date <= today;

    const matched: Candidate[] = dbRows.flatMap((source) => {
        const kind = classifyFee(source.name);
        return kind ? [{ source, kind, agorot: toAgorot(source.price) }] : [];
    });
    const visible = matched.filter((c) => !c.source.is_hidden);
    // Pair first and cut to the period afterwards, so a pair that straddles the
    // start of the period is not counted on both sides.
    const duplicates = findDuplicates(visible);

    const accountSources = new Map<string, FeeDbRow>();
    const rows: FeeRow[] = visible
        .filter((c) => inPeriod(c.source))
        .map(({ source, kind, agorot }) => {
            const key = accountKey(source);
            accountSources.set(key, source);
            const card = duplicates.get(rowKey(source));
            return {
                identifier: source.identifier,
                vendor: source.vendor,
                accountKey: key,
                date: source.date,
                name: source.name,
                price: source.price,
                kind,
                amount: (kind === 'interest_received' ? agorot : 0 - agorot) / 100,
                duplicateOf: card ? { identifier: card.identifier, vendor: card.vendor } : null,
            };
        })
        .sort((a, b) => b.date.localeCompare(a.date) || a.identifier.localeCompare(b.identifier));

    const accounts: FeeAccount[] = [...accountSources]
        .map(([key, source]) => {
            const own = rows.filter((row) => row.accountKey === key);
            return {
                key,
                vendor: source.vendor,
                accountNumber: source.account_number,
                transactionType: transactionType(source),
                nickname: source.vendor_nickname,
                months: monthlyTotals(own, months),
                ...totalsOf(own),
            } as const;
        })
        .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));

    return {
        period: { from, to: today },
        totals: totalsOf(rows),
        months: monthlyTotals(rows, months),
        accounts,
        rows,
        hiddenRowsExcluded: matched.filter((c) => c.source.is_hidden && inPeriod(c.source)).length,
    };
}
