import { describe, it, expect } from 'vitest';
import { findInternalMovements } from '../utils/internalMovements.js';
import { classifyFee } from '../utils/bankFees';

let next = 0;
const bank = (overrides: Record<string, any> = {}) => ({
    identifier: `b${++next}`, vendor: 'hapoalim', account_number: '1111', name: 'Demo movement',
    category: null as string | null, price: -1000, date: '2026-03-10', ...overrides
});
const total = (overrides: Record<string, any> = {}) => ({
    vendor: 'max', account_number: '5678', processed_date: '2026-03-10', total: -1000, ...overrides
});
const card = (linked_bank_account_id: number | null, overrides: Record<string, any> = {}) =>
    ({ vendor: 'max', account_number: '5678', linked_bank_account_id, ...overrides });

const skipped = (bankRows: any[], cardTotals: any[] = [], cards: any[] = [], linkedCredentialIds: number[] | null = null) => {
    const set = findInternalMovements({ bankRows, cardTotals, cards, linkedCredentialIds });
    return bankRows.filter(row => set.has(`${row.identifier}|${row.vendor}`));
};

describe('own transfers', () => {
    const out = () => bank({ name: 'העברה לחשבון' });
    const into = (overrides: Record<string, any> = {}) => bank({ account_number: '2222', price: 1000, ...overrides });

    it.each([
        ['by name', out(), into()],
        ['by a short name', bank({ name: "הע' מחשבון" }), into()],
        ['by category', bank({ category: 'העברות' }), into()],
        ['three days apart, between two banks', out(), into({ vendor: 'leumi', account_number: '1111', date: '2026-03-13' })]
    ])('skips both legs %s', (_label, a, b) => {
        expect(skipped([a, b])).toEqual([a, b]);
    });

    it.each([
        ['without transfer wording', bank(), into()],
        ['in the same account', out(), into({ account_number: '1111' })],
        ['four days apart', out(), into({ date: '2026-03-14' })],
        ['with different amounts', out(), into({ price: 1000.01 })]
    ])('keeps a pair %s', (_label, a, b) => {
        expect(skipped([a, b])).toEqual([]);
    });

    it('pairs one to one', () => {
        const first = out();
        const second = bank({ name: 'העברה', date: '2026-03-12' });
        const credit = into({ date: '2026-03-12' });
        expect(skipped([first, second, credit])).toEqual([second, credit]);
    });
});

describe('card bills', () => {
    it('skips a bill by amount, whatever its name', () => {
        const debit = bank({ price: -1000.5 });
        expect(skipped([debit], [total({ processed_date: '2026-03-15' })])).toEqual([debit]);
    });

    it.each([
        ['isracard', 'ישראכרט בע"מ'], ['isracard', 'ISRACARD'], ['amex', 'אמריקן אקספרס'],
        ['amex', 'American Express'], ['visaCal', 'חיוב כאל'], ['visaCal', 'CAL'],
        ['max', 'מקס איט פיננסים'], ['max', 'לאומי קארד'], ['max', 'MAX IT']
    ])('skips a bill of %s named %s, with a different amount', (vendor, name) => {
        const debit = bank({ name, price: -7000 });
        expect(skipped([debit], [total({ vendor })])).toEqual([debit]);
    });

    it.each([
        ['an issuer with no stored card rows', bank({ name: 'ישראכרט', price: -7000 }), [total()]],
        ['a person whose name holds an issuer name', bank({ name: 'מיכאל', price: -7000 }), [total({ vendor: 'visaCal' })]],
        ['a card fee, even with an equal total', bank({ name: 'דמי כרטיס ויזה', price: -1000 }), [total()]]
    ])('keeps %s', (_label, debit, totals) => {
        expect(skipped([debit], totals)).toEqual([]);
    });

    it('keeps the bill of an unlinked card only for the forecast', () => {
        const debit = bank();
        expect(skipped([debit], [total()], [card(null)], [1])).toEqual([]);
        expect(skipped([debit], [total()], [card(2)], [1])).toEqual([]);
        expect(skipped([debit], [total()], [card(1)], [1])).toEqual([debit]);
        expect(skipped([debit], [total()], [card(null)], null)).toEqual([debit]);
    });

    it.each([
        'דיינרס קלאב', 'לאומי דיינרס', 'לאומי ויזה', 'לאומי ויזה(יש)', 'ל.מאסטרקרד(יש)', 'ל.מאסטרקארד',
        'מסטרקרד', 'VISA 1234', 'Mastercard', 'DINERS club'
    ])('matches %s to a near total only', (name) => {
        const debit = bank({ name });
        expect(skipped([debit], [total({ total: -1002 })])).toEqual([debit]);
        expect(skipped([debit])).toEqual([]);
    });

    it.each([
        [1000, 1300, true], [1000, 1301, false], [5000, 5500, true], [5000, 5501, false]
    ])('for a brand debit of %i, a total of %i matches: %s', (debitAmount, totalAmount, matches) => {
        const debit = bank({ name: 'לאומי ויזה', price: -debitAmount });
        expect(skipped([debit], [total({ total: -totalAmount })])).toEqual(matches ? [debit] : []);
    });

    it.each([
        ['six days away', total({ total: -1100, processed_date: '2026-03-16' })],
        ['that is a net refund', total({ total: 100 })]
    ])('does not match a total %s', (_label, one) => {
        expect(skipped([bank({ name: 'לאומי ויזה', price: -100.5 - (one.total < 0 ? 900 : 0) })], [one])).toEqual([]);
    });

    it('gives two brand debits of one day two different cards', () => {
        const a = bank({ name: 'לאומי ויזה', price: -1000 });
        const b = bank({ name: 'דיינרס קלאב', price: -2000 });
        const totals = [total({ total: -1100 }), total({ account_number: '9999', total: -2100 })];
        expect(skipped([a, b], totals)).toEqual([a, b]);
        const near = bank({ name: 'לאומי ויזה', price: -1050 });
        expect(skipped([a, near], [total({ total: -1100 })])).toEqual([near]);
    });

    it.each([
        ['amount', bank({ price: -1000 })],
        ['issuer name', bank({ name: 'מקס איט', price: -1100 })]
    ])('does not use a total taken by %s again', (_label, first) => {
        const branded = bank({ name: 'לאומי ויזה', price: -1050 });
        expect(skipped([first, branded], [total()])).toEqual([first]);
    });

    it('never hides a fee', () => {
        expect(classifyFee('דמי כרטיס ויזה')).toBe('card_fee');
        const fees = [
            bank({ name: 'דמי כרטיס ויזה', price: -20 }),
            bank({ name: 'דמי כרטיס ל.מאסטרקרד(יש)', price: -20 }),
            bank({ name: 'עמלת ויזה', price: -20 })
        ];
        expect(skipped(fees, [total({ total: -100 })])).toEqual([]);
    });

    it('keeps a brand debit whose matched card is unlinked, only for the forecast', () => {
        const debit = bank({ name: 'לאומי ויזה' });
        expect(skipped([debit], [total({ total: -1100 })], [card(null)], [1])).toEqual([]);
        expect(skipped([debit], [total({ total: -1100 })], [card(null)], null)).toEqual([debit]);
    });

    describe('a series of one name and account', () => {
        const monthly = (name: string, overrides: Record<string, any> = {}) =>
            ['2026-01-10', '2026-02-10', '2026-03-10'].map(date => bank({ name, date, ...overrides }));
        const billed = (date: string) => total({ processed_date: date });

        it.each(['לאומי ויזה', 'מקס איט'])('leaves out earlier bills of %s when the latest is one', (name) => {
            const bills = monthly(name);
            expect(skipped(bills, [billed('2026-03-10')])).toEqual(bills);
        });

        it.each(['לאומי ויזה', 'מקס איט'])('keeps every bill of %s when the latest is not matched', (name) => {
            const bills = monthly(name);
            expect(skipped(bills, [billed('2026-01-10'), billed('2026-02-10')])).toEqual([]);
        });

        it('keeps every bill for the forecast when the latest is of an unlinked card', () => {
            const bills = monthly('לאומי ויזה');
            const totals = [billed('2026-01-10'), total({ account_number: '9999', processed_date: '2026-03-10' })];
            const cards = [card(1), card(null, { account_number: '9999' })];
            expect(skipped(bills, totals, cards, [1])).toEqual([]);
        });

        it('does not follow a match on amount alone', () => {
            const rents = monthly('Demo rent');
            expect(skipped(rents, [billed('2026-03-10')])).toEqual([rents[2]]);
        });

        const debit = (date: string, price = -1000) => bank({ name: 'לאומי ויזה', date, price });

        it('keeps the bills of a card not synced apart from those of a synced card', () => {
            const unsynced = [debit('2026-02-02', -4000), debit('2026-03-02', -4000)];
            const synced = [debit('2026-02-10', -900), debit('2026-03-10', -900)];
            const totals = [total({ processed_date: '2026-02-10', total: -900 }), total({ total: -900 })];
            expect(skipped([...unsynced, ...synced], totals)).toEqual(synced);
        });

        it('lets an unmatched debit in the middle of the month leave the bills of the 9th out', () => {
            const bills = [debit('2026-02-09'), debit('2026-03-09')];
            const other = debit('2026-03-15', -5000);
            expect(skipped([...bills, other], [billed('2026-03-09')])).toEqual(bills);
        });

        it.each([
            ['the 30th and the 2nd', '2026-01-30', '2026-03-02'],
            ['the 31st and the end of February', '2026-01-31', '2026-02-28'],
            ['days five apart', '2026-02-05', '2026-03-10'],
            ['the 28th and the 2nd of a 31 day month', '2026-03-28', '2026-05-02']
        ])('takes %s as about the same day', (_label, earlier, latest) => {
            const bills = [debit(earlier), debit(latest)];
            expect(skipped(bills, [billed(latest)])).toEqual(bills);
        });

        it.each([
            ['days six apart', '2026-02-04', '2026-03-10'],
            ['the 27th and the 3rd', '2026-01-27', '2026-03-03']
        ])('takes %s as another day', (_label, earlier, latest) => {
            const bills = [debit(earlier), debit(latest)];
            expect(skipped(bills, [billed(latest)])).toEqual([bills[1]]);
        });

        it('leaves another account and fees alone', () => {
            const latest = bank({ name: 'לאומי ויזה' });
            const elsewhere = bank({ name: 'לאומי ויזה', account_number: '2222', date: '2026-01-10' });
            const fee = bank({ name: 'דמי כרטיס ויזה', date: '2026-01-10' });
            expect(skipped([elsewhere, fee, latest], [billed('2026-03-10')])).toEqual([latest]);
        });
    });

    it('returns an empty set for empty inputs', () => {
        expect(findInternalMovements({ bankRows: [], cardTotals: [], cards: [] })).toEqual(new Set());
    });
});
