import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getDB } from '../pages/api/db';
import * as scraperUtils from '../pages/api/utils/scraperUtils';
import handler from '../pages/api/scrapers/sync-all-stream';
import { createSseResponse } from './helpers/sse';

vi.mock('../pages/api/db', () => ({ getDB: vi.fn() }));
vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));
vi.mock('../pages/api/utils/scraperUtils', async (importOriginal) => ({
    ...await importOriginal<object>(),
    checkScraperConcurrency: vi.fn(),
    runScraper: vi.fn(),
    processScrapedAccounts: vi.fn()
}));

const account = (id: number, vendor = 'max') => ({ id, vendor, nickname: `Example ${id}` });

describe('sync-all end message', () => {
    let accounts: ReturnType<typeof account>[];

    beforeEach(() => {
        vi.clearAllMocks();
        (getDB as any).mockResolvedValue({
            release: vi.fn(),
            query: vi.fn(async (sql: string, params?: string[]) => {
                if (sql.includes('FROM vendor_credentials')) return { rows: accounts };
                if (params?.[0] === 'scrape_retries') return { rows: [{ value: '0' }] };
                return { rows: [] };
            })
        });
        vi.mocked(scraperUtils.runScraper).mockResolvedValue({ success: true, accounts: [] } as any);
        vi.mocked(scraperUtils.processScrapedAccounts).mockResolvedValue({ savedTransactions: 0 } as any);
    });

    const sync = async (body: object = {}) => {
        const sse = createSseResponse();
        await handler({ method: 'POST', body } as any, sse.res);
        return sse;
    };

    const failVendor = (vendor: string) => vi.mocked(scraperUtils.runScraper).mockImplementation(
        async (_client, options: any) => options.companyId === vendor
            ? { success: false, errorType: 'TIMEOUT' }
            : { success: true, accounts: [] }
    );

    it.each([
        ['none', 'none', 2, 0],
        ['one', 'amex', 1, 1],
        ['all', 'every', 0, 2]
    ])('counts when %s of the accounts fail', async (_name, failing, succeeded, failed) => {
        accounts = [account(1), account(2, 'amex')];
        if (failing === 'every') vi.mocked(scraperUtils.runScraper).mockResolvedValue({ success: false } as any);
        else failVendor(failing);

        const [complete] = (await sync()).find('complete');

        expect(complete.message).toBe(`Sync finished: ${succeeded} succeeded, ${failed} failed`);
        expect(complete.summary).toMatchObject({ succeededAccounts: succeeded, failedAccounts: failed });
    });

    it('counts a failure to save as a failed account', async () => {
        accounts = [account(1)];
        vi.mocked(scraperUtils.processScrapedAccounts).mockRejectedValue(new Error('insert failed'));

        const [complete] = (await sync()).find('complete');

        expect(complete.summary).toMatchObject({ succeededAccounts: 0, failedAccounts: 1 });
    });

    it('keeps the message for no active accounts', async () => {
        accounts = [];
        expect((await sync()).find('complete')).toEqual([{ message: 'No active accounts to sync' }]);
    });

    it('passes each company its own start date, also without daysBack', async () => {
        accounts = [account(1), account(2, 'isracard')];

        await sync();

        const ages = vi.mocked(scraperUtils.runScraper).mock.calls.map(([, options]: any) =>
            [options.companyId, Math.round((Date.now() - options.startDate.getTime()) / 86400000)]);
        expect(ages).toEqual([['max', 30], ['isracard', 90]]);
    });
});
