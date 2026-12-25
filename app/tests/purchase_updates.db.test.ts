import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('israeli-bank-scrapers', () => ({ createScraper: vi.fn() }));
vi.mock('../scrapers/core.js', () => ({
    RATE_LIMITED_VENDORS: [], getChromePath: vi.fn(), getScraperOptions: vi.fn(),
    getPreparePage: vi.fn(), sleep: vi.fn(), clearActiveSession: vi.fn()
}));

import { processScrapedAccounts, formatLocalDate } from '../pages/api/utils/scraperUtils.js';
import { sameName } from '../pages/api/utils/purchaseUpdates.js';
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
}, 90000);

afterAll(async () => { await db?.close(); });

beforeEach(async () => {
    await client.query('DELETE FROM transactions');
    await client.query('DELETE FROM card_ownership');
});

const DAY = daysAgo(20);
const day = (n: number) => addDays(DAY, n);

const done = (identifier: any, overrides: Record<string, any> = {}) => txn({ day: DAY, identifier, ...overrides });
const pending = (overrides: Record<string, any> = {}) =>
    txn({ day: DAY, identifier: undefined, status: 'pending', ...overrides });
const amount = (value: number) => ({ originalAmount: value, chargedAmount: value });
/** Payment `number` of 3 on a purchase of 300, dated as Visa Cal dates it. */
const payment = (identifier: any, number: number, overrides: Record<string, any> = {}) => done(identifier, {
    day: day((number - 1) * 7), originalAmount: -300, chargedAmount: -100, installments: { number, total: 3 }, ...overrides
});

const run = (txns: any[], vendor = 'visaCal', account = '1234') => sync(client, vendor, txns, credential, account);

const rows = async () => (await client.query(
    `SELECT *, date::text AS day, processed_date::text AS billed, price::float AS amount
     FROM transactions ORDER BY date, price, identifier`
)).rows;
const summary = async () => (await rows()).map(r => [r.day, r.amount, r.status]);
const total = async () => (await rows()).reduce((sum, r) => sum + r.amount, 0);

/** Two more syncs of the same data must leave every row as it is. */
async function stable(txns: any[], vendor = 'visaCal') {
    const before = await allRows(client);
    await run(txns, vendor);
    await run(txns, vendor);
    expect(await allRows(client)).toEqual(before);
}

/** What a user can change on a row. */
const edit = () => client.query(
    "UPDATE transactions SET category = 'Treats', category_source = 'cache', notes = 'birthday', is_favorite = true");
const expectEdited = (row: any) =>
    expect(row).toMatchObject({ category: 'Treats', category_source: 'cache', notes: 'birthday', is_favorite: true });

describe('same reference, new date', () => {
    it.each([1, -1])('updates the stored row when the date moves by %i', async (shift) => {
        await run([done('111')]);
        await edit();
        const stats = await run([done('111', { day: day(shift) })]);
        expect(stats.updatedTransactions).toBe(1);
        const [row, ...others] = await rows();
        expect(others).toEqual([]);
        expect(row).toMatchObject({ identifier: '111', day: day(shift), billed: addDays(day(shift), 20) });
        expectEdited(row);
        await stable([done('111', { day: day(shift) })]);
    });

    it('moves the billing date across the billing day', async () => {
        const at = (date: string) => done('111', { date: `${date}T12:00:00.000Z`, processedDate: undefined });
        await run([at('2025-03-09')]);
        expect((await rows())[0].billed).toBe('2025-03-09');
        await run([at('2025-03-10')]);
        expect((await rows()).map(r => [r.day, r.billed])).toEqual([['2025-03-10', '2025-04-09']]);
    });

    it('keeps the user category with update-on-rescrape on', async () => {
        await run([done('111')]);
        await edit();
        await processScrapedAccounts({
            client, companyId: 'visaCal', credentialId: credential, categorizationRules: [], categoryMappings: {},
            billingCycleStartDay: 10, updateCategoryOnRescrape: true, isBank: false,
            accounts: [{ accountNumber: '1234', txns: [done('111', { day: day(1), category: 'Other' })] }]
        });
        const [row, ...others] = await rows();
        expect(others).toEqual([]);
        expect(row.day).toBe(day(1));
        expectEdited(row);
    });

    it.each([
        ['a refund', done('111', { day: day(1), ...amount(25) })],
        ['another name', done('111', { day: day(1), description: 'Book Store' })],
        ['another amount', done('111', { day: day(1), ...amount(-40) })],
        ['a date two days away', done('111', { day: day(2) })]
    ])('keeps %s apart', async (_label, other) => {
        await run([done('111')]);
        await run([other]);
        expect(await rows()).toHaveLength(2);
        await stable([other]);
    });

    it('keeps later payments that share the reference', async () => {
        const txns = [1, 2, 3].map(number => payment('111', number, { day: day(number - 1) }));
        await run(txns);
        expect(await rows()).toHaveLength(3);
        await stable(txns);
    });

    it.each([false, true])('keeps two purchases that share a reference, a day apart (reversed: %s)', async (reversed) => {
        const txns = [done('111'), done('111', { day: day(1) })];
        if (reversed) txns.reverse();
        await run(txns);
        expect((await rows()).map(r => r.day)).toEqual([DAY, day(1)]);
        await stable(txns);
    });

    it('leaves an old double as it is', async () => {
        await run([done('111'), done('111', { day: day(1) })]);
        const before = await allRows(client);
        await run([done('111', { day: day(1) })]);
        expect(await allRows(client)).toEqual(before);
    });

    it('does not change what a bank does', async () => {
        await run([done('111')], 'hapoalim');
        await run([done('111', { day: day(1) })], 'hapoalim');
        expect(await rows()).toHaveLength(2);
    });

    it('leaves an Isracard row stored one day early (#148) as it is', async () => {
        await seed(client, { vendor: 'isracard', date: day(-1) });
        const before = await allRows(client);
        await run([done(1001, { date: israeliMidnight(DAY) })], 'isracard');
        expect(await allRows(client)).toEqual(before);
    });

    it.each([
        ['as Israeli midnight', israeliMidnight(DAY)],
        ['as that day', `${DAY}T12:00:00.000Z`]
    ])('keeps one row for an Isracard purchase saved one day early and sent %s', async (_label, date) => {
        await seed(client, { vendor: 'isracard', identifier: '1001', date: day(-1), provider_id: null });
        const sent = [done(1001, { date })];
        await run(sent, 'isracard');
        expect(await rows()).toHaveLength(1);
        await stable(sent, 'isracard');
    });
});

describe('pending, then completed', () => {
    it.each([0, 1, 3, -3])('completes the pending row %i days away', async (shift) => {
        await run([pending()]);
        await edit();
        const completed = [done('111', { day: day(shift) })];
        const stats = await run(completed);
        expect(stats.updatedTransactions).toBe(1);
        const [row, ...others] = await rows();
        expect(others).toEqual([]);
        expect(row).toMatchObject({ identifier: '111', provider_id: '111', day: day(shift), status: 'completed' });
        expectEdited(row);
        await stable(completed);
    });

    it('keeps two rows 4 days apart, and the pending one that is no longer sent', async () => {
        await run([pending()]);
        await run([done('111', { day: day(4) })]);
        expect(await summary()).toEqual([[DAY, -25, 'pending'], [day(4), -25, 'completed']]);
    });

    it('fills an empty category', async () => {
        await run([pending()]);
        await run([done('111', { day: day(1), category: 'Food' })]);
        expect((await rows())[0]).toMatchObject({ category: 'Food', category_source: 'scraper' });
    });

    it('matches a foreign purchase on the original amount and currency', async () => {
        const usd = { originalAmount: -10, originalCurrency: 'USD' };
        await run([pending({ ...usd, chargedAmount: -10 })]);
        await run([done('111', { ...usd, chargedAmount: -37.4, day: day(2) })]);
        expect(await summary()).toEqual([[day(2), -37.4, 'completed']]);
    });

    it('completes a pending row that has the same reference', async () => {
        await run([pending({ identifier: '111' })], 'max');
        await run([done('111', { day: day(2) })], 'max');
        expect(await summary()).toEqual([[day(2), -25, 'completed']]);
    });

    it('completes through direct insertTransaction calls', async () => {
        await importDirect(client, 'visaCal', [pending(), done('111', { day: day(1) })]);
        expect(await summary()).toEqual([[day(1), -25, 'completed']]);
    });

    it('does not downgrade a completed row when the pending one arrives again', async () => {
        await run([done('111')]);
        await stable([pending()]);
        expect(await summary()).toEqual([[DAY, -25, 'completed']]);
    });

    it.each([
        ['together', false],
        ['one at a time', true]
    ])('ends with two completed rows for two equal pending ones, completing %s', async (_label, apart) => {
        await run([pending(), pending({ day: day(2) })]);
        const completed = [done('222', { day: day(3) }), done('111', { day: day(1) })];
        if (apart) {
            await run([completed[0], pending()]);
            expect(await summary()).toEqual([[DAY, -25, 'pending'], [day(3), -25, 'completed']]);
        }
        await run(completed);
        expect(await summary()).toEqual([[day(1), -25, 'completed'], [day(3), -25, 'completed']]);
        await stable(completed);
    });

    it('ends with two rows for two equal purchases of the same day', async () => {
        await run([pending(), pending()]);
        expect(await rows()).toHaveLength(1);
        const completed = [done('111'), done('222')];
        await run(completed);
        expect(await summary()).toEqual([[DAY, -25, 'completed'], [DAY, -25, 'completed']]);
        await stable(completed);
    });

    it('keeps a same-day refund apart', async () => {
        await run([pending()]);
        await run([done('333', amount(25))]);
        expect(await summary()).toEqual([[DAY, -25, 'pending'], [DAY, 25, 'completed']]);
    });

    it.each([false, true])('gives the pending row to the completion of its date (reversed: %s)', async (reversed) => {
        await run([pending()]);
        await edit();
        const completed = [done('222', { day: day(1) }), done('111')];
        if (reversed) completed.reverse();
        await run(completed);
        const [first, second] = await rows();
        expect([first.identifier, second.identifier]).toEqual(['111', '222']);
        expectEdited(first);
        expect(second.notes).toBeNull();
        await stable(completed);
    });

    it.each([false, true])('matches the completions together (reversed: %s)', async (reversed) => {
        await run([pending(), pending({ day: day(3) })]);
        // Taken one at a time, day 2 would grab day 3 and leave day 4 nothing in reach.
        const completed = [done('111', { day: day(2) }), done('222', { day: day(4) })];
        if (reversed) completed.reverse();
        await run(completed);
        expect(await summary()).toEqual([[day(2), -25, 'completed'], [day(4), -25, 'completed']]);
        await stable(completed);
    });

    it.each([false, true])('moves an exact-date row to another completion when needed (reversed: %s)', async (reversed) => {
        await run([pending(), pending({ day: day(2) })]);
        const completed = [done('111', { day: day(2) }), done('222', { day: day(4) })];
        if (reversed) completed.reverse();
        await run(completed);
        expect(await summary()).toEqual([[day(2), -25, 'completed'], [day(4), -25, 'completed']]);
        await stable(completed);
    });

    it('completes the nearest of two pending rows for one completion', async () => {
        await run([pending(), pending({ day: day(3) })]);
        const completed = [done('111', { day: day(2) })];
        await run(completed);
        expect(await summary()).toEqual([[DAY, -25, 'pending'], [day(2), -25, 'completed']]);
        await stable(completed);
    });

    it.each([false, true])('gives one pending row to the nearer of two completions (reversed: %s)', async (reversed) => {
        await run([pending()]);
        await edit();
        const completed = [done('111', { day: day(1) }), done('222', { day: day(2) })];
        if (reversed) completed.reverse();
        await run(completed);
        const [first, second] = await rows();
        expect([first.identifier, second.identifier]).toEqual(['111', '222']);
        expect((await rows()).map(r => r.status)).toEqual(['completed', 'completed']);
        expectEdited(first);
        expect(second.notes).toBeNull();
        await stable(completed);
    });

    it('takes one row for a completion listed twice', async () => {
        await run([pending(), pending({ day: day(2) })]);
        const completed = [done('111', { day: day(1) }), done('111', { day: day(1) })];
        await run(completed);
        expect(await summary()).toEqual([[day(1), -25, 'completed'], [day(2), -25, 'pending']]);
    });

    it('takes the nearest date', async () => {
        await run([pending({ day: day(-3) }), pending({ day: day(1) })]);
        await run([done('111')]);
        expect(await summary()).toEqual([[day(-3), -25, 'pending'], [DAY, -25, 'completed']]);
    });

    it.each([
        ['another card', { txns: [done('111', { day: day(1) })], vendor: 'visaCal', account: '9999' }],
        ['another vendor', { txns: [done('111', { day: day(1) })], vendor: 'max', account: '1234' }],
        ['another name', { txns: [done('111', { day: day(1), description: 'Book Store' })], vendor: 'visaCal', account: '1234' }],
        ['the other direction', { txns: [done('111', { day: day(1), ...amount(25) })], vendor: 'visaCal', account: '1234' }],
        ['a second payment', { txns: [done('111', { day: day(1), installments: { number: 2, total: 3 } })], vendor: 'visaCal', account: '1234' }]
    ])('does not replace the pending row for %s', async (_label, { txns, vendor, account }) => {
        await run([pending()]);
        const [before] = await allRows(client);
        await run(txns, vendor, account);
        const after = await allRows(client);
        expect(after).toHaveLength(2);
        expect(after).toContainEqual(before);
    });

    it('never takes a completed row', async () => {
        await run([done('111')]);
        await run([done('222', { day: day(1) })]);
        expect(await rows()).toHaveLength(2);
    });

    it('inserts a later purchase on the old date, despite the history cache', async () => {
        await run([pending()]);
        // No reference, so the second purchase goes through the cache shortcut.
        await run([done(undefined, { day: day(2) }), done(undefined, { day: DAY, description: 'coffee shop' })]);
        expect(await summary()).toEqual([[DAY, -25, 'completed'], [day(2), -25, 'completed']]);
    });

    it('inserts on the old date after a redate', async () => {
        await run([done('111')]);
        await run([done('111', { day: day(1) }), done(undefined)]);
        expect((await rows()).map(r => r.day)).toEqual([DAY, day(1)]);
    });
});

describe('names cut short', () => {
    const FULL = 'Northern Lights Garden Supplies';
    const CUT = 'Northern Lights Garden Su';

    it('completes a max row whose completed name is cut, dated a day earlier', async () => {
        await run([pending({ description: FULL })], 'max');
        await edit();
        const completed = [done('abc111', { day: day(-1), description: CUT })];
        const stats = await run(completed, 'max');
        expect(stats.updatedTransactions).toBe(1);
        const [row, ...others] = await rows();
        expect(others).toEqual([]);
        expect(row).toMatchObject({ name: FULL, day: day(-1), status: 'completed', provider_id: 'abc111' });
        expectEdited(row);
        await stable(completed, 'max');
    });

    it.each([
        ['the pending one is cut', CUT, FULL, FULL],
        ['the pending one is longer', 'ABC >some city ISR', 'ABC', 'ABC >some city ISR']
    ])('completes a visaCal row when %s', async (_label, before, after, name) => {
        await run([pending({ description: before })]);
        await edit();
        const completed = [done('111', { description: after })];
        await run(completed);
        const [row, ...others] = await rows();
        expect(others).toEqual([]);
        expect(row).toMatchObject({ name, identifier: '111', status: 'completed' });
        expectEdited(row);
        await stable(completed);
    });

    it('adds nothing when a kept name comes back under a changed max reference', async () => {
        await run([pending({ description: FULL })], 'max');
        await run([done('abc111', { description: CUT })], 'max');
        await stable([done('abc111_1', { description: CUT })], 'max');
        expect(await rows()).toHaveLength(1);
    });

    it('updates the date of a row with a kept name', async () => {
        await run([pending({ description: FULL })], 'max');
        await run([done('abc111', { description: CUT })], 'max');
        await run([done('abc111', { day: day(1), description: CUT })], 'max');
        expect((await rows()).map(r => [r.name, r.day])).toEqual([[FULL, day(1)]]);
    });

    it.each([
        ['two different shops', 'Coffee Shop', 'Book Store'],
        ['a short name that ends inside a word', 'ABC', 'ABCDE Market'],
        ['names that only start alike', 'Northern Lights Cafe', 'Northern Lights Garden']
    ])('keeps %s as two rows', async (_label, before, after) => {
        await run([pending({ description: before })]);
        await run([done('111', { description: after })]);
        expect((await rows()).map(r => r.status).sort()).toEqual(['completed', 'pending']);
    });

    it('never matches an empty name', () => {
        expect(sameName('', 'Coffee Shop')).toBe(false);
        expect(sameName(' ', '')).toBe(false);
    });

    it.each([false, true])('keeps two equal purchases with cut names as two (reversed: %s)', async (reversed) => {
        await run([pending({ description: FULL }), pending({ description: FULL, day: day(2) })], 'max');
        const completed = [
            done('abc111', { day: day(-1), description: CUT }),
            done('abc222', { day: day(1), description: CUT })
        ];
        if (reversed) completed.reverse();
        await run(completed, 'max');
        expect((await rows()).map(r => [r.day, r.name, r.status]))
            .toEqual([[day(-1), FULL, 'completed'], [day(1), FULL, 'completed']]);
        await stable(completed, 'max');
    });

    it.each(['max', 'isracard'])('uses the sent name when a pending %s twin holds the longer one', async (vendor) => {
        const full = 'Northern Lights Garden Supplies';
        const at = (n: number) => (vendor === 'isracard' ? { day: day(n), date: israeliMidnight(day(n)) } : { day: day(n) });
        const open = (n: number) => pending({ ...at(n), description: full });
        const completed = (n: number) => done(undefined, { ...at(n), description: full.slice(0, 25) });
        await run([open(2), open(3)], vendor);
        const partly = [open(2), completed(2)];
        await run(partly, vendor);
        expect((await summary()).map(r => r.join()).sort()).toEqual(
            [`${day(2)},-25,completed`, `${day(2)},-25,pending`]);
        await stable(partly, vendor);
        const both = [completed(1), completed(2)];
        await run(both, vendor);
        expect(await summary()).toEqual([[day(1), -25, 'completed'], [day(2), -25, 'completed']]);
        await stable(both, vendor);
    });

    it('prefers an equal name over a nearer cut one', async () => {
        await run([pending({ description: 'ABC >some city ISR' }), pending({ day: day(2), description: 'ABC' })]);
        await run([done('111', { description: 'ABC' })]);
        expect((await rows()).map(r => [r.name, r.status]))
            .toEqual([['ABC', 'completed'], ['ABC >some city ISR', 'pending']]);
    });
});

describe('pending refunds', () => {
    // As visaCal sends them: the original amount of a pending refund has the sign of a purchase.
    const refunded = { originalAmount: -100, chargedAmount: 100 };
    const bought = amount(-100);
    const bothRows = (refundDay: string) => [[DAY, -100, 'completed'], [refundDay, 100, 'pending']];

    it.each([
        ['two days later', 2, 'visaCal', '111'],
        ['the same day', 0, 'visaCal', '111'],
        ['the same day, without a reference', 0, 'max', undefined]
    ])('keeps a pending refund beside its purchase, %s', async (_label, later, vendor, reference) => {
        const purchase = done(reference, bought);
        const refund = pending({ ...refunded, day: day(later), type: 'installments' });
        await run([purchase], vendor);
        await run([refund, purchase], vendor);
        expect(await summary()).toEqual(bothRows(day(later)));
        await stable([refund, purchase], vendor);
    });

    it.each([
        ['two days later', 2, 'visaCal', '111'],
        ['the same day', 0, 'visaCal', '111'],
        ['the same day, without a reference', 0, 'max', undefined]
    ])('does not turn a pending refund into the purchase, %s', async (_label, later, vendor, reference) => {
        const refund = pending({ ...refunded, day: day(later), type: 'installments' });
        await run([refund], vendor);
        const txns = [refund, done(reference, bought)];
        await run(txns, vendor);
        expect(await summary()).toEqual(bothRows(day(later)));
        await stable(txns, vendor);
    });

    it('keeps a pending refund apart from a stored row without a provider id', async () => {
        await seed(client, {
            identifier: 'old', vendor: 'visaCal', date: DAY, price: 100, original_amount: -100, status: 'pending'
        });
        const purchase = done('111', bought);
        await run([purchase]);
        expect(await summary()).toEqual(bothRows(DAY));
        await stable([purchase]);
    });

    it.each([-100, 100])('completes a pending refund as a refund (original amount %i)', async (originalAmount) => {
        await run([pending({ ...refunded, type: 'installments' })]);
        await edit();
        const completed = done('333', { originalAmount, chargedAmount: 100, day: day(1) });
        await run([completed]);
        const [row, ...others] = await rows();
        expect(others).toEqual([]);
        expect(row).toMatchObject({ identifier: '333', day: day(1), amount: 100, status: 'completed' });
        expectEdited(row);
        await stable([completed]);
    });
});

describe('completions without a usable reference', () => {
    it.each([
        ['max, no reference', 'max', undefined],
        ['isracard, no reference', 'isracard', undefined],
        ['isracard, placeholder reference', 'isracard', '0']
    ])('ends with two completed rows (%s)', async (_label, vendor, reference) => {
        for (const order of [[2, 4], [4, 2]]) {
            await client.query('DELETE FROM transactions');
            await run([pending(), pending({ day: day(2) })], vendor);
            const completed = order.map(n => done(reference, { day: day(n) }));
            await run(completed, vendor);
            expect(await summary()).toEqual([[day(2), -25, 'completed'], [day(4), -25, 'completed']]);
            await stable(completed, vendor);
        }
    });
});

describe('pending installments', () => {
    it.each([undefined, { number: 1, total: 3 }])('counts the purchase once (pending installments: %j)', async (installments) => {
        await run([pending({ ...amount(-300), installments })]);
        await edit();
        await run([payment('111', 1, { day: day(1) })]);
        const [row, ...others] = await rows();
        expect(others).toEqual([]);
        expect(row).toMatchObject({ amount: -100, status: 'completed', installments_number: 1, installments_total: 3 });
        expectEdited(row);

        const all = [1, 2, 3].map(number => payment('111', number, number === 1 ? { day: day(1) } : {}));
        await run(all);
        expect(await rows()).toHaveLength(3);
        expect(await total()).toBe(-300);
        await stable(all);
    });

    it('does not turn a still pending purchase into an installment', async () => {
        const stillPending = pending(amount(-300));
        await run([stillPending]);
        await run([stillPending, payment('111', 1)]);
        expect(await summary()).toEqual([[DAY, -300, 'pending'], [DAY, -100, 'completed']]);
    });
});

describe('interrupted and competing syncs', () => {
    it('rolls everything back when a sync fails after a row was completed', async () => {
        await run([pending()]);
        const before = await allRows(client);
        const completed = done('111', { day: day(1) });
        const failing = {
            query: async (sql: string, params?: any[]) => {
                if (sql === 'COMMIT') throw new Error('connection lost');
                return client.query(sql, params);
            }
        };
        await expect(sync(failing, 'visaCal', [completed], credential)).rejects.toThrow('connection lost');
        expect(await allRows(client)).toEqual(before);
        await run([completed]);
        expect(await summary()).toEqual([[day(1), -25, 'completed']]);
    });

    it('inserts when the pending row changes before it can be taken', async () => {
        await run([pending()]);
        let raced = false;
        const competing = {
            query: async (sql: string, params?: any[]) => {
                if (!raced && /UPDATE transactions AS t SET\s+identifier/.test(sql)) {
                    raced = true;
                    await client.query("UPDATE transactions SET status = 'completed'");
                }
                return client.query(sql, params);
            }
        };
        await sync(competing, 'visaCal', [done('111', { day: day(1) })], credential);
        expect(raced).toBe(true);
        expect(await rows()).toHaveLength(2);
    });

    it('does not throw without transactions, references or a card number', async () => {
        await run([]);
        await importDirect(client, 'visaCal', [done(undefined)], undefined);
        await run([done(undefined)], 'visaCal', '');
        expect(formatLocalDate(new Date(`${DAY}T12:00:00Z`))).toBe(DAY);
    });
});
