/** The station board: what leaves the bank next, built from the projection response. */

interface BoardEvent { name?: string; displayName?: string; amount: number; account_number?: string; is_manual?: boolean }

export interface ProjectionResponse {
    summary?: { startingBalance: number };
    accounts?: unknown[];
    projection?: { date: string; bankRecurring?: BoardEvent[]; ccPayments?: BoardEvent[] }[];
}

export interface BoardRow {
    date: string;
    name: string;
    amount: number;
    remainsAfter: number;
    kind: 'recurring' | 'card';
    /** The next payment: the first outgoing row. */
    isNext: boolean;
    account?: string;
    manual?: boolean;
}

export interface Board {
    balance: number;
    rows: BoardRow[];
    accountCount: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;

export function buildBoard(response: ProjectionResponse): Board {
    const balance = Number(response.summary?.startingBalance ?? 0);
    let remains = balance;
    let hasNext = false;
    const rows: BoardRow[] = [];
    // Day 0 is today and carries no events.
    for (const day of (response.projection ?? []).slice(1)) {
        const events = [
            ...(day.bankRecurring ?? []).map((e) => ({ name: e.name ?? '', amount: Number(e.amount), kind: 'recurring' as const, account: e.account_number, manual: e.is_manual })),
            ...(day.ccPayments ?? []).map((e) => ({ name: e.displayName ?? e.name ?? '', amount: Number(e.amount), kind: 'card' as const, account: e.account_number })),
        ];
        for (const event of events) {
            if (!event.amount) continue;
            remains = cents(remains + event.amount);
            const isNext: boolean = !hasNext && event.amount < 0;
            hasNext = hasNext || isNext;
            rows.push({ ...event, date: day.date, remainsAfter: remains, isNext });
        }
    }
    return { balance, rows, accountCount: response.accounts?.length ?? 0 };
}
