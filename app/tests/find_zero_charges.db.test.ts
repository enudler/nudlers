import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { findAffected, describeAffected, summarize } from '../scripts/find-zero-charges.js';
import { CARRIED_CHARGE_NAME } from '../pages/api/utils/amounts.js';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { seed, allRows } from './helpers/dedup';

let db: TestDatabase;

beforeAll(async () => {
    db = await createTestDatabase();
    await applyMigrations(db.client);
}, 90000);

afterAll(async () => { await db?.close(); });

describe('find-zero-charges report', () => {
    it('lists a waived fee and a carried charge, and writes nothing', async () => {
        const c = db.client;
        const fee = { vendor: 'max', date: '2025-03-04', name: 'דמי כרטיס', price: -20 };
        await seed(c, { ...fee, identifier: 'waived', memo: 'הנחה 20.00 ש"ח' });
        await seed(c, {
            vendor: 'isracard', date: '2025-03-05', identifier: 'carried', name: CARRIED_CHARGE_NAME, price: -50
        });
        await seed(c, { ...fee, identifier: 'partial', date: '2025-03-06', memo: 'הנחה 5.00 ש"ח' });
        await seed(c, {
            ...fee, identifier: 'half', date: '2025-03-06', price: -10, original_amount: -20, memo: 'הנחה 10.00 ש"ח'
        });
        await seed(c, { ...fee, identifier: 'no-memo', date: '2025-03-07' });
        await seed(c, { ...fee, identifier: 'already-zero', date: '2025-03-08', price: 0, memo: 'הנחה 100%' });
        await seed(c, { ...fee, identifier: 'purchase', name: 'Book Store', memo: 'הנחה 20.00' });
        const before = await allRows(c);

        const found = await findAffected(c);

        expect(found.map((f: any) => [f.kind, f.row.identifier])).toEqual([
            ['waived fee', 'waived'],
            ['carried charge', 'carried']
        ]);
        expect(summarize(found)).toEqual([
            'isracard: 1 affected row(s), sum -50.00',
            'max: 1 affected row(s), sum -20.00'
        ]);
        expect(describeAffected(found[0])).toContain('2025-03-04  דמי כרטיס  -20');
        expect(await allRows(c)).toEqual(before);
    });

    it.each([['הנחה 100%', -20], ['הנחה של 1,250.00', -1250]])('reads the memo "%s"', async (memo, price) => {
        await seed(db.client, { identifier: memo, name: 'עמלת כרטיס', date: '2025-04-01', price, memo });
        const found = await findAffected(db.client);
        expect(found.map((f: any) => f.row.identifier)).toContain(memo);
    });
});
