import { processScrapedAccounts, insertTransaction, formatLocalDate } from '../../pages/api/utils/scraperUtils.js';
import type pg from 'pg';

/** The day `n` days ago, as YYYY-MM-DD. */
export function daysAgo(n: number): string {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return formatLocalDate(d);
}

export function addDays(day: string, n: number): string {
    return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** What Isracard sends for a calendar day: Israeli midnight as a UTC instant (summer or winter time). */
export function israeliMidnight(day: string): string {
    const israelDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const summer = `${addDays(day, -1)}T21:00:00.000Z`;
    return israelDay.format(new Date(summer)) === day ? summer : `${addDays(day, -1)}T22:00:00.000Z`;
}

export function txn(overrides: Record<string, any> = {}): any {
    const day = overrides.day ?? daysAgo(10);
    const { day: _day, ...rest } = overrides;
    return {
        date: `${day}T12:00:00.000Z`,
        processedDate: `${addDays(day, 20)}T12:00:00.000Z`,
        originalAmount: -25,
        originalCurrency: 'ILS',
        chargedAmount: -25,
        description: 'Coffee Shop',
        status: 'completed',
        type: 'normal',
        identifier: 1001,
        ...rest
    };
}

export async function createCredential(client: pg.Client): Promise<number> {
    const res = await client.query("INSERT INTO vendor_credentials (vendor, nickname) VALUES ('test', 'test') RETURNING id");
    return res.rows[0].id;
}

export function sync(client: any, vendor: string, txns: any, credentialId: number, accountNumber = '1234') {
    return processScrapedAccounts({
        client,
        accounts: [{ accountNumber, txns }],
        companyId: vendor,
        credentialId,
        categorizationRules: [],
        categoryMappings: {},
        billingCycleStartDay: 10,
        updateCategoryOnRescrape: false,
        isBank: false
    });
}

/** The path of scripts/background-sync.js: no history cache and no surrounding transaction. */
export async function importDirect(client: any, vendor: string, txns: any[], accountNumber = '1234') {
    for (const t of txns) await insertTransaction(client, t, vendor, accountNumber, 'ILS');
}

export async function allRows(client: pg.Client): Promise<any[]> {
    const res = await client.query('SELECT * FROM transactions ORDER BY vendor, identifier');
    return res.rows;
}

/** A row as the code before #146 (and, for Isracard, before #148) wrote it. */
export async function seed(client: pg.Client, row: Record<string, any>) {
    const full: Record<string, any> = {
        identifier: '1001', vendor: 'max', date: daysAgo(10), name: 'Coffee Shop', price: -25,
        type: 'normal', original_amount: row.price ?? -25, original_currency: 'ILS', status: 'completed',
        account_number: '1234', ...row
    };
    const columns = Object.keys(full);
    await client.query(
        `INSERT INTO transactions (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
        Object.values(full)
    );
}
