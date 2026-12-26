import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { getDB } from '../pages/api/db';
import projection from '../pages/api/reports/projection';
import recurringPayments from '../pages/api/reports/recurring-payments';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { daysAgo, seed } from './helpers/dedup';

vi.mock('../pages/api/db', () => ({ getDB: vi.fn() }));
vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));

let db: TestDatabase;
let n = 0;

const add = (name: string, price: number, ago: number, extra: Record<string, any> = {}) => seed(db.client, {
    identifier: `r${++n}`, vendor: 'hapoalim', account_number: '1111', transaction_type: 'bank',
    name, price, date: daysAgo(ago), processed_date: daysAgo(ago), category: null, ...extra
});
/** A purchase that the bank debit of `ago` days ago pays for. */
const addPurchase = (price: number, ago: number) => add('Demo purchase', price, ago + 10, {
    vendor: 'max', account_number: '5678', transaction_type: 'credit_card', processed_date: daysAgo(ago)
});

beforeAll(async () => {
    db = await createTestDatabase();
    const c = db.client;
    await applyMigrations(c);
    // One connection, and the projection asks for four queries at once.
    let queue: Promise<unknown> = Promise.resolve();
    const query = (...args: any[]) => {
        const result = queue.then(() => (c.query as any)(...args));
        queue = result.catch(() => {});
        return result;
    };
    (getDB as any).mockResolvedValue({ query, release: () => {} });

    const login = (await c.query(
        "INSERT INTO vendor_credentials (vendor, nickname) VALUES ('hapoalim', 'Demo bank') RETURNING id")).rows[0].id;
    for (const account of ['1111', '2222']) {
        await c.query("INSERT INTO card_ownership (vendor, account_number, credential_id) VALUES ('hapoalim', $1, $2)",
            [account, login]);
    }
    await c.query(
        "INSERT INTO card_ownership (vendor, account_number, credential_id, linked_bank_account_id) VALUES ('max', '5678', $1, $1)",
        [login]);

    for (const ago of [80, 50, 20]) {
        await add('Demo salary', 9000, ago);
        await add('Demo rent', -3000, ago);
        await add('העברה לחיסכון', -700, ago);
        await add('העברה מהחשבון', 700, ago, { account_number: '2222' });
        await add('לאומי ויזה', -1234, ago);
        await addPurchase(-1250, ago);
    }
}, 90000);

afterAll(async () => { await db?.close(); });

async function get(handler: any, query: Record<string, string> = {}) {
    const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn() };
    await handler({ method: 'GET', query }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    return res.json.mock.calls[0][0];
}

describe('reports over bank rows', () => {
    it('forecasts uncategorized movements, without own transfers and card bills', async () => {
        const { projection: days } = await get(projection);
        const names = new Set(days.flatMap((day: any) => day.bankRecurring.map((item: any) => item.name)));
        expect([...names].sort()).toEqual(['Demo rent', 'Demo salary']);
    });

    it('lists an uncategorized rent, without own transfers and card bills', async () => {
        const { recurring } = await get(recurringPayments, { type: 'recurring' });
        // The card purchase is the expense; the bill that pays for it is not.
        expect(recurring.map((item: any) => item.name).sort()).toEqual(['Demo purchase', 'Demo rent']);
    });
});

describe('card totals', () => {
    const MONTHS = [80, 50, 20];

    beforeEach(async () => { await db.client.query('DELETE FROM transactions'); });

    const calRow = (name: string, price: number, ago: number, sent: number) => add(name, price, ago + 10, {
        vendor: 'visaCal', account_number: '4321', transaction_type: 'credit_card', processed_date: daysAgo(ago),
        original_amount: sent, original_currency: 'ILS'
    });
    const listed = async () => {
        const { recurring } = await get(recurringPayments, { type: 'recurring' });
        return recurring.map((item: any) => item.name);
    };

    it.each([0, -12])('takes a bill payment that counts %i at the amount the bank is debited for', async (price) => {
        for (const ago of MONTHS) {
            await add('Demo debit', -5012, ago);
            await calRow('Demo purchase', -2000, ago, -2000);
            await calRow('ישראכרט גביה', price, ago, -3012);
        }
        expect(await listed()).not.toContain('Demo debit');
    });

    it('does not take a manual expense for the bill of a bank debit', async () => {
        for (const ago of MONTHS) {
            await add('Demo rent', -3000, ago);
            await add('Demo cash', -3000, ago, {
                vendor: 'manual', account_number: 'manual', transaction_type: 'credit_card'
            });
        }
        expect(await listed()).toContain('Demo rent');
    });
});

describe('card bills per series', () => {
    const MONTHS = [170, 140, 110, 80, 50, 20];

    beforeEach(async () => { await db.client.query('DELETE FROM transactions'); });

    async function names() {
        const { projection: days } = await get(projection);
        const { recurring } = await get(recurringPayments, { type: 'recurring' });
        return {
            forecast: new Set<string>(days.flatMap((day: any) => day.bankRecurring.map((item: any) => item.name))),
            recurring: new Set<string>(recurring.map((item: any) => item.name))
        };
    }

    it('leaves out the older bills of a card with a shorter history than the bank', async () => {
        for (const ago of MONTHS) await add('לאומי ויזה', -5000, ago);
        for (const ago of MONTHS.slice(-2)) await addPurchase(-5100, ago);

        const { forecast, recurring } = await names();
        expect([...forecast]).toEqual([]);
        expect([...recurring]).not.toContain('לאומי ויזה');
    });

    it('still expects the bill of a card that stopped syncing', async () => {
        for (const ago of MONTHS) await add('לאומי ויזה', -5000, ago);
        // Only the newest bill has no purchases: one row alone could not recur.
        for (const ago of MONTHS.slice(0, -1)) await addPurchase(-5100, ago);

        const { forecast, recurring } = await names();
        expect([...forecast]).toContain('לאומי ויזה');
        expect([...recurring]).toContain('לאומי ויזה');
    });

    it('still expects a rent whose amount once equals a card total', async () => {
        for (const ago of MONTHS) await add('Demo rent', -3000, ago);
        await addPurchase(-3000, 20);

        const { forecast, recurring } = await names();
        expect([...forecast]).toContain('Demo rent');
        expect([...recurring]).toContain('Demo rent');
    });
});
