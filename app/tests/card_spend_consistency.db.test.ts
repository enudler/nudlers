/**
 * The same rows must give the same card spending on every screen that reports it.
 * Real SQL on a throwaway database; only the clock, the AI and the logger are faked.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';

const shared = vi.hoisted(() => ({ client: null as any }));

vi.mock('../pages/api/db.js', () => ({
    getDB: vi.fn(async () => ({ query: (...args: any[]) => shared.client.query(...args), release: () => {} }))
}));
vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('../utils/aiClient.js', () => ({
    generateText: vi.fn(async () => ({ text: 'AI Summary' })), getAIClient: vi.fn(), mapAIError: vi.fn()
}));
vi.mock('../utils/syncAlertFragment.js', () => ({
    getSyncAlertForSummary: vi.fn(async () => ({ text: '', markDelivered: vi.fn() }))
}));
vi.mock('../utils/anomaly/summaryFragment.js', () => ({ getAnomalyPreambleForSummary: vi.fn(async () => '') }));

import monthlySummary from '../pages/api/reports/monthly-summary.js';
import budgetVsActual from '../pages/api/reports/budget-vs-actual.js';
import transactionsApi from '../pages/api/transactions/index.js';
import { executeFunction } from '../pages/api/chat/stream.js';
import { createMcpServer } from '../utils/mcp-setup';
import { buildDailySummary } from '../utils/summary.js';
import { generateText } from '../utils/aiClient.js';

let db: TestDatabase;
let mcp: Client;

const range = { startDate: '2026-03-01', endDate: '2026-03-31' };
const DAY = '2026-03-14';

// Food: 100 - 30 + 50 by hand = 120 (the manual income does not count). Travel: a refund only, -20. Uncategorized: 10 + 5 + 3 = 18.
// Bank (on a card): 40. Card spending: 158.
const EXPECTED = { Food: 120, Travel: -20, Uncategorized: 18, Bank: 40 };
const TOTAL = 158;

// vendor, name, price, category, date, processed date
const rows: [string, string, number, string | null, string?, string?][] = [
    ['max', 'Example Grocer', -100, 'Food'],
    ['max', 'Example Grocer', 30, 'Food'],
    ['visaCal', 'Example Airline', 20, 'Travel'],
    ['visaCal', 'Example Cafe', -10, null],
    ['amex', 'Example Kiosk', -5, ''],
    ['isracard', 'Example Stall', -3, 'N/A'],
    ['max', 'Example card fee', -40, 'Bank'],
    ['hapoalim', 'Example salary', 9000, 'Salary'],
    ['hapoalim', 'Example card bill', -5000, null],
    ['hapoalim', 'Example transfer', -700, 'Transfers'],
    ['manual', 'Example market', -50, 'Food'],
    ['manual', 'Example gift', 500, 'Food'],
    // A purchase and its refund billed in different cycles
    ['max', 'Example Shop', -100, 'Home', '2026-01-05', '2026-01-15'],
    ['max', 'Example Shop', 30, 'Home', '2026-01-20', '2026-02-15']
];

const accountOf = (vendor: string) => ({ hapoalim: '9999', manual: 'manual' }[vendor] ?? '1234');

async function call(handler: any, query: Record<string, string>) {
    const response = { status: 200, body: undefined as any };
    const res: any = {
        status: (code: number) => { response.status = code; return res; },
        setHeader: () => res,
        json: (value: any) => { response.body = JSON.parse(JSON.stringify(value)); return res; },
        end: () => res
    };
    await handler({ method: 'GET', query, headers: {} }, res);
    return response;
}

const get = async (handler: any, query: Record<string, string>) => (await call(handler, query)).body;

const mcpText = async (name: string, args: Record<string, unknown>) =>
    ((await mcp.callTool({ name, arguments: args })).content as any)[0].text as string;

const byCategory = (list: any[], value: (c: any) => number) =>
    Object.fromEntries(list.map((c) => [c.category, value(c)]));

beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));

    db = await createTestDatabase();
    shared.client = db.client;
    await applyMigrations(db.client);
    for (const [index, [vendor, name, price, category, date = DAY, processed = date]] of rows.entries()) {
        await db.client.query(
            `INSERT INTO transactions (identifier, vendor, date, processed_date, name, price, category, type, status, account_number)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'normal', 'completed', $8)`,
            [`row-${index}`, vendor, date, processed, name, price, category, accountOf(vendor)]
        );
    }
    await db.client.query(`INSERT INTO budgets (category, budget_limit) VALUES ('Food', 500), ('Travel', 100)`);

    const routes: Record<string, any> = {
        '/api/reports/monthly-summary': monthlySummary,
        '/api/reports/budget-vs-actual': budgetVsActual,
        '/api/transactions': transactionsApi
    };
    vi.stubGlobal('fetch', async (input: string) => {
        const url = new URL(input);
        const { status, body } = await call(routes[url.pathname], Object.fromEntries(url.searchParams));
        return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) };
    });

    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createMcpServer().connect(serverSide);
    mcp = new Client({ name: 'test', version: '1' });
    await mcp.connect(clientSide);
}, 90000);

afterAll(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await mcp?.close();
    await db?.close();
});

describe('card spending is the same everywhere', () => {
    it('monthly summary, by card, category and merchant', async () => {
        const cards = (await get(monthlySummary, { ...range, groupBy: 'last4digits' })).items;
        // One row per card company and last four digits
        const sum = (digits: string, field: string) => cards
            .filter((c: any) => c.last4digits === digits)
            .reduce((total: number, c: any) => total + Number(c[field]), 0);
        expect(sum('1234', 'card_expenses')).toBe(TOTAL - 50);
        // The card row categorized 'Bank' is subtracted once
        expect(sum('1234', 'bank_expenses')).toBe(0);
        expect(sum('1234', 'net_balance')).toBe(-(TOTAL - 50));
        // Manual expenses have their own row; the manual income adds nothing
        expect(sum('nual', 'card_expenses')).toBe(50);
        expect(sum('9999', 'card_expenses')).toBe(0);

        const categories = (await get(monthlySummary, { ...range, groupBy: 'category' })).items;
        expect(byCategory(categories, (c) => -Number(c.total))).toEqual(EXPECTED);

        const merchants = (await get(monthlySummary, { ...range, groupBy: 'description', excludeBankTransactions: 'true' })).items;
        expect(merchants.reduce((sum: number, m: any) => sum - Number(m.amount), 0)).toBe(TOTAL);
        expect(-Number(merchants.find((m: any) => m.description === 'Example Grocer').amount)).toBe(70);
        expect(-Number(merchants.find((m: any) => m.description === 'Example market').amount)).toBe(50);
        expect(merchants.map((m: any) => m.description)).not.toContain('Example gift');
    });

    it('budget against actual', async () => {
        const data = await get(budgetVsActual, range);
        expect(byCategory(data.categories, (c) => Number(c.actual_spent))).toEqual(EXPECTED);
    });

    it('the assistant tools, with the same totals as the budget', async () => {
        await db.client.query(`INSERT INTO total_budget (budget_limit) VALUES (1000)`);
        const budget = await get(budgetVsActual, range);
        const categories = await executeFunction('get_spending_by_category', range) as any;
        expect(byCategory(categories.categories, (c) => c.totalSpent)).toEqual(EXPECTED);
        expect(categories.totalSpending).toBe(TOTAL);
        expect(budget.totals.actual).toBe(TOTAL);
        expect(budget.total_spend_budget.actual_spent).toBe(TOTAL);

        // The total covers every match, not only the returned page
        expect((await executeFunction('get_transactions', { ...range, limit: 1 }) as any).totalAmount).toBe(TOTAL);
        expect((await executeFunction('get_transactions', { ...range, category: 'Uncategorized' }) as any).totalAmount).toBe(18);
        expect((await executeFunction('search_transactions', { ...range, searchTerm: 'Grocer' }) as any).totalAmount).toBe(70);
        const merchants = (await executeFunction('get_top_merchants', { ...range, limit: 50 }) as any).merchants;
        expect(merchants.reduce((sum: number, m: any) => sum + m.totalSpent, 0)).toBe(TOTAL);
        const comparison = await executeFunction('get_monthly_comparison', { month1: '2026-03', month2: '2026-01' }) as any;
        expect(comparison.month1.totalSpending).toBe(TOTAL);
        // Nothing, or a net refund, to compare with: no percentage
        await db.client.query(
            `INSERT INTO transactions (identifier, vendor, date, processed_date, name, price, category, type, status)
             VALUES ('lone-refund', 'max', '2025-07-10', '2025-07-10', 'Example Return', 25, 'Home', 'normal', 'completed')`
        );
        for (const month2 of ['2025-06', '2025-07']) {
            const against = await executeFunction('get_monthly_comparison', { month1: '2026-03', month2 }) as any;
            expect(against.percentChange).toBeNull();
        }
    });

    it('the assistant marks purchases, refunds and bank rows', async () => {
        const found = await executeFunction('search_transactions', { ...range, searchTerm: 'Example' }) as any;
        const kinds = Object.fromEntries(found.matches.map((t: any) => [`${t.name} ${t.amount}`, t.kind]));
        expect(kinds['Example Grocer 100']).toBe('card_purchase');
        expect(kinds['Example Grocer 30']).toBe('card_refund');
        expect(kinds['Example salary 9000']).toBe('not_card_spending');
        expect(kinds['Example market 50']).toBe('manual_expense');
        expect(kinds['Example gift 500']).toBe('not_card_spending');
    });

    it('the MCP tools', async () => {
        const breakdown = await mcpText('get_category_breakdown', range);
        expect(breakdown).toMatch(/Food: [^\n]*120\.00/);
        expect(breakdown).toMatch(/Travel: net refund of [^\n]*20\.00/);
        expect(breakdown).toMatch(/Uncategorized: [^\n]*18\.00/);
        expect(breakdown).toMatch(/Total Spending: [^\n]*158\.00/);

        expect(await mcpText('get_category_expenses', { ...range, category: 'Uncategorized' }))
            .toMatch(/Total Spent: [^\n]*18\.00[^\n]*\(4 transactions\)/);
        const travel = await mcpText('get_category_expenses', { ...range, category: 'Travel' });
        expect(travel).toMatch(/Total Spent: net refund of [^\n]*20\.00/);
        expect(travel).toContain('(refund)');

        const budgets = await mcpText('get_budgets', { billingCycle: '2026-03' });
        expect(budgets).toMatch(/Food: [^\n]*120\.00/);
        expect(budgets).toMatch(/Travel: net refund of/);
        expect(budgets).toMatch(/Uncategorized \(no budget\): [^\n]*18\.00/);
    });

    it('the daily message, with and without AI', async () => {
        await buildDailySummary();
        const { prompt } = vi.mocked(generateText).mock.calls.at(-1)![0] as { prompt: string };
        expect(prompt).toContain('*Food:* ₪120/₪500');
        expect(prompt).toContain('ללא קטגוריה: ₪18');
        expect(prompt).toContain('*הוצאות:* ₪158');
        expect(prompt).toContain('Example Grocer - ₪30 (Food) (זיכוי)');
        expect(prompt).not.toContain('Example salary');
        expect(prompt).toContain('Example market - ₪50 (Food)');
        expect(prompt).not.toContain('Example gift');

        vi.mocked(generateText).mockRejectedValueOnce(Object.assign(new Error('no key'), { code: 'AI_API_KEY_MISSING' }));
        const { text } = await buildDailySummary();
        expect(text).toContain('₪158');
        expect(text).toContain('ללא קטגוריה: ₪18');
        expect(text).not.toContain('Example card bill');
    });

    it('a refund lowers the billing cycle it is billed in', async () => {
        const actual = async (billingCycle: string) =>
            (await get(budgetVsActual, { billingCycle })).categories.find((c: any) => c.category === 'Home').actual_spent;
        expect(Number(await actual('2026-01'))).toBe(100);
        expect(Number(await actual('2026-02'))).toBe(-30);
    });

    it('an empty period is zero, with no Uncategorized line', async () => {
        const empty = { startDate: '2025-06-01', endDate: '2025-06-30' };
        const found = await executeFunction('get_transactions', empty) as any;
        expect(found.totalAmount).toBe(0);
        expect(found.averageTransaction).toBe(0);
        expect(await mcpText('get_budgets', { billingCycle: '2025-06' })).not.toContain('Uncategorized');
    });

    it('lists the rows behind the Uncategorized line', async () => {
        const list = await get(transactionsApi, { ...range, category: 'Uncategorized' });
        const found = list.items ?? list;
        // By category, so the bank row without one is listed too; callers mark or drop it
        expect(found.map((t: any) => t.name).sort())
            .toEqual(['Example Cafe', 'Example Kiosk', 'Example Stall', 'Example card bill']);
    });
});

// Replaces the fixture above, so it stays last
describe('a card purchase, a card refund, manual rows and a bank row', () => {
    beforeAll(async () => {
        await db.client.query('DELETE FROM transactions');
        const scenario: [string, string, number][] = [
            ['max', 'Example purchase', -100],
            ['max', 'Example refund', 30],
            ['manual', 'Example cash', -50],
            ['manual', 'Example income', 500],
            ['hapoalim', 'Example debit', -1000]
        ];
        for (const [index, [vendor, name, price]] of scenario.entries()) {
            await db.client.query(
                `INSERT INTO transactions (identifier, vendor, date, processed_date, name, price, category, type, status, account_number)
                 VALUES ($1, $2, $3, $3, $4, $5, 'Food', 'normal', 'completed', $6)`,
                [`scenario-${index}`, vendor, DAY, name, price, accountOf(vendor)]
            );
        }
    });

    it('is 120 in the budget, monthly summary, assistant, MCP tools and daily message', async () => {
        expect((await get(budgetVsActual, range)).totals.actual).toBe(120);

        for (const groupBy of ['last4digits', 'vendor']) {
            const items = (await get(monthlySummary, { ...range, groupBy })).items;
            expect(items.reduce((sum: number, row: any) => sum + Number(row.card_expenses), 0)).toBe(120);
        }

        expect((await executeFunction('get_spending_by_category', range) as any).totalSpending).toBe(120);
        expect((await executeFunction('get_transactions', range) as any).totalAmount).toBe(120);

        for (const args of [{}, { groupBy: 'last4digits' }, { groupBy: 'description' }]) {
            expect(await mcpText('get_monthly_summary', { ...range, ...args })).toMatch(/Total Card Expenses: [^\n]*120\.00/);
        }
        expect(await mcpText('get_category_breakdown', range)).toMatch(/Total Spending: [^\n]*120\.00/);
        expect(await mcpText('get_category_expenses', { ...range, category: 'Food' })).toMatch(/Total Spent: [^\n]*120\.00/);

        await buildDailySummary();
        const { prompt } = vi.mocked(generateText).mock.calls.at(-1)![0] as { prompt: string };
        expect(prompt).toContain('*הוצאות:* ₪120');
        vi.mocked(generateText).mockRejectedValueOnce(Object.assign(new Error('no key'), { code: 'AI_API_KEY_MISSING' }));
        expect((await buildDailySummary()).text).toContain('₪120');
    });
});
