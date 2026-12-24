
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getDB } from '../pages/api/db';
import handler from '../pages/api/reports/budget-vs-actual';

// Mock the database module
vi.mock('../pages/api/db', () => ({
    getDB: vi.fn()
}));

// Mock the logger
vi.mock('../utils/logger.js', () => ({
    default: {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn()
    }
}));

// Mock getBillingCycleSql if needed, or rely on implementation if it's pure logic
// Since it's imported from utils/transaction_logic, we might want to mock it or let it run.
// Looking at the file, it imports { getBillingCycleSql } from "../../../utils/transaction_logic";
// It's probably better to let it run if it's a pure function, or mock it if it's complex.
// Let's assume it works or we can mock it.
// For integration safety, I'll mock the import to control the SQL it generates.
vi.mock('../../../utils/transaction_logic', () => ({
    getBillingCycleSql: vi.fn().mockReturnValue('mocked_date_logic = $1')
}));

describe('Budget VS Actual API', () => {
    let mockClient: any;
    let mockReq: any;
    let mockRes: any;

    beforeEach(() => {
        vi.clearAllMocks();

        mockClient = {
            query: vi.fn(),
            release: vi.fn()
        };

        (getDB as any).mockResolvedValue(mockClient);

        mockRes = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis(),
            setHeader: vi.fn()
        };

        mockReq = {
            method: 'GET',
            query: {}
        };
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('should return 405 for non-GET methods', async () => {
        mockReq.method = 'POST';
        await handler(mockReq, mockRes);
        expect(mockRes.status).toHaveBeenCalledWith(405);
    });

    it('should return 400 if required params are missing', async () => {
        mockReq.query = {}; // Missing cycle/dates
        await handler(mockReq, mockRes);
        expect(mockRes.status).toHaveBeenCalledWith(400);
        expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
            error: expect.stringContaining("required")
        }));
    });

    it('should generate report successfully for a billing cycle', async () => {
        mockReq.query = { billingCycle: '2023-01' };

        // Mocks for ensureTotalBudgetTable (1 call), billing start day (1 call)
        mockClient.query
            .mockResolvedValueOnce({}) // create table
            .mockResolvedValueOnce({ rows: [{ value: '10' }] }); // billing day

        // Promise.all mocks:
        // 1. actualResult
        // 2. budgetsResult
        // 3. totalBudgetResult
        mockClient.query
            .mockResolvedValueOnce({
                rows: [
                    { category: 'Food', actual_spent: '100' },
                    { category: 'Transport', actual_spent: '50' }
                ]
            }) // actuals
            .mockResolvedValueOnce({
                rows: [
                    { id: 1, category: 'Food', budget_limit: '200' },
                    { id: 2, category: 'Rent', budget_limit: '1000' }
                ]
            }) // budgets
            .mockResolvedValueOnce({
                rows: [{ budget_limit: '2000' }]
            }); // total budget

        await handler(mockReq, mockRes);

        expect(mockRes.status).toHaveBeenCalledWith(200);
        const response = mockRes.json.mock.calls[0][0];

        expect(response.cycle).toBe('2023-01');

        // Check categories merging
        // Food: actual 100, budget 200 -> remaining 100
        const food = response.categories.find((c: any) => c.category === 'Food');
        expect(food).toBeDefined();
        expect(food.actual_spent).toBe(100);
        expect(food.budget_limit).toBe(200);
        expect(food.remaining).toBe(100);

        // Transport: actual 50, no budget -> remaining -50 (budget 0)
        const transport = response.categories.find((c: any) => c.category === 'Transport');
        expect(transport).toBeDefined();
        expect(transport.budget_limit).toBe(0);
        expect(transport.actual_spent).toBe(50);
        // Logic check: remaining = budget - actual = 0 - 50 = -50
        expect(transport.remaining).toBe(-50);

        // Rent: actual 0, budget 1000 -> remaining 1000
        const rent = response.categories.find((c: any) => c.category === 'Rent');
        expect(rent).toBeDefined();
        expect(rent.actual_spent).toBe(0);
        expect(rent.remaining).toBe(1000);

        // Check totals
        // Total Budget: 200 + 1000 = 1200
        // Total Actual: 100 + 50 = 150
        expect(response.totals.budget).toBe(1200);
        expect(response.totals.actual).toBe(150);
    });

    it('should handle date range queries', async () => {
        mockReq.query = { startDate: '2023-01-01', endDate: '2023-01-31' };

        // Mocks for ensure table, settings
        mockClient.query
            .mockResolvedValueOnce({})
            .mockResolvedValueOnce({ rows: [] }); // default 10

        // Promise.all mocks
        mockClient.query
            .mockResolvedValueOnce({ rows: [] }) // actuals
            .mockResolvedValueOnce({ rows: [] }) // budgets
            .mockResolvedValueOnce({ rows: [] }); // total budget

        await handler(mockReq, mockRes);

        const actualQuery = mockClient.query.mock.calls[2][0]; // 0=ensure, 1=settings, 2=actuals
        expect(actualQuery).toContain('date >= $1 AND date <= $2');
    });

    it('should handle database errors', async () => {
        mockReq.query = { billingCycle: '2023-01' };
        mockClient.query.mockRejectedValue(new Error('DB Error'));

        await handler(mockReq, mockRes);

        expect(mockRes.status).toHaveBeenCalledWith(500);
    });

    describe('left per day and forecast', () => {
        // All names and amounts are made up.
        const tx = (period_key: string, date: string, name: string, amount: number, category: string) => ({
            period_key, date, name, price: -amount, category,
            installments_number: null, installments_total: null
        });

        const budgets = [
            { id: 1, category: 'Food', budget_limit: '3000' },
            { id: 2, category: 'Housing', budget_limit: '5000' }
        ];
        const actuals = [
            { category: 'Food', actual_spent: '800' },
            { category: 'Housing', actual_spent: '5000' },
            { category: 'Fun', actual_spent: '100' }
        ];

        // Rent on the 1st, groceries on the 20th of each month
        const monthRows = [
            tx('2026-12', '2026-12-01', 'Rent', 5000, 'Housing'),
            ...[['2026-11', 2300], ['2026-10', 2500], ['2026-09', 2400]].flatMap(([month, amount]) => [
                tx(month as string, `${month}-01`, 'Rent', 5000, 'Housing'),
                tx(month as string, `${month}-20`, 'Market', amount as number, 'Food')
            ])
        ];

        const run = async (query: any, now: string, {
            rows = monthRows as any[],
            earliest = '2026-01-01',
            total = [{ budget_limit: '8000' }] as any[],
            budgetRows = budgets
        } = {}) => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date(now));
            mockReq.query = query;
            mockClient.query
                .mockResolvedValueOnce({})
                .mockResolvedValueOnce({ rows: [{ value: '10' }] })
                .mockResolvedValueOnce({ rows: actuals })
                .mockResolvedValueOnce({ rows: budgetRows })
                .mockResolvedValueOnce({ rows: total })
                .mockResolvedValueOnce({ rows })
                .mockResolvedValueOnce({ rows: [{ earliest }] });
            await handler(mockReq, mockRes);
            expect(mockRes.status).toHaveBeenCalledWith(200);
            return mockRes.json.mock.calls[0][0];
        };

        const december = { startDate: '2026-12-01', endDate: '2026-12-31' };

        afterEach(() => {
            vi.useRealTimers();
        });

        it('returns the fields for the current calendar month', async () => {
            const response = await run(december, '2026-12-08T10:00:00Z');

            expect(response.period).toEqual({
                type: 'calendar', start: '2026-12-01', end: '2026-12-31',
                days_total: 31, days_left: 24, status: 'current'
            });
            expect(response.forecast).toEqual({ available: true, reason: null, history_periods: 3 });
            const byName = Object.fromEntries(response.categories.map((c: any) => [c.category, c]));
            expect(byName.Food).toMatchObject({ left_per_day: 91, expected_end: 3200, expected_over: true });
            expect(byName.Housing).toMatchObject({ left_per_day: 0, expected_end: 5000, expected_over: false });
            expect(byName.Fun).toMatchObject({ left_per_day: null, expected_end: 100, expected_over: false });
            expect(response.totals).toMatchObject({ left_per_day: 87, expected_end: 8300, expected_over: true });
            expect(response.totals.budgeted_only).toEqual({
                budget: 8000, actual: 5800, left_per_day: 91, expected_end: 8200, expected_over: true
            });
            expect(response.total_spend_budget).toMatchObject({ left_per_day: 87, expected_end: 8300, expected_over: true });
        });

        it('returns the fields for the current billing cycle', async () => {
            const rows = ['2026-11', '2026-10', '2026-09'].map((key, i) =>
                tx(key, `${key}-30`, 'Shop', [1900, 6400, 2100][i], 'Food'));
            const response = await run({ billingCycle: '2026-12' }, '2026-12-24T10:00:00Z', { rows });

            expect(response.period).toMatchObject({
                type: 'billing', start: '2026-12-10', end: '2027-01-09', days_total: 31, days_left: 17
            });
            expect(response.totals.expected_end).toBe(5900 + 2100);
            // the history query asks for the current and three previous cycles
            expect(mockClient.query.mock.calls[5][1].slice(0, 4))
                .toEqual(['2026-12', '2026-11', '2026-10', '2026-09']);
        });

        it('works on the last day', async () => {
            const response = await run(december, '2026-12-31T10:00:00Z');
            expect(response.period.days_left).toBe(1);
            expect(response.total_spend_budget).toMatchObject({ left_per_day: 2100, expected_end: 5900 });
        });

        it('runs no extra queries for a past period', async () => {
            const response = await run(december, '2027-01-02T10:00:00Z');
            expect(response.forecast).toEqual({ available: false, reason: 'past_period', history_periods: 0 });
            expect(response.period.days_left).toBe(0);
            expect(response.totals).toMatchObject({ left_per_day: null, expected_end: null, expected_over: false });
            expect(mockClient.query).toHaveBeenCalledTimes(5);
        });

        it('runs no extra queries before day 7 but still shows left per day', async () => {
            const response = await run(december, '2026-12-06T10:00:00Z');
            expect(response.forecast.reason).toBe('too_early');
            expect(response.total_spend_budget).toMatchObject({ left_per_day: 80, expected_end: null });
            expect(mockClient.query).toHaveBeenCalledTimes(5);
        });

        it('gives no forecast without enough history', async () => {
            const response = await run(december, '2026-12-08T10:00:00Z', { earliest: '2026-09-20' });
            expect(response.forecast.reason).toBe('not_enough_history');
            expect(response.totals.expected_end).toBeNull();
            expect(response.totals.left_per_day).toBe(87);
        });

        it('handles missing category and total budgets', async () => {
            const response = await run(december, '2026-12-08T10:00:00Z', { total: [], budgetRows: [] });
            for (const category of response.categories) {
                expect(category).toMatchObject({ left_per_day: null, expected_over: false });
            }
            expect(response.total_spend_budget).toMatchObject({
                budget_limit: null, remaining: null, left_per_day: null, expected_end: null, expected_over: false
            });
        });

        it('keeps the existing fields unchanged', async () => {
            const response = await run(december, '2026-12-08T10:00:00Z');
            expect(response.cycle).toBe('2026-12-01 to 2026-12-31');
            expect(response.categories.find((c: any) => c.category === 'Food')).toMatchObject({
                budget_id: 1, budget_limit: 3000, actual_spent: 800, remaining: 2200,
                percent_used: 26.7, has_budget: true, is_over_budget: false
            });
            expect(response.totals).toMatchObject({ budget: 8000, actual: 5900, remaining: 2100, percent_used: 73.8 });
            expect(response.total_spend_budget).toMatchObject({
                is_set: true, budget_limit: 8000, actual_spent: 5900, remaining: 2100,
                percent_used: 73.8, is_over_budget: false
            });
        });

        it('takes today from Israel time', async () => {
            const response = await run(
                { startDate: '2027-01-01', endDate: '2027-01-31' }, '2026-12-31T23:00:00Z');
            expect(response.period).toMatchObject({ status: 'current', days_left: 31 });
        });

        it('returns 500 and releases the client when a history query fails', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-12-08T10:00:00Z'));
            mockReq.query = december;
            mockClient.query
                .mockResolvedValueOnce({})
                .mockResolvedValueOnce({ rows: [] })
                .mockResolvedValueOnce({ rows: [] })
                .mockResolvedValueOnce({ rows: [] })
                .mockResolvedValueOnce({ rows: [] })
                .mockRejectedValueOnce(new Error('DB Error'));

            await handler(mockReq, mockRes);

            expect(mockRes.status).toHaveBeenCalledWith(500);
            expect(mockClient.release).toHaveBeenCalled();
        });
    });
});
