import { describe, it, expect } from 'vitest';
import {
    resolvePeriod,
    previousPeriods,
    periodBlockReason,
    hasEnoughHistory,
    remainderMedians,
    leftPerDay,
    addDays
} from '../utils/budgetForecast';

// All names and amounts below are made up.

const calendar = (start: string, end: string, today: string) =>
    resolvePeriod({ startDate: start, endDate: end, billingStartDay: 10, today });

const billing = (cycle: string, billingStartDay: number, today: string) =>
    resolvePeriod({ cycle, billingStartDay, today });

const row = (date: string, name: string, amount: number, category = 'Food', extra = {}) =>
    ({ date, name, price: -amount, category, ...extra });

// Three history months (Sep, Oct, Nov 2026); `build` returns the rows of one month
const months = ['2026-11', '2026-10', '2026-09'];
const history = (build: (month: string, index: number) => any[]) =>
    months.map((month, index) => ({ start: `${month}-01`, rows: build(month, index) }));

const medians = (currentRows: any[], historyRowsByPeriod: any[], day = 8, daysTotal = 30, budgeted: string[] = []) =>
    remainderMedians({ currentRows, historyRowsByPeriod, day, daysTotal, budgetedCategories: new Set(budgeted) });

describe('resolvePeriod', () => {
    it.each([
        ['2026-02-01', '2026-02-28', 28],
        ['2028-02-01', '2028-02-29', 29],
        ['2026-04-01', '2026-04-30', 30],
        ['2026-12-01', '2026-12-31', 31]
    ])('accepts the calendar month %s to %s', (start, end, days) => {
        expect(calendar(start, end, start)).toMatchObject({
            type: 'calendar', start, end, days_total: days, days_left: days, day: 1, status: 'current'
        });
    });

    it('builds a billing cycle that rolls over into January', () => {
        expect(billing('2026-12', 10, '2026-12-24')).toEqual({
            type: 'billing', start: '2026-12-10', end: '2027-01-09',
            days_total: 31, days_left: 17, day: 15, status: 'current'
        });
    });

    it('treats a start day of 1 as the calendar month', () => {
        expect(billing('2026-12', 1, '2026-12-24')).toMatchObject({ start: '2026-12-01', end: '2026-12-31' });
    });

    it('clamps a start day past the length of the month', () => {
        expect(billing('2026-02', 31, '2026-03-01')).toMatchObject({ start: '2026-02-28', end: '2026-03-30' });
    });

    it('counts days including today', () => {
        const at = (today: string) => calendar('2026-12-01', '2026-12-31', today);
        expect(at('2026-12-06')).toMatchObject({ day: 6, days_left: 26 });
        expect(at('2026-12-07')).toMatchObject({ day: 7, days_left: 25 });
        expect(at('2026-12-31')).toMatchObject({ day: 31, days_left: 1 });
        expect(periodBlockReason(at('2026-12-06'))).toBe('too_early');
        expect(periodBlockReason(at('2026-12-07'))).toBeNull();
    });

    it('marks past and future periods', () => {
        const past = calendar('2026-11-01', '2026-11-30', '2026-12-01');
        expect(past).toMatchObject({ status: 'past', days_left: 0 });
        expect(periodBlockReason(past)).toBe('past_period');

        const future = calendar('2027-01-01', '2027-01-31', '2026-12-24');
        expect(future).toMatchObject({ status: 'future', days_left: 31 });
        expect(periodBlockReason(future)).toBe('future_period');
    });

    it.each([
        ['a custom range', '2026-12-05', '2026-12-20'],
        ['several months', '2026-11-01', '2026-12-31'],
        ['an invalid date', '2026-02-01', '2026-02-31']
    ])('does not support %s', (_label, start, end) => {
        const period = calendar(start, end, '2026-12-24');
        expect(period).toMatchObject({ type: null, start, end, days_total: null, days_left: null, status: 'unsupported' });
        expect(periodBlockReason(period)).toBe('unsupported_range');
    });

    it('lists the previous periods, across a year boundary', () => {
        const periods = previousPeriods(billing('2027-01', 10, '2027-01-20'));
        expect(periods.map(p => [p.key, p.start, p.end])).toEqual([
            ['2026-12', '2026-12-10', '2027-01-09'],
            ['2026-11', '2026-11-10', '2026-12-09'],
            ['2026-10', '2026-10-10', '2026-11-09']
        ]);
    });

    it('keeps the configured start day after a short month', () => {
        const periods = previousPeriods(billing('2026-02', 31, '2026-03-01'), 3, 31);
        expect(periods.map(p => p.start)).toEqual(['2026-01-31', '2025-12-31', '2025-11-30']);
    });
});

describe('remainderMedians', () => {
    const later = [2300, 2500, 2400];
    const currentRows = [
        row('2026-12-01', 'Rent', 5000, 'Housing'),
        row('2026-12-05', 'Market', 800)
    ];

    it('counts a large early payment once, not as a daily rate', () => {
        const data = history((month, i) => [
            row(`${month}-01`, 'Rent', 5000, 'Housing'),
            row(`${month}-20`, 'Market', later[i])
        ]);
        const result = medians(currentRows, data);
        expect(5800 + result.total).toBe(8200); // a straight line would say 21,750
        expect(result.byCategory.get('Food')).toBe(2400);
    });

    it('skips rent that was paid earlier than usual', () => {
        const data = history((month, i) => [
            row(`${month}-10`, ' rent ', 5000, 'Housing'),
            row(`${month}-20`, 'Market', later[i])
        ]);
        expect(5800 + medians(currentRows, data).total).toBe(8200);
    });

    it('counts rent that was not paid yet once', () => {
        const data = history((month, i) => [
            row(`${month}-10`, 'Rent', 5000, 'Housing'),
            row(`${month}-20`, 'Market', later[i])
        ]);
        expect(800 + medians([currentRows[1]], data).total).toBe(8200);
    });

    it('matches the billing cycle example and ignores a one-off', () => {
        const amounts = [1900, 6400, 2100];
        const data = ['2026-11-10', '2026-10-10', '2026-09-10'].map((start, i) => ({
            start, rows: [row(addDays(start, 20), 'Shop', amounts[i])]
        }));
        expect(3100 + medians([], data, 15, 31).total).toBe(5200);
    });

    it('does not double a future-dated installment of the current period', () => {
        const plan = { installments_number: 3, installments_total: 12 };
        const data = history(month => [row(`${month}-15`, 'Sofa', 400, 'Home', plan)]);
        const current = [row('2026-12-15', 'Sofa', 400, 'Home', plan)];
        expect(medians(current, data).total).toBe(0);
    });

    it('skips a finished installment plan', () => {
        const data = history(month => [
            row(`${month}-15`, 'Sofa', 400, 'Home', { installments_number: 6, installments_total: 6 })
        ]);
        expect(medians([], data).total).toBe(0);
    });

    // `numbers` are the installment numbers charged in Nov, Oct and Sep
    const plan = (numbers: number[]) => history((month, i) => [
        row(`${month}-15`, 'Sofa', 400, 'Home', { installments_number: numbers[i], installments_total: 3 })
    ]);

    it('drops a plan that ended in the previous period', () => {
        const result = medians([], plan([3, 2, 1])); // 1/3 Sep, 2/3 Oct, 3/3 Nov
        expect(result.total).toBe(0);
        expect(result.byCategory.get('Home') ?? 0).toBe(0);
    });

    it('keeps a final payment still due later in this period', () => {
        const data = plan([2, 1, 0]);
        data[2].rows = []; // 1/3 Oct, 2/3 Nov, 3/3 due in December
        expect(medians([], data).total).toBe(400);
    });

    it('keeps a frequent merchant', () => {
        const data = history(month => [
            row(`${month}-12`, 'Bakery', 50),
            row(`${month}-19`, 'Bakery', 52)
        ]);
        expect(medians([row('2026-12-03', 'Bakery', 51)], data).total).toBe(102);
    });

    it('clamps refund-only remainders to zero', () => {
        const data = history(month => [row(`${month}-20`, 'Refund', -300)]);
        const result = medians([], data);
        expect(result.total).toBe(0);
        expect(result.byCategory.get('Food')).toBe(0);
    });

    it('counts a category that is absent from a period as zero', () => {
        const data = history((month, i) => [
            ...(i === 0 ? [] : [row(`${month}-20`, 'Vet', i * 100, 'Pets')]),
            row(`${month}-21`, 'Market', 1000)
        ]);
        const result = medians([], data, 8, 30, ['Pets']);
        expect(result.byCategory.get('Pets')).toBe(100);
        expect(result.budgetedOnly).toBe(100);
        expect(result.total).toBe(1100);
    });

    it('expects nothing more on the last day', () => {
        const data = history(month => [row(`${month}-30`, 'Market', 100)]);
        expect(medians([], data, 30, 30).total).toBe(0);
    });
});

describe('hasEnoughHistory', () => {
    const periods = previousPeriods(calendar('2026-12-01', '2026-12-31', '2026-12-24'));
    const full = [[{}], [{}], [{}]];

    it('needs rows in all three periods', () => {
        expect(hasEnoughHistory(periods, full, '2026-01-01')).toBe(true);
        expect(hasEnoughHistory(periods, [[], [], []], '2026-01-01')).toBe(false);
        expect(hasEnoughHistory(periods, [[{}], [], []], '2026-01-01')).toBe(false);
        expect(hasEnoughHistory(periods, [[{}], [{}], []], '2026-01-01')).toBe(false);
    });

    it('rejects a partly covered oldest period and an empty database', () => {
        expect(hasEnoughHistory(periods, full, '2026-09-07')).toBe(true);
        expect(hasEnoughHistory(periods, full, '2026-09-08')).toBe(false);
        expect(hasEnoughHistory(periods, full, null)).toBe(false);
    });
});

describe('leftPerDay', () => {
    it('rounds down and never goes below zero', () => {
        expect(leftPerDay(1000, 0, 3)).toBe(333);
        expect(leftPerDay(1000, 1200, 3)).toBe(0);
        expect(leftPerDay(1000, 750, 1)).toBe(250);
    });

    it('is null without a budget or remaining days', () => {
        expect(leftPerDay(0, 10, 3)).toBeNull();
        expect(leftPerDay(null, 10, 3)).toBeNull();
        expect(leftPerDay(1000, 10, 0)).toBeNull();
        expect(leftPerDay(1000, 10, null)).toBeNull();
    });
});
