import { describe, it, expect, vi } from 'vitest';

// The vendor lists in utils/constants.js are deliberately NOT mocked: which
// branch each bank falls into is what these tests check.
vi.mock('../pages/api/db', () => ({
    getDB: vi.fn()
}));

vi.mock('../utils/logger.js', () => ({
    default: {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn()
    }
}));

vi.mock('israeli-bank-scrapers', () => ({
    createScraper: vi.fn()
}));

vi.mock('../scrapers/core.js', () => ({
    RATE_LIMITED_VENDORS: [],
    getChromePath: vi.fn(),
    getScraperOptions: vi.fn(),
    getPreparePage: vi.fn(),
    sleep: vi.fn()
}));

vi.mock('../pages/api/utils/transactionUtils.js', () => ({
    generateTransactionIdentifier: vi.fn()
}));

import { prepareCredentials, validateCredentials } from '../pages/api/utils/scraperUtils';

// Login field names follow israeli-bank-scrapers 6.13.3 (lib/definitions.js).
const USERNAME_BANKS = ['leumi', 'mizrahi', 'union', 'yahav', 'beinleumi', 'massad', 'pagi', 'otsarHahayal'];
const ID_BANKS = ['discount', 'mercantile'];
const BEINLEUMI_GROUP = ['beinleumi', 'massad', 'pagi', 'otsarHahayal'];

describe('bank login fields', () => {
    describe.each(USERNAME_BANKS)('%s', (vendor) => {
        it('receives an ID sent as credentials.id as the username', () => {
            const result = prepareCredentials(vendor, { id: 'login', password: 'p' });

            expect(result.username).toBe('login');
            expect(result.password).toBe('p');
            expect(() => validateCredentials(result, vendor)).not.toThrow();
        });

        it('sends a saved account (sync-all shape) as before: username wins over id', () => {
            const result = prepareCredentials(vendor, {
                username: 'u',
                password: 'p',
                id: 'other',
                card6Digits: null,
                bank_account_number: '123'
            });

            expect(result).toEqual({ username: 'u', password: 'p', bank_account_number: '123' });
        });

        it('sends a saved account (single-sync shape) as before', () => {
            const saved = BEINLEUMI_GROUP.includes(vendor)
                ? { username: 'u', password: 'p' }
                : { username: 'u', password: 'p', num: '123' };

            expect(prepareCredentials(vendor, saved)).toEqual(saved);
        });
    });

    describe.each(ID_BANKS)('%s', (vendor) => {
        it.each([
            ['form or API', { id: 'login', password: 'p', bankAccountNumber: '123' }, '123'],
            ['sync-all and background', { username: 'login', password: 'p', id: null, card6Digits: null, bank_account_number: '123' }, '123'],
            ['no account number', { id: 'login', password: 'p' }, '']
        ])('receives id, password and num (%s)', (_shape, raw, num) => {
            const result = prepareCredentials(vendor, raw);

            expect(result.id).toBe('login');
            expect(result.password).toBe('p');
            expect(result.num).toBe(num);
            expect(() => validateCredentials(result, vendor)).not.toThrow();
        });
    });

    it('maps the Discount single-sync shape to id', () => {
        const result = prepareCredentials('discount', { username: 'login', password: 'p', num: '123' });

        expect(result).toMatchObject({ id: 'login', password: 'p', num: '123' });
    });

    it('maps the Mercantile single-sync shape and drops card6Digits', () => {
        const result = prepareCredentials('mercantile', { id: 'login', card6Digits: '', password: 'p' });

        expect(result).toMatchObject({ id: 'login', password: 'p', num: '' });
        expect(result).not.toHaveProperty('card6Digits');
    });

    it('still maps a saved Hapoalim username to userCode', () => {
        const result = prepareCredentials('hapoalim', { username: 'u', password: 'p', id: 'other' });

        expect(result.userCode).toBe('u');
    });

    describe.each(['leumi', 'discount'])('%s with incomplete credentials', (vendor) => {
        it.each([
            ['empty login', { username: '', id: '', password: 'p' }],
            ['null login', { username: null, id: null, password: 'p' }],
            ['missing password', { id: 'login' }]
        ])('fails validation: %s', (_case, raw) => {
            const result = prepareCredentials(vendor, raw);

            expect(() => validateCredentials(result, vendor)).toThrow(/username and password are required/);
        });
    });
});
