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

describe('migration 017', () => {
    let other: TestDatabase;

    beforeEach(async () => {
        other = await createTestDatabase();
        await applyMigrations(other.client, file => file < '017');
    });
    afterEach(async () => { await other.close(); });

    const is017 = (file: string) => file.startsWith('017');
    const indexes = async () => (await other.client.query(
        "SELECT indexname FROM pg_indexes WHERE indexname LIKE 'idx_transactions_business_key%'"
    )).rows.map(r => r.indexname);
    const withoutProviderId = (rows: any[]) => rows.map(({ provider_id, ...row }) => {
        expect(provider_id).toBeNull();
        return row;
    });

    it('leaves every existing row as it was, also when run twice', async () => {
        const c = other.client;
        await seed(c, {});
        await seed(c, { identifier: 'a'.repeat(40), name: 'Hash' });
        await seed(c, { identifier: '2', name: 'Pending', status: 'pending' });
        await seed(c, { identifier: '3', name: 'Installment', installments_number: 1, installments_total: 3 });
        await seed(c, { identifier: '4', name: 'Refund', price: 25 });
        await seed(c, { identifier: '5', vendor: 'manual_cash' });
        await seed(c, { identifier: '6', name: 'No account', account_number: null });
        await seed(c, { identifier: '7', vendor: 'isracard', date: addDays(daysAgo(10), -1) });
        const before = await allRows(c);

        await applyMigrations(c, is017);
        expect(withoutProviderId(await allRows(c))).toEqual(before);
        expect(await indexes()).toEqual(['idx_transactions_business_key_v2']);

        await applyMigrations(c, is017);
        expect(withoutProviderId(await allRows(c))).toEqual(before);
    });

    it('completes on a database that has duplicates and never got the old index', async () => {
        const c = other.client;
        await c.query('DROP INDEX idx_transactions_business_key');
        await seed(c, {});
        await seed(c, { identifier: '2' });
        const before = await allRows(c);

        await applyMigrations(c, is017);
        expect(withoutProviderId(await allRows(c))).toEqual(before);
        expect(await indexes()).toEqual([]);
    });

    it('can go back to the old index while no rows differ only by reference or sign', async () => {
        const c = other.client;
        await seed(c, {});
        await applyMigrations(c, is017);
        await c.query(`CREATE UNIQUE INDEX idx_transactions_business_key ON transactions
            (vendor, date, LOWER(TRIM(name)), ABS(price), COALESCE(account_number, ''))
            WHERE vendor NOT LIKE 'manual_%'`);
        expect(await indexes()).toContain('idx_transactions_business_key');
    });
});
