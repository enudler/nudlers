import { describe, it, expect } from 'vitest';
import { isTrustedVendor, getProviderId, direction, pickBusinessMatch } from '../pages/api/utils/providerIdentity.js';

describe('getProviderId', () => {
    it.each([
        ['visaCal', ' 123456 ', '123456'],
        ['max', '74000001', '74000001'],
        ['max', '74000001_3', '74000001'],
        ['isracard', 1234567, '1234567'],
        ['amex', '1234567', '1234567'],
        ['onezero', 'mv-1-2', 'mv-1-2']
    ])('trusts %s reference %j', (vendor, raw, expected) => {
        expect(getProviderId(vendor, 'completed', raw)).toBe(expected);
        expect(getProviderId(vendor, undefined, raw)).toBe(expected);
    });

    it.each([undefined, null, '', '  ', NaN, 'NaN', 0, '0', 'null', 'undefined_3'])('rejects %j', (raw) => {
        for (const vendor of ['visaCal', 'max', 'isracard', 'amex', 'onezero']) {
            expect(getProviderId(vendor, 'completed', raw)).toBeNull();
        }
    });

    it.each([
        ['isracard', '012'], ['isracard', '-5'], ['amex', 'abc'], ['max', 'a-b'], ['max', '12_x']
    ])('rejects the malformed %s reference %j', (vendor, raw) => {
        expect(getProviderId(vendor, 'completed', raw)).toBeNull();
    });

    it('rejects pending transactions', () => {
        expect(getProviderId('visaCal', 'pending', '123')).toBeNull();
    });

    it.each(['hapoalim', 'leumi', 'discount', 'mercantile', 'mizrahi', 'beinleumi', 'massad', 'pagi',
        'otsarHahayal', 'union', 'yahav', 'oneZero', 'unknown'])('does not trust %s', (vendor) => {
        expect(isTrustedVendor(vendor)).toBe(false);
        expect(getProviderId(vendor, 'completed', '123')).toBeNull();
    });
});

describe('direction', () => {
    it('prefers the charged amount, and takes 0 as a value', () => {
        expect(direction(-10, 10)).toBe(1);
        expect(direction(-10, 0)).toBe(0);
        expect(direction(-10, undefined)).toBe(-1);
        expect(direction(-10, NaN)).toBe(-1);
        expect(direction(0, 10)).toBe(1);
        expect(direction(undefined, undefined)).toBe(0);
    });
});

describe('pickBusinessMatch', () => {
    const row = (provider_id: string | null | undefined, price = -25) => ({ provider_id, price, original_amount: price });
    const legacy = row(null);
    const unclaimed = row('');
    const equal = row('A');
    const different = row('B');

    it('returns null for no rows', () => {
        expect(pickBusinessMatch([], 'A', -1)).toBeNull();
        expect(pickBusinessMatch([], null, -1)).toBeNull();
    });

    it('returns the first row without a trusted reference, whatever it holds', () => {
        for (const first of [legacy, unclaimed, equal, different, row('A', 25)]) {
            expect(pickBusinessMatch([first, legacy], null, -1)).toBe(first);
        }
    });

    it('matches a legacy row in either direction', () => {
        expect(pickBusinessMatch([legacy], 'A', -1)).toBe(legacy);
        expect(pickBusinessMatch([legacy], 'A', 1)).toBe(legacy);
        expect(pickBusinessMatch([row(undefined)], 'A', 1)).not.toBeNull();
    });

    it('drops other references and the opposite direction', () => {
        expect(pickBusinessMatch([different], 'A', -1)).toBeNull();
        expect(pickBusinessMatch([equal], 'A', 1)).toBeNull();
        expect(pickBusinessMatch([unclaimed], 'A', 1)).toBeNull();
    });

    it('treats an unknown direction as compatible', () => {
        expect(pickBusinessMatch([equal], 'A', 0)).toBe(equal);
        expect(pickBusinessMatch([row('A', 0)], 'A', 1)).not.toBeNull();
    });

    it('prefers the same reference, then an unclaimed row, then a legacy row', () => {
        expect(pickBusinessMatch([legacy, unclaimed, different, equal], 'A', -1)).toBe(equal);
        expect(pickBusinessMatch([legacy, different, unclaimed], 'A', -1)).toBe(unclaimed);
        expect(pickBusinessMatch([different, legacy], 'A', -1)).toBe(legacy);
    });
});
