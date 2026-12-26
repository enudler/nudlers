import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('israeli-bank-scrapers', () => ({ createScraper: vi.fn() }));
vi.mock('../scrapers/core.js', () => ({
    RATE_LIMITED_VENDORS: [], getChromePath: vi.fn(), getScraperOptions: vi.fn(),
    getPreparePage: vi.fn(), sleep: vi.fn(), clearActiveSession: vi.fn()
}));

import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { daysAgo, addDays, txn, createCredential, sync, importDirect, allRows } from './helpers/dedup';

process.env.TZ = 'UTC';

let db: TestDatabase;
let client: TestDatabase['client'];
let credential: number;

beforeAll(async () => {
    db = await createTestDatabase();
    client = db.client;
    await applyMigrations(client);
    credential = await createCredential(client);
}, 90000);

afterAll(async () => { await db?.close(); });

beforeEach(async () => {
    await client.query('DELETE FROM transactions');
    await client.query('DELETE FROM card_ownership');
});

const day = daysAgo(10);
const bill = (overrides: Record<string, any> = {}) => txn({
    day, description: 'ישראכרט גביה', originalAmount: -1010, chargedAmount: -1010, identifier: 'T1', ...overrides
});
/** As Cal sends a pending row: no reference. */
const pending = (overrides: Record<string, any> = {}) => bill({ status: 'pending', identifier: undefined, ...overrides });
const shortly = [txn({ description: 'Coffee Shop', identifier: 'other' })];

const correct = (price: number) => client.query('UPDATE transactions SET price = $1 WHERE name = $2', [price, 'ישראכרט גביה']);
const billRows = async () => (await allRows(client)).filter(row => row.name === 'ישראכרט גביה');
const cal = (txns: any[]) => sync(client, 'visaCal', txns, credential);

/** Sends the data again on both paths, which must change nothing. */
async function expectUnchanged(txns: any[]) {
    const before = await allRows(client);
    for (let i = 0; i < 2; i++) {
        await cal(txns);
        await importDirect(client, 'visaCal', txns);
    }
    expect(await allRows(client)).toEqual(before);
}

describe('a hand-corrected bill payment', () => {
    it.each([0, -10])('stays one row at %i when it is sent again', async (price) => {
        await cal([bill()]);
        await correct(price);

        await expectUnchanged([bill()]);
        await expectUnchanged([bill(), ...shortly].slice(0, 1));
        expect((await billRows()).map(row => Number(row.price))).toEqual([price]);
    });

    it.each([
        ['with the date a day away', {}, { day: addDays(day, 1) }],
        ['on a row without provider_id', { provider_id: null }, {}],
        ['on a row with an empty provider_id', { provider_id: '' }, {}]
    ])('stays one row %s', async (_label, stored: Record<string, any>, sent) => {
        await cal([bill()]);
        await correct(0);
        if ('provider_id' in stored) await client.query('UPDATE transactions SET provider_id = $1', [stored.provider_id]);

        await cal([bill(sent)]);
        await importDirect(client, 'visaCal', [bill(sent)]);

        const rows = await billRows();
        expect(rows).toHaveLength(1);
        expect(Number(rows[0].price)).toBe(0);
    });

    it('stays one row when older than the history cache', async () => {
        const old = bill({ day: daysAgo(200) });
        await cal([old]);
        await correct(0);

        await expectUnchanged([old]);
        expect(await billRows()).toHaveLength(1);
    });

    it('stays one row while pending and after it is completed', async () => {
        await cal([pending()]);
        await correct(0);
        await expectUnchanged([pending()]);

        await cal([bill({ day: addDays(day, 1) })]);

        const rows = await billRows();
        expect(rows.map(row => [Number(row.price), row.status, row.identifier, row.provider_id]))
            .toEqual([[0, 'completed', 'T1', 'T1']]);
        await expectUnchanged([bill({ day: addDays(day, 1) })]);
    });

    it('does not swallow a second real payment', async () => {
        await cal([bill()]);
        await correct(0);

        await cal([bill(), bill({ identifier: 'T2' })]);

        expect((await billRows()).map(row => Number(row.price)).sort()).toEqual([-1010, 0]);
        await expectUnchanged([bill(), bill({ identifier: 'T2' })]);
    });

    it('leaves a purchase with a company word in its name to the normal path', async () => {
        const shop = bill({ description: 'ישראכרט גביה בדיקה' });
        await cal([shop]);
        await client.query('UPDATE transactions SET price = 0');
        await cal([shop]);

        // As before: the changed price is taken for another purchase.
        expect(await allRows(client)).toHaveLength(2);
    });
});
