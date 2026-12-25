/**
 * Text helpers for the daily WhatsApp / Telegram message.
 */

const MARKUP_CHARS = /[*_~`]/g;
// A run of digits, possibly split by spaces, dashes or slashes.
const DIGIT_RUN = /\d(?:[\s\p{Pd}/]*\d)*/gu;
// From this many digits on, a run may be an account or card number.
const SENSITIVE_DIGITS = 5;

/**
 * Make an account or merchant name safe to put in a message: it cannot break
 * the formatting, and it cannot carry an account number (4 digits, the usual
 * card suffix, are kept).
 *
 * @param {unknown} value
 * @returns {string} May be empty.
 */
export function safeName(value) {
    return String(value ?? '')
        .replace(MARKUP_CHARS, '')
        .replace(DIGIT_RUN, (run) => (run.replace(/\D/g, '').length >= SENSITIVE_DIGITS ? '' : run))
        .replace(/\s+/g, ' ')
        .trim();
}
