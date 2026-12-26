import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('israeli-bank-scrapers', () => ({ createScraper: vi.fn() }));
vi.mock('../scrapers/core.js', () => ({
    RATE_LIMITED_VENDORS: [], getChromePath: vi.fn(), getScraperOptions: vi.fn(),
    getPreparePage: vi.fn(), sleep: vi.fn(), clearActiveSession: vi.fn()
}));

import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { daysAgo, addDays, txn, createCredential, sync, importDirect, allRows } from './helpers/dedup';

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

const movement = (overrides: Record<string, any> = {}) => txn({
    day: DAY, identifier: undefined, description: 'Demo transfer', originalAmount: -500, chargedAmount: -500, ...overrides
});
const pending = (overrides: Record<string, any> = {}) => movement({ status: 'pending', ...overrides });
const done = (overrides: Record<string, any> = {}) =>
    movement({ day: day(1), description: 'Demo transfer to savings', identifier: 'c1', ...overrides });

const run = (txns: any[], account = '1234') => sync(client, 'hapoalim', txns, credential, account);

const rows = async () => (await client.query(
    `SELECT *, date::text AS day, price::float AS amount FROM transactions ORDER BY date, name, identifier`
)).rows;
const summary = async () => (await rows()).map(r => [r.day, r.name, r.amount, r.status]);

async function stable(txns: any[]) {
    const before = await allRows(client);
    await run(txns);
    await run(txns);
    expect(await allRows(client)).toEqual(before);
}

const edit = () => client.query("UPDATE transactions SET category = 'Savings', notes = 'for the trip'");

describe('a pending bank movement that completes', () => {
    it('becomes one row under another name and date, keeping notes and category', async () => {
        await run([pending()]);
        await edit();
        const stats = await run([done({ category: 'Other' })]);
        expect(stats.updatedTransactions).toBe(1);
        expect(await summary()).toEqual([[day(1), 'Demo transfer to savings', -500, 'completed']]);
        expect((await rows())[0]).toMatchObject({ identifier: 'c1', category: 'Savings', notes: 'for the trip' });
        await stable([done()]);
    });

    it.each([
        ['with a reference', { identifier: 'r1' }],
        ['without one', { identifier: undefined }]
    ])('is completed when nothing else changes, %s', async (_label, extra) => {
        await run([pending(extra)]);
        await edit();
        await run([movement(extra)]);
        expect(await summary()).toEqual([[DAY, 'Demo transfer', -500, 'completed']]);
        expect((await rows())[0].notes).toBe('for the trip');
        await stable([movement(extra)]);
    });

    it('takes the sent name when the reference is the same and the name is cut', async () => {
        await run([pending({ identifier: 'r1', description: 'Demo transfer to savings' })]);
        await run([movement({ identifier: 'r1' })]);
        expect(await summary()).toEqual([[DAY, 'Demo transfer', -500, 'completed']]);
    });

    it('stays two rows for two equal transfers that keep name and date', async () => {
        const names = ['Demo transfer A', 'Demo transfer B'];
        await run(names.map(description => pending({ description })));
        const completed = names.map((description, i) => movement({ description, identifier: `c${i}` }));
        await run(completed);
        expect(await summary()).toEqual(names.map(name => [DAY, name, -500, 'completed']));
        await stable(completed);
    });

    it('changes nothing for two equal transfers that both change name', async () => {
        await run([pending({ description: 'Demo A' }), pending({ description: 'Demo B' })]);
        const completed = [done({ description: 'Demo C' }), done({ description: 'Demo D', identifier: 'c2' })];
        await run(completed);
        expect((await summary()).map(r => [r[1], r[3]])).toEqual(
            [['Demo A', 'pending'], ['Demo B', 'pending'], ['Demo C', 'completed'], ['Demo D', 'completed']]);
        await stable(completed);
    });

    it.each([
        ['two completed movements and one pending', ['P'], ['C', 'D']],
        ['one completed movement and two pending', ['P', 'Q'], ['C']]
    ])('updates nothing for %s', async (_label, before, after) => {
        await run(before.map(description => pending({ description })));
        await run(after.map((description, i) => done({ description, identifier: `c${i}` })));
        expect((await summary()).map(r => [r[1], r[3]])).toEqual(
            [...before.map(name => [name, 'pending']), ...after.map(name => [name, 'completed'])]);
    });

    it.each([
        ['under another name', done()],
        ['under the same name', movement({ identifier: 'c1' })]
    ])('leaves a pending row the bank still sends, beside a completion %s', async (_label, completed) => {
        await run([pending()]);
        const before = (await allRows(client))[0];
        await run([pending(), completed]);
        expect((await allRows(client)).find(r => r.status === 'pending')).toEqual(before);
    });

    it.each([
        ['six days apart', done({ day: day(6) }), '1234'],
        ['in another account', done(), '9999'],
        ['of the opposite sign', done({ originalAmount: 500, chargedAmount: 500 }), '1234']
    ])('does not take a row %s', async (_label, completed, account) => {
        await run([pending()]);
        await run([completed], account);
        expect((await rows()).map(r => r.status).sort()).toEqual(['completed', 'pending']);
    });

    it('takes a row exactly five days apart', async () => {
        await run([pending()]);
        await run([done({ day: day(5) })]);
        expect(await summary()).toEqual([[day(5), 'Demo transfer to savings', -500, 'completed']]);
    });

    it.each([false, true])('gives the same result whatever the batch order (reversed: %s)', async (reversed) => {
        await run([pending({ description: 'P' })]);
        const batch = [done({ description: 'P', day: DAY, identifier: 'c1' }), done({ description: 'D', identifier: 'c2' })];
        if (reversed) batch.reverse();
        await run(batch);
        expect(await summary()).toEqual([[DAY, 'P', -500, 'completed'], [day(1), 'D', -500, 'completed']]);
    });

    it('promotes one row when the reference is reused, and does not duplicate it', async () => {
        await run([movement({ identifier: '7', description: 'Older payment', day: day(-9), originalAmount: -40, chargedAmount: -40 })]);
        await run([pending()]);
        const completed = [done({ identifier: '7' })];
        await run(completed);
        expect((await summary()).map(r => [r[1], r[3]])).toEqual(
            [['Older payment', 'completed'], ['Demo transfer to savings', 'completed']]);
        await stable(completed);
    });

    it('rolls the whole account back on an error', async () => {
        await run([pending()]);
        const before = await allRows(client);
        const broken = movement({ description: 'x'.repeat(200), identifier: 'c2', originalAmount: -1, chargedAmount: -1 });
        await expect(run([done(), broken])).rejects.toThrow();
        expect(await allRows(client)).toEqual(before);
    });

    it('is not guessed by a direct insert, which sees one movement at a time', async () => {
        await run([pending()]);
        await importDirect(client, 'hapoalim', [done()]);
        expect((await rows()).map(r => r.status).sort()).toEqual(['completed', 'pending']);
    });
});
