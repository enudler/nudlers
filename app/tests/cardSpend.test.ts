import { describe, it, expect } from 'vitest';
import { cardSpend, isCardVendor, isSpendRow } from '../utils/cardSpend.js';

describe('cardSpend', () => {
    it('counts card rows only and lets refunds lower the total', () => {
        expect(cardSpend([
            { vendor: 'max', price: -100 },
            { vendor: 'visaCal', price: '-50.5' },
            { vendor: 'amex', price: 30 },
            { vendor: 'hapoalim', price: -999 },
            { vendor: 'manual_cash', price: -10 },
            { price: -5 }
        ])).toBe(120.5);
    });

    it('counts manual expenses, never manual income', () => {
        const rows = [
            { vendor: 'max', price: -100 },
            { vendor: 'max', price: 30 },
            { vendor: 'manual', price: '-50' },
            { vendor: 'manual', price: 500 },
            { vendor: 'hapoalim', price: -1000 }
        ];
        expect(cardSpend(rows)).toBe(120);
        expect(rows.map(isSpendRow)).toEqual([true, true, true, false, false]);
    });

    it('keeps a net refund negative and is 0 for no rows', () => {
        expect(cardSpend([{ vendor: 'isracard', price: 40 }])).toBe(-40);
        expect(Object.is(cardSpend([]), 0)).toBe(true);
    });

    it('knows the card companies', () => {
        expect(isCardVendor('isracard')).toBe(true);
        expect(isCardVendor('leumi')).toBe(false);
        expect(isCardVendor(null)).toBe(false);
    });
});
