import { ScrapeErrorTypes } from './scraperErrors.js';
import logger from '../../../utils/logger.js';

// The bank refused the login itself: trying again can get the account blocked.
const REFUSED_TYPES = new Set([
    ScrapeErrorTypes.INVALID_CREDENTIALS,
    ScrapeErrorTypes.ACCOUNT_BLOCKED,
    ScrapeErrorTypes.CHANGE_PASSWORD_REQUIRED
]);

export function isRefusedLogin(type) {
    return REFUSED_TYPES.has(type);
}

/** The history text of a failed sync: the reason in plain words first. */
export function formatFailureMessage({ type, userMessage, originalMessage }) {
    const details = originalMessage ? ` Details: ${originalMessage}` : '';
    return `${userMessage} [${type}]${details}`;
}

/**
 * When the saved credentials were last edited. Read it before logging in.
 * Text, because a JS Date loses the microseconds.
 */
export async function getCredentialVersion(client, credentialId) {
    if (!credentialId) return null;
    const result = await client.query('SELECT updated_at::text AS version FROM vendor_credentials WHERE id = $1', [credentialId]);
    return result?.rows?.[0]?.version ?? null;
}

/**
 * Remember a refused login, unless the credentials were edited since the sync
 * read them. Never throws: the sync goes on.
 */
export async function recordRefusedLogin(client, credentialId, type, version) {
    if (!credentialId || !isRefusedLogin(type)) return;
    try {
        await client.query(
            `UPDATE vendor_credentials SET login_refused_type = $2, login_refused_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND updated_at::text IS NOT DISTINCT FROM $3`,
            [credentialId, type, version]
        );
    } catch (err) {
        logger.warn({ error: err.message, credentialId }, '[Login Refusal] Failed to record the refused login');
    }
}
