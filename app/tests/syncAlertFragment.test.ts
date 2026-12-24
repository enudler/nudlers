import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getSyncAlertForSummary, VENDOR_LABELS } from '../utils/syncAlertFragment.js';
import { ALL_VENDORS } from '../utils/constants.js';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}));

const DAY = 24 * 60 * 60 * 1000;
const START = new Date(2026, 0, 10, 8, 0, 0);
const at = (days: number, seconds = 0) => new Date(START.getTime() + days * DAY + seconds * 1000);

type Account = {
    id: number;
    vendor?: string;
    nickname?: string | null;
    synced_epoch?: string | null;
    age_days?: string | null;
};

// pg returns EXTRACT() results as strings.
const stale = (extra: Partial<Account> = {}): Account => ({
    id: 1, vendor: 'visaCal', nickname: 'כרטיס לדוגמה', synced_epoch: '1000.5', age_days: '5.4', ...extra
});
const healthy = (extra: Partial<Account> = {}): Account => stale({ synced_epoch: '2000', age_days: '0.2', ...extra });

describe('getSyncAlertForSummary', () => {
    let accounts: Account[];
    let settings: Record<string, unknown>;
    let writes: number;
    let release: ReturnType<typeof vi.fn>;
    let getDB: any;

    beforeEach(() => {
        accounts = [];
        settings = {};
        writes = 0;
        release = vi.fn();
        getDB = vi.fn(async () => ({
            release,
            query: vi.fn(async (sql: string, params?: string[]) => {
                if (sql.includes('FROM vendor_credentials')) return { rows: accounts };
                if (sql.includes('INSERT INTO app_settings')) {
                    writes++;
                    settings.sync_alert_state = JSON.parse(params![0]);
                    return { rows: [] };
                }
                return { rows: Object.entries(settings).map(([key, value]) => ({ key, value })) };
            })
        }));
    });

    const run = (now = START) => getSyncAlertForSummary({ getDB, now });
    const send = async (now = START) => {
        const result = await run(now);
        await result.markDelivered();
        return result.text;
    };

    it('names a stale account with its age', async () => {
        accounts = [stale()];
        expect(await send()).toBe([
            '🔌 *סנכרון חשבונות:*',
            '• חשבון *כרטיס לדוגמה*: אין סנכרון מוצלח כבר 5 ימים',
            'ייתכן שחסרות הוצאות בסכומים.',
            '',
            '---',
            ''
        ].join('\n'));
        expect(release).toHaveBeenCalledTimes(2);
    });

    it('never selects credential or account number columns', async () => {
        const query = vi.fn().mockResolvedValue({ rows: [] });
        await getSyncAlertForSummary({ getDB: async () => ({ query, release }) as any, now: START });
        expect(query.mock.calls[0][0]).not.toMatch(/username|password|id_number|card6|bank_account/);
    });

    it.each([
        [undefined, '3', false],
        [undefined, '3.001', true],
        [5, '5', false],
        ['5', '5.5', true],
        [0, '3.5', true],
        ['soon', '3.5', true],
        [1.5, '2', false]
    ])('applies sync_alert_days=%s at age %s', async (limit, age, named) => {
        if (limit !== undefined) settings.sync_alert_days = limit;
        accounts = [stale({ age_days: age })];
        expect((await run()).text !== '').toBe(named);
    });

    it('says nothing about healthy or repaired accounts', async () => {
        accounts = [healthy(), healthy({ id: 2 })];
        expect(await send()).toBe('');
        expect(writes).toBe(0);
    });

    it('measures a never-synced account from when it was added', async () => {
        accounts = [stale({ synced_epoch: null, age_days: '2' })];
        expect((await run()).text).toBe('');
        accounts = [stale({ synced_epoch: null, age_days: '4.2' })];
        expect((await run()).text).toContain('עדיין לא סונכרן בהצלחה (נוסף לפני 4 ימים)');
        accounts = [stale({ synced_epoch: null, age_days: null })];
        expect((await run()).text).toMatch(/עדיין לא סונכרן בהצלחה\n/);
    });

    it('writes one and two days as words', async () => {
        settings.sync_alert_days = 1;
        accounts = [stale({ age_days: '1.5' }), stale({ id: 2, age_days: '2.5' })];
        const { text } = await run();
        expect(text).toContain('כבר יום\n');
        expect(text).toContain('כבר יומיים\n');
    });

    it('repeats only after 7 calendar days', async () => {
        accounts = [stale()];
        expect(await send(at(0, 5))).not.toBe('');
        for (let day = 1; day <= 6; day++) {
            expect(await send(at(day))).toBe('');
        }
        expect(writes).toBe(1);
        // A few seconds earlier in the hour than the first time.
        expect(await send(at(7))).not.toBe('');
        expect(writes).toBe(2);
    });

    it('shows only the account that was not reported yet', async () => {
        accounts = [stale()];
        await send();
        accounts = [stale(), stale({ id: 2, nickname: 'בנק לדוגמה' })];
        const text = await send(at(1));
        expect(text).toContain('בנק לדוגמה');
        expect(text).not.toContain('כרטיס לדוגמה');
    });

    it('says once that an account works again, and alerts again right away', async () => {
        accounts = [stale()];
        await send();
        accounts = [healthy()];
        const recovery = await send(at(1));
        expect(recovery).toContain('• חשבון *כרטיס לדוגמה*: מסונכרן שוב ✅');
        expect(recovery).not.toContain('ייתכן שחסרות');
        expect(settings.sync_alert_state).toEqual({});
        expect(await send(at(2))).toBe('');
        accounts = [stale({ synced_epoch: '2000' })];
        expect(await send(at(3))).toContain('אין סנכרון מוצלח');
    });

    it('alerts at once when it worked in between and stopped again', async () => {
        accounts = [stale()];
        await send();
        accounts = [stale({ synced_epoch: '3000' })];
        expect(await send(at(2))).not.toBe('');
    });

    it('does not say "works again" when only the limit was raised', async () => {
        accounts = [stale()];
        await send();
        settings.sync_alert_days = 10;
        expect(await send(at(1))).toBe('');
        expect(writes).toBe(1);
    });

    it('forgets inactive and deleted accounts', async () => {
        accounts = [stale(), stale({ id: 2 })];
        await send();
        accounts = [stale()];
        expect(await send(at(1))).toBe('');
        expect(Object.keys(settings.sync_alert_state as object)).toEqual(['1']);
    });

    it('does not use up the alert when the message was not delivered', async () => {
        accounts = [stale()];
        const first = await run();
        const second = await run();
        expect(second.text).toBe(first.text);
        expect(writes).toBe(0);
    });

    it('falls back to the vendor label and hides account numbers', async () => {
        accounts = [
            stale({ nickname: '', vendor: 'max' }),
            stale({ id: 2, nickname: '123456789', vendor: 'hapoalim' }),
            stale({ id: 3, nickname: null, vendor: 'newBank' }),
            stale({ id: 4, nickname: 'Joint 987654321' })
        ];
        const { text } = await run();
        expect(text).toContain('*מקס*');
        expect(text).toContain('*בנק הפועלים*');
        expect(text).toContain('*newBank*');
        expect(text).toContain('*Joint*');
        expect(text).not.toMatch(/\d{5}/);
    });

    it('has a label for every vendor', () => {
        expect(ALL_VENDORS.filter((vendor) => !(vendor in VENDOR_LABELS))).toEqual([]);
    });

    it.each(['not json', '[1]', 7, { 1: null }, { 1: { shownOn: 'x', syncedEpoch: 1000.5 } }])(
        'treats the corrupt state %j as not reported',
        async (state) => {
            settings.sync_alert_state = state;
            accounts = [stale()];
            expect(await send()).not.toBe('');
        }
    );

    it('never throws', async () => {
        const failing = await getSyncAlertForSummary({ getDB: async () => { throw new Error('down'); } });
        expect(failing.text).toBe('');
        await expect(failing.markDelivered()).resolves.toBeUndefined();

        const broken = { query: vi.fn().mockRejectedValue(new Error('boom')), release };
        expect((await getSyncAlertForSummary({ getDB: async () => broken as any })).text).toBe('');
        expect(release).toHaveBeenCalledTimes(1);
    });

    it('survives a failing save and releases the client', async () => {
        accounts = [stale()];
        const result = await run();
        const broken = { query: vi.fn().mockRejectedValue(new Error('read only')), release };
        getDB.mockResolvedValueOnce(broken);
        await expect(result.markDelivered()).resolves.toBeUndefined();
        expect(release).toHaveBeenCalledTimes(2);
    });
});
