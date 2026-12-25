/**
 * The rows behind the dialogs of the monthly summary screen. /api/transactions
 * returns one page (100 rows by default), so a dialog has to read every page or
 * its list does not add up to the figure it opens from.
 */
import { isSpendRow } from './cardSpend';

const PAGE_SIZE = 500;

interface TransactionRow {
    vendor: string;
    price: number;
}

/** Every transaction matching the filters of /api/transactions. */
export async function fetchAllTransactions<T>(filters: Record<string, string> | URLSearchParams): Promise<T[]> {
    const rows: T[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
        const params = new URLSearchParams(filters);
        params.set('limit', String(PAGE_SIZE));
        params.set('offset', String(offset));
        const response = await fetch(`/api/transactions?${params.toString()}`);
        if (!response.ok) {
            throw new Error('Failed to fetch transactions');
        }
        const page: T[] = await response.json();
        rows.push(...page);
        if (page.length < PAGE_SIZE) return rows;
    }
}

/** Every row that counts as spending among those matching the filters. */
export async function fetchSpendingRows<T extends TransactionRow>(filters: Record<string, string> | URLSearchParams): Promise<T[]> {
    return (await fetchAllTransactions<T>(filters)).filter(isSpendRow);
}
