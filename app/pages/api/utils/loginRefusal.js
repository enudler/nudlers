import { ScrapeErrorTypes } from './scraperErrors.js';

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
