import { describe, it, expect } from 'vitest';
import { cardSpend, isCardVendor } from '../utils/cardSpend.js';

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
