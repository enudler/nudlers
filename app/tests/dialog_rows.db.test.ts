/**
 * The dialogs of the monthly summary list every row behind their figure, also
 * when the period has more rows than one page of /api/transactions.
 * Real handler and SQL on a throwaway database.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';

const shared = vi.hoisted(() => ({ client: null as any }));

vi.mock('../pages/api/db.js', () => ({
    getDB: vi.fn(async () => ({ query: (...args: any[]) => shared.client.query(...args), release: () => {} }))
}));
vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));

import transactionsApi from '../pages/api/transactions/index.js';
import { fetchAllTransactions, fetchSpendingRows } from '../utils/dialogRows';

let db: TestDatabase;
const period = { startDate: '2026-03-01', endDate: '2026-03-31' };

const insert = (id: string, vendor: string, price: number, date: string) =>
    db.client.query(
        `INSERT INTO transactions (identifier, vendor, date, processed_date, name, price, type, status)
         VALUES ($1, $2, $3, $3, $5, $4, 'normal', 'completed')`,
        [id, vendor, date, price, `Example ${id}`]
    );

beforeAll(async () => {
    db = await createTestDatabase();
    shared.client = db.client;
    await applyMigrations(db.client);
    for (let i = 0; i < 150; i++) await insert(`card-${i}`, 'max', -10, '2026-03-20');
    // Older than every card row, so they are not on the first default page
    await insert('cash-1', 'manual', -50, '2026-03-02');
    await insert('cash-2', 'manual', -25, '2026-03-03');

    vi.stubGlobal('fetch', async (input: string) => {
        const query = Object.fromEntries(new URL(input, 'http://localhost').searchParams);
        const response = { status: 200, body: undefined as any };
        const res: any = {
            status: (code: number) => { response.status = code; return res; },
            setHeader: () => res,
            json: (value: any) => { response.body = value; return res; }
        };
        await transactionsApi({ method: 'GET', query, headers: {} } as any, res);
        return { ok: response.status < 400, json: async () => response.body };
    });
}, 90000);

afterAll(async () => {
    vi.unstubAllGlobals();
    await db?.close();
});

describe('monthly summary dialogs', () => {
    it('shows both manual expenses in the manual dialog', async () => {
        const rows = await fetchSpendingRows<any>({ ...period, vendor: 'manual' });
        expect(rows.map((row) => row.identifier).sort()).toEqual(['cash-1', 'cash-2']);
    });

    it('shows all 152 rows in the all transactions dialog', async () => {
        const rows = await fetchSpendingRows<any>(period);
        expect(rows).toHaveLength(152);
    });

    it('reads past one large page without repeating rows', async () => {
        for (let i = 0; i < 400; i++) await insert(`more-${i}`, 'visaCal', -1, '2026-03-10');
        const rows = await fetchAllTransactions<any>(period);
        expect(rows).toHaveLength(552);
        expect(new Set(rows.map((row) => row.identifier)).size).toBe(552);
    });

    it('fails when the API does', async () => {
        await expect(fetchAllTransactions({})).rejects.toThrow('Failed to fetch transactions');
    });
});
