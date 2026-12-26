import { describe, it, expect } from 'vitest';
import { isCardBillPayment, billVendorsOf, matchCardBills, PAYMENT_NAME_PATTERN } from '../utils/cardBillPayments.js';
import { CARRIED_CHARGE_NAME } from '../pages/api/utils/amounts.js';
import { addDays } from './helpers/dedup';

const NAME = 'ישראכרט גביה';
const DAY = '2026-03-10';
const TODAY = '2026-04-30';
let next = 0;

/** A Cal row that pays a bill. */
const pay = (amount = 1000, extra: Record<string, any> = {}) => ({
    identifier: `c${++next}`, vendor: 'visaCal', account_number: '1234', name: NAME, date: DAY,
    price: -amount, original_amount: -amount, original_currency: 'ILS', installments_total: null,
    status: 'completed', bill_settled_at: null, ...extra
});
/** A stored purchase of the other company. */
const bought = (amount = 1000, extra: Record<string, any> = {}) => ({
    vendor: 'isracard', account_number: '5678', name: 'Demo shop', processed_date: DAY,
    price: -amount, original_amount: -amount, status: 'completed', ...extra
});
const match = (rows: any[], bills: any[]) => matchCardBills({ rows, bills, today: TODAY });
const prices = (rows: any[], bills: any[]) => match(rows, bills).map(found => found.price);

describe('names', () => {
    it.each([
        ['ישראכרט גביה', ['isracard', 'amex']], ['ישראכרט גבייה', ['isracard', 'amex']],
        ['אמריקן אקספרס גביה', ['amex']], ['אמריקן אקספרס גבייה', ['amex']],
        ['מקס גביה', ['max']], ['מקס גבייה', ['max']], ['מקס איט גביה', ['max']], ['מקס איט גבייה', ['max']],
        ['לאומי קארד גביה', ['max']], ['לאומי קארד גבייה', ['max']]
    ])('%s pays a bill, also with extra spaces', (name, vendors) => {
        const spaced = `  ${name.replace(/ /g, '   ')} `;
        expect(billVendorsOf(spaced)).toEqual(vendors);
        expect(isCardBillPayment('visaCal', spaced)).toBe(true);
        expect(new RegExp(PAYMENT_NAME_PATTERN).test(spaced)).toBe(true);
    });

    it.each(['ישראכרט', 'ביטוח ישראכרט גביה', 'ישראכרט גביה בדיקה', 'מקס סטוק'])('%s does not', (name) => {
        expect(isCardBillPayment('visaCal', name)).toBe(false);
        expect(new RegExp(PAYMENT_NAME_PATTERN).test(name)).toBe(false);
    });

    it.each([
        ['on another card company', { vendor: 'max' }],
        ['in a foreign currency', { original_currency: 'USD' }],
        ['in installments', { installments_total: 3 }],
        ['without a sent amount', { original_amount: null }],
        ['that is pending', { status: 'pending' }]
    ])('leaves a row %s', (_label, extra) => {
        expect(match([pay(1000, extra)], [bought()])).toEqual([]);
    });
});

describe('matching', () => {
    it('writes nothing for empty input', () => {
        expect(match([], [])).toEqual([]);
        expect(match([pay()], [])).toEqual([]);
        expect(match([], [bought()])).toEqual([]);
    });

    it('counts 0 for an exact bill, never minus zero', () => {
        const [found] = match([pay()], [bought(600), bought(400)]);
        expect(Object.is(found.price, 0)).toBe(true);
    });

    it.each([
        ['10% on a small bill', 200, 220, [-20]],
        ['just over 10%', 200, 220.01, []],
        ['100 on a large bill', 5000, 5100, [-100]],
        ['just over 100', 5000, 5100.01, []],
        ['a row below the bill', 1000, 999.99, []],
        ['agorot', 1000.1, 1000.3, [-0.2]]
    ])('allows a fee of %s', (_label, bill, row, expected) => {
        expect(prices([pay(row)], [bought(bill)])).toEqual(expected);
    });

    it.each([[-25, 1], [-26, 0], [5, 1], [6, 0]])('takes a bill %i days from the row: %i', (offset, count) => {
        expect(match([pay()], [bought(1000, { processed_date: addDays(DAY, offset) })])).toHaveLength(count);
    });

    it('ignores future and pending bill rows', () => {
        expect(matchCardBills({ rows: [pay()], bills: [bought()], today: '2026-03-09' })).toEqual([]);
        expect(match([pay()], [bought(1000, { status: 'pending' })])).toEqual([]);
    });

    it('takes one card or all cards of a company, and each only once', () => {
        const cards = [bought(600), bought(400, { account_number: '9999' })];
        expect(prices([pay(600)], cards)).toEqual([0]);
        expect(prices([pay(1000)], cards)).toEqual([0]);
        // The combined bill blocks its cards.
        expect(match([pay(1000), pay(600)], cards)).toHaveLength(1);
        expect(match([pay(600), pay(400)], cards)).toHaveLength(2);
        expect(match([pay(), pay()], [bought()])).toHaveLength(1);
    });

    it('takes the nearer of two equal bills', () => {
        const rows = [pay(1000, { date: '2026-03-12' }), pay(1000, { date: '2026-02-12' })];
        const bills = [bought(1000, { processed_date: '2026-02-10' }), bought()];
        expect(match(rows, bills).map(found => found.row.date).sort()).toEqual(['2026-02-12', '2026-03-12']);
    });

    it('lets a settled or corrected row keep its bill', () => {
        for (const extra of [{ price: 0, bill_settled_at: '2026-03-11' }, { price: 0 }]) {
            expect(match([pay(1000, extra), pay()], [bought()])).toEqual([]);
        }
        // Typed back to the full amount: it claims nothing and is not settled again.
        const restored = pay(1000, { bill_settled_at: '2026-03-11' });
        const other = pay();
        expect(match([restored, other], [bought()]).map(found => found.row)).toEqual([other]);
    });

    it('counts a carried charge in the bill, not a waived fee, and lets a refund lower it', () => {
        const carried = bought(300, { name: CARRIED_CHARGE_NAME, price: 0 });
        expect(prices([pay()], [bought(700), carried])).toEqual([0]);
        const waived = bought(50, { price: 0 });
        expect(prices([pay()], [bought(), waived])).toEqual([0]);
        expect(prices([pay()], [bought(1100), bought(100, { price: 100 })])).toEqual([0]);
    });
});

describe('reversals', () => {
    const credit = (amount = 1000, extra: Record<string, any> = {}) =>
        pay(amount, { price: amount, date: addDays(DAY, 3), ...extra });

    it.each([[1000, 0], [1010, 10]])('of a charge of %i counts %i the other way', (amount, expected) => {
        const reversal = credit(amount);
        const found = match([pay(amount), reversal], [bought()]);
        expect(found.find(item => item.row === reversal)?.price).toBe(expected);
    });

    it('takes an original amount of the other sign', () => {
        expect(prices([pay(), credit(1000, { original_amount: -1000 })], [bought()])).toEqual([0, 0]);
    });

    it('leaves a pair without a settled charge', () => {
        expect(match([pay(), credit()], [])).toEqual([]);
    });

    it('serves one reversal per charge', () => {
        const charge = pay(1000, { price: -10, bill_settled_at: '2026-03-11' });
        expect(match([charge, credit(), credit()], [])).toHaveLength(1);
        const done = credit(1000, { price: 10, bill_settled_at: '2026-03-14' });
        expect(match([charge, done, credit()], [])).toEqual([]);
    });

    it.each([
        ['before the charge', { date: addDays(DAY, -1) }],
        ['too long after it', { date: addDays(DAY, 26) }],
        ['on another card', { account_number: '4321' }]
    ])('is not one %s', (_label, extra) => {
        expect(match([pay(1000, { price: 0 }), credit(1000, extra)], [])).toEqual([]);
    });
});
