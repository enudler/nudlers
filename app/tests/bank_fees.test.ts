import { describe, it, expect } from 'vitest';
import { buildFeeReport, classifyFee, readRange, selectRows, sumRows } from '../utils/bankFees';
import type { FeeDbRow, FeeReport, Kind } from '../utils/bankFees';
import en from '../i18n/locales/en/views.json';
import he from '../i18n/locales/he/views.json';

// All rows, names, accounts and amounts here are made up.

const TODAY = '2026-03-15';

let nextId = 0;

function row(overrides: Partial<FeeDbRow> = {}): FeeDbRow {
    return {
        identifier: `id-${++nextId}`,
        vendor: 'max',
        name: 'דמי כרטיס',
        price: -20,
        date: '2026-02-10',
        processed_date: null,
        account_number: '1111',
        transaction_type: 'credit_card',
        credential_id: 1,
        linked_bank_account_id: null,
        custom_bank_account_number: null,
        is_hidden: false,
        vendor_nickname: null,
        ...overrides,
    };
}

const bankRow = (overrides: Partial<FeeDbRow> = {}) => row({
    vendor: 'hapoalim',
    account_number: '12-345-678901',
    transaction_type: 'bank',
    credential_id: 7,
    ...overrides,
});

const build = (rows: FeeDbRow[]) => buildFeeReport(rows, TODAY);

const flagged = (report: FeeReport) => report.rows.filter((r) => r.duplicateOf).map((r) => r.identifier);

describe('classifyFee', () => {
    it.each<[string, Kind]>([
        ['דמי כרטיס', 'card_fee'],
        ['דמי כרטיס הנחה', 'card_fee'],
        ['לאומי - דמי כרטיס', 'card_fee'],
        ['בנק הפועלים - דמי כרטיס', 'card_fee'],
        ['מזרחי טפחות - דמי כרטיס', 'card_fee'],
        ['ONE ZERO - דמי כרטיס', 'card_fee'],
        ['עמלת עסקאות מט"ח', 'fx_fee'],
        ['עמלת עסקאות מט״ח', 'fx_fee'],
        ["עמלת עסקאות מט''ח", 'fx_fee'],
        ['עמל.ערוץ', 'account_fee'],
        ['עמל.ערוץ ישיר', 'account_fee'],
        ['דמי ניהול', 'account_fee'],
        ['דמי ניהול חשבון', 'account_fee'],
        ['ריבית חובה', 'interest'],
        ['ריבית מפקדון', 'interest_received'],
        ['  דמי    כרטיס  ', 'card_fee'],
        ['לאומי – דמי כרטיס', 'card_fee'],
        ['דמי ניהול 03/26', 'account_fee'],
        ['ריבית חובה 31.2025', 'interest'],
        // Spellings of a bank's name, with any spacing around the dash.
        ['פועלים - דמי כרטיס', 'card_fee'],
        ['בינלאומי - דמי כרטיס', 'card_fee'],
        ['בנק מזרחי-טפחות - דמי כרטיס', 'card_fee'],
        ['בנק לאומי לישראל - דמי כרטיס', 'card_fee'],
        ['לאומי-דמי כרטיס', 'card_fee'],
        ['פועלים- דמי כרטיס', 'card_fee'],
        ['בנק לאומי-דמי כרטיס', 'card_fee'],
        ['לאומי -דמי כרטיס', 'card_fee'],
        // A bank and a card brand, possibly cut short, or the issue fee, after the wording.
        ['דמי כרטיס בנק הפועלים מסטר', 'card_fee'],
        ['דמי כרטיס פועלים', 'card_fee'],
        ['דמי כרטיס לאומי ויזה', 'card_fee'],
        ['דמי כרטיס ויזה', 'card_fee'],
        ['דמי כרטיס מאסטרקרד', 'card_fee'],
        ['דמי כרטיס /הנפקה', 'card_fee'],
        ['עמל.ערוץ יש  8', 'account_fee'],
    ])('recognises %s', (name, kind) => {
        expect(classifyFee(name)).toBe(kind);
    });

    // Shops and near misses: a fee word inside a longer name is not a fee.
    it.each([
        'דמי כרטיסים לדוגמה',
        'מסעדת דמי כרטיס',
        'דמי ניהול בע"מ',
        'א.ב דמי ניהול ואחזקה',
        'ריבית חובה קפה',
        'קפה הדוגמה - דמי כרטיס',
        'עמל.ערוץ הספורט',
        'עמל.ערוץ יש 8 לדוגמה',
        'דמי כרטיס מסטר',
        'דמי כרטיס בנק הפועלים מסעדה',
        'דמי כרטיס לאומי ויזה לדוגמה',
        'דמי כרטיס /הנפקה לדוגמה',
        'קפה פועלים-דמי כרטיס',
        // Buying currency is not a fee.
        'מטח-קניה',
        'מטח-מכירה',
        'הזמנת מטח מראש',
        'דמי',
        '',
        null,
        undefined,
    ])('does not count %s', (name) => {
        expect(classifyFee(name)).toBeNull();
    });
});

describe('signs and totals', () => {
    it('subtracts a discount from the fee', () => {
        const report = build([row(), row({ name: 'דמי כרטיס הנחה', price: 15 })]);
        expect(report.totals.card_fee).toBe(5);
        expect(report.totals.total).toBe(5);
    });

    it('gives a negative total for a discount alone', () => {
        expect(build([row({ name: 'דמי כרטיס הנחה', price: 15 })]).totals.total).toBe(-15);
    });

    it('keeps received interest out of the total', () => {
        const received = build([row({ name: 'ריבית מפקדון', price: 8 })]);
        expect(received.totals).toMatchObject({ interestReceived: 8, total: 0, interest: 0 });
        const reversed = build([
            row({ name: 'ריבית מפקדון', price: 8 }),
            row({ name: 'ריבית מפקדון', price: -3 }),
        ]);
        expect(reversed.totals).toMatchObject({ interestReceived: 5, total: 0 });
    });

    it('counts paid interest as a cost', () => {
        expect(build([row({ name: 'ריבית חובה', price: -12 })]).totals).toMatchObject({ interest: 12, total: 12 });
    });

    it('sums in agorot', () => {
        expect(build([row({ price: -0.1 }), row({ price: -0.2 })]).totals.total).toBe(0.3);
    });

    it('covers the current month and the 11 before it, across the year', () => {
        const report = build([
            row({ identifier: 'first', date: '2025-04-01', price: -1 }),
            row({ identifier: 'before', date: '2025-03-31', price: -2 }),
            row({ identifier: 'last', date: TODAY, price: -4 }),
            row({ identifier: 'future', date: '2026-03-16', price: -8 }),
        ]);
        expect(report.period).toEqual({ from: '2025-04-01', to: TODAY });
        expect(report.months.map((m) => m.month)).toEqual([
            '2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09',
            '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03',
        ]);
        expect(report.rows.map((r) => r.identifier)).toEqual(['last', 'first']);
        expect(report.totals.total).toBe(5);
        expect(report.months[1].total).toBe(0);
        expect(readRange(TODAY)).toEqual({ from: '2025-02-20', to: TODAY });
    });

    it('returns 12 empty months when there are no rows', () => {
        const report = build([]);
        expect(report.months).toHaveLength(12);
        expect(report.months.every((m) => m.total === 0 && m.interestReceived === 0)).toBe(true);
        expect(report.accounts).toEqual([]);
        expect(report.rows).toEqual([]);
    });

    it('agrees between totals, months, accounts and the selected rows', () => {
        const report = build([
            row({ date: '2025-06-02', price: -19.9 }),
            row({ date: '2025-06-03', name: 'עמלת עסקאות מט"ח', price: -3.3 }),
            row({ date: '2026-01-05', name: 'ריבית חובה', price: -12.45, account_number: '2222' }),
            bankRow({ date: '2026-01-07', name: 'דמי ניהול', price: -25 }),
            bankRow({ date: '2026-02-07', name: 'ריבית מפקדון', price: 4.5 }),
            bankRow({ date: '2026-02-10', price: -20 }),
            row({ date: '2026-02-10' }),
        ]);
        const fields = ['card_fee', 'account_fee', 'fx_fee', 'interest', 'total', 'interestReceived'] as const;
        const kinds: Record<(typeof fields)[number], Kind | undefined> = {
            card_fee: 'card_fee', account_fee: 'account_fee', fx_fee: 'fx_fee',
            interest: 'interest', total: undefined, interestReceived: 'interest_received',
        };
        for (const field of fields) {
            const kind = kinds[field];
            expect(sumRows(selectRows(report.rows, { kind }))).toBe(report.totals[field]);
            for (const scope of [{ accountKey: undefined, ...report }, ...report.accounts.map((a) => ({ accountKey: a.key, ...a }))]) {
                for (const month of scope.months) {
                    const selected = selectRows(report.rows, { month: month.month, accountKey: scope.accountKey, kind });
                    expect(sumRows(selected)).toBe(month[field]);
                }
            }
            const perAccount = report.accounts.reduce((sum, a) => sum + Math.round(a[field] * 100), 0);
            expect(perAccount / 100).toBe(report.totals[field]);
        }
        expect(report.totals.total).toBe(80.65);
        const totals = report.accounts.map((a) => a.total);
        expect(totals).toEqual([...totals].sort((a, b) => b - a));
    });
});

describe('the same fee on a card and in the bank', () => {
    it.each(['2026-02-10', '2026-02-13', '2026-02-07'])('is counted once, under the card (bank %s)', (date) => {
        const card = row({ linked_bank_account_id: 7 });
        const bank = bankRow({ date });
        const report = build([bank, card]);
        expect(report.totals.total).toBe(20);
        expect(flagged(report)).toEqual([bank.identifier]);
        expect(report.rows.find((r) => r.duplicateOf)?.duplicateOf).toEqual({ identifier: card.identifier, vendor: 'max' });
        expect(report.accounts.map((a) => [a.transactionType, a.total])).toEqual([['credit_card', 20], ['bank', 0]]);
    });

    it('matches through the processed date', () => {
        const report = build([row({ date: '2026-01-20', processed_date: '2026-02-10' }), bankRow({ date: '2026-02-11' })]);
        expect(flagged(report)).toHaveLength(1);
        expect(report.months.find((m) => m.month === '2026-01')?.total).toBe(20);
        expect(report.months.find((m) => m.month === '2026-02')?.total).toBe(0);
    });

    it('pairs an unlinked card, and a matching custom account number', () => {
        expect(flagged(build([row(), bankRow()]))).toHaveLength(1);
        expect(flagged(build([row({ custom_bank_account_number: '678901' }), bankRow()]))).toHaveLength(1);
    });

    it.each<[string, FeeDbRow, FeeDbRow]>([
        ['4 days apart', row(), bankRow({ date: '2026-02-14' })],
        ['different amount', row(), bankRow({ price: -20.01 })],
        ['opposite sign', row(), bankRow({ price: 20 })],
        ['different kind', row(), bankRow({ name: 'דמי ניהול' })],
        ['card linked to another bank', row({ linked_bank_account_id: 8 }), bankRow()],
        ['custom number mismatch', row({ custom_bank_account_number: '999999' }), bankRow()],
        ['two card rows', row(), row({ account_number: '2222' })],
        ['two bank rows', bankRow(), bankRow()],
    ])('does not pair: %s', (_, a, b) => {
        expect(flagged(build([a, b]))).toEqual([]);
    });

    it('drops only the closest of two bank rows, whatever the order', () => {
        const card = row();
        const far = bankRow({ date: '2026-02-12' });
        const near = bankRow({ date: '2026-02-11' });
        for (const rows of [[card, far, near], [near, far, card], [far, card, near]]) {
            const report = build(rows);
            expect(flagged(report)).toEqual([near.identifier]);
            expect(report.totals.total).toBe(40);
        }
    });

    it('counts a fee and its discount once when both sides have them', () => {
        const discount = { name: 'דמי כרטיס הנחה', price: 15 };
        const report = build([row(), row(discount), bankRow(), bankRow(discount)]);
        expect(report.totals.total).toBe(5);
        expect(flagged(report)).toHaveLength(2);
    });

    it('never counts a pair twice across the start of the period', () => {
        const cardBefore = build([row({ date: '2025-03-31' }), bankRow({ date: '2025-04-01' })]);
        expect(cardBefore.totals.total).toBe(0);
        const cardInside = build([row({ date: '2025-04-01' }), bankRow({ date: '2025-03-31' })]);
        expect(cardInside.totals.total).toBe(20);
    });
});

describe('hidden accounts', () => {
    it('leaves their rows out before pairing and counts them', () => {
        const report = build([
            row({ is_hidden: true }),
            row({ is_hidden: true, date: '2025-03-01' }),
            row({ is_hidden: true, name: 'חנות לדוגמה' }),
            bankRow(),
        ]);
        expect(report.hiddenRowsExcluded).toBe(1);
        expect(report.totals.total).toBe(20);
        expect(flagged(report)).toEqual([]);
    });
});

describe('fee report strings', () => {
    const keys = (value: object, prefix = ''): string[] => Object.entries(value).flatMap(([key, child]) =>
        typeof child === 'string' ? (child.trim() ? [prefix + key] : []) : keys(child, `${prefix}${key}.`));

    it('has the same non-empty keys in English and Hebrew', () => {
        expect(keys(en.feeReport).length).toBeGreaterThan(0);
        expect(keys(he.feeReport).sort()).toEqual(keys(en.feeReport).sort());
    });
});
