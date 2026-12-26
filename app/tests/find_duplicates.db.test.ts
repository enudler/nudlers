import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { findDuplicates, findPendingBankRows, describePendingBankRows, describeDouble, summarize } from '../scripts/find-duplicates.js';
import { generateTransactionIdentifier } from '../pages/api/utils/transactionUtils.js';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { seed, allRows } from './helpers/dedup';

let db: TestDatabase;

beforeAll(async () => {
    db = await createTestDatabase();
    await applyMigrations(db.client);
}, 90000);

afterAll(async () => { await db?.close(); });

describe('find-duplicates report', () => {
    it('lists a proven double and a pending left-over, and writes nothing', async () => {
        const c = db.client;
        const row = { vendor: 'visaCal', date: '2025-03-04' };
        const hash = generateTransactionIdentifier(
            { identifier: '111', date: '2025-03-05', description: 'Coffee Shop', chargedAmount: -25 }, 'visaCal', '1234');
        await seed(c, { ...row, identifier: '111' });
        await seed(c, { ...row, identifier: hash, date: '2025-03-05' });
        await seed(c, { ...row, identifier: 'left-over', name: 'Book Store', price: -80, status: 'pending' });
        await seed(c, { ...row, identifier: '222', name: 'Book Store', price: -80, date: '2025-03-06' });
        // A repeat purchase on the next day.
        await seed(c, { ...row, identifier: '333', name: 'Bakery' });
        await seed(c, { ...row, identifier: '444', name: 'Bakery', date: '2025-03-05' });
        const before = await allRows(c);

        const found = await findDuplicates(c);

        expect(found.map(f => [f.kind, f.double.identifier, f.keep.identifier])).toEqual([
            ['same reference, new date', hash, '111'],
            ['pending left over', 'left-over', '222']
        ]);
        expect(summarize(found)).toEqual(['visaCal: 2 likely double(s), sum -105.00']);
        expect(describeDouble(found[0])).toContain('2025-03-05  Coffee Shop  -25');
        expect(await allRows(c)).toEqual(before);
    });

    it('finds a card bill saved twice, and not two real payments', async () => {
        const c = db.client;
        await c.query('DELETE FROM transactions');
        const row = { vendor: 'visaCal', name: 'ישראכרט גביה', date: '2025-03-04', original_amount: -1000 };
        const hash = generateTransactionIdentifier(
            { identifier: '111', date: '2025-03-04', description: row.name, chargedAmount: -1000 }, 'visaCal', '1234');
        await seed(c, { ...row, identifier: '111', price: 0, provider_id: '111' });
        await seed(c, { ...row, identifier: hash, price: -1000, provider_id: '111' });
        // A second real payment has a reference of its own.
        await seed(c, { ...row, identifier: '222', price: -1000, provider_id: '222' });

        const found = await findDuplicates(c);

        expect(found.map(f => [f.kind, f.double.identifier, f.keep.identifier]))
            .toEqual([['card bill saved twice', hash, '111']]);
    });

    it('keeps one completed purchase for one pending row only', async () => {
        const c = db.client;
        await c.query('DELETE FROM transactions');
        const row = { vendor: 'visaCal', status: 'pending' };
        await seed(c, { ...row, identifier: 'p4', date: '2025-03-04' });
        await seed(c, { ...row, identifier: 'p6', date: '2025-03-06' });
        await seed(c, { ...row, identifier: '111', date: '2025-03-05', status: 'completed' });

        const found = await findDuplicates(c);

        expect(found.map(f => [f.double.identifier, f.keep.identifier])).toEqual([['p4', '111']]);
    });

    it('never pairs a pending refund with the purchase it refunds', async () => {
        const c = db.client;
        await c.query('DELETE FROM transactions');
        const row = { vendor: 'visaCal', original_amount: -100 };
        await seed(c, { ...row, identifier: '111', date: '2025-03-01', price: -100 });
        await seed(c, { ...row, identifier: 'refund', date: '2025-03-03', price: 100, status: 'pending' });

        expect(await findDuplicates(c)).toEqual([]);
    });

    it('marks a pair whose amounts differ, and finds a next-day double of a longer name', async () => {
        const c = db.client;
        await c.query('DELETE FROM transactions');
        const usd = { vendor: 'visaCal', original_amount: -10, original_currency: 'USD', date: '2025-03-04' };
        await seed(c, { ...usd, identifier: 'p1', price: -10, status: 'pending' });
        await seed(c, { ...usd, identifier: '222', price: -37.4 });
        const at = { vendor: 'visaCal', name: 'Northern Lights Garden Supplies', date: '2025-03-11' };
        const cut = 'Northern Lights Garden Su';
        const hash = generateTransactionIdentifier(
            { identifier: '111', date: '2025-03-12', description: cut, chargedAmount: -25 }, 'visaCal', '1234');
        await seed(c, { ...at, identifier: '111' });
        await seed(c, { ...at, identifier: hash, name: cut, date: '2025-03-12' });

        const found = await findDuplicates(c);

        expect(found.map(f => [f.double.identifier, f.keep.identifier])).toEqual([[hash, '111'], ['p1', '222']]);
        expect(describeDouble(found[0])).not.toContain('amounts differ');
        expect(describeDouble(found[1])).toContain('CHECK, amounts differ: probable double -10, kept purchase -37.4');
    });

    it('matches names cut short, and sums each company', async () => {
        const c = db.client;
        await c.query('DELETE FROM transactions');
        const full = 'Northern Lights Garden Supplies';
        const cut = 'Northern Lights Garden Su';
        const at = { date: '2025-03-04' };
        await seed(c, { ...at, vendor: 'max', identifier: 'p1', name: full, price: -10.1, status: 'pending' });
        await seed(c, { ...at, vendor: 'max', identifier: 'c1', name: cut, price: -10.1, date: '2025-03-03' });
        await seed(c, { ...at, vendor: 'visaCal', identifier: 'p2', name: 'ABC >some city ISR', price: -20.2, status: 'pending' });
        await seed(c, { ...at, vendor: 'visaCal', identifier: 'c2', name: 'ABC', price: -20.2 });
        await seed(c, { ...at, vendor: 'visaCal', identifier: 'p3', name: 'XYZ', price: -30, status: 'pending' });
        await seed(c, { ...at, vendor: 'visaCal', identifier: 'c3', name: 'XYZAB Market', price: -30 });
        const before = await allRows(c);

        const found = await findDuplicates(c);

        expect(found.map(f => [f.double.identifier, f.keep.identifier]).sort()).toEqual([['p1', 'c1'], ['p2', 'c2']]);
        expect(summarize(found)).toEqual([
            'max: 1 likely double(s), sum -10.10',
            'visaCal: 1 likely double(s), sum -20.20'
        ]);
        expect(await allRows(c)).toEqual(before);
    });

    it('lists pending bank rows with and without a completed copy, and writes nothing', async () => {
        const c = db.client;
        await c.query('DELETE FROM transactions');
        const row = { vendor: 'hapoalim', date: '2025-03-04', price: -500, status: 'pending' };
        await seed(c, { ...row, identifier: 'p1', name: 'Demo transfer' });
        await seed(c, { ...row, identifier: 'p2', name: 'Other transfer' });
        await seed(c, { ...row, identifier: 'c1', name: 'Other transfer', date: '2025-03-09', status: 'completed' });
        await seed(c, { ...row, identifier: 'p3', name: 'Alone', price: -70 });
        await seed(c, { ...row, identifier: 'c3', name: 'Alone', price: 70, status: 'completed' });
        const before = await allRows(c);

        const found = await findPendingBankRows(c);

        expect(found.withCopy.map(f => [f.pending.identifier, f.completed.identifier, f.pending.check]))
            .toEqual([['p2', 'c1', true]]);
        expect(found.withoutCopy.map(r => [r.identifier, r.check])).toEqual([['p1', true], ['p3', false]]);
        expect(describePendingBankRows(found).join('\n')).toContain('CHECK: several candidates');
        expect(await findDuplicates(c)).toEqual([]);
        expect(await allRows(c)).toEqual(before);
    });

    it('prints both groups empty for an empty database', async () => {
        await db.client.query('DELETE FROM transactions');
        expect(describePendingBankRows(await findPendingBankRows(db.client))).toEqual([
            'Pending bank rows with a completed copy',
            'Pending bank rows with no completed copy'
        ]);
    });
});
