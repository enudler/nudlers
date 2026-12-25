import { describe, it, expect } from 'vitest';
import { previousAmount, effectiveAmount } from '../pages/api/utils/amounts.js';

const amount = (chargedAmount: any, originalAmount: any, status = 'completed', vendor = 'max', description = 'Card Fee') =>
    effectiveAmount({ chargedAmount, originalAmount, status, description }, vendor);

describe('effectiveAmount', () => {
    it('keeps a completed charge of zero', () => {
        expect(amount(0, -20)).toBe(0);
        expect(Object.is(amount(-0, -20), 0)).toBe(true);
    });

    it('falls back to the original amount only when the charged one is missing', () => {
        for (const missing of [null, undefined, NaN]) expect(amount(missing, -20)).toBe(-20);
        expect(amount(undefined, undefined)).toBe(0);
        expect(amount(NaN, NaN)).toBe(0);
    });

    it('treats a pending zero as not known yet', () => {
        expect(amount(0, -20, 'pending')).toBe(-20);
        expect(amount(-20, -20, 'pending')).toBe(-20);
    });

    it('keeps refunds positive', () => {
        expect(amount(15, 15)).toBe(15);
    });
});

describe('previousAmount', () => {
    it('is what the old code stored', () => {
        expect(previousAmount({ chargedAmount: 0, originalAmount: -20 })).toBe(-20);
    });
});
