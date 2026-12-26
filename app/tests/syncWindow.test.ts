import { describe, it, expect, vi } from 'vitest';
import { lookbackDays, minTimeout, defaultSyncStartDate } from '../utils/syncWindow.js';
import { getScraperTimeout } from '../pages/api/utils/scraperUtils';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
}));

describe('lookbackDays', () => {
    it.each(['isracard', 'amex'])('looks back at least 90 days for %s', (vendor) => {
        expect(lookbackDays(vendor, 30)).toBe(90);
        expect(lookbackDays(vendor, '120')).toBe(120);
    });

    it('uses the setting for other companies', () => {
        expect(lookbackDays('max', 30)).toBe(30);
        expect(lookbackDays('max', '45')).toBe(45);
    });

    it.each([undefined, null, 0, -5, 'soon'])('falls back to 30 days for the setting %s', (setting) => {
        expect(lookbackDays('max', setting)).toBe(30);
    });
});

describe('scraper time limit', () => {
    const client = (value: string | null) => ({ query: vi.fn().mockResolvedValue({ rows: value === null ? [] : [{ value }] }) });

    it.each([
        ['isracard', '90000', 180000],
        ['amex', null, 180000],
        ['amex', 'nonsense', 180000],
        ['isracard', '300000', 300000],
        ['max', '90000', 90000],
        ['max', null, 90000]
    ])('%s with setting %s gets %s ms', async (vendor, setting, expected) => {
        expect(await getScraperTimeout(client(setting), vendor)).toBe(expected);
    });

    it('leaves the setting alone when no company is given', () => {
        expect(minTimeout(undefined, 1000)).toBe(1000);
    });
});

describe('defaultSyncStartDate', () => {
    const now = new Date(2026, 5, 30, 12);
    const day = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

    it('counts from today without a last transaction', () => {
        expect(day(defaultSyncStartDate('max', null, 30, now))).toEqual([2026, 5, 31]);
    });

    it('does not let a future-dated transaction shorten the window', () => {
        expect(day(defaultSyncStartDate('max', new Date(2026, 7, 2), 30, now))).toEqual([2026, 5, 31]);
    });

    it('counts from an older last transaction', () => {
        expect(day(defaultSyncStartDate('max', new Date(2026, 3, 30), 30, now))).toEqual([2026, 3, 31]);
        expect(day(defaultSyncStartDate('isracard', new Date(2026, 3, 30), 30, now))).toEqual([2026, 1, 30]);
    });
});
