import { describe, it, expect } from 'vitest';
import { buildBoard } from '../utils/board';

const day = (date: string, ...amounts: number[]) => ({ date, bankRecurring: amounts.map((amount) => ({ name: `p${amount}`, amount })) });
const board = (projection: ReturnType<typeof day>[], startingBalance = 100) =>
    buildBoard({ summary: { startingBalance }, accounts: [{}, {}], projection });

describe('buildBoard', () => {
    it('ignores today, keeps order and a running remainder', () => {
        const b = board([day('d0', -999), day('d1', 50, -30), { ...day('d2'), ccPayments: [{ displayName: 'Card', amount: -200 }] } as never]);
        expect(b.rows.map((r) => [r.name, r.remainsAfter, r.isNext, r.kind])).toEqual([
            ['p50', 150, false, 'recurring'], ['p-30', 120, true, 'recurring'], ['Card', -80, false, 'card'],
        ]);
        expect(b.accountCount).toBe(2);
    });

    it('has no next payment when everything comes in, and skips zero amounts', () => {
        const b = board([day('d0'), day('d1', 5, 0)]);
        expect(b.rows).toHaveLength(1);
        expect(b.rows[0].isNext).toBe(false);
    });

    it('does not drift on decimals', () => {
        expect(board([day('d0'), day('d1', -0.1, -0.2)], 0.3).rows[1].remainsAfter).toBe(0);
    });

    it('handles an empty response', () => {
        expect(buildBoard({})).toEqual({ balance: 0, rows: [], accountCount: 0 });
    });
});
