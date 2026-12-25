import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { findDuplicates, describeDouble } from '../scripts/find-duplicates.js';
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
        expect(describeDouble(found[0])).toContain('2025-03-05  Coffee Shop  -25');
        expect(await allRows(c)).toEqual(before);
    });
});
