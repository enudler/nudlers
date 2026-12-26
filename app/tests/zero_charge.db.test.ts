import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('../pages/api/db', () => ({ getDB: vi.fn() }));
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
import { getDB } from '../pages/api/db';
import monthlySummary from '../pages/api/reports/monthly-summary';
import budgetVsActual from '../pages/api/reports/budget-vs-actual';
import transactionsList from '../pages/api/transactions/index';
import { CARRIED_CHARGE_NAME } from '../pages/api/utils/amounts.js';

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
}, 90000);

afterAll(async () => { await db?.close(); });

beforeEach(async () => {
    await client.query('DELETE FROM transactions');
    await client.query('DELETE FROM card_ownership');
});

const day = daysAgo(10);

/** A waived fee: charged 0, with the full fee as the original amount. */
const waived = (overrides: Record<string, any> = {}) =>
    txn({ description: 'Card Fee', originalAmount: -20, chargedAmount: 0, ...overrides });
const fee = (overrides: Record<string, any> = {}) => waived({ chargedAmount: -20, ...overrides });
/** The row the old code stored for a waived fee. */
const seedOld = (row: Record<string, any> = {}) => seed(client, { name: 'Card Fee', price: -20, ...row });

/** Syncs, then syncs the same data twice more, which must change nothing. */
async function syncStable(vendor: string, txns: any[]) {
    const stats = await sync(client, vendor, txns, credential);
    const rows = await allRows(client);
    for (let i = 0; i < 2; i++) {
        await sync(client, vendor, txns, credential);
        expect(await allRows(client)).toEqual(rows);
    }
    return { stats, rows };
}

const prices = (rows: any[]) => rows.map(row => Number(row.price)).sort((a, b) => a - b);

describe('waived fee', () => {
    it.each(['isracard', 'visaCal', 'max'])('is saved as 0 for %s', async (vendor) => {
        const { rows, stats } = await syncStable(vendor, [waived()]);
        expect(prices(rows)).toEqual([0]);
        expect(Number(rows[0].original_amount)).toBe(-20);
        expect(stats.processedTransactions[0].amount).toBe(0);
    });

    it('is still saved at the original amount when the charged one is missing', async () => {
        const { rows } = await syncStable('max', [waived({ chargedAmount: undefined })]);
        expect(prices(rows)).toEqual([-20]);
    });
});

describe('a waived fee stored at its full amount', () => {
    async function expectCorrected(vendor: string, txns: any[]) {
        const { stats, rows } = await syncStable(vendor, txns);
        expect(prices(rows)).toEqual([0]);
        expect(stats.updatedTransactions).toBe(1);
        expect(stats.savedTransactions).toBe(0);
        return rows[0];
    }

    it('is set to 0, keeping what the user set', async () => {
        await seedOld({ provider_id: '1001', category: 'Fees', notes: 'asked the bank', is_favorite: true });
        const row = await expectCorrected('max', [waived()]);
        expect(row).toMatchObject({ identifier: '1001', category: 'Fees', notes: 'asked the bank', is_favorite: true });
    });

    it('is found by the hash when there is no reference', async () => {
        const incoming = waived({ identifier: undefined });
        await seedOld({ identifier: generateTransactionIdentifier(incoming, 'max', '1234'), provider_id: '' });
        await expectCorrected('max', [incoming]);
    });

    it.each([['empty', ''], ['NULL', null]])('is corrected with a %s provider_id', async (_, providerId) => {
        await seedOld({ identifier: 'old-hash', provider_id: providerId });
        await expectCorrected('max', [waived()]);
    });

    it('is corrected on an Isracard row stored one day early', async () => {
        await seedOld({ vendor: 'isracard', date: addDays(day, -1) });
        await expectCorrected('isracard', [waived({ date: israeliMidnight(day) })]);
    });

    it('is corrected when the company moved its date by a day', async () => {
        await seedOld({ date: day, provider_id: '1001' });
        const row = await expectCorrected('max', [waived({ day: addDays(day, 1) })]);
        expect(row.identifier).toBe('1001');
    });

    it('is corrected when it is older than the history cache', async () => {
        const old = daysAgo(200);
        await seedOld({ date: old, provider_id: '1001' });
        await expectCorrected('max', [waived({ day: old })]);
    });

    it('is corrected by the import without a history cache', async () => {
        await seedOld({ provider_id: '1001' });
        await importDirect(client, 'max', [waived()]);
        await importDirect(client, 'max', [waived()]);
        expect(prices(await allRows(client))).toEqual([0]);
    });

    it('is left alone when the user edited its price', async () => {
        await seedOld({ provider_id: '1001', price: -7, original_amount: -20 });
        const { rows } = await syncStable('max', [waived()]);
        expect(prices(rows)).toEqual([-7, 0]);
    });

    it('does not break the unique key when a 0 twin is stored', async () => {
        await seedOld({ provider_id: '1001' });
        await seedOld({ identifier: 'twin', provider_id: '1001', price: 0, original_amount: -20 });
        const { rows } = await syncStable('max', [waived()]);
        expect(prices(rows)).toEqual([-20, 0]);
    });

    it('is corrected again after a sync that failed and was rolled back', async () => {
        await seedOld({ provider_id: '1001' });
        await expect(sync(client, 'max', [waived(), txn({ identifier: 9, description: null })], credential))
            .rejects.toThrow();
        expect(prices(await allRows(client))).toEqual([-20]);
        await expectCorrected('max', [waived()]);
    });
});

describe('two fees of one name, one waived and one charged', () => {
    const one = waived();
    const other = fee({ identifier: 1002 });

    it.each([['waived first', [one, other]], ['charged first', [other, one]]])('keeps both, %s', async (_, txns) => {
        const { rows } = await syncStable('max', txns);
        expect(prices(rows)).toEqual([-20, 0]);
    });

    it('corrects only the waived one of two stored rows', async () => {
        await seedOld({ provider_id: '1001' });
        await seedOld({ identifier: '1002', provider_id: '1002' });
        const { rows } = await syncStable('max', [other, one]);
        expect(rows.map(row => [row.identifier, Number(row.price)])).toEqual([['1001', 0], ['1002', -20]]);
    });

    it('does not zero the stored row of the charged fee', async () => {
        await seedOld({ identifier: '1002', provider_id: '' });
        const { rows } = await syncStable('max', [one, other]);
        expect(prices(rows)).toEqual([-20, 0]);
        expect(Number(rows.find(row => row.identifier === '1002').price)).toBe(-20);
    });
});

describe('pending rows', () => {
    it.each(['visaCal', 'max', 'isracard'])('keeps the %s fallback for a pending 0', async (vendor) => {
        const { rows } = await syncStable(vendor, [waived({ status: 'pending' })]);
        expect(prices(rows)).toEqual([-20]);
    });

    it.each(['visaCal', 'max', 'isracard'])('saves a pending %s amount as sent', async (vendor) => {
        const { rows } = await syncStable(vendor, [fee({ status: 'pending' })]);
        expect(prices(rows)).toEqual([-20]);
    });

    it.each([['visaCal', 1001], ['max', 1001], ['visaCal', undefined], ['max', undefined]])(
        'is replaced by a waived %s completion (reference %s)', async (vendor, identifier) => {
            await sync(client, vendor as string, [fee({ status: 'pending', identifier })], credential);
            const { rows } = await syncStable(vendor as string, [waived({ identifier })]);
            expect(rows.map(row => [Number(row.price), row.status])).toEqual([[0, 'completed']]);
        });
});

describe('invalid amounts', () => {
    it('stores 0 for NaN amounts and an empty description, and accepts no transactions', async () => {
        await sync(client, 'max', [], credential);
        const { rows } = await syncStable('max', [txn({ description: '', chargedAmount: NaN, originalAmount: null })]);
        expect(prices(rows)).toEqual([0]);
    });
});

/** Calls a real API handler on the test database. */
async function get(handler: any, query: Record<string, string>) {
    vi.mocked(getDB).mockResolvedValue({ query: client.query.bind(client), release: () => {} } as any);
    const res: any = { setHeader: vi.fn(), status: vi.fn(() => res), json: vi.fn() };
    await handler({ method: 'GET', query, headers: {} }, res);
    expect(res.status).not.toHaveBeenCalledWith(500);
    return res.json.mock.calls[0][0];
}

describe('carried charges', () => {
    const purchase = (overrides: Record<string, any> = {}) =>
        txn({ identifier: 2001, description: 'Book Store', originalAmount: -50, chargedAmount: -50, ...overrides });
    const carried = (overrides: Record<string, any> = {}) =>
        purchase({ identifier: 2002, description: CARRIED_CHARGE_NAME, ...overrides });
    const period = { startDate: daysAgo(40), endDate: daysAgo(0) };

    it.each(['isracard', 'amex'])('is stored for %s at 0 and listed', async (vendor) => {
        const { rows } = await syncStable(vendor, [carried()]);
        expect(prices(rows)).toEqual([0]);
        expect(Number(rows[0].original_amount)).toBe(-50);
        const listed = await get(transactionsList, period);
        expect(listed.map((row: any) => row.name)).toEqual([CARRIED_CHARGE_NAME]);
    });

    it('adds nothing to the monthly summary or the budget', async () => {
        await syncStable('isracard', [purchase({ category: 'Books' }), carried({ category: 'Books' })]);

        const byMonth = await get(monthlySummary, { ...period, groupBy: 'month' });
        expect(byMonth.items.reduce((sum: number, item: any) => sum + Number(item.card_expenses), 0)).toBe(50);
        const byCategory = await get(monthlySummary, { ...period, groupBy: 'category' });
        expect(byCategory.items.map((item: any) => Number(item.total))).toEqual([-50]);
        const budget = await get(budgetVsActual, period);
        expect(budget.categories.map((item: any) => item.actual_spent)).toEqual([50]);
    });

    it('is set to 0 when stored at its full amount', async () => {
        await seed(client, {
            vendor: 'isracard', identifier: '2002', name: CARRIED_CHARGE_NAME, price: -50, provider_id: '2002'
        });
        const { rows, stats } = await syncStable('isracard', [carried({ date: israeliMidnight(day) })]);
        expect(prices(rows)).toEqual([0]);
        expect(stats.updatedTransactions).toBe(1);
    });

    it('stands beside the purchase whose voucher it repeats', async () => {
        const { rows } = await syncStable('isracard', [purchase(), carried({ identifier: 2001 })]);
        expect(prices(rows)).toEqual([-50, 0]);
    });

    it('keeps two carried charges of one day with different vouchers', async () => {
        const { rows } = await syncStable('isracard', [carried(), carried({ identifier: 2003 })]);
        expect(prices(rows)).toEqual([0, 0]);
    });
});
