/**
 * Form logic of the settings dialog: how stored values become form values, which
 * values are valid, and what has to be sent to the server.
 */

import { msToSeconds, secondsToMs } from './settings-utils';

// max is undefined when there is no upper bound
export const NUMBER_RULES = {
    sync_hour: { min: 0, max: 23, fallback: 3 },
    sync_days_back: { min: 1, max: 365, fallback: 30 },
    billing_cycle_start_day: { min: 1, max: 28, fallback: 10 },
    scrape_retries: { min: 0, max: 10, fallback: 3 },
    // seconds in the form, milliseconds in the database
    scraper_timeout: { min: 1, max: undefined, fallback: 90 },
    whatsapp_hour: { min: 0, max: 23, fallback: 8 },
} as const;

export type NumberKey = keyof typeof NUMBER_RULES;

/** The dialog's form state. Number fields are strings so they can be empty while typing. */
export interface Settings {
    sync_enabled: boolean;
    sync_hour: string;
    sync_days_back: string;
    default_currency: string;
    date_format: string;
    billing_cycle_start_day: string;
    scraper_timeout: string;
    scraper_log_http_requests: boolean;
    update_category_on_rescrape: boolean;

    scrape_retries: string;
    ai_base_url: string;
    ai_api_key: string;
    ai_model: string;
    isracard_scrape_categories: boolean;
    whatsapp_enabled: boolean;
    whatsapp_hour: string;
    whatsapp_to: string;
    whatsapp_summary_mode: 'calendar' | 'cycle';
    whatsapp_notify_on_restart: boolean;

    telegram_enabled: boolean;
    telegram_bot_token: string;
    telegram_to: string;
    telegram_notify_on_restart: boolean;
}

export type SettingsPatch = Partial<Record<keyof Settings, string | number | boolean>>;

export const isNumberKey = (key: string): key is NumberKey =>
    Object.prototype.hasOwnProperty.call(NUMBER_RULES, key);

const isMissing = (value: unknown) => value === undefined || value === null || value === '';

const parseBool = (value: unknown) => value === true || value === 'true' || value === '"true"';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toForm(server: Record<string, any>): Settings {
    // Only a missing value gets the default: a stored 0 or an out-of-range value is shown as it is
    const num = (key: NumberKey) =>
        isMissing(server[key]) ? String(NUMBER_RULES[key].fallback) : String(server[key]).replace(/"/g, '');
    const text = (value: unknown, fallback = '') => String(value || fallback).replace(/"/g, '');
    const unquote = (value: unknown) => String(value || '').replace(/^"(.*)"$/, '$1');
    const timeoutMs = isMissing(server.scraper_timeout) ? server.scraper_timeout_standard : server.scraper_timeout;

    return {
        sync_enabled: parseBool(server.sync_enabled),
        sync_hour: num('sync_hour'),
        sync_days_back: num('sync_days_back'),
        default_currency: text(server.default_currency, 'ILS'),
        date_format: text(server.date_format, 'DD/MM/YYYY'),
        billing_cycle_start_day: num('billing_cycle_start_day'),
        scraper_timeout: String(isMissing(timeoutMs) ? NUMBER_RULES.scraper_timeout.fallback : msToSeconds(timeoutMs)),
        scraper_log_http_requests: parseBool(server.scraper_log_http_requests),
        update_category_on_rescrape: parseBool(server.update_category_on_rescrape),
        scrape_retries: num('scrape_retries'),
        ai_base_url: text(server.ai_base_url, 'https://openrouter.ai/api/v1'),
        ai_api_key: text(server.ai_api_key || server.gemini_api_key),
        ai_model: text(server.ai_model, 'google/gemini-2.5-flash'),
        isracard_scrape_categories: server.isracard_scrape_categories === undefined
            ? true
            : parseBool(server.isracard_scrape_categories),
        whatsapp_enabled: parseBool(server.whatsapp_enabled),
        whatsapp_hour: num('whatsapp_hour'),
        whatsapp_to: text(server.whatsapp_to),
        whatsapp_summary_mode: text(server.whatsapp_summary_mode, 'calendar') as 'calendar' | 'cycle',
        whatsapp_notify_on_restart: parseBool(server.whatsapp_notify_on_restart),

        telegram_enabled: parseBool(server.telegram_enabled),
        telegram_bot_token: unquote(server.telegram_bot_token),
        telegram_to: unquote(server.telegram_to),
        telegram_notify_on_restart: parseBool(server.telegram_notify_on_restart),
    };
}

/** The number a field holds, or null when it is empty, not a whole number or out of range. */
export function parseNumberField(key: NumberKey, raw: string): number | null {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const value = Number(trimmed);
    const { min, max } = NUMBER_RULES[key];
    if (value < min || (max !== undefined && value > max)) return null;
    return value;
}

/**
 * What has to be saved. `patch` holds the changed, valid values as the API expects them,
 * `sentForm` the same keys as form values, and `invalid` the changed keys that cannot be saved.
 * Keys in `force` count as changed: the server may or may not hold them after a failed save.
 */
export function buildPatch(draft: Settings, saved: Settings, force: ReadonlySet<keyof Settings> = new Set()) {
    const patch: SettingsPatch = {};
    const sentForm: Partial<Settings> = {};
    const invalid: NumberKey[] = [];

    for (const key of Object.keys(draft) as (keyof Settings)[]) {
        if (draft[key] === saved[key] && !force.has(key)) continue;

        if (isNumberKey(key)) {
            const value = parseNumberField(key, draft[key] as string);
            if (value === null) {
                invalid.push(key);
                continue;
            }
            patch[key] = key === 'scraper_timeout' ? secondsToMs(value) : value;
        } else {
            patch[key] = draft[key];
        }
        Object.assign(sentForm, { [key]: draft[key] });
    }

    return { patch, sentForm, invalid };
}
