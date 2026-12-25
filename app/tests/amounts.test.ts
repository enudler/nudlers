import { describe, it, expect } from 'vitest';
import { CARRIED_CHARGE_NAME, isCarriedCharge, previousAmount, effectiveAmount } from '../pages/api/utils/amounts.js';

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

describe('carried charges', () => {
    it('counts an Isracard or Amex carried charge as zero', () => {
        for (const vendor of ['isracard', 'amex']) {
            expect(isCarriedCharge(vendor, `  ${CARRIED_CHARGE_NAME.replace(/ /g, '   ')} `)).toBe(true);
            expect(amount(-50, -50, 'completed', vendor, CARRIED_CHARGE_NAME)).toBe(0);
        }
    });

    it('leaves other companies and longer names alone', () => {
        expect(amount(-50, -50, 'completed', 'max', CARRIED_CHARGE_NAME)).toBe(-50);
        expect(amount(-50, -50, 'completed', 'isracard', `${CARRIED_CHARGE_NAME} חנות`)).toBe(-50);
    });
});
