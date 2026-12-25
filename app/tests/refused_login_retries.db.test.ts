import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { getDB } from '../pages/api/db';
import * as scraperUtils from '../pages/api/utils/scraperUtils';
import { createTestDatabase, applyMigrations, type TestDatabase } from './helpers/postgres';
import { SYNC_PATHS, skipBackoff, resetAccounts, addAccount, history } from './helpers/syncPaths';

const database = vi.hoisted(() => ({ connect: null as any }));

vi.mock('../pages/api/db', () => ({ getDB: vi.fn() }));
// background-sync.js opens its own pool.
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

const refused = [
    ['CHANGE_PASSWORD', 'The provider is asking you to change your password', 'CHANGE_PASSWORD_REQUIRED'],
    ['INVALID_PASSWORD', 'Please verify the credentials', 'INVALID_CREDENTIALS'],
    ['ACCOUNT_BLOCKED', 'This account appears to be locked', 'ACCOUNT_BLOCKED']
] as const;

const runScraper = vi.mocked(scraperUtils.runScraper);
const fails = (errorType: string, extra = {}) => ({ success: false, errorType, ...extra }) as any;
const globalTimeout = () => Object.assign(
    new Error('Scraping timed out after 90000ms (full process limit reached)'),
    { capturedResponse: { status: 403, body: '' } }
);

let db: TestDatabase;

beforeAll(async () => {
    db = await createTestDatabase();
    await applyMigrations(db.client);
}, 60000);

afterAll(() => db.close());

beforeEach(async () => {
    vi.clearAllMocks();
    skipBackoff();
    const connection = { query: db.client.query.bind(db.client), release: () => { } };
    database.connect = async () => connection;
    vi.mocked(getDB).mockResolvedValue(connection as any);
    vi.mocked(scraperUtils.processScrapedAccounts).mockResolvedValue({ savedTransactions: 0 } as any);
    await resetAccounts(db.client);
});

afterEach(() => { vi.restoreAllMocks(); });

describe.each(Object.keys(SYNC_PATHS) as (keyof typeof SYNC_PATHS)[])('%s', (path) => {
    const sync = async () => SYNC_PATHS[path](await addAccount(db.client));

    it.each(refused)('tries %s once and names the reason', async (errorType, sentence, type) => {
        runScraper.mockResolvedValue(fails(errorType));

        await sync();

        expect(runScraper).toHaveBeenCalledTimes(1);
        const [row] = await history(db.client);
        expect(row.status).toBe('failed');
        expect(row.message).toContain(sentence);
        expect(row.message).toContain(`[${type}]`);
    });
});

describe.each(['sync-all-stream', 'run-stream', 'run'] as const)('retries in %s', (path) => {
    const sync = async () => SYNC_PATHS[path](await addAccount(db.client));

    it.each([
        ['a timeout', () => runScraper.mockResolvedValue(fails('TIMEOUT'))],
        ['a generic error', () => runScraper.mockResolvedValue(fails('GENERIC'))],
        ['our own time limit after a 403', () => runScraper.mockRejectedValue(globalTimeout())]
    ])('retries %s up to the setting', async (_name, arrange) => {
        arrange();
        await sync();
        expect(runScraper).toHaveBeenCalledTimes(4);
    });

    it('stops at a refusal that follows a timeout', async () => {
        runScraper.mockResolvedValueOnce(fails('TIMEOUT')).mockResolvedValue(fails('CHANGE_PASSWORD'));
        await sync();
        expect(runScraper).toHaveBeenCalledTimes(2);
    });

    it('does not retry a pending OTP', async () => {
        runScraper.mockResolvedValue(fails('GENERIC', { otpPending: true }));
        await sync();
        expect(runScraper).toHaveBeenCalledTimes(1);
    });

    it('tries once with no retries configured', async () => {
        await resetAccounts(db.client, 0);
        runScraper.mockResolvedValue(fails('TIMEOUT'));
        await sync();
        expect(runScraper).toHaveBeenCalledTimes(1);
    });
});

it('tells the sync window the type and the plain sentence', async () => {
    await addAccount(db.client);
    runScraper.mockResolvedValue(fails('CHANGE_PASSWORD'));

    const sse = await SYNC_PATHS['sync-all-stream']();

    expect(sse.find('account_error')).toEqual([expect.objectContaining({
        type: 'CHANGE_PASSWORD_REQUIRED',
        message: 'The provider is asking you to change your password before continuing.'
    })]);
});
