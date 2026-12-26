import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { getDB } from '../pages/api/db';
import * as scraperUtils from '../pages/api/utils/scraperUtils';
import credentialById from '../pages/api/credentials/[id]';
import { getCredentialVersion, recordRefusedLogin } from '../pages/api/utils/loginRefusal';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { SYNC_PATHS, skipBackoff, resetAccounts, addAccount } from './helpers/syncPaths';
import { createSseResponse } from './helpers/sse';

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
    decrypt: (text: string) => text.replace('enc:', ''),
    safeDecrypt: (text: string) => text.replace('enc:', ''),
    VaultLockedError: class VaultLockedError extends Error { }
}));
vi.mock('../pages/api/utils/scraperUtils', async (importOriginal) => ({
    ...await importOriginal<object>(),
    runScraper: vi.fn(),
    processScrapedAccounts: vi.fn()
}));

const runScraper = vi.mocked(scraperUtils.runScraper);
const refusal = { success: false, errorType: 'CHANGE_PASSWORD' } as any;
const success = { success: true, accounts: [] } as any;

let db: TestDatabase;
let connection: any;

beforeAll(async () => {
    db = await createTestDatabase();
    await applyMigrations(db.client);
}, 60000);

afterAll(() => db.close());

beforeEach(async () => {
    vi.clearAllMocks();
    skipBackoff();
    connection = { query: db.client.query.bind(db.client), release: () => { } };
    database.connect = async () => connection;
    vi.mocked(getDB).mockImplementation(async () => connection);
    vi.mocked(scraperUtils.processScrapedAccounts).mockResolvedValue({ savedTransactions: 0 } as any);
    await resetAccounts(db.client);
});

afterEach(() => { vi.restoreAllMocks(); });

const mark = async (id: number) => (await db.client.query(
    'SELECT login_refused_type AS type, login_refused_at AS at FROM vendor_credentials WHERE id = $1', [id]
)).rows[0];
const refuse = async (id: number) =>
    recordRefusedLogin(db.client, id, 'INVALID_CREDENTIALS', await getCredentialVersion(db.client, id));

it('applies the migration twice', async () => {
    await applyMigrations(db.client, file => file === '018_login_refusal.sql');
});

describe.each(Object.keys(SYNC_PATHS) as (keyof typeof SYNC_PATHS)[])('%s', (path) => {
    it('marks a refused account', async () => {
        const id = await addAccount(db.client);
        runScraper.mockResolvedValue(refusal);

        await SYNC_PATHS[path](id);

        expect(await mark(id)).toEqual({ type: 'CHANGE_PASSWORD_REQUIRED', at: expect.any(Date) });
    });

    it('does not mark a timeout', async () => {
        const id = await addAccount(db.client);
        runScraper.mockResolvedValue({ success: false, errorType: 'TIMEOUT' } as any);

        await SYNC_PATHS[path](id);

        expect((await mark(id)).type).toBeNull();
    });
});

// The nightly sync does not try marked accounts, so only the manual paths can clear one.
describe.each(['sync-all-stream', 'run-stream', 'run'] as const)('a successful sync in %s', (path) => {
    it('clears the mark', async () => {
        const id = await addAccount(db.client);
        await refuse(id);
        runScraper.mockResolvedValue(success);

        await SYNC_PATHS[path](id);

        expect(await mark(id)).toEqual({ type: null, at: null });
    });
});

it('ignores a refusal of credentials that were edited while the sync ran', async () => {
    const id = await addAccount(db.client);
    const version = await getCredentialVersion(db.client, id);
    await db.client.query('UPDATE vendor_credentials SET updated_at = updated_at + interval \'1 microsecond\' WHERE id = $1', [id]);

    await recordRefusedLogin(db.client, id, 'INVALID_CREDENTIALS', version);

    expect((await mark(id)).type).toBeNull();
});

it('goes on to the next account when the refusal cannot be recorded', async () => {
    await addAccount(db.client, 'First example');
    await addAccount(db.client, 'Second example', 'visaCal');
    const query = connection.query;
    connection.query = (sql: string, params?: unknown[]) => sql.includes('SET login_refused_type = $2')
        ? Promise.reject(new Error('write failed'))
        : query(sql, params);
    runScraper.mockResolvedValue(refusal);

    const sse = createSseResponse();
    await (await import('../pages/api/scrapers/sync-all-stream')).default({ method: 'POST', body: {} } as any, sse.res);

    expect(runScraper).toHaveBeenCalledTimes(2);
    expect(sse.find('complete')[0].summary.failedAccounts).toBe(2);
});

describe('editing the account', () => {
    const saved = { vendor: 'max', nickname: 'Example card', username: 'example-user', id_number: '000000000', card6_digits: '000000', bank_account_number: '', phone_number: '', password: '' };

    const edit = async (method: string, body: object) => {
        const id = await addAccount(db.client);
        await refuse(id);
        const res = createSseResponse().res;
        await credentialById({ method, query: { id: String(id) }, body } as any, res);
        expect(res.status).toHaveBeenCalledWith(200);
        return (await mark(id)).type;
    };

    it.each([
        ['password', { password: 'another-pass' }],
        ['username', { username: 'another-user' }],
        ['card digits', { card6_digits: '111111' }],
        ['company', { vendor: 'visaCal' }]
    ])('clears the mark when the %s changes', async (_name, change) => {
        expect(await edit('PUT', { ...saved, ...change })).toBeNull();
    });

    it.each([
        ['only the nickname changes', { nickname: 'New name' }],
        ['the same password is sent', { password: 'example-pass' }]
    ])('keeps the mark when %s', async (_name, change) => {
        expect(await edit('PUT', { ...saved, ...change })).toBe('INVALID_CREDENTIALS');
    });

    it('keeps the mark when the account is switched off', async () => {
        expect(await edit('PATCH', { is_active: false })).toBe('INVALID_CREDENTIALS');
    });
});
