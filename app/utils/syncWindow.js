// How far back each company is synced, and how long that may take.
// No imports: the sync window in the browser uses this too.

const DEFAULT_LOOKBACK_DAYS = 30;

// Isracard and Amex bill foreign purchases up to 75 days after the purchase, and
// the scraper library drops purchases dated before the start date.
export const MIN_LOOKBACK_DAYS = { isracard: 90, amex: 90 };

// The longer window is about two more months of requests, one after another.
export const MIN_SCRAPER_TIMEOUT_MS = { isracard: 180000, amex: 180000 };

export function lookbackDays(vendor, settingDays) {
    const days = Number.parseInt(settingDays, 10);
    return Math.max(days > 0 ? days : DEFAULT_LOOKBACK_DAYS, MIN_LOOKBACK_DAYS[vendor] || 0);
}

export function minTimeout(vendor, settingMs) {
    return Math.max(settingMs, MIN_SCRAPER_TIMEOUT_MS[vendor] || 0);
}

/**
 * The start date the sync window offers: the look-back counted from the last
 * transaction, or from today when there is none or it is dated in the future.
 */
export function defaultSyncStartDate(vendor, lastDate, settingDays, now = new Date()) {
    const start = new Date(lastDate && lastDate < now ? lastDate : now);
    start.setDate(start.getDate() - lookbackDays(vendor, settingDays));
    return start;
}
