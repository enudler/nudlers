import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import logger from './logger.js';
import { safeName } from './messageText.js';
import { unwrapSettingValue } from './settingsValue.js';

const DEFAULT_LIMIT_DAYS = 3;
const REPEAT_AFTER_DAYS = 7;
const STATE_KEY = 'sync_alert_state';
const LIMIT_KEY = 'sync_alert_days';

// Shown when an account has no usable nickname.
export const VENDOR_LABELS = {
    visaCal: 'כאל',
    max: 'מקס',
    isracard: 'ישראכרט',
    amex: 'אמריקן אקספרס',
    hapoalim: 'בנק הפועלים',
    poalim: 'בנק הפועלים',
    leumi: 'בנק לאומי',
    mizrahi: 'מזרחי טפחות',
    discount: 'בנק דיסקונט',
    yahav: 'בנק יהב',
    union: 'בנק איגוד',
    fibi: 'הבנק הבינלאומי',
    jerusalem: 'בנק ירושלים',
    onezero: 'וואן זירו',
    pepper: 'פפר',
    otsarHahayal: 'בנק אוצר החייל',
    otsar_hahayal: 'בנק אוצר החייל',
    beinleumi: 'הבנק הבינלאומי',
    massad: 'בנק מסד',
    pagi: 'בנק פאגי',
    mercantile: 'בנק מרכנתיל',
    igud: 'בנק איגוד'
};

const REFUSED_REASONS = {
    CHANGE_PASSWORD_REQUIRED: 'נדרשת החלפת סיסמה',
    INVALID_CREDENTIALS: 'שם המשתמש או הסיסמה נדחו',
    ACCOUNT_BLOCKED: 'החשבון חסום'
};

const nothing = () => ({ text: '', markDelivered: async () => { } });

/**
 * Build the part of the daily message that names accounts which stopped
 * syncing. A successful sync is the only thing that updates `last_synced_at`,
 * so a failure that a later try repaired is never mentioned.
 *
 * An account is reported on the first day, then once a week while it stays
 * broken, and once more when it works again. What was already reported lives
 * in the `sync_alert_state` setting, which is written only by
 * `markDelivered()` — call it after the message was actually sent.
 *
 * An account whose login was refused is listed in every message, because the
 * nightly sync skips it until someone acts.
 *
 * Neither function throws: the daily message must go out regardless.
 *
 * @param {object} [options]
 * @param {() => Promise<any>} [options.getDB] Injectable for tests.
 * @param {Date} [options.now]
 * @returns {Promise<{ text: string, markDelivered: () => Promise<void> }>}
 */
export async function getSyncAlertForSummary({ getDB, now = new Date() } = {}) {
    let client;
    try {
        const db = getDB || (await import('../pages/api/db.js')).getDB;
        client = await db();

        // Never select credential or account number columns here.
        // LOCALTIMESTAMP matches how CURRENT_TIMESTAMP was stored in the naive
        // columns, so the database session time zone does not matter.
        const accounts = await client.query(
            `SELECT id, vendor, nickname, login_refused_type,
                    EXTRACT(EPOCH FROM last_synced_at) AS synced_epoch,
                    EXTRACT(EPOCH FROM (LOCALTIMESTAMP - COALESCE(last_synced_at, created_at))) / 86400 AS age_days
             FROM vendor_credentials
             WHERE is_active = true
             ORDER BY id`
        );

        const settingsResult = await client.query(
            'SELECT key, value FROM app_settings WHERE key IN ($1, $2)',
            [LIMIT_KEY, STATE_KEY]
        );
        const settings = {};
        for (const row of settingsResult.rows) {
            settings[row.key] = unwrapSettingValue(row.value);
        }

        const { lines, state, changed } = evaluate(
            accounts.rows,
            parseState(settings[STATE_KEY]),
            parseLimit(settings[LIMIT_KEY]),
            now
        );

        return {
            text: formatText(lines),
            markDelivered: changed ? () => saveState(db, state) : nothing().markDelivered
        };
    } catch (err) {
        logger.warn({ err: err.message }, '[sync-alert] Failed to build; continuing without it');
        return nothing();
    } finally {
        client?.release();
    }
}

function parseLimit(raw) {
    const days = Number(raw);
    return Number.isInteger(days) && days >= 1 ? days : DEFAULT_LIMIT_DAYS;
}

function parseState(raw) {
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function toNumber(value) {
    return value === null || value === undefined ? null : Number(value);
}

function evaluate(rows, previous, limit, now) {
    const today = format(now, 'yyyy-MM-dd');
    const lines = [];
    const state = {};
    let changed = false;

    for (const row of rows) {
        const id = String(row.id);
        const syncedEpoch = toNumber(row.synced_epoch);
        const ageDays = toNumber(row.age_days);
        const entry = previous[id];
        const name = safeName(row.nickname) || VENDOR_LABELS[row.vendor] || row.vendor;

        if (row.login_refused_type) {
            const reason = REFUSED_REASONS[row.login_refused_type] || 'ההתחברות נכשלה';
            lines.push({
                name,
                stale: true,
                text: `ההתחברות נדחתה (${reason}), הסנכרון הלילי מדלג עליו. עדכנו את פרטי ההתחברות או הריצו סנכרון ידני.`
            });
            // Kept so that the recovery is reported. The date is when it was first listed.
            if (entry && entry.syncedEpoch === syncedEpoch) {
                state[id] = entry;
            } else {
                state[id] = { shownOn: today, syncedEpoch };
                changed = true;
            }
        } else if (ageDays === null || ageDays > limit) {
            // Unknown age (no sync and no creation date) counts as stale.
            const daysSinceShown = differenceInCalendarDays(now, parseISO(String(entry?.shownOn)));
            // NaN (no entry, or an unreadable date) also means "show it".
            const shownRecently = entry?.syncedEpoch === syncedEpoch && daysSinceShown < REPEAT_AFTER_DAYS;
            if (shownRecently) {
                state[id] = entry;
            } else {
                lines.push({ name, stale: true, text: staleText(syncedEpoch, ageDays) });
                state[id] = { shownOn: today, syncedEpoch };
                changed = true;
            }
        } else if (entry) {
            if (syncedEpoch !== null && entry.syncedEpoch !== syncedEpoch) {
                lines.push({ name, stale: false, text: 'מסונכרן שוב ✅' });
                changed = true;
            } else {
                state[id] = entry;
            }
        }
    }

    // Entries of deleted or deactivated accounts are dropped.
    if (Object.keys(previous).some((id) => !(id in state))) changed = true;

    return { lines, state, changed };
}

function formatDays(days) {
    if (days === 1) return 'יום';
    if (days === 2) return 'יומיים';
    return `${days} ימים`;
}

function staleText(syncedEpoch, ageDays) {
    const age = ageDays === null ? null : formatDays(Math.floor(ageDays));
    if (syncedEpoch !== null) return `אין סנכרון מוצלח כבר ${age}`;
    return age ? `עדיין לא סונכרן בהצלחה (נוסף לפני ${age})` : 'עדיין לא סונכרן בהצלחה';
}

function formatText(lines) {
    if (lines.length === 0) return '';
    return [
        '🔌 *סנכרון חשבונות:*',
        // Each line starts in Hebrew, so it stays right-to-left with Latin names.
        ...lines.map((line) => `• חשבון *${line.name}*: ${line.text}`),
        ...(lines.some((line) => line.stale) ? ['ייתכן שחסרות הוצאות בסכומים.'] : []),
        '',
        '---',
        ''
    ].join('\n');
}

async function saveState(db, state) {
    let client;
    try {
        client = await db();
        const value = JSON.stringify(state);
        await client.query(
            `INSERT INTO app_settings (key, value) VALUES ('${STATE_KEY}', $1)
             ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
            [value, value]
        );
    } catch (err) {
        logger.warn({ err: err.message }, '[sync-alert] Failed to save what was reported');
    } finally {
        client?.release();
    }
}
