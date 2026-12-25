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

const purchase = (identifier: any, overrides = {}) => txn({ identifier, ...overrides });
const references = async () => (await allRows(client)).map(r => r.provider_id).sort();
const count = async () => (await allRows(client)).length;

/** Runs `before` once, just ahead of the first statement that matches: a competing sync, in effect. */
function interleaved(match: RegExp, before: () => Promise<unknown>) {
    let done = false;
    return {
        query: async (sql: string, params?: any[]) => {
            if (!done && match.test(sql)) {
                done = true;
                await before();
            }
            return client.query(sql, params);
        }
    };
}

describe('identical same-day purchases', () => {
    it.each(['visaCal', 'max', 'isracard', 'amex', 'onezero'])('keeps both on %s, however they are imported again', async (vendor) => {
        const a = purchase('111');
        const b = purchase('222');
        await sync(client, vendor, [a, b], credential);
        expect(await references()).toEqual(['111', '222']);
        for (const txns of [[a, b], [b, a], [a], [b]]) await expectNoChange(vendor, txns);
    });

    it('keeps both when the second arrives in a later sync', async () => {
        await sync(client, 'max', [purchase('111')], credential);
        await sync(client, 'max', [purchase('111'), purchase('222')], credential);
        expect(await references()).toEqual(['111', '222']);
    });

    it('keeps both through direct insertTransaction calls', async () => {
        const txns = [purchase('111'), purchase('222')];
        await importDirect(client, 'max', txns);
        const before = await allRows(client);
        expect(before).toHaveLength(2);
        await importDirect(client, 'max', [...txns, ...txns].reverse());
        expect(await allRows(client)).toEqual(before);
    });

    it('adds the missing purchase beside an early Isracard row, once', async () => {
        const day = daysAgo(10);
        await seed(client, { vendor: 'isracard', date: addDays(day, -1) });
        const [old] = await allRows(client);
        const txns = [purchase(1001, { date: israeliMidnight(day) }), purchase(2002, { date: israeliMidnight(day) })];
        await sync(client, 'isracard', txns, credential);
        const rows = await allRows(client);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toEqual(old);
        await expectNoChange('isracard', txns);
    });

    it('still counts one where the earlier row predates the upgrade', async () => {
        await seed(client, {});
        await expectNoChange('max', [purchase('1001'), purchase('222')]);
        expect(await count()).toBe(1);
    });

    it('still counts one for a bank, which is not trusted', async () => {
        await sync(client, 'hapoalim', [purchase('111'), purchase('222')], credential);
        expect(await references()).toEqual([null]);
    });
});

describe('refunds', () => {
    const refund = (identifier: string) => purchase(identifier, { originalAmount: 25, chargedAmount: 25 });

    it('keeps a refund with its own reference apart', async () => {
        const txns = [purchase('111'), purchase('222'), refund('333')];
        await sync(client, 'max', txns, credential);
        expect(await count()).toBe(3);
        await expectNoChange('max', txns);
    });

    it('keeps a refund that reuses the purchase reference apart', async () => {
        const txns = [purchase('111'), refund('111')];
        await sync(client, 'max', txns, credential);
        expect(await references()).toEqual(['111', '111']);
        await expectNoChange('max', txns);
        await expectNoChange('max', [...txns].reverse());
    });
});

describe('pending, then completed', () => {
    const pending = (overrides = {}) => purchase(undefined, { status: 'pending', ...overrides });

    it('claims the pending row', async () => {
        await sync(client, 'visaCal', [pending()], credential);
        expect(await references()).toEqual(['']);
        await sync(client, 'visaCal', [purchase('111')], credential);
        expect(await references()).toEqual(['111']);
        await expectNoChange('visaCal', [purchase('111')]);
        await expectNoChange('visaCal', [pending()]);
    });

    it('ends with two rows when two identical pending ones complete', async () => {
        await sync(client, 'visaCal', [pending(), pending()], credential);
        expect(await count()).toBe(1);
        const completed = [purchase('111'), purchase('222')];
        await sync(client, 'visaCal', completed, credential);
        expect(await references()).toEqual(['111', '222']);
        await expectNoChange('visaCal', completed);
    });

    // The pending row keeps the voucher as its identifier, so completion finds it there.
    it('claims a pending row that already had the same identifier', async () => {
        await sync(client, 'onezero', [purchase('111', { status: 'pending' })], credential);
        await sync(client, 'onezero', [purchase('111')], credential);
        expect(await references()).toEqual(['111']);
        await sync(client, 'onezero', [purchase('111'), purchase('222')], credential);
        expect(await references()).toEqual(['111', '222']);
    });

    it('keeps both when the other purchase claims the pending row first', async () => {
        await sync(client, 'onezero', [purchase('111', { status: 'pending' })], credential);
        const completed = [purchase('222'), purchase('111')];
        await sync(client, 'onezero', completed, credential);
        expect(await references()).toEqual(['111', '222']);
        await expectNoChange('onezero', completed);
    });

    it('claims a pending credit whose charged amount had the other sign', async () => {
        await sync(client, 'visaCal', [pending({ originalAmount: -25, chargedAmount: 25 })], credential);
        await sync(client, 'visaCal', [purchase('111', { originalAmount: -25, chargedAmount: -25 })], credential);
        expect(await count()).toBe(1);
    });
});

describe('installments', () => {
    it('counts a Max purchase once when the suffix appears', async () => {
        await sync(client, 'max', [purchase('111')], credential);
        await sync(client, 'max', [purchase('111_1')], credential);
        expect(await references()).toEqual(['111']);
    });

    it('keeps the months of a visaCal purchase apart and stable', async () => {
        const txns = [1, 2].map(number => purchase('111', {
            day: daysAgo(40 - number * 10), installments: { number, total: 3 }
        }));
        await sync(client, 'visaCal', txns, credential);
        expect(await count()).toBe(2);
        await expectNoChange('visaCal', txns);
    });

    it('gives an unclaimed row of the previous day to one purchase only', async () => {
        const day = daysAgo(10);
        await sync(client, 'visaCal', [purchase(undefined, { day: addDays(day, -1), status: 'pending' })], credential);
        const completed = purchase('111', { day, installments: { number: 1, total: 3 } });
        await sync(client, 'visaCal', [completed], credential);
        expect(await references()).toEqual(['111']);
        // No resync here: the merged row keeps the earlier date and no longer matches the
        // installment check, so the purchase is inserted again. It did so before #146 too.
    });
});

describe('competing syncs', () => {
    const rowOf = (identifier: string, providerId: string) =>
        seed(client, { identifier, provider_id: providerId });

    it.each(['max', 'hapoalim'])('does not abort the %s transaction when another sync inserts first', async (vendor) => {
        const other = () => seed(client, { identifier: 'theirs', vendor, provider_id: vendor === 'max' ? '111' : null });
        const competing = interleaved(/INSERT INTO transactions/, other);
        const stats = await sync(competing, vendor, [purchase('111'), purchase('333', { description: 'Later' })], credential);
        expect(stats.duplicateTransactions).toBe(1);
        expect(await count()).toBe(2);
    });

    it('inserts when another purchase claims the unclaimed row first', async () => {
        await rowOf('pending', '');
        const competing = interleaved(/UPDATE transactions AS t/,
            () => client.query("UPDATE transactions SET provider_id = '222'"));
        await sync(competing, 'max', [purchase('111')], credential);
        expect(await references()).toEqual(['111', '222']);
    });

    it.each([0, 3])('adds nothing when the same purchase claims it first (%i installments)', async (total) => {
        await rowOf('pending', '');
        const competing = interleaved(/UPDATE transactions AS t/,
            () => client.query("UPDATE transactions SET provider_id = '111'"));
        await sync(competing, 'max', [purchase('111', { installments: { number: 1, total } })], credential);
        expect(await references()).toEqual(['111']);
    });

    it('does not give a second row a reference that another already holds', async () => {
        await rowOf('111', '');
        await rowOf('other', '111');
        await expectNoChange('max', [purchase('111')]);
    });
});

describe('bad input and interrupted syncs', () => {
    it.each([[[]], [undefined], ['nonsense']])('adds nothing for txns = %j', async (txns) => {
        await sync(client, 'max', txns, credential);
        expect(await count()).toBe(0);
    });

    it('handles missing and unusable references as before', async () => {
        const txns = [purchase(undefined), purchase('undefined_3', { description: 'Other' })];
        await sync(client, 'max', txns, credential);
        expect(await references()).toEqual(['', '']);
        await expectNoChange('max', txns);
    });

    it('commits nothing when a sync fails halfway, and the rerun stores each row once', async () => {
        const good = [purchase('111'), purchase('222')];
        await expect(sync(client, 'max', [...good, purchase('333', { description: 'x'.repeat(101) })], credential))
            .rejects.toThrow();
        expect(await count()).toBe(0);
        await sync(client, 'max', good, credential);
        await expectNoChange('max', good);
        expect(await count()).toBe(2);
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
