import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mocks ──
vi.mock('../pages/api/db', () => ({
    getDB: vi.fn(),
}));
vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

vi.mock('../utils/anomaly/detectors/categorySpike', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../utils/anomaly/detectors/categorySpike')>();
    return { detectCategorySpikes: vi.fn(actual.detectCategorySpikes) };
});

import { detectCategorySpikes } from '../utils/anomaly/detectors/categorySpike';
import { evaluateAnomalies } from '../utils/anomaly/evaluate.js';
import { getDB } from '../pages/api/db';

function buildPriceHikeTransactions() {
    // 4 monthly charges from "Apple Music"; the 4th is a 50% jump.
    // Dates evenly spaced 30 days apart.
    const now = new Date();
    const months = [3, 2, 1, 0]; // months ago
    const amounts = [-19.9, -19.9, -19.9, -29.9];
    return months.map((mAgo, i) => {
        // setMonth() would land on non-existent days and roll over (Apr 31 -> May 1),
        // breaking the monthly cadence whenever the suite runs on the 29th-31st.
        const date = new Date(now);
        date.setDate(date.getDate() - mAgo * 30);
        return {
            identifier: `apple-${i}`,
            vendor: 'visaCal',
            name: 'Apple Music',
            price: amounts[i],
            category: 'Subscriptions',
            account_number: '1234',
            date: date.toISOString(),
            processed_date: date.toISOString(),
            transaction_type: 'credit_card',
        };
    });
}

describe('evaluateAnomalies', () => {
    let mockClient: any;

    beforeEach(() => {
        vi.clearAllMocks();
        mockClient = {
            query: vi.fn(),
            release: vi.fn(),
        };
        (getDB as any).mockResolvedValue(mockClient);
    });

    it('detects a price hike, persists it, and reports inserted=1', async () => {
        const txs = buildPriceHikeTransactions();
        mockClient.query
            // SELECT user-feedback labels (normal/dismissed) — none yet
            .mockResolvedValueOnce({ rows: [] })
            // SELECT transactions
            .mockResolvedValueOnce({ rows: txs })
            // INSERT result for the price-hike row
            .mockResolvedValueOnce({ rows: [{ was_inserted: true }] });

        const summary = await evaluateAnomalies();

        expect(summary.inserted).toBe(1);
        expect(summary.updated).toBe(0);
        expect(summary.detected).toBe(1);

        // Confirm the INSERT used the right SQL shape and 'price_hike' type.
        const insertCalls = mockClient.query.mock.calls.filter((c: any[]) =>
            String(c[0]).includes('INSERT INTO anomalies'),
        );
        expect(insertCalls).toHaveLength(1);
        expect(insertCalls[0][1][0]).toBe('price_hike'); // type param
        expect(mockClient.release).toHaveBeenCalled();
    });

    it('reports updated (not inserted) when the same fingerprint already exists', async () => {
        const txs = buildPriceHikeTransactions();
        mockClient.query
            // SELECT user-feedback labels — none.
            .mockResolvedValueOnce({ rows: [] })
            .mockResolvedValueOnce({ rows: txs })
            // The xmax=0 trick returns false when the row was UPDATEd, true when INSERTed.
            .mockResolvedValueOnce({ rows: [{ was_inserted: false }] });

        const summary = await evaluateAnomalies();

        expect(summary.inserted).toBe(0);
        expect(summary.updated).toBe(1);
    });

    it('gives the category spike detector spending rows only', async () => {
        const date = new Date().toISOString();
        mockClient.query
            .mockResolvedValueOnce({ rows: [] })
            .mockResolvedValueOnce({
                rows: [
                    { vendor: 'max', name: 'Example Grocer', price: -100, category: 'Food', date },
                    { vendor: 'hapoalim', name: 'Example card bill', price: -5000, category: 'Food', date },
                    { vendor: 'manual', name: 'Example market', price: -70, category: 'Food', date },
                    { vendor: 'manual', name: 'Example gift', price: 500, category: 'Food', date },
                ],
            });

        await evaluateAnomalies();

        expect(detectCategorySpikes).toHaveBeenCalledWith([
            { category: 'Food', amount: -100, date },
            { category: 'Food', amount: -70, date },
        ]);
    });

    it('returns 0 detected when there is nothing notable in the data', async () => {
        // Empty transaction list — no patterns to detect.
        mockClient.query
            // SELECT user-feedback labels — none.
            .mockResolvedValueOnce({ rows: [] })
            // SELECT transactions
            .mockResolvedValueOnce({ rows: [] });

        const summary = await evaluateAnomalies();

        expect(summary.detected).toBe(0);
        expect(summary.inserted).toBe(0);
        expect(summary.updated).toBe(0);
    });

    it('releases the DB client even when detection throws', async () => {
        mockClient.query.mockRejectedValueOnce(new Error('boom'));

        await expect(evaluateAnomalies()).rejects.toThrow('boom');
        expect(mockClient.release).toHaveBeenCalled();
    });

    it('suppresses re-fires for merchants the user has marked normal', async () => {
        // The detector finds a price hike on Apple Music exactly as before,
        // but the user has previously labelled the same merchant `normal` —
        // so the row should be suppressed (not inserted, not updated).
        const txs = buildPriceHikeTransactions();
        mockClient.query
            // SELECT user-feedback labels — Apple Music is marked normal.
            .mockResolvedValueOnce({
                rows: [{
                    type: 'price_hike',
                    payload: { merchant: 'Apple Music', accountNumber: '1234' },
                    status: 'normal',
                    dismissed_at: null,
                }],
            })
            .mockResolvedValueOnce({ rows: txs });

        const summary = await evaluateAnomalies();

        expect(summary.detected).toBe(1);
        expect(summary.inserted).toBe(0);
        expect(summary.updated).toBe(0);
        expect(summary.suppressed).toBe(1);
        // Critically: NO INSERT call should have been made.
        const insertCalls = mockClient.query.mock.calls.filter((c: any[]) =>
            String(c[0]).includes('INSERT INTO anomalies'),
        );
        expect(insertCalls).toHaveLength(0);
    });

    it('expires `dismissed` suppression after the 60-day window', async () => {
        const txs = buildPriceHikeTransactions();
        // Dismissed 90 days ago — past the 60-day window, should re-fire.
        const longAgo = new Date(Date.now() - 90 * 86400 * 1000).toISOString();
        mockClient.query
            .mockResolvedValueOnce({
                rows: [{
                    type: 'price_hike',
                    payload: { merchant: 'Apple Music', accountNumber: '1234' },
                    status: 'dismissed',
                    dismissed_at: longAgo,
                }],
            })
            .mockResolvedValueOnce({ rows: txs })
            .mockResolvedValueOnce({ rows: [{ was_inserted: true }] });

        const summary = await evaluateAnomalies();
        expect(summary.inserted).toBe(1);
        expect(summary.suppressed).toBe(0);
    });
});
