/** Made-up data for /design. The repository is public: nothing here is real. */
import type { Board } from '../../utils/board';
import type { Transaction } from '../CategoryDashboard/components/TransactionsTable';
import { buildBoard } from '../../utils/board';

export const BOARD: Board = buildBoard({
    summary: { startingBalance: 16500 },
    accounts: [{}],
    projection: [
        { date: '2030-01-01' },
        { date: '2030-01-02', bankRecurring: [{ name: 'Rent (made up)', amount: -4200 }] },
        { date: '2030-01-05', bankRecurring: [{ name: 'חשמל לדוגמה', amount: -410 }] },
        { date: '2030-01-09', bankRecurring: [{ name: 'Salary (made up)', amount: 9800 }] },
        { date: '2030-01-10', ccPayments: [{ displayName: 'Sample card 0000', amount: -23100 }] },
    ],
});

export const SPENT = [
    { date: '2030-01-01', name: 'Sample Market', price: -312 },
    { date: '2029-12-30', name: 'בית קפה לדוגמה', price: -48 },
];

export const CATEGORIES = [
    { name: 'Groceries', total: -2140 },
    { name: 'תחבורה', total: -860 },
    { name: 'Leisure', total: -420 },
];

export const TRANSACTIONS: Transaction[] = SPENT.map((tx, i) => ({
    ...tx, category: CATEGORIES[i].name, identifier: `sample-${i}`, vendor: 'sample',
}));

export const BALANCE_LINE = [16500, 12300, 11890, 21690, -1410, -1410];
