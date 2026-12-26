import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('../pages/api/db', () => ({ getDB: vi.fn() }));
vi.mock('israeli-bank-scrapers', () => ({ createScraper: vi.fn() }));
vi.mock('../scrapers/core.js', () => ({
    RATE_LIMITED_VENDORS: [], getChromePath: vi.fn(), getScraperOptions: vi.fn(),
    getPreparePage: vi.fn(), sleep: vi.fn(), clearActiveSession: vi.fn()
}));

import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { daysAgo, addDays, txn, createCredential, sync, allRows } from './helpers/dedup';
import { getDB } from '../pages/api/db';
import monthlySummary from '../pages/api/reports/monthly-summary';
import budgetVsActual from '../pages/api/reports/budget-vs-actual';
import projection from '../pages/api/reports/projection';
import { settleCardBills } from '../pages/api/utils/cardBillSettlement.js';
import logger from '../utils/logger.js';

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

afterEach(() => { vi.restoreAllMocks(); });

const day = daysAgo(10);
const payment = (amount = 1000, overrides: Record<string, any> = {}) => txn({
    day, description: 'ישראכרט גביה', originalAmount: -amount, chargedAmount: -amount, identifier: 'T1', ...overrides
});
/** Isracard purchases billed on `day`. */
const purchases = (...amounts: number[]) => amounts.map((amount, i) => txn({
    day: addDays(day, -15), processedDate: `${day}T12:00:00.000Z`, description: `Demo shop ${i}`,
    originalAmount: -amount, chargedAmount: -amount, identifier: 500 + i
}));

const cal = (...txns: any[]) => sync(client, 'visaCal', txns, credential);
const isracard = (...txns: any[]) => sync(client, 'isracard', txns, credential, '5678');
const payments = async () => (await allRows(client)).filter(row => row.vendor === 'visaCal');
const counted = async () => (await payments()).map(row => Number(row.price));

async function syncAgainUnchanged(...txns: any[]) {
    const before = await allRows(client);
    await cal(...txns);
    await cal(...txns);
    await isracard(...purchases(600, 400));
    expect(await allRows(client)).toEqual(before);
    expect(await settleCardBills(client)).toBe(0);
}

describe('settlement', () => {
    it('counts 0 when the bill is stored first', async () => {
        await isracard(...purchases(600, 400));
        await cal(payment());

        const [row] = await payments();
        expect([Number(row.price), Number(row.original_amount)]).toEqual([0, -1000]);
        expect(row.bill_settled_at).not.toBeNull();
        await syncAgainUnchanged(payment());
    });

    it('counts in full until the other company is synced', async () => {
        await cal(payment());
        expect(await counted()).toEqual([-1000]);
        await isracard(...purchases(600, 400));
        expect(await counted()).toEqual([0]);
        await syncAgainUnchanged(payment());
    });

    it.each([
        ['no bill', []],
        ['only part of it', [600]]
    ])('counts in full with %s', async (_label, amounts) => {
        await isracard(...purchases(...amounts));
        await cal(payment());
        expect(await counted()).toEqual([-1000]);
    });

    it('counts the fee, or a missing part within the limit', async () => {
        await isracard(...purchases(600, 400));
        await cal(payment(1012));
        const [row] = await payments();
        expect([Number(row.price), Number(row.original_amount)]).toEqual([-12, -1012]);
        await syncAgainUnchanged(payment(1012));
    });

    it('settles a pending payment once it is completed', async () => {
        const pending = payment(1000, { status: 'pending', identifier: undefined });
        await isracard(...purchases(600, 400));
        await cal(pending);
        expect(await counted()).toEqual([-1000]);
        await cal(payment());
        expect(await counted()).toEqual([0]);
    });

    it('keeps the full amount that was typed back', async () => {
        await isracard(...purchases(600, 400));
        await cal(payment());
        await client.query("UPDATE transactions SET price = -1000 WHERE vendor = 'visaCal'");
        await cal(payment());
        expect(await counted()).toEqual([-1000]);
    });

    it('settles one of two real payments of one bill', async () => {
        await isracard(...purchases(600, 400));
        const both = [payment(), payment(1000, { identifier: 'T2' })];
        await cal(...both);
        expect((await counted()).sort()).toEqual([-1000, 0]);
        await syncAgainUnchanged(...both);
    });

    it('zeroes a reversal with its charge', async () => {
        await isracard(...purchases(600, 400));
        await cal(payment(), payment(1000, { day: addDays(day, 2), identifier: 'T2', chargedAmount: 1000, originalAmount: 1000 }));
        expect(await counted()).toEqual([0, 0]);
        await syncAgainUnchanged(payment());
    });

    it('leaves a row counting when its new key is taken', async () => {
        await isracard(...purchases(600, 400));
        await client.query('BEGIN');
        await client.query(
            `INSERT INTO transactions (identifier, vendor, date, name, price, original_amount, type, status, account_number, provider_id)
             VALUES ('held', 'visaCal', $1, 'ישראכרט גביה', 0, -500, 'normal', 'completed', '1234', 'T1')`, [day]);
        await client.query('COMMIT');

        await cal(payment());

        const rows = await payments();
        expect(rows.map(row => Number(row.price)).sort()).toEqual([-1000, 0]);
    });

    it('keeps what was synced when settling fails', async () => {
        await isracard(...purchases(600, 400));
        const query = client.query.bind(client);
        vi.spyOn(client, 'query').mockImplementation(((sql: string, params?: any[]) =>
            sql.includes('bill_settled_at = CURRENT_TIMESTAMP')
                ? query('SELECT 1 / 0') : query(sql, params)) as any);

        await cal(payment());

        vi.restoreAllMocks();
        expect(await counted()).toEqual([-1000]);
        expect(logger.error).toHaveBeenCalledWith(expect.anything(), '[Card Bills] Settlement failed, rows left as they are');
    });

    it('settles nothing when the sync rolls back', async () => {
        await cal(payment());
        await isracard(...purchases(600, 400));
        await client.query("UPDATE transactions SET price = -1000, bill_settled_at = NULL WHERE vendor = 'visaCal'");
        const query = client.query.bind(client);
        vi.spyOn(client, 'query').mockImplementation(((sql: string, params?: any[]) =>
            sql === 'COMMIT' ? Promise.reject(new Error('commit failed')) : query(sql, params)) as any);

        await expect(cal(payment())).rejects.toThrow('commit failed');

        vi.restoreAllMocks();
        expect(await counted()).toEqual([-1000]);
    });

    it('leaves the month and the budget with the purchases of the bill and the fee', async () => {
        (getDB as any).mockResolvedValue({ query: client.query.bind(client), release: () => {} });
        await isracard(...purchases(600, 400));
        await cal(payment(1012));

        const get = async (handler: any, query: Record<string, string>) => {
            const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn() };
            await handler({ method: 'GET', query }, res);
            expect(res.status).toHaveBeenCalledWith(200);
            return res.json.mock.calls[0][0];
        };
        const range = { startDate: daysAgo(60), endDate: daysAgo(0) };

        const cards = (await get(monthlySummary, { ...range, groupBy: 'last4digits' })).items;
        expect(Object.fromEntries(cards.map((card: any) => [card.last4digits, Number(card.card_expenses)])))
            .toEqual({ '5678': 1000, '1234': 12 });
        expect((await get(budgetVsActual, range)).totals.actual).toBe(1012);
    });
});

describe('forecast of a settled payment whose debit is still ahead', () => {
    const balance = 10000;

    /** The Cal card is paid from a bank account with a known balance. */
    async function linkCalToBank() {
        await client.query(
            "INSERT INTO card_ownership (vendor, account_number, credential_id, balance) VALUES ('hapoalim', '1111', $1, $2)",
            [credential, balance]);
        await client.query(
            "UPDATE card_ownership SET linked_bank_account_id = $1 WHERE vendor = 'visaCal'", [credential]);
    }

    async function forecast() {
        // One connection, and the projection asks for four queries at once.
        let queue: Promise<unknown> = Promise.resolve();
        const query = (...args: any[]) => {
            const result = queue.then(() => (client.query as any)(...args));
            queue = result.catch(() => {});
            return result;
        };
        vi.mocked(getDB).mockResolvedValue({ query, release: () => {} } as any);
        const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn() };
        await projection({ method: 'GET', query: {} } as any, res);
        expect(res.status).toHaveBeenCalledWith(200);
        return res.json.mock.calls[0][0];
    }

    it.each([
        ['the bill is synced first', 0, [() => isracard(...purchases(1000)), () => cal(payment())]],
        ['Cal is synced first', 0, [() => cal(payment()), () => isracard(...purchases(1000))]],
        ['the bill is synced first, with a fee', -24, [() => isracard(...purchases(1000)), () => cal(payment(1024))]],
        ['Cal is synced first, with a fee', -24, [() => cal(payment(1024)), () => isracard(...purchases(1000))]]
    ])('keeps the whole debit when %s', async (_order, price, syncs) => {
        for (const run of syncs) await run();
        await linkCalToBank();
        const [row] = await payments();
        expect(Number(row.price)).toBe(price);

        const debit = Number(row.original_amount);
        const { summary, projection: days } = await forecast();
        expect(days.flatMap((d: any) => d.ccPayments).map((p: any) => [p.vendor, p.amount])).toEqual([['visaCal', debit]]);
        expect(summary.endingBalance).toBe(balance + debit);
    });
});
