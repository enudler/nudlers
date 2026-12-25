/**
 * A card that two logins can see: saved from whichever login returns it, once,
 * against a real database. All names, numbers and merchants are made up.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { createTestDatabase, applyMigrations, TestDatabase } from './helpers/postgres';
import {
    processScrapedAccounts,
    insertScrapeAudit,
    updateScrapeAudit,
    resetCategoryCache,
    runScraper,
} from '../pages/api/utils/scraperUtils';
import { getDB } from '../pages/api/db';
import runHandler from '../pages/api/scrapers/run';
import runStreamHandler from '../pages/api/scrapers/run-stream';
import syncAllHandler from '../pages/api/scrapers/sync-all-stream';
import { runBackgroundSync } from '../scripts/background-sync.js';

process.env.TZ = 'UTC';

const shared = vi.hoisted(() => ({ client: null as any }));
const asPooled = () => ({ query: (...args: any[]) => shared.client.query(...args), release: () => { } });

vi.mock('../pages/api/db', () => ({ getDB: vi.fn() }));
vi.mock('pg', async (importOriginal) => {
    const actual = await importOriginal<any>();
    class Pool {
        async connect() { return asPooled(); }
        async end() { }
    }
    return { ...actual, default: { ...actual.default, Pool }, Pool };
});
vi.mock('../pages/api/utils/encryption', () => ({
    decrypt: (value: string) => value,
    encrypt: (value: string) => value,
    VaultLockedError: class VaultLockedError extends Error { }
}));
vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('../pages/api/utils/scraperUtils', async (importOriginal) => ({
    ...await importOriginal<any>(),
    runScraper: vi.fn()
}));

let db: TestDatabase;
/** Accounts each login's company returns, by username. */
let returns: Record<string, any[]> = {};

beforeAll(async () => {
    db = await createTestDatabase();
    await applyMigrations(db.client);
    shared.client = db.client;
    // PGlite starts and migrates slowly on a small machine.
}, 120000);

afterAll(async () => {
    await db?.close();
});

beforeEach(async () => {
    await db.client.query('TRUNCATE transactions, card_ownership, scrape_events, vendor_credentials RESTART IDENTITY CASCADE');
    resetCategoryCache();
    returns = {};
    vi.mocked(getDB).mockImplementation(async () => asPooled() as any);
    vi.mocked(runScraper).mockReset();
    vi.mocked(runScraper).mockImplementation(async (_client: any, _options: any, credentials: any) =>
        ({ success: true, accounts: structuredClone(returns[credentials.username] || []) }));
});

const day = (ago: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - ago);
    return d.toISOString().slice(0, 10);
};

function txn(overrides: Record<string, unknown> = {}) {
    const date = (overrides.date as string) || `${day(5)}T00:00:00.000Z`;
    return {
        date,
        processedDate: date,
        originalAmount: -50,
        originalCurrency: 'ILS',
        chargedAmount: -50,
        description: 'Invented Bakery',
        status: 'completed',
        type: 'normal',
        identifier: 'ref-1',
        ...overrides
    };
}

const card = (txns: any, extra: Record<string, unknown> = {}) => ({ accountNumber: '0001', txns, ...extra });

async function login(vendor: string, username: string) {
    const res = await db.client.query(
        `INSERT INTO vendor_credentials (vendor, username, password, nickname) VALUES ($1, $2, 'made-up', $3) RETURNING id`,
        [vendor, username, username]
    );
    return res.rows[0].id as number;
}

async function own(vendor: string, credentialId: number, accountNumber = '0001') {
    await db.client.query('INSERT INTO card_ownership (vendor, account_number, credential_id) VALUES ($1, $2, $3)',
        [vendor, accountNumber, credentialId]);
}

/** One sync as the save paths do it: audit row, shared processing, report. */
async function sync(credentialId: number, vendor: string, accounts: any[]) {
    const auditId = await insertScrapeAudit(db.client, 'test', vendor, new Date(), undefined, credentialId);
    try {
        const stats = await processScrapedAccounts({
            client: db.client,
            accounts: structuredClone(accounts),
            companyId: vendor,
            credentialId,
            categorizationRules: [],
            categoryMappings: {},
            billingCycleStartDay: 10,
            updateCategoryOnRescrape: false,
            isBank: vendor === 'leumi'
        });
        await updateScrapeAudit(db.client, auditId!, 'success', 'ok', stats);
        return stats;
    } catch (err: any) {
        await updateScrapeAudit(db.client, auditId!, 'failed', err.message);
        throw err;
    }
}

async function rows() {
    const res = await db.client.query(
        `SELECT identifier, to_char(date, 'YYYY-MM-DD') AS date, name, price::float AS price, account_number,
                status, installments_number, installments_total, transaction_type,
                to_char(processed_date, 'YYYY-MM-DD') AS processed_date
         FROM transactions ORDER BY date, name, price, identifier`
    );
    return res.rows;
}

async function ownership() {
    return (await db.client.query('SELECT * FROM card_ownership ORDER BY vendor, account_number')).rows;
}

const owners = async () => (await ownership()).map(r => r.credential_id);

describe('credit card takeover', () => {
    it('saves a card only the second login returns and makes it the owner', async () => {
        const a = await login('visaCal', 'login-a');
        const b = await login('visaCal', 'login-b');
        await own('visaCal', a);

        const stats = await sync(b, 'visaCal', [card([txn()])]);

        expect(await rows()).toHaveLength(1);
        expect(await owners()).toEqual([b]);
        expect(stats).toMatchObject({ changedOwnerCards: 1, skippedCards: 0, savedTransactions: 1 });
    });

    it('counts nothing for a new card or the same owner', async () => {
        const a = await login('max', 'login-a');
        expect((await sync(a, 'max', [card([txn()])])).changedOwnerCards).toBe(0);
        expect((await sync(a, 'max', [card([txn()])])).changedOwnerCards).toBe(0);
    });

    it.each([
        ['no balance', undefined, []],
        ['a new balance', -12.5, ['balance', 'balance_updated_at']]
    ])('changes only the owner on the row, with %s', async (_label, balance, alsoChanged) => {
        const a = await login('isracard', 'login-a');
        const b = await login('isracard', 'login-b');
        const bank = await login('leumi', 'login-bank');
        await db.client.query(
            `INSERT INTO card_ownership (vendor, account_number, credential_id, linked_bank_account_id,
                custom_bank_account_number, custom_bank_account_nickname, is_hidden, balance, balance_updated_at)
             VALUES ('isracard', '0001', $1, $2, '000-111', 'Invented joint', true, 100, '2020-01-01')`,
            [a, bank]
        );
        const [before] = await ownership();

        await sync(b, 'isracard', [card([txn()], balance === undefined ? {} : { balance })]);

        const [after] = await ownership();
        const changed = Object.keys(before).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
        expect(changed.sort()).toEqual(['credential_id', ...alsoChanged].sort());
    });

    const at = (ago: number) => `${day(ago)}T00:00:00.000Z`;
    const noRef = { identifier: undefined };
    const pending = { ...noRef, status: 'pending' };
    const installment = (number: number, ago: number) => txn({
        date: at(ago), identifier: 'plan-9', originalAmount: -300, chargedAmount: -100,
        type: 'installments', installments: { number, total: 3 }
    });

    // Each scenario is what the company returns on successive syncs (the last one repeats).
    const scenarios: [string, string, any[][], number | null][] = [
        ['completed with a reference', 'visaCal', [[txn()]], 1],
        ['pending without a reference', 'visaCal', [[txn(pending)]], 1],
        ['completed without a reference', 'max', [[txn(noRef)]], 1],
        ['pending, then completed', 'visaCal', [[txn(pending)], [txn()]], 1],
        ['two installment payments', 'max', [[installment(1, 40), installment(2, 10)].map((t, i) => ({ ...t, identifier: `plan-9_${i + 1}` }))], 2],
        ['an installment merged into a pending row a day earlier', 'visaCal',
            [[txn({ ...pending, date: at(6), originalAmount: -100, chargedAmount: -100 })], [installment(1, 5)]], null],
        ['a refund on another day', 'max', [[txn(), txn({ date: at(3), identifier: 'ref-2', originalAmount: 50, chargedAmount: 50 })]], 2],
        ['a refund on the same day', 'max', [[txn(), txn({ identifier: 'ref-2', originalAmount: 50, chargedAmount: 50 })]], null],
        ['two identical purchases', 'max', [[txn(), txn({ identifier: 'ref-2' })]], null],
        ['two identical purchases without references', 'visaCal', [[txn(pending), txn(pending)]], null]
    ];

    it.each(scenarios)('adds nothing through the second login: %s', async (_label, vendor, syncs, expected) => {
        const a = await login(vendor, 'login-a');
        const b = await login(vendor, 'login-b');
        const data = (i: number) => [card(syncs[Math.min(i, syncs.length - 1)])];

        const run = async (order: number[]) => {
            await db.client.query('TRUNCATE transactions, card_ownership, scrape_events');
            resetCategoryCache();
            const seen = [];
            for (const [i, credentialId] of order.entries()) {
                await sync(credentialId, vendor, data(i));
                seen.push(await rows());
            }
            return seen;
        };

        // Compared with one login syncing as often, so this holds with or without #155.
        const oneLogin = await run([a, a, a, a]);
        expect(await run([a, b, a, b])).toEqual(oneLogin);
        expect(await run([b, a, b, a])).toEqual(oneLogin);
        if (expected !== null) expect(oneLogin[3]).toHaveLength(expected);
    });

    it('does not duplicate an isracard row saved a day early before #148', async () => {
        const a = await login('isracard', 'login-a');
        const b = await login('isracard', 'login-b');
        await own('isracard', a);
        // Israeli midnight as the issuer serializes it, and the UTC day once stored.
        const instant = `${day(6)}T22:00:00.000Z`;
        await db.client.query(
            `INSERT INTO transactions (identifier, vendor, date, name, price, account_number, status, type)
             VALUES ('77001', 'isracard', $1, 'Invented Bakery', -50, '0001', 'completed', 'normal')`,
            [day(6)]
        );

        await sync(b, 'isracard', [card([txn({ date: instant, identifier: 77001 })])]);

        expect(await rows()).toHaveLength(1);
        expect(await owners()).toEqual([b]);
    });

    it.each([
        ['an empty list', []],
        ['something that is not a list', null]
    ])('moves ownership of a returned card whose transactions are %s', async (_label, txns) => {
        const a = await login('max', 'login-a');
        const b = await login('max', 'login-b');
        await own('max', a);
        expect((await sync(b, 'max', [card(txns)])).changedOwnerCards).toBe(1);
        expect(await owners()).toEqual([b]);
    });

    it('changes nothing when the company returns no accounts', async () => {
        const a = await login('max', 'login-a');
        const b = await login('max', 'login-b');
        await own('max', a);
        expect((await sync(b, 'max', [])).changedOwnerCards).toBe(0);
        expect(await owners()).toEqual([a]);
    });
});

describe('bank account kept while its owner still returns it', () => {
    let a: number;
    let b: number;
    const account = () => [card([txn()])];

    beforeEach(async () => {
        a = await login('leumi', 'login-a');
        b = await login('leumi', 'login-b');
    });

    it('skips the other login and leaves owner and rows alone', async () => {
        await sync(a, 'leumi', account());
        const before = await rows();

        const stats = await sync(b, 'leumi', [card([txn({ identifier: 'ref-2', description: 'Other wording' })])]);

        expect(stats).toMatchObject({ skippedCards: 1, changedOwnerCards: 0, returnedAccounts: ['0001'] });
        expect(await owners()).toEqual([a]);
        expect(await rows()).toEqual(before);
    });

    const newest: [string, () => Promise<unknown>][] = [
        ['did not return it', () => sync(a, 'leumi', [])],
        ['failed', async () => {
            const id = await insertScrapeAudit(db.client, 'test', 'leumi', new Date(), undefined, a);
            await updateScrapeAudit(db.client, id!, 'failed', 'login failed');
        }],
        ['was cancelled', async () => {
            const id = await insertScrapeAudit(db.client, 'test', 'leumi', new Date(), undefined, a);
            await updateScrapeAudit(db.client, id!, 'cancelled', 'Stopped by user');
        }],
        ['is still started', () => insertScrapeAudit(db.client, 'test', 'leumi', new Date(), undefined, a)]
    ];

    it.each(newest)('takes over when the owner\'s newest sync %s', async (_label, newer) => {
        await sync(a, 'leumi', account());
        await newer();

        expect((await sync(b, 'leumi', account())).changedOwnerCards).toBe(1);
        expect(await owners()).toEqual([b]);
        expect(await rows()).toHaveLength(1);
    });

    it('takes over when there is no sync of the owner on record', async () => {
        await own('leumi', a);
        expect((await sync(b, 'leumi', account())).changedOwnerCards).toBe(1);
    });

    it('takes over when the owner has only reports from before this change', async () => {
        await own('leumi', a);
        await db.client.query(
            `INSERT INTO scrape_events (triggered_by, vendor, start_date, status, report_json)
             VALUES ('test', 'leumi', CURRENT_DATE, 'success', '{"accounts": 1}')`
        );
        expect((await sync(b, 'leumi', account())).changedOwnerCards).toBe(1);
    });

    it('takes over from an inactive owner', async () => {
        await sync(a, 'leumi', account());
        await db.client.query('UPDATE vendor_credentials SET is_active = false WHERE id = $1', [a]);
        expect((await sync(b, 'leumi', account())).changedOwnerCards).toBe(1);
    });

    it('settles on the login that took over first after the upgrade', async () => {
        await own('leumi', a);
        await sync(b, 'leumi', account());
        expect((await sync(a, 'leumi', account())).skippedCards).toBe(1);
        expect(await owners()).toEqual([b]);
    });
});

function response() {
    const res: any = {
        body: null,
        written: '',
        finished: false,
        setHeader: () => { },
        flushHeaders: () => { },
        on: () => { },
        write: (chunk: string) => { res.written += chunk; },
        end: () => { res.finished = true; },
        status: (code: number) => { res.statusCode = code; return res; },
        json: (body: unknown) => { res.body = body; return res; }
    };
    return res;
}

const event = (res: any, name: string) => {
    const block = res.written.split('\n\n').find((b: string) => b.startsWith(`event: ${name}\n`));
    return block ? JSON.parse(block.split('data: ')[1]) : null;
};

const request = (vendor: string, credentialId: number, username: string) => ({
    method: 'POST',
    body: {
        options: { companyId: vendor, startDate: day(30) },
        credentials: { username, password: 'made-up' },
        credentialId
    }
});

const audits = async () => (await db.client.query('SELECT status, report_json FROM scrape_events ORDER BY id')).rows;

describe('every sync path', () => {
    type Login = { id: number; vendor: string; username: string };
    let logins: Login[];

    /** Card owned by A and returned only by B; bank account owned by C, returned by C and D. */
    async function scenario() {
        logins = [];
        for (const [vendor, username] of [['visaCal', 'card-a'], ['visaCal', 'card-b'], ['leumi', 'bank-c'], ['leumi', 'bank-d']]) {
            logins.push({ id: await login(vendor, username), vendor, username });
        }
        await own('visaCal', logins[0].id);
        await own('leumi', logins[2].id, '0002');
        const bankAccount = { accountNumber: '0002', txns: [txn({ identifier: 'bank-1', description: 'Invented Rent' })] };
        returns = { 'card-b': [card([txn()])], 'bank-c': [bankAccount], 'bank-d': [bankAccount] };
    }

    const paths: [string, () => Promise<number>][] = [
        ['run', async () => {
            let changed = 0;
            for (const l of logins) {
                const res = response();
                await runHandler(request(l.vendor, l.id, l.username) as any, res);
                changed += res.body.changedOwnerCards;
            }
            return changed;
        }],
        ['run-stream', async () => {
            let changed = 0;
            for (const l of logins) {
                const res = response();
                await runStreamHandler(request(l.vendor, l.id, l.username) as any, res);
                changed += event(res, 'complete').summary.changedOwnerCards;
            }
            return changed;
        }],
        ['sync all', async () => {
            const res = response();
            await syncAllHandler({ method: 'POST', body: {} } as any, res);
            return event(res, 'complete').summary.changedOwnerCards;
        }],
        ['background sync', async () => {
            await db.client.query(`UPDATE app_settings SET value = 'true' WHERE key = 'sync_enabled'`);
            await runBackgroundSync();
            const res = await db.client.query(`SELECT report_json FROM scrape_events ORDER BY id`);
            return res.rows.reduce((sum: number, r: any) => sum + r.report_json.changedOwnerCards, 0);
        }]
    ];

    it.each(paths)('%s saves the same rows, owners and count', async (_label, run) => {
        await scenario();

        expect(await run()).toBe(1);

        const [, b, c] = logins;
        expect((await ownership()).map(r => [r.vendor, r.credential_id])).toEqual([['leumi', c.id], ['visaCal', b.id]]);
        expect((await rows()).map(r => [r.name, r.account_number, r.transaction_type]).sort()).toEqual([
            ['Invented Bakery', '0001', 'credit_card'],
            ['Invented Rent', '0002', 'bank']
        ]);
        expect((await audits()).map(r => [r.status, r.report_json.credentialId])).toEqual(logins.map(l => ['success', l.id]));
    });

    it('sync all totals every card that changed owner', async () => {
        const a = await login('max', 'card-a');
        await login('max', 'card-b');
        await own('max', a);
        await own('max', a, '0002');
        returns = { 'card-b': [card([txn()]), { accountNumber: '0002', txns: [] }] };
        const res = response();

        await syncAllHandler({ method: 'POST', body: {} } as any, res);

        expect(event(res, 'complete').summary.changedOwnerCards).toBe(2);
    });

    it('sync all does not count a card that ends the run with the owner it started with', async () => {
        const a = await login('max', 'card-a');
        const b = await login('max', 'card-b');
        await own('max', a);
        returns = { 'card-a': [card([txn()])], 'card-b': [card([txn()])] };
        // Resetting last_synced_at makes every run sync A before B
        const run = async () => {
            await db.client.query(`UPDATE vendor_credentials SET last_synced_at = NULL`);
            const res = response();
            await syncAllHandler({ method: 'POST', body: {} } as any, res);
            return event(res, 'complete').summary.changedOwnerCards;
        };

        // A keeps it, then B takes it: one card changed owner
        expect(await run()).toBe(1);
        // A takes it back and B takes it again: same owner as before the run
        expect(await run()).toBe(0);
        expect(await owners()).toEqual([b]);
    });

    it('sync all counts a card that switched twice once', async () => {
        await login('max', 'card-a');
        const b = await login('max', 'card-b');
        const c = await login('max', 'card-c');
        await own('max', c);
        returns = { 'card-a': [card([txn()])], 'card-b': [card([txn()])] };
        const res = response();

        await syncAllHandler({ method: 'POST', body: {} } as any, res);

        expect(await owners()).toEqual([b]);
        expect(event(res, 'complete').summary.changedOwnerCards).toBe(1);
    });

    it('rolls back ownership and rows when an insert fails, keeping who ran', async () => {
        const a = await login('max', 'card-a');
        const b = await login('max', 'card-b');
        await own('max', a);
        await db.client.query(`UPDATE app_settings SET value = '0' WHERE key = 'scrape_retries'`);
        returns = { 'card-b': [card([txn(), txn({ identifier: 'ref-bad', chargedAmount: 'broken' })])] };
        const res = response();

        await runStreamHandler(request('max', b, 'card-b') as any, res);

        expect(event(res, 'error')).not.toBeNull();
        expect(await owners()).toEqual([a]);
        expect(await rows()).toHaveLength(0);
        expect(await audits()).toEqual([{ status: 'failed', report_json: { credentialId: b } }]);
    });

    it('reuses the audit row when a scrape is retried', async () => {
        const a = await login('max', 'card-a');
        const b = await login('max', 'card-b');
        await own('max', a);
        await db.client.query(`UPDATE app_settings SET value = '1' WHERE key = 'scrape_retries'`);
        returns = { 'card-b': [card([txn()])] };
        vi.mocked(runScraper).mockResolvedValueOnce({ success: false, errorMessage: 'temporary' });
        const res = response();

        await runStreamHandler(request('max', b, 'card-b') as any, res);

        expect(event(res, 'complete').summary.changedOwnerCards).toBe(1);
        expect((await audits()).map(r => r.status)).toEqual(['success']);
        expect(await rows()).toHaveLength(1);
    });
});
