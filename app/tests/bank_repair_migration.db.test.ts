import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));

import { BANK_VENDORS } from '../utils/constants.js';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { seed, allRows } from './helpers/dedup';

const MIGRATION = '019_repair_bank_rows.sql';
let db: TestDatabase;

beforeAll(async () => {
    db = await createTestDatabase();
    await applyMigrations(db.client, file => file < MIGRATION);
}, 90000);

afterAll(async () => { await db?.close(); });

/** identifier, date, processed_date, type before, processed_date after */
const BANK_CASES: [string, string, string, string | null, string][] = [
    ['shifted', '2025-03-15', '2025-04-09', 'credit_card', '2025-03-15'],
    ['shifted-on-10', '2025-03-10', '2025-04-09', 'credit_card', '2025-03-10'],
    ['new-year', '2025-12-20', '2026-01-09', 'credit_card', '2025-12-20'],
    ['early-day', '2025-03-09', '2025-04-09', 'credit_card', '2025-04-09'],
    ['eighth', '2025-03-15', '2025-04-08', 'credit_card', '2025-04-08'],
    ['tenth', '2025-03-15', '2025-04-10', 'credit_card', '2025-04-10'],
    ['value-date', '2025-03-15', '2025-03-17', 'credit_card', '2025-03-17'],
    ['already-bank', '2025-03-15', '2025-04-09', 'bank', '2025-04-09'],
    ['no-type', '2025-03-15', '2025-04-09', null, '2025-04-09']
];

describe(MIGRATION, () => {
    it('types bank rows by vendor, restores only shifted billing dates, and runs twice', async () => {
        const c = db.client;
        for (const [identifier, date, processed_date, transaction_type] of BANK_CASES) {
            await seed(c, { vendor: 'hapoalim', identifier, name: identifier, date, processed_date, transaction_type });
        }
        const shifted = { date: '2025-03-15', processed_date: '2025-04-09', transaction_type: 'credit_card' };
        for (const [i, vendor] of BANK_VENDORS.entries()) {
            await seed(c, { ...shifted, vendor, identifier: 'by-vendor', name: `row ${i}` });
        }
        const others = ['visaCal', 'max', 'isracard', 'amex', 'manual_cash'];
        for (const vendor of others) await seed(c, { ...shifted, vendor, identifier: 'other' });
        const untouched = async () => (await allRows(c)).filter(row => others.includes(row.vendor));
        const before = await untouched();

        await applyMigrations(c, file => file === MIGRATION);
        const once = await allRows(c);
        await applyMigrations(c, file => file === MIGRATION);

        expect(await allRows(c)).toEqual(once);
        expect(await untouched()).toEqual(before);
        const read = async (where: string) => (await c.query(
            `SELECT identifier, vendor, transaction_type AS type, processed_date::text AS billed
             FROM transactions WHERE ${where}`)).rows;
        const cases = await read("vendor = 'hapoalim' AND identifier <> 'by-vendor'");
        expect(Object.fromEntries(cases.map(row => [row.identifier, [row.type, row.billed]])))
            .toEqual(Object.fromEntries(BANK_CASES.map(([id, , , , billed]) => [id, ['bank', billed]])));
        const byVendor = await read("identifier = 'by-vendor'");
        expect(byVendor).toHaveLength(BANK_VENDORS.length);
        expect(byVendor.filter(row => row.type !== 'bank' || row.billed !== '2025-03-15')).toEqual([]);
    });

    /** identifier, vendor, date, processed_date before and after */
    type DayCase = [string, string, string, string, string];
    // Every vendor keeps the old nightly sync's day, 10.
    const NIGHTLY: DayCase[] = [
        ['mercantile-10', 'mercantile', '2025-03-15', '2025-04-09', '2025-03-15'],
        ['igud-10', 'igud', '2025-03-15', '2025-04-09', '2025-03-15']
    ];
    const DAY_TWO: DayCase[] = [
        ['mercantile', 'mercantile', '2025-03-15', '2025-04-01', '2025-03-15'],
        ['igud-on-2', 'igud', '2025-12-02', '2026-01-01', '2025-12-02'],
        ['before-2', 'igud', '2025-03-01', '2025-04-01', '2025-04-01'],
        ['other-bank', 'hapoalim', '2025-03-15', '2025-04-01', '2025-04-01']
    ];
    const DAY_TEN_ONLY: DayCase[] = [
        ['day-2-shift', 'mercantile', '2025-03-15', '2025-04-01', '2025-04-01']
    ];

    it.each([
        ['day 2', 2, [...NIGHTLY, ...DAY_TWO]],
        ['day 2 saved as text', '2', DAY_TWO],
        ['day 10', 10, [...NIGHTLY, ...DAY_TEN_ONLY]],
        ['no setting', undefined, [...NIGHTLY, ...DAY_TEN_ONLY]],
        ['a setting that is no number', 'soon', [...NIGHTLY, ...DAY_TEN_ONLY]],
        ['a setting that is no day of the month', 45, [...NIGHTLY, ...DAY_TEN_ONLY]]
    ])('restores mercantile and igud dates with %s', async (_label, setting, cases) => {
        const c = db.client;
        await c.query('DELETE FROM transactions');
        await c.query("DELETE FROM app_settings WHERE key = 'billing_cycle_start_day'");
        if (setting !== undefined) {
            await c.query("INSERT INTO app_settings (key, value) VALUES ('billing_cycle_start_day', $1)",
                [JSON.stringify(setting)]);
        }
        for (const [identifier, vendor, date, processed_date] of cases) {
            await seed(c, { vendor, identifier, name: identifier, date, processed_date, transaction_type: 'credit_card' });
        }

        await applyMigrations(c, file => file === MIGRATION);

        const { rows } = await c.query('SELECT identifier, processed_date::text AS billed FROM transactions');
        expect(Object.fromEntries(rows.map(row => [row.identifier, row.billed])))
            .toEqual(Object.fromEntries(cases.map(([identifier, , , , billed]) => [identifier, billed])));
    });

    it('covers every bank vendor of the app', () => {
        expect(BANK_VENDORS).toEqual(expect.arrayContaining(['mercantile', 'igud']));
    });
});
