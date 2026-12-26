import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import * as scraperUtils from '../pages/api/utils/scraperUtils';
import { decrypt } from '../pages/api/utils/encryption';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { resetAccounts, addAccount, history } from './helpers/syncPaths';
import { runBackgroundSync } from '../scripts/background-sync.js';
import { getSyncAlertForSummary } from '../utils/syncAlertFragment.js';

const database = vi.hoisted(() => ({ connect: null as any }));

vi.mock('../pages/api/db', () => ({ getDB: vi.fn() }));
vi.mock('pg', async (importOriginal) => {
    const actual: any = await importOriginal();
    class Pool { connect() { return database.connect(); } end() { } }
    return { ...actual, Pool, default: { ...actual.default, Pool } };
});
vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('../pages/api/utils/encryption', () => ({
    encrypt: (text: string) => `enc:${text}`,
    decrypt: vi.fn((text: string) => text.replace('enc:', '')),
    safeDecrypt: (text: string) => text.replace('enc:', ''),
    VaultLockedError: class VaultLockedError extends Error { }
}));
vi.mock('../pages/api/utils/scraperUtils', async (importOriginal) => ({
    ...await importOriginal<object>(),
    runScraper: vi.fn(),
    processScrapedAccounts: vi.fn()
}));

const runScraper = vi.mocked(scraperUtils.runScraper);
let db: TestDatabase;
let connection: any;

beforeAll(async () => {
    db = await createTestDatabase();
    await applyMigrations(db.client);
}, 60000);

afterAll(() => db.close());

beforeEach(async () => {
    vi.clearAllMocks();
    connection = { query: db.client.query.bind(db.client), release: () => { } };
    database.connect = async () => connection;
    runScraper.mockResolvedValue({ success: true, accounts: [] } as any);
    vi.mocked(scraperUtils.processScrapedAccounts).mockResolvedValue({ savedTransactions: 0 } as any);
    await resetAccounts(db.client);
    await db.client.query("DELETE FROM app_settings WHERE key = 'sync_alert_state'");
});

afterEach(() => { vi.restoreAllMocks(); });

const refuse = (id: number, type = 'CHANGE_PASSWORD_REQUIRED') => db.client.query(
    'UPDATE vendor_credentials SET login_refused_type = $2 WHERE id = $1', [id, type]
);
const message = async () => {
    const result = await getSyncAlertForSummary({ getDB: async () => connection });
    await result.markDelivered();
    return result.text;
};

it('skips a refused account on every run and syncs the others', async () => {
    await refuse(await addAccount(db.client, 'Refused example'));
    await addAccount(db.client, 'Working example', 'isracard');

    await runBackgroundSync();
    await runBackgroundSync();

    expect(runScraper.mock.calls.map(([, options]: any) => options.companyId)).toEqual(['isracard', 'isracard']);
    // Only the working account's four fields, twice.
    expect(decrypt).toHaveBeenCalledTimes(8);
    const skipped = (await history(db.client)).filter(row => row.status === 'failed');
    expect(skipped).toHaveLength(2);
    expect(skipped[0].message).toBe('Skipped, no login attempted: The provider is asking you to change your password before continuing. [CHANGE_PASSWORD_REQUIRED]. Update the credentials or run a manual sync.');
});

it('syncs the account again once the mark is cleared', async () => {
    const id = await addAccount(db.client);
    await refuse(id);
    await runBackgroundSync();
    await db.client.query('UPDATE vendor_credentials SET login_refused_type = NULL');

    await runBackgroundSync();

    expect(runScraper).toHaveBeenCalledTimes(1);
});

it('gives each company its own start date', async () => {
    await addAccount(db.client, 'First example');
    await addAccount(db.client, 'Second example', 'amex');

    await runBackgroundSync();

    const ages = runScraper.mock.calls.map(([, options]: any) =>
        [options.companyId, Math.round((Date.now() - options.startDate.getTime()) / 86400000)]);
    expect(ages).toEqual([['max', 30], ['amex', 90]]);
});

describe('the daily message', () => {
    it.each([
        ['CHANGE_PASSWORD_REQUIRED', 'נדרשת החלפת סיסמה'],
        ['INVALID_CREDENTIALS', 'שם המשתמש או הסיסמה נדחו'],
        ['ACCOUNT_BLOCKED', 'החשבון חסום']
    ])('lists an account refused with %s every time', async (type, reason) => {
        await refuse(await addAccount(db.client), type);

        const first = await message();

        expect(first).toContain(`ההתחברות נדחתה (${reason})`);
        expect(first).toContain('ייתכן שחסרות הוצאות בסכומים.');
        expect(await message()).toBe(first);
    });

    it('lists a refused account once when it is also stale', async () => {
        const id = await addAccount(db.client);
        await refuse(id);
        await db.client.query("UPDATE vendor_credentials SET created_at = LOCALTIMESTAMP - interval '10 days'");

        expect((await message()).match(/•/g)).toHaveLength(1);
    });

    it('reports the recovery once', async () => {
        const id = await addAccount(db.client);
        await refuse(id);
        await message();

        await scraperUtils.updateCredentialLastSynced(connection, id);

        expect(await message()).toContain('מסונכרן שוב ✅');
        expect(await message()).toBe('');
    });
});
