import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));

import { BANK_VENDORS } from '../utils/constants.js';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { seed, allRows } from './helpers/dedup';

const MIGRATION = '018_repair_bank_rows.sql';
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

    it('covers every bank vendor of the app', () => {
        expect(BANK_VENDORS).toEqual(expect.arrayContaining(['mercantile', 'igud']));
    });
});
