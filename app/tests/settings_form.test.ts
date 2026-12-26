import { describe, it, expect } from 'vitest';
import { buildPatch, NUMBER_RULES, NumberKey, parseNumberField, toForm } from '../utils/settings-form';

const keys = Object.keys(NUMBER_RULES) as NumberKey[];

describe('parseNumberField', () => {
    it.each(keys)('%s accepts only whole numbers within its bounds', (key) => {
        const { min, max } = NUMBER_RULES[key];
        for (const bad of ['', '   ', 'abc', '1.5', '-1']) {
            expect(parseNumberField(key, bad)).toBeNull();
        }
        expect(parseNumberField(key, String(min))).toBe(min);
        expect(parseNumberField(key, String(min - 1))).toBeNull();
        if (max !== undefined) {
            expect(parseNumberField(key, String(max))).toBe(max);
            expect(parseNumberField(key, String(max + 1))).toBeNull();
        }
    });
});

describe('toForm', () => {
    it('keeps a stored 0 and fills only missing values with defaults', () => {
        const form = toForm({ scrape_retries: 0, whatsapp_hour: '0', sync_days_back: '', sync_hour: null });
        expect(form.scrape_retries).toBe('0');
        expect(form.whatsapp_hour).toBe('0');
        expect(form.sync_days_back).toBe('30');
        expect(form.sync_hour).toBe('3');
        expect(form.billing_cycle_start_day).toBe('10');
        expect(form.scraper_timeout).toBe('90');
    });

    it('shows the timeout in seconds, falling back to the standard timeout', () => {
        expect(toForm({ scraper_timeout: '120000' }).scraper_timeout).toBe('120');
        expect(toForm({ scraper_timeout_standard: 60000 }).scraper_timeout).toBe('60');
    });
});

describe('buildPatch', () => {
    it('holds only changed, valid keys and converts them for the API', () => {
        const saved = toForm({});
        const draft = { ...saved, scraper_timeout: '45', sync_days_back: '', default_currency: 'USD' };
        const { patch, invalid } = buildPatch(draft, saved);
        expect(patch).toEqual({ scraper_timeout: 45000, default_currency: 'USD' });
        expect(invalid).toEqual(['sync_days_back']);
    });

    it('neither sends nor reports an untouched out-of-range stored value', () => {
        const saved = toForm({ sync_days_back: 9999 });
        const { patch, invalid } = buildPatch({ ...saved, sync_enabled: true }, saved);
        expect(patch).toEqual({ sync_enabled: true });
        expect(invalid).toEqual([]);
    });
});
