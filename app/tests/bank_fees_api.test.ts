import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getDB } from '../pages/api/db';
import handler from '../pages/api/reports/bank-fees';

vi.mock('../pages/api/db', () => ({
    getDB: vi.fn(),
    pool: { connect: vi.fn(), query: vi.fn(), on: vi.fn() },
}));

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

// All rows, names, accounts and amounts here are made up.
const dbRow = (identifier: string, overrides: Record<string, unknown> = {}) => ({
    identifier,
    vendor: 'max',
    name: 'דמי כרטיס',
    price: -10,
    date: '2026-03-02',
    processed_date: '2026-03-02',
    account_number: '1111',
    transaction_type: 'credit_card',
    credential_id: 1,
    linked_bank_account_id: null,
    custom_bank_account_number: null,
    is_hidden: false,
    vendor_nickname: null,
    ...overrides,
});

describe('GET /api/reports/bank-fees', () => {
    let client: { query: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> };
    let res: {
        status: ReturnType<typeof vi.fn>;
        json: ReturnType<typeof vi.fn>;
        setHeader: ReturnType<typeof vi.fn>;
    };

    const call = async (method = 'GET') => {
        await handler({ method, query: {} }, res);
        return res.json.mock.calls[0][0];
    };

    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        // Already 16 March in Israel.
        vi.setSystemTime(new Date('2026-03-15T23:30:00Z'));
        client = { query: vi.fn().mockResolvedValue({ rows: [] }), release: vi.fn() };
        (getDB as ReturnType<typeof vi.fn>).mockResolvedValue(client);
        res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn() };
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('returns the report shape from one read-only query with bound parameters', async () => {
        client.query.mockResolvedValue({ rows: [dbRow('a')] });
        const body = await call();

        expect(res.status).toHaveBeenCalledWith(200);
        expect(Object.keys(body).sort()).toEqual(
            ['accounts', 'hiddenRowsExcluded', 'months', 'period', 'rows', 'totals']);
        expect(body.period).toEqual({ from: '2025-04-01', to: '2026-03-16' });
        expect(body.months).toHaveLength(12);
        expect(body.totals.total).toBe(10);
        expect(body.accounts[0]).toMatchObject({ key: 'credit_card|max|1111', total: 10 });
        expect(body.rows[0]).toEqual({
            identifier: 'a', vendor: 'max', accountKey: 'credit_card|max|1111', date: '2026-03-02',
            name: 'דמי כרטיס', price: -10, kind: 'card_fee', amount: 10, duplicateOf: null,
        });

        expect(client.query).toHaveBeenCalledTimes(1);
        const [sql, params] = client.query.mock.calls[0];
        expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
        expect(params).toEqual(['2025-02-20', '2026-03-16', ['%דמי%', '%עמל%', '%ריבית%']]);
        expect(client.release).toHaveBeenCalled();
    });

    it('counts Bank and Income rows and leaves hidden accounts out', async () => {
        client.query.mockResolvedValue({
            rows: [
                dbRow('a', { category: 'Bank', transaction_type: 'bank', name: 'דמי ניהול' }),
                dbRow('b', { category: 'Income', name: 'ריבית מפקדון', price: 3 }),
                dbRow('c', { is_hidden: true }),
            ],
        });
        const body = await call();
        expect(body.totals).toMatchObject({ total: 10, interestReceived: 3 });
        expect(body.hiddenRowsExcluded).toBe(1);
        expect(client.query.mock.calls[0][0]).not.toMatch(/category/i);
    });

    it('accepts a missing account number and transaction type', async () => {
        client.query.mockResolvedValue({
            rows: [dbRow('a', { account_number: null, transaction_type: null, processed_date: null })],
        });
        const body = await call();
        expect(body.accounts[0]).toMatchObject({
            key: 'credit_card|max|', accountNumber: null, transactionType: 'credit_card',
        });
    });

    it('rejects other methods', async () => {
        await call('POST');
        expect(res.status).toHaveBeenCalledWith(405);
        expect(res.setHeader).toHaveBeenCalledWith('Allow', ['GET']);
        expect(getDB).not.toHaveBeenCalled();
    });

    it('answers 500 on a query error and releases the client', async () => {
        client.query.mockRejectedValue(new Error('boom'));
        await call();
        expect(res.status).toHaveBeenCalledWith(500);
        expect(client.release).toHaveBeenCalled();
    });
});
