import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('israeli-bank-scrapers', () => ({ createScraper: vi.fn() }));
vi.mock('../scrapers/core.js', () => ({
    RATE_LIMITED_VENDORS: [], getChromePath: vi.fn(), getScraperOptions: vi.fn(),
    getPreparePage: vi.fn(), sleep: vi.fn(), clearActiveSession: vi.fn()
}));

import { generateTransactionIdentifier } from '../pages/api/utils/transactionUtils.js';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import {
    daysAgo, addDays, israeliMidnight, txn, createCredential, sync, importDirect, allRows, seed
} from './helpers/dedup';

// The app forces UTC (instrumentation.ts).
process.env.TZ = 'UTC';

let db: TestDatabase;
let client: TestDatabase['client'];
let credential: number;

beforeAll(async () => {
    db = await createTestDatabase();
    client = db.client;
    await applyMigrations(client);
    credential = await createCredential(client);
});

afterAll(async () => { await db?.close(); });

beforeEach(async () => {
    await client.query('DELETE FROM transactions');
    await client.query('DELETE FROM card_ownership');
});

const hashOf = (t: any) => generateTransactionIdentifier(t, 'isracard', '1234');

/** Syncs the same data twice and asserts that the second pass, too, leaves every row as it was. */
async function expectNoChange(vendor: string, txns: any[]) {
    const before = await allRows(client);
    await sync(client, vendor, txns, credential);
    expect(await allRows(client)).toEqual(before);
    await sync(client, vendor, txns, credential);
    expect(await allRows(client)).toEqual(before);
}

describe('second sync over existing data', () => {
    it('adds and changes nothing after a first import', async () => {
        const txns = [txn(), txn({ identifier: 1002, description: 'Book Store', chargedAmount: -80, originalAmount: -80 })];
        await sync(client, 'max', txns, credential);
        expect(await allRows(client)).toHaveLength(2);
        await expectNoChange('max', txns);
    });

    it('adds and changes nothing over rows stored by the old code', async () => {
        await seed(client, {});
        await seed(client, { identifier: 'old-hash', name: 'Book Store', price: -80 });
        await expectNoChange('max', [
            txn(),
            txn({ identifier: 'now-different', description: 'Book Store', chargedAmount: -80, originalAmount: -80 })
        ]);
    });
});

describe('Isracard rows stored one day early (before #148)', () => {
    const day = daysAgo(10);
    const early = addDays(day, -1);
    const isracard = (overrides = {}) => txn({ date: israeliMidnight(day), ...overrides });
    const seedEarly = (row = {}) => seed(client, { vendor: 'isracard', date: early, ...row });

    it('recognises a voucher row, and a hash row when the voucher is missing', async () => {
        const noVoucher = isracard({ identifier: NaN, description: 'Book Store', chargedAmount: -80, originalAmount: -80 });
        await seedEarly();
        await seedEarly({ identifier: hashOf(noVoucher), name: 'Book Store', price: -80 });
        await expectNoChange('isracard', [isracard(), noVoucher]);
    });

    it('recognises installment months that share a voucher', async () => {
        const earlier = addDays(day, -30);
        const first = isracard({ date: israeliMidnight(earlier), installments: { number: 1, total: 3 } });
        const second = isracard({ installments: { number: 2, total: 3 } });
        await seedEarly({ date: addDays(earlier, -1), installments_number: 1, installments_total: 3 });
        await seedEarly({
            identifier: hashOf(second),
            installments_number: 2, installments_total: 3
        });
        await expectNoChange('isracard', [first, second]);
    });

    it('recognises a row older than the 120 day cache', async () => {
        const old = daysAgo(200);
        await seedEarly({ date: addDays(old, -1) });
        await expectNoChange('isracard', [isracard({ date: israeliMidnight(old) })]);
    });

    it('recognises rows through direct insertTransaction calls', async () => {
        await seedEarly();
        const before = await allRows(client);
        await importDirect(client, 'isracard', [isracard(), isracard()]);
        expect(await allRows(client)).toEqual(before);
    });

    it.each(['Coffee Shop Tel Aviv', 'Coffee'])('recognises a row whose merchant name is now %s', async (name) => {
        await seedEarly();
        await expectNoChange('isracard', [isracard({ description: name })]);
    });

    describe('in a process east of UTC', () => {
        afterEach(() => { process.env.TZ = 'UTC'; });

        // Only string identifiers hit the history cache; a voucher number never does.
        it('recognises a cached hash-identified row', async () => {
            process.env.TZ = 'Asia/Jerusalem';
            const noVoucher = isracard({ identifier: NaN });
            await seedEarly({ identifier: hashOf(noVoucher) });
            await expectNoChange('isracard', [noVoucher]);
        });
    });
});
