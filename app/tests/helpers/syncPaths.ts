import { vi } from 'vitest';
import type pg from 'pg';
import { createSseResponse } from './sse';
import syncAll from '../../pages/api/scrapers/sync-all-stream';
import runStream from '../../pages/api/scrapers/run-stream';
import run from '../../pages/api/scrapers/run';
import { runBackgroundSync } from '../../scripts/background-sync.js';

/** Runs each of the four sync paths for one saved account, against a real database. */
export const SYNC_PATHS = {
    'sync-all-stream': async () => {
        const sse = createSseResponse();
        await syncAll({ method: 'POST', body: {} } as any, sse.res);
        return sse;
    },
    'run-stream': async (accountId: number) => {
        const sse = createSseResponse();
        await runStream(manualRequest(accountId), sse.res);
        return sse;
    },
    'run': async (accountId: number) => {
        const sse = createSseResponse();
        await run(manualRequest(accountId), sse.res);
        return sse;
    },
    'background-sync': async () => {
        await runBackgroundSync();
        return createSseResponse();
    }
};

function manualRequest(credentialId: number): any {
    return {
        method: 'POST',
        body: {
            options: { companyId: 'max', startDate: '2026-01-01' },
            credentials: { username: 'example-user', password: 'example-pass' },
            credentialId
        }
    };
}

/** Skips the retry backoff, which starts at five seconds. */
export function skipBackoff() {
    const realSetTimeout = global.setTimeout;
    vi.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void, ms = 0, ...args: []) =>
        realSetTimeout(fn, ms >= 5000 ? 0 : ms, ...args)) as typeof setTimeout);
}

export async function resetAccounts(client: pg.Client, retries = 3) {
    await client.query('TRUNCATE vendor_credentials, scrape_events RESTART IDENTITY CASCADE');
    for (const [key, value] of [['scrape_retries', retries], ['sync_enabled', true]]) {
        await client.query(
            'INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2',
            [key, JSON.stringify(value)]
        );
    }
}

export async function addAccount(client: pg.Client, nickname = 'Example card', vendor = 'max'): Promise<number> {
    const result = await client.query(
        `INSERT INTO vendor_credentials (vendor, username, password, nickname, id_number, card6_digits)
         VALUES ($1, 'enc:example-user', 'enc:example-pass', $2, 'enc:000000000', 'enc:000000') RETURNING id`,
        [vendor, nickname]
    );
    return result.rows[0].id;
}

export async function history(client: pg.Client) {
    return (await client.query('SELECT status, message, retry_count FROM scrape_events ORDER BY id')).rows;
}
