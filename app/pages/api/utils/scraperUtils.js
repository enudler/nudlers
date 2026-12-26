/**
 * Shared Scraper Utilities
 * 
 * Consolidated functions used across scraper endpoints:
 * - scrape.js
 * - scrape_stream.js
 */

import {
  BANK_VENDORS,
  APP_SETTINGS_KEYS,
  FETCH_SETTING_SQL,
  DEFAULT_SCRAPER_TIMEOUT,
  DEFAULT_SCRAPE_RETRIES,
  SCRAPER_PHASE3_MAX_CALLS,
  SCRAPER_PHASE3_DELAY,
  SCRAPER_PHASE3_BATCH_SIZE,
  STANDARD_BANK_VENDORS,
  BEINLEUMI_GROUP_VENDORS,
  CREDIT_CARD_VENDORS,
  ALL_VENDORS,
  CATEGORY_CACHE_LIMIT,
  HISTORY_CACHE_LIMIT
} from '../../../utils/constants.js';
import { minTimeout } from '../../../utils/syncWindow.js';
import { generateTransactionIdentifier } from './transactionUtils.js';
import { effectiveAmount, previousAmount } from './amounts.js';
import { isTrustedVendor, getProviderId, direction, isOppositeDirection, pickBusinessMatch } from './providerIdentity.js';
import {
  PENDING_MAX_DAYS, updatesPurchases, normalizeName, daysApart, buildSyncContext, isRedated, canReplacePending, businessKey,
  sameName, isPendingOpposite, findPendingRows, pairPending, promotePending, redate, moveCachedRow,
  completesPendingRows, isSameBankMovement, findBankPendingRows, pairBankPending
} from './purchaseUpdates.js';
import { isCardBillPayment } from '../../../utils/cardBillPayments.js';
import { findHeldBillRow, settleCardBills } from './cardBillSettlement.js';
import { createScraper } from 'israeli-bank-scrapers';
import { handleHapoalimOtp, isOtpPage } from '../../../scrapers/hapoalimOtp.js';
import { clearPendingOtp, waitForOtp } from '../scrapers/otp.js';
import { installScrapeFetchInterceptor } from './scraperErrors.js';
import logger from '../../../utils/logger.js';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

// pkillQuiet replaces `exec("pkill -f '<pattern>' || true")`. Using execFile
// (argv form, no shell parser) removes the latent shell-injection sink if any
// caller ever passes a non-literal pattern. Swallows non-zero exit codes to
// emulate the original `|| true` semantics (pkill returns 1 when no process
// matches, which is expected here).
async function pkillQuiet(pattern) {
  try {
    await execFileAsync('pkill', ['-f', pattern]);
  } catch {
    // no-op: pkill exits non-zero when nothing matches, which is fine.
  }
}
import {
  getChromePath,
  getScraperOptions,
  getPreparePage,
  sleep,
  RATE_LIMITED_VENDORS,
  clearActiveSession
} from '../../../scrapers/core.js';

export {
  getChromePath,
  getScraperOptions,
  getPreparePage,
  sleep
};

// Cache for description -> category mappings from our database
let categoryCache = null;

/**
 * Reset category cache (for testing)
 */
export function resetCategoryCache() {
  categoryCache = null;
}

/**
 * Load category cache from database for known description -> category mappings
 * Builds cache from existing transactions if transaction_categories table doesn't exist
 */
export async function loadCategoryCache(client) {
  if (categoryCache !== null) return categoryCache;

  categoryCache = {};

  // 1. Always try to build recent history cache first (Implicit Knowledge)
  try {
    const historyResult = await client.query(
      `SELECT name, category FROM (
        SELECT name, category, MAX(date) as last_seen
        FROM transactions
        WHERE category IS NOT NULL
          AND category != ''
          AND category != 'N/A'
          AND LOWER(category) != 'uncategorized'
          AND (transaction_type IS NULL OR transaction_type != 'bank')
          AND date >= CURRENT_DATE - INTERVAL '120 days'
        GROUP BY name, category
      ) t ORDER BY last_seen DESC LIMIT $1`,
      [CATEGORY_CACHE_LIMIT]
    );

    for (const row of historyResult.rows) {
      if (row.name && row.category) {
        categoryCache[row.name.toLowerCase()] = row.category;
      }
    }
    logger.info({ count: Object.keys(categoryCache).length }, '[Category Cache] Built recent-merchants cache from transactions');
  } catch (err) {
    logger.warn({ error: err.message }, '[Category Cache] Failed to load transaction history');
  }

  // 2. Load explicit/manual overrides from transaction_categories if it exists (Explicit Knowledge)
  try {
    const result = await client.query(
      `SELECT description, category FROM transaction_categories`
    );

    let explicitCount = 0;
    for (const row of result.rows) {
      // Filter out uncategorized, empty, and N/A categories
      if (row.description && row.category &&
        row.category !== 'N/A' &&
        row.category !== '' &&
        row.category.toLowerCase() !== 'uncategorized') {
        // Overwrite history with manual setting
        categoryCache[row.description.toLowerCase()] = row.category;
        explicitCount++;
      }
    }
    if (explicitCount > 0) {
      logger.info({ count: explicitCount }, '[Category Cache] Applied explicit category mappings');
    }
  } catch (err) {
    // Ignore if table doesn't exist, otherwise log error
    if (!err.message || !err.message.includes('does not exist')) {
      logger.error({ error: err.message }, '[Category Cache] Error loading transaction_categories');
    }
  }

  return categoryCache;
}

/**
 * Load active categorization rules from database
 */
export async function loadCategorizationRules(client) {
  try {
    const res = await client.query(`
      SELECT name_pattern, target_category 
      FROM categorization_rules 
      WHERE is_active = true 
      ORDER BY id
    `);
    return res.rows.map(row => ({
      ...row,
      lowerPattern: row.name_pattern ? row.name_pattern.toLowerCase() : ''
    }));
  } catch (err) {
    // Table might not exist yet or other error
    if (!err.message.includes('does not exist')) {
      logger.warn({ error: err.message }, '[Categorization Rules] Failed to load rules');
    }
    return [];
  }
}

/**
 * Match a description against categorization rules
 */
export function matchCategoryRule(description, rules) {
  if (!rules || !rules.length || !description) return null;
  const lowerDesc = description.toLowerCase();

  for (const rule of rules) {
    const pattern = rule.lowerPattern || (rule.name_pattern ? rule.name_pattern.toLowerCase() : null);
    if (pattern && lowerDesc.includes(pattern)) {
      return { category: rule.target_category, match: rule.name_pattern };
    }
  }
  return null;
}

/**
 * Load category mappings from database
 */
export async function loadCategoryMappings(client) {
  try {
    const result = await client.query(
      `SELECT source_category, target_category FROM category_mappings`
    );
    const mappings = {};
    for (const row of result.rows) {
      mappings[row.source_category] = row.target_category;
    }
    return mappings;
  } catch (err) {
    if (!err.message.includes('does not exist')) {
      logger.error({ error: err.message }, '[Category Mappings] Error loading category mappings');
    }
    return {};
  }
}

/**
 * Apply category mappings recursively to find the final target category
 */
export function applyCategoryMappings(category, mappings) {
  if (!category || !mappings || Object.keys(mappings).length === 0) return category;

  let currentCategory = category;
  let seen = new Set(); // Prevent infinite loops

  while (mappings[currentCategory] && !seen.has(currentCategory)) {
    seen.add(currentCategory);
    currentCategory = mappings[currentCategory];
  }

  return currentCategory;
}

/**
 * Lookup category from cache based on transaction description
 */
export function lookupCachedCategory(description) {
  if (!description) return null;
  if (!categoryCache) return null;
  return categoryCache[description.trim().toLowerCase()] || null;
}

/**
 * Prepare credentials based on vendor type
 */
export function prepareCredentials(vendor, rawCredentials) {
  const {
    username,
    password,
    id,
    num,
    card6Digits,
    nickname,
    userCode,
    email,
    phoneNumber,
    otpLongTermToken,
    ...rest
  } = rawCredentials;

  const credentials = { ...rest };

  // Hapoalim requires userCode (not username)
  if (vendor === 'hapoalim') {
    // Use userCode if provided, otherwise fall back to username/id/id_number
    const hapoalimUserCode = userCode || username || id || rawCredentials.id_number || '';
    credentials.userCode = String(hapoalimUserCode);
    credentials.password = String(password || '');
  } else if (vendor === 'onezero') {
    // OneZero uses email + password and one of two 2FA modes:
    //   1. otpLongTermToken (re-login without SMS)
    //   2. phoneNumber + otpCodeRetriever callback (first-time / after token expiry)
    // The otpCodeRetriever is wired in runScraper(), not here, since it depends on the live progress emitter.
    credentials.email = String(email || username || '');
    credentials.password = String(password || '');
    if (otpLongTermToken) {
      credentials.otpLongTermToken = String(otpLongTermToken);
    } else if (phoneNumber) {
      credentials.phoneNumber = String(phoneNumber);
    }
  } else if (STANDARD_BANK_VENDORS.includes(vendor) || BEINLEUMI_GROUP_VENDORS.includes(vendor) || vendor === 'igud' || vendor === 'massad' || vendor === 'discount' || vendor === 'mercantile') {
    // Standard bank login (username + password, sometimes num).
    // The login may arrive as username (saved accounts), id or id_number.
    const login = username || id || rawCredentials.id_number || '';
    credentials.username = login;
    credentials.password = password;
    if (vendor === 'discount' || vendor === 'mercantile') {
      // These two scrapers read id and num instead of username
      credentials.id = login;
      credentials.num = String(
        num || rawCredentials.bankAccountNumber || rawCredentials.bank_account_number || ''
      );
    } else if (num) {
      // Include account number (num) if provided for banks that require it
      credentials.num = num;
    }
  } else if (vendor === 'isracard' || vendor === 'amex') {
    credentials.id = id;
    credentials.card6Digits = card6Digits;
    credentials.password = password;
  } else if (vendor === 'max' || vendor === 'visaCal') {
    credentials.username = username;
    credentials.password = password;
  }

  return credentials;
}

/**
 * Validate credentials for a specific vendor
 */
export function validateCredentials(credentials, vendor) {
  if (vendor === 'hapoalim') {
    if (!credentials.userCode || !credentials.password) {
      throw new Error(`Invalid credentials for ${vendor}: userCode and password are required.`);
    }
  } else if (vendor === 'onezero') {
    if (!credentials.email || !credentials.password) {
      throw new Error(`Invalid credentials for ${vendor}: email and password are required.`);
    }
    if (!credentials.otpLongTermToken && !credentials.phoneNumber) {
      throw new Error(`Invalid credentials for ${vendor}: either otpLongTermToken or phoneNumber is required.`);
    }
  } else if (vendor === 'isracard' || vendor === 'amex') {
    if (!credentials.id || !credentials.card6Digits || !credentials.password) {
      throw new Error(`Invalid credentials for ${vendor}: id, card6Digits, and password are required.`);
    }
  } else if (vendor === 'max' || vendor === 'visaCal') {
    if (!credentials.username || !credentials.password) {
      throw new Error(`Invalid credentials for ${vendor}: username and password are required.`);
    }
  } else {
    if (!credentials.username || !credentials.password) {
      throw new Error(`Invalid credentials for ${vendor}: username and password are required.`);
    }
  }
}

// Isracard serializes Israeli midnight as a UTC instant. PostgreSQL DATE
// and the duplicate checks need the issuer's calendar day instead.
const israelDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit'
});

function isracardDate(value) {
  if (!value || /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return israelDay.format(new Date(value));
}

/** The calendar day a transaction date is stored and matched under. */
function calendarDay(vendor, value) {
  return vendor === 'isracard' ? isracardDate(value) : formatLocalDate(new Date(value));
}

/**
 * Record the issuer reference on a row stored without one, so that no second
 * purchase can also be taken for it. Never touches rows where provider_id is NULL.
 * False if the row cannot stand for this reference.
 */
async function claimRow(client, identifier, vendor, providerId, historyCache) {
  const result = await client.query(
    `UPDATE transactions AS t SET provider_id = $1 WHERE t.identifier = $2 AND t.vendor = $3 AND t.provider_id = ''
     AND NOT EXISTS (SELECT 1 FROM transactions o WHERE o.vendor = t.vendor AND o.date = t.date
       AND LOWER(TRIM(o.name)) = LOWER(TRIM(t.name)) AND o.price = t.price
       AND COALESCE(o.account_number, '') = COALESCE(t.account_number, '') AND o.provider_id = $1)`,
    [providerId, identifier, vendor]
  );
  if (result.rowCount === 0) {
    // Another sync may have claimed it for this same purchase.
    const current = await client.query('SELECT provider_id FROM transactions WHERE identifier = $1 AND vendor = $2', [identifier, vendor]);
    return current.rows[0]?.provider_id === providerId;
  }
  const cached = historyCache?.idMap.get(identifier);
  if (cached) cached.provider_id = providerId;
  return true;
}

/**
 * Set to 0 the row that was stored at the full amount of a charge of 0, so that the
 * transaction is then found at its new price instead of being saved a second time.
 * A row whose price was edited no longer matches and is left alone.
 * @returns {Promise<boolean>} whether a row was corrected
 */
async function zeroStoredCharge(client, transaction, vendor, accountNumber, historyCache, syncContext) {
  const previous = previousAmount(transaction);
  if (effectiveAmount(transaction, vendor) !== 0 || previous === 0) return false;
  const day = calendarDay(vendor, transaction.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return false;

  const name = normalizeName(transaction.description);
  const reference = 'providerIdentifier' in transaction ? transaction.providerIdentifier : (transaction.identifier || null);
  const providerId = getProviderId(vendor, transaction.status, reference);
  // Its own identifier, and the hash it gets when another row holds that one.
  const identifiers = [
    transaction.identifier || generateTransactionIdentifier(transaction, vendor, accountNumber),
    generateTransactionIdentifier(transaction, vendor, accountNumber)
  ];
  // The provider_id the row will have, which is part of the unique key.
  const newProviderId = `CASE WHEN t.provider_id = '' THEN COALESCE($2::text, '') ELSE t.provider_id END`;
  // A unique violation would abort the whole sync.
  const keyIsFree = `NOT EXISTS (SELECT 1 FROM transactions o WHERE o.vendor = t.vendor AND o.identifier <> t.identifier
    AND o.date = t.date AND LOWER(TRIM(o.name)) = LOWER(TRIM(t.name)) AND o.price = 0
    AND COALESCE(o.account_number, '') = COALESCE(t.account_number, '')
    AND COALESCE(o.provider_id, '') = COALESCE(${newProviderId}, ''))`;

  // Without the list of what was sent, only the row's own reference is proof enough.
  const found = await client.query(
    `SELECT identifier, provider_id, date::text AS date, account_number FROM transactions t
     WHERE t.vendor = $1 AND COALESCE(t.account_number, '') = $3 AND LOWER(TRIM(t.name)) = $4
       AND t.status = 'completed' AND ABS(t.price - $5::numeric) < 0.005 AND ABS(t.date - $6::date) <= 1
       AND (t.identifier = ANY($7) OR t.provider_id = $2::text
         OR ($8::boolean AND t.date = $6::date AND COALESCE(t.provider_id, '') = ''))
       AND ${keyIsFree}
     ORDER BY (t.identifier = ANY($7) OR t.provider_id = $2::text) IS TRUE DESC, t.date, t.identifier`,
    [vendor, providerId, accountNumber || '', name, previous, day, identifiers, !!syncContext]
  );

  // Two fees of one name, one waived and one charged: the charged row stays.
  const row = found.rows.find(candidate => {
    const charged = (syncContext?.sent || []).filter(sent =>
      sent.date === candidate.date && sent.name === name && Math.abs(sent.price - previous) < 0.005);
    if (charged.length === 0) return true;
    // Unless the row carries this transaction's reference and none of theirs.
    return providerId !== null && candidate.provider_id === providerId &&
      !charged.some(sent => getProviderId(vendor, 'completed', sent.reference) === providerId);
  });
  if (!row) return false;

  const updated = await client.query(
    `UPDATE transactions AS t SET price = 0, provider_id = ${newProviderId}
     WHERE t.vendor = $1 AND t.identifier = $3 AND ${keyIsFree}
     RETURNING provider_id`,
    [vendor, providerId, row.identifier]
  );
  if (updated.rowCount === 0) return false;

  const cached = historyCache?.idMap.get(row.identifier);
  if (cached) {
    cached.price = 0;
    cached.provider_id = updated.rows[0].provider_id;
  }
  // The old key would swallow a later charge of the same amount.
  historyCache?.businessKeys.delete(businessKey(row.date, name, previous, row.account_number));
  return true;
}

/**
 * Insert a transaction into the database
 * @param {boolean} isBank - Whether this is a bank transaction (true) or credit card (false)
 * @param {ReturnType<typeof buildSyncContext> | null} [syncContext] - What the company sent for this account
 */
export async function insertTransaction(client, transaction, vendor, accountNumber, defaultCurrency, categorizationRules = [], updateCategoryOnRescrape = false, categoryMappings = {}, isBank = false, billingCycleStartDay = 10, historyCache = null, syncContext = null) {
  const corrected = await zeroStoredCharge(client, transaction, vendor, accountNumber, historyCache, syncContext);
  const result = await saveTransaction(client, transaction, vendor, accountNumber, defaultCurrency, categorizationRules, updateCategoryOnRescrape, categoryMappings, isBank, billingCycleStartDay, historyCache, syncContext);
  return corrected && result.duplicated ? { ...result, updated: true } : result;
}

async function saveTransaction(client, transaction, vendor, accountNumber, defaultCurrency, categorizationRules, updateCategoryOnRescrape, categoryMappings, isBank, billingCycleStartDay, historyCache, syncContext) {
  const {
    date: purchase,
    processedDate: processing,
    originalAmount,
    originalCurrency,
    chargedAmount,
    description,
    memo,
    status,
    identifier,
    type,
    category: scraperCategory,
    installments
  } = transaction;

  const isIsracard = vendor === 'isracard';
  const date = isIsracard ? isracardDate(purchase) : purchase;
  const processedDate = isIsracard ? isracardDate(processing) : processing;

  // Use either top-level or nested installments data
  const finalInstallmentsNumber = transaction.installmentsNumber || installments?.number || null;
  const finalInstallmentsTotal = transaction.installmentsTotal || installments?.total || null;

  // 1. Determine local categorization with correct priority
  // Priority: Rule > Cache > Scraper (for transactions without category)
  // Priority: Rule > Scraper (for transactions with category)

  let finalCategory = scraperCategory || null;
  if (finalCategory === 'N/A') finalCategory = null;

  let categorySource = finalCategory ? 'scraper' : null;
  let ruleDetails = null;

  // STEP 1: Check Rules (highest priority)
  if (categorizationRules?.length > 0) {
    const ruleMatch = matchCategoryRule(description, categorizationRules);
    if (ruleMatch) {
      finalCategory = ruleMatch.category;
      categorySource = 'rule';
      ruleDetails = ruleMatch.match;
    }
  }

  // STEP 2: Check Cache
  // Priority depends on vendor:
  // - Isracard/Amex: Cache > Scraper (Cache overrides scraper)
  // - Others: Scraper > Cache (Cache used only if scraper is empty)
  if (categorySource !== 'rule') {
    const isIsracardOrAmex = vendor === 'isracard' || vendor === 'amex';
    const shouldCacheOverrideScraper = isIsracardOrAmex;

    const historyCached = historyCache?.nameToCategory?.get(description.toLowerCase());
    const globalCached = lookupCachedCategory(description);
    const cachedCategory = historyCached || globalCached;

    if (cachedCategory && cachedCategory !== 'N/A') {
      // Use cache if:
      // 1. We are allowed to override scraper (Isracard/Amex)
      // 2. OR we don't have a category yet (Scraper returned null/empty)
      if (shouldCacheOverrideScraper || !finalCategory) {
        finalCategory = cachedCategory;
        categorySource = 'cache';
      }
    }
  }

  // STEP 3: Apply category mappings if needed
  if (finalCategory && categoryMappings && Object.keys(categoryMappings).length > 0) {
    const mappedCategory = applyCategoryMappings(finalCategory, categoryMappings);
    if (mappedCategory !== finalCategory) {
      finalCategory = mappedCategory;
    }
  }

  // 2. Identifier & Collision Check
  // The issuer's own reference, never the fallback hash used after a collision.
  const providerIdentifier = 'providerIdentifier' in transaction ? transaction.providerIdentifier : (identifier || null);
  const providerId = getProviderId(vendor, status, providerIdentifier);
  const finalPrice = effectiveAmount(transaction, vendor);
  const incomingDirection = direction(originalAmount, finalPrice);
  const txId = identifier || generateTransactionIdentifier(transaction, vendor, accountNumber);
  const newDateStr = calendarDay(vendor, purchase);
  const normalizedName = normalizeName(description);
  const normalizedPrice = Math.abs(finalPrice);

  // Processed (billing) date
  let finalProcessedDate = processedDate || date;
  if (!isBank && (!processedDate || new Date(processedDate).getTime() === new Date(date).getTime())) {
    const billingStartDay = billingCycleStartDay || 10;
    const d = isIsracard ? new Date(date + 'T00:00:00') : new Date(date);
    if (d.getDate() >= billingStartDay) {
      finalProcessedDate = formatLocalDate(new Date(d.getFullYear(), d.getMonth() + 1, billingStartDay - 1));
    }
  }

  // This transaction, as it would be stored.
  const incoming = {
    vendor, accountNumber, identifier: txId, reference: String(identifier), rawDate: date, date: newDateStr,
    description,
    processedDate: finalProcessedDate, name: normalizedName, price: finalPrice, originalAmount, originalCurrency,
    chargedCurrency: defaultCurrency, type, memo, status: status || 'completed',
    installmentsNumber: finalInstallmentsNumber, installmentsTotal: finalInstallmentsTotal, providerId,
    category: finalCategory, categorySource, ruleMatched: ruleDetails
  };
  const completesPending = completesPendingRows(vendor) && status !== 'pending';
  // Banks match pending rows by stricter rules than cards.
  const completesBankPending = completesPending && !updatesPurchases(vendor);
  // A later installment is a charge of its own, never what a pending row became.
  const firstPayment = (finalInstallmentsNumber || 1) <= 1;

  // A stored row that this pending or completed refund or purchase must not be taken for.
  const isOpposite = (row) => updatesPurchases(vendor) && isPendingOpposite(row, incoming);

  // Null if the pending row could not be taken.
  const promote = async (row, overrides = {}) => {
    const sent = { ...incoming, ...overrides };
    const stored = await promotePending(client, row, sent);
    if (!stored) return null;
    moveCachedRow(historyCache, row, txId, { ...sent, name: stored.name }, stored.category, stored.category_source);
    return { success: true, duplicated: true, updated: true, category: stored.category, categorySource: stored.category_source };
  };

  // Whether another row already stands for this purchase at its new date, typically an old double.
  const heldByAnother = async (own, ownProviderId) => {
    const result = await client.query(
      `SELECT identifier, provider_id, original_amount, price, status FROM transactions WHERE vendor = $1 AND date = $2 AND LOWER(TRIM(name)) = ANY($3) AND ABS(price) = $4 AND COALESCE(account_number, '') = $5 AND identifier <> $6`,
      [vendor, date, [normalizedName, normalizeName(own.name)], normalizedPrice, accountNumber || '', own.identifier]
    );
    // While pairing, a pending row there may still move to another completion.
    const rows = result.rows.filter(row => !isOpposite(row) && !(syncContext?.collect && row.status === 'pending'));
    return !!pickBusinessMatch(rows, providerId, incomingDirection) ||
      // The row that would break the unique index.
      rows.some(row => Number(row.price) === Number(finalPrice) && (row.provider_id || '') === (ownProviderId || ''));
  };

  // A bill payment whose price was changed is found by the amount that was sent,
  // before the lookups by price would save the full amount a second time.
  if (isCardBillPayment(vendor, description)) {
    const identifiers = [txId, generateTransactionIdentifier(transaction, vendor, accountNumber)];
    const held = await findHeldBillRow(client, incoming, identifiers, syncContext);
    if (held) {
      if (held.status === 'pending' && completesPending) {
        const promoted = await promote(held, { price: held.price });
        if (promoted) return promoted;
      } else if (providerId !== null && held.provider_id === '') {
        await claimRow(client, held.identifier, vendor, providerId, historyCache);
      }
      return { success: true, duplicated: true, category: held.category, categorySource: held.category_source };
    }
  }

  let existingTx = null;
  const cachedTx = historyCache?.idMap.get(txId);

  if (cachedTx) {
    existingTx = {
      identifier: txId,
      name: cachedTx.name,
      account_number: cachedTx.account_number,
      price: cachedTx.price,
      date: cachedTx.date,
      category: cachedTx.category,
      category_source: cachedTx.category_source,
      installments_number: cachedTx.installments_number,
      installments_total: cachedTx.installments_total,
      provider_id: cachedTx.provider_id,
      original_amount: cachedTx.original_amount,
      original_currency: cachedTx.original_currency,
      status: cachedTx.status
    };
  } else {
    // Cache miss or too old - hit database
    const existing = await client.query(
      'SELECT identifier, name, price, date, category, category_source, installments_number, installments_total, account_number, provider_id, original_amount, original_currency, status FROM transactions WHERE identifier = $1 AND vendor = $2',
      [txId, vendor]
    );
    if (existing.rows.length > 0) existingTx = existing.rows[0];
  }

  if (existingTx) {
    const normalizedDbName = (existingTx.name || '').trim().toLowerCase();
    const normalizedNewName = (description || '').trim().toLowerCase();
    const dbPrice = Math.abs(existingTx.price || 0);
    const newPrice = Math.abs(finalPrice);
    const dbDateStr = existingTx.date instanceof Date ? formatLocalDate(existingTx.date) : existingTx.date;

    // Replaying an existing issuer ID may encounter the old UTC date.
    // Keep the original row without widening the business-key search.
    const legacyDate = isIsracard && identifier && accountNumber && existingTx.account_number === accountNumber &&
      Number(existingTx.price) === Number(finalPrice) &&
      dbDateStr === new Date(purchase).toISOString().slice(0, 10);

    // A refund that reuses the purchase's reference, or a pending row with this
    // identifier that another purchase has since claimed.
    const otherPurchase = isOpposite(existingTx) || (providerId !== null && (
      (existingTx.provider_id != null && isOppositeDirection(existingTx, incomingDirection)) ||
      (!!existingTx.provider_id && existingTx.provider_id !== providerId)));

    const storedRow = { ...existingTx, identifier: txId, date: dbDateStr };

    // A row under this identifier is pending, and the pairing has chosen a row.
    if (syncContext?.pendingRow && completesPending && existingTx.status === 'pending') {
      if (syncContext.pendingRow.identifier === txId) {
        const promoted = await promote(syncContext.pendingRow);
        if (promoted) return promoted;
      }
      // Otherwise it waits for that row's own completion to free the identifier.
      if (syncContext.onlyPromote) return { success: true, blocked: true };
    }

    // The pending row has this identifier and the purchase is now completed.
    if (completesPending && !completesBankPending && existingTx.status === 'pending' && !otherPurchase &&
      sameName(existingTx.name, description) && String(existingTx.account_number || '') === String(accountNumber || '') &&
      daysApart(dbDateStr, newDateStr) <= PENDING_MAX_DAYS && canReplacePending(storedRow, incoming)) {
      if (dbDateStr !== newDateStr && await heldByAnother(storedRow, providerId ?? existingTx.provider_id)) {
        return { success: true, duplicated: true, category: existingTx.category, categorySource: existingTx.category_source };
      }
      // This row may be another completion's, so it is paired with the rest.
      if (syncContext?.collect) {
        const candidates = await findPendingRows(client, incoming, syncContext);
        if (!candidates.some(row => row.identifier === txId)) candidates.push(storedRow);
        return { success: true, waiting: { purchase: incoming, candidates } };
      }
      const promoted = await promote(storedRow);
      if (promoted) return promoted;
    }

    const isCollision = (normalizedDbName !== normalizedNewName && !normalizedDbName.includes(normalizedNewName) && !normalizedNewName.includes(normalizedDbName)) ||
      (Math.abs(dbPrice - newPrice) > 0.01) ||
      (dbDateStr !== newDateStr && !legacyDate) ||
      otherPurchase;

    if (completesBankPending && existingTx.status === 'pending') {
      if (isSameBankMovement(storedRow, incoming, syncContext)) {
        const promoted = await promote(storedRow);
        if (promoted) return promoted;
      } else if (!isCollision && syncContext?.collect) {
        // The same reference with a longer or shorter name: paired like any other.
        const candidates = await findBankPendingRows(client, incoming);
        if (candidates.length > 0) return { success: true, waiting: { purchase: incoming, candidates } };
      }
    }

    // The same purchase sent again, dated a day earlier or later. Only on the
    // issuer's own reference, never on the fallback hash.
    const redated = isCollision && !otherPurchase && updatesPurchases(vendor) &&
      String(identifier) === String(providerIdentifier) &&
      getProviderId(vendor, 'completed', providerIdentifier) !== null &&
      isRedated(storedRow, incoming, syncContext);

    if (redated) {
      if (await heldByAnother(storedRow, existingTx.provider_id)) {
        return { success: true, duplicated: true, category: existingTx.category, categorySource: existingTx.category_source };
      }
      await redate(client, txId, incoming);
      const movedStatus = existingTx.status === 'completed' ? 'completed' : incoming.status;
      moveCachedRow(historyCache, storedRow, txId, { ...incoming, status: movedStatus, providerId: null },
        existingTx.category, existingTx.category_source);
    } else if (isCollision) {
      logger.warn({ txId, vendor, dbName: existingTx.name, newName: description }, '[Scraper] Identifier collision! Fallback ID.');
      const fallbackId = generateTransactionIdentifier(transaction, vendor, accountNumber);
      return saveTransaction(client, { ...transaction, identifier: fallbackId, providerIdentifier }, vendor, accountNumber, defaultCurrency, categorizationRules, updateCategoryOnRescrape, categoryMappings, isBank, billingCycleStartDay, historyCache, syncContext);
    }

    if (providerId !== null && existingTx.provider_id === '') {
      await claimRow(client, txId, vendor, providerId, historyCache);
    }

    // Check if we need to update category or installments
    let needsUpdate = false;
    let updateFields = [];
    let updateValues = [];
    let paramIdx = 1;

    // A. Update Category
    if (updateCategoryOnRescrape && finalCategory && finalCategory !== 'N/A' && finalCategory !== '') {
      const currentCategory = existingTx.category;
      const currentSource = existingTx.category_source;
      const isCurrentEmpty = !currentCategory || currentCategory === 'N/A' || currentCategory === '' || currentCategory.toLowerCase() === 'uncategorized';

      if ((isCurrentEmpty || (currentSource !== 'cache' && currentCategory !== finalCategory)) && currentCategory !== finalCategory) {
        needsUpdate = true;
        updateFields.push(`category = $${paramIdx++}`, `category_source = $${paramIdx++}`, `rule_matched = $${paramIdx++}`);
        updateValues.push(finalCategory, categorySource, ruleDetails);
      }
    }

    // B. Update Installments (if missing in DB but present in new data)
    if (finalInstallmentsTotal && (!existingTx.installments_total || existingTx.installments_total <= 1)) {
      needsUpdate = true;
      updateFields.push(`installments_number = $${paramIdx++}`, `installments_total = $${paramIdx++}`);
      updateValues.push(finalInstallmentsNumber, finalInstallmentsTotal);
    }

    if (needsUpdate) {
      updateValues.push(txId, vendor);
      await client.query(
        `UPDATE transactions SET ${updateFields.join(', ')} WHERE identifier = $${paramIdx++} AND vendor = $${paramIdx++}`,
        updateValues
      );
      return { success: true, duplicated: true, updated: true, newCategory: finalCategory, categorySource, oldCategory: existingTx.category };
    }

    return { success: true, duplicated: true, updated: redated, category: existingTx.category, categorySource: existingTx.category_source };
  }

  const currentKey = `${newDateStr}|${normalizedName}|${normalizedPrice.toFixed(2)}|${accountNumber || ''}`;

  // The pending row chosen for this purchase, together with the account's others.
  if (syncContext?.pendingRow) {
    const promoted = await promote(syncContext.pendingRow);
    if (promoted) return promoted;
    if (syncContext.onlyPromote) return { success: true, blocked: true };
  }

  // 3. Business Key Check
  let businessMatch = null;
  // The cache holds one row per key, which cannot tell references apart.
  if (providerId === null && historyCache?.businessKeys.has(currentKey)) {
    const cachedInfo = historyCache.businessKeys.get(currentKey);
    // Cached info doesn't have identifier/total, so we might still need a DB hit if we want to update
    if (finalInstallmentsTotal && (!cachedInfo.installments_total || cachedInfo.installments_total <= 1)) {
      // Intentional DB hit to get full info for update
    } else if (completesPending && cachedInfo.status === 'pending') {
      // Intentional DB hit to complete the pending row
    } else if (isOpposite(cachedInfo)) {
      // Intentional DB hit: the cached row is the refund, or what it refunds
    } else {
      return { success: true, duplicated: true, category: cachedInfo.category, categorySource: cachedInfo.category_source };
    }
  }

  const findBusinessMatch = async () => {
    const result = await client.query(
      `SELECT identifier, category, category_source, installments_total, provider_id, original_amount, price, status, name, date::text AS date, account_number FROM transactions WHERE vendor = $1 AND date = $2 AND (LOWER(TRIM(name)) = $3 OR provider_id = $6) AND ABS(price) = $4 AND COALESCE(account_number, '') = $5`,
      [vendor, date, normalizedName, normalizedPrice, accountNumber || '', providerId]
    );
    // A row with this reference may carry the longer name it had while pending.
    const rows = result.rows.filter(row => !isOpposite(row) && (providerId === null ||
      row.provider_id !== providerId || row.name == null || sameName(row.name, normalizedName)));
    return pickBusinessMatch(rows, providerId, incomingDirection);
  };

  // False if the row could not be claimed for this transaction.
  const claim = async (row) => providerId === null || row.provider_id !== '' ||
    claimRow(client, row.identifier, vendor, providerId, historyCache);

  let match = await findBusinessMatch();
  const takesPending = completesPending && firstPayment;
  const pendingMatch = takesPending && match?.status === 'pending' && !isOppositeDirection(match, incomingDirection) &&
    (!completesBankPending || isSameBankMovement(match, incoming, syncContext))
    ? match : null;

  // A new purchase that pending rows could become waits for the rest of the account.
  if (syncContext?.collect && completesBankPending && !match) {
    const candidates = await findBankPendingRows(client, incoming);
    if (candidates.length > 0) return { success: true, waiting: { purchase: incoming, candidates } };
  }
  if (syncContext?.collect && takesPending && !completesBankPending && (!match || pendingMatch)) {
    const candidates = await findPendingRows(client, incoming, syncContext);
    if (pendingMatch && !candidates.some(row => row.identifier === pendingMatch.identifier)) candidates.push(pendingMatch);
    if (candidates.length > 0) return { success: true, waiting: { purchase: incoming, candidates } };
  }

  if (pendingMatch) {
    const promoted = await promote(pendingMatch);
    if (promoted) return promoted;
    match = await findBusinessMatch();
  }
  if (match && !await claim(match)) {
    // It went to another purchase since it was read.
    match = await findBusinessMatch();
    if (match) await claim(match);
  }
  if (match) {
    if (finalInstallmentsTotal && (!match.installments_total || match.installments_total <= 1)) {
      await client.query(
        `UPDATE transactions SET installments_number = $1, installments_total = $2 WHERE identifier = $3 AND vendor = $4`,
        [finalInstallmentsNumber, finalInstallmentsTotal, match.identifier, vendor]
      );
      return { success: true, duplicated: true, updated: true, category: match.category, categorySource: match.category_source };
    }
    return { success: true, duplicated: true, category: match.category, categorySource: match.category_source };
  }

  // 4. A completed purchase replaces its pending row, dated or priced differently.
  // Never for banks: only the pairing sees enough to tell that one row fits.
  if (completesPending && !completesBankPending && firstPayment) {
    const [pendingRow] = await findPendingRows(client, incoming, syncContext);
    if (pendingRow) {
      const promoted = await promote(pendingRow);
      if (promoted) return promoted;
    }
  }

  // 5. Installment Logic (Still DB-based as it is rarer and location-sensitive)
  if (finalInstallmentsTotal > 1) {
    const totalMatchCheck = await client.query(
      `SELECT identifier, category, category_source, provider_id, original_amount, price, status FROM transactions WHERE vendor = $1 AND ABS(date - $2) <= 1 AND LOWER(TRIM(name)) = $3 AND (ABS(price) = $4 OR ABS(original_amount) = $4) AND (installments_total IS NULL OR installments_total <= 1)${completesPending ? " AND status IS DISTINCT FROM 'pending'" : ''}`,
      [vendor, date, normalizedName, Math.abs(originalAmount || chargedAmount)]
    );
    const match = pickBusinessMatch(totalMatchCheck.rows.filter(row => !isOpposite(row)), providerId, incomingDirection);
    // An unclaimable row has gone to another purchase, so insert this one.
    if (match && await claim(match)) {
      // Update installments if missing
      await client.query(
        `UPDATE transactions SET installments_number = $1, installments_total = $2 WHERE identifier = $3 AND vendor = $4`,
        [finalInstallmentsNumber, finalInstallmentsTotal, match.identifier, vendor]
      );
      return { success: true, duplicated: true, updated: true, newCategory: finalCategory, categorySource, oldCategory: match.category };
    }
  }

  // 6. Final Insert
  const transactionType = isBank ? 'bank' : 'credit_card';
  const storedProviderId = providerId ?? (isTrustedVendor(vendor) ? '' : null);
  try {
    const inserted = await client.query(
      `INSERT INTO transactions (identifier, vendor, date, name, price, category, type, processed_date, original_amount, original_currency, charged_currency, memo, status, installments_number, installments_total, account_number, category_source, rule_matched, transaction_type, provider_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) ON CONFLICT DO NOTHING`,
      [txId, vendor, date, description || '', finalPrice, finalCategory, type, finalProcessedDate, originalAmount, originalCurrency, defaultCurrency, memo, status || 'completed', finalInstallmentsNumber, finalInstallmentsTotal, accountNumber, categorySource, ruleDetails, transactionType, storedProviderId]
    );
    // No conflict target: a unique violation would abort the whole sync transaction.
    if (inserted.rowCount === 0) return { success: true, duplicated: true };
    if (historyCache) {
      historyCache.idMap.set(txId, {
        account_number: accountNumber,
        name: description,
        price: finalPrice,
        date: newDateStr,
        category: finalCategory,
        category_source: categorySource,
        installments_number: finalInstallmentsNumber,
        installments_total: finalInstallmentsTotal,
        provider_id: storedProviderId,
        original_amount: originalAmount,
        original_currency: originalCurrency,
        status: incoming.status
      });
      historyCache.businessKeys.set(currentKey, { category: finalCategory, category_source: categorySource, status: incoming.status, price: finalPrice });
    }
  } catch (err) {
    if (err.code === '23505') {
      // In case of race condition returning duplicate
      return { success: true, duplicated: true };
    }
    throw err;
  }

  return { success: true, duplicated: false, category: finalCategory, categorySource, ruleMatched: ruleDetails };

}

/**
 * Check if a card is already owned by another user/credential
 */
export async function checkCardOwnership(client, accountNumber, vendor, currentCredentialId) {
  const result = await client.query(
    `SELECT co.id, co.credential_id, vc.nickname, co.account_number 
     FROM card_ownership co 
     JOIN vendor_credentials vc ON co.credential_id = vc.id 
     WHERE co.account_number = $1 AND co.vendor = $2 AND co.credential_id != $3`,
    [accountNumber, vendor, currentCredentialId]
  );
  return result.rows[0] || null;
}

/**
 * Claim ownership of a card for a specific credential
 * @param {any} client
 * @param {string} accountNumber
 * @param {string} vendor
 * @param {number} credentialId
 * @param {number | null} [balance]
 */
export async function claimCardOwnership(client, accountNumber, vendor, credentialId, balance = null) {
  // Insert or update card ownership
  if (balance !== null) {
    await client.query(
      `INSERT INTO card_ownership (vendor, account_number, credential_id, balance, balance_updated_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
       ON CONFLICT (vendor, account_number) 
       DO UPDATE SET credential_id = $3, balance = $4, balance_updated_at = CURRENT_TIMESTAMP`,
      [vendor, accountNumber, credentialId, balance]
    );
  } else {
    await client.query(
      `INSERT INTO card_ownership (vendor, account_number, credential_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (vendor, account_number) 
       DO UPDATE SET credential_id = $3`,
      [vendor, accountNumber, credentialId]
    );
  }
}

/**
 * Whether the owner's newest sync succeeded and returned this account.
 * True only with positive evidence: an inactive owner, or one whose newest sync
 * failed or left no report, does not count.
 * @param {any} client
 * @param {number} ownerCredentialId
 * @param {string} accountNumber
 */
export async function ownerStillReturns(client, ownerCredentialId, accountNumber) {
  const result = await client.query(
    `SELECT 1 FROM vendor_credentials vc
     WHERE vc.id = $1 AND vc.is_active
       AND (SELECT e.status = 'success' AND (e.report_json->'returnedAccounts') ? $2
            FROM scrape_events e
            WHERE e.report_json->>'credentialId' = $3::text
            ORDER BY e.id DESC LIMIT 1)`,
    [ownerCredentialId, String(accountNumber), String(ownerCredentialId)]
  );
  return result.rows.length > 0;
}

/**
 * Insert a scrape audit row
 * @param {any} client
 * @param {string} triggeredBy
 * @param {string} vendor
 * @param {Date} startDate
 * @param {string} [message]
 * @param {number | null} [credentialId] - Kept in report_json, so a sync that
 *   never writes its report still counts as this login's newest one.
 */
export async function insertScrapeAudit(client, triggeredBy, vendor, startDate, message = 'Scrape initiated', credentialId = null) {
  const result = await client.query(
    `INSERT INTO scrape_events (triggered_by, vendor, start_date, status, message, report_json)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [triggeredBy, vendor, startDate, 'started', message, credentialId != null ? { credentialId } : null]
  );
  return result.rows[0]?.id;
}

/**
 * Update a scrape audit row
 * @param {any} client
 * @param {number} auditId
 * @param {string} status
 * @param {string} message
 * @param {any} [report]
 * @param {number | null} [retryCount]
 * @param {number | null} [durationSeconds]
 */
export async function updateScrapeAudit(client, auditId, status, message, report = null, retryCount = null, durationSeconds = null) {
  if (!auditId) return;

  // If durationSeconds is not provided but we have a report, try to extract it from report
  const finalDuration = durationSeconds ?? report?.durationSeconds ?? report?.duration_seconds ?? null;

  if (report) {
    await client.query(
      `UPDATE scrape_events 
       SET status = $1, 
           message = $2, 
           report_json = $3,
           duration_seconds = COALESCE($6, EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - created_at))),
           retry_count = COALESCE($5, retry_count)
       WHERE id = $4`,
      [status, message, report, auditId, retryCount, finalDuration]
    );
  } else {
    await client.query(
      `UPDATE scrape_events 
       SET status = $1, 
           message = $2,
           duration_seconds = COALESCE($5, EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - created_at))),
           retry_count = COALESCE($4, retry_count)
       WHERE id = $3`,
      [status, message, auditId, retryCount, finalDuration]
    );
  }
}

/**
 * Update last_synced_at on a credential. A login that worked is no longer refused.
 */
export async function updateCredentialLastSynced(client, credentialId) {
  if (!credentialId) return;
  await client.query(
    `UPDATE vendor_credentials
     SET last_synced_at = CURRENT_TIMESTAMP, login_refused_type = NULL, login_refused_at = NULL
     WHERE id = $1`,
    [credentialId]
  );
}

/**
 * Format date as YYYY-MM-DD in local timezone
 */
export function formatLocalDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Fetch category for a single transaction from Isracard API
 * Uses the authenticated browser page to make the request
 */
async function fetchCategoryFromIsracard(page, txn, accountIndex, moedChiuv) {
  const SERVICES_URL = 'https://digital.isracard.co.il/services/ProxyRequestHandler.ashx';

  const url = new URL(SERVICES_URL);
  url.searchParams.set('reqName', 'PirteyIska_204');
  url.searchParams.set('CardIndex', accountIndex.toString());
  url.searchParams.set('shovarRatz', txn.identifier.toString());
  url.searchParams.set('moedChiuv', moedChiuv);

  try {
    // Use page.evaluate to make the request within the authenticated session
    const result = await page.evaluate(async (apiUrl) => {
      try {
        const response = await fetch(apiUrl, {
          method: 'GET',
          credentials: 'include',
          headers: {
            'Accept': 'application/json',
          }
        });
        if (!response.ok) {
          return { error: response.status };
        }
        return await response.json();
      } catch (e) {
        return { error: e.message };
      }
    }, url.toString());

    if (result.error) {
      return { category: null, error: result.error };
    }

    const category = result?.PirteyIska_204Bean?.sector?.trim() || null;
    return { category, error: null };
  } catch (err) {
    return { category: null, error: err.message };
  }
}

/**
 * Check if any scraper is currently running.
 * Throws an error if another scraper is active.
 * A scraper is considered active if status is 'started' and it was created less than 30 minutes ago.
 */
export async function checkScraperConcurrency(client) {
  const result = await client.query(`
    SELECT id, vendor, created_at 
    FROM scrape_events 
    WHERE status = 'started' 
    AND created_at > (CURRENT_TIMESTAMP - INTERVAL '30 minutes')
    ORDER BY created_at DESC 
    LIMIT 1
  `);

  if (result.rows.length > 0) {
    const active = result.rows[0];
    const startTime = new Date(active.created_at).toLocaleTimeString();
    throw new Error(`Another scraper (${active.vendor}) is already running (started at ${startTime}). Please wait for it to finish or stop it before starting a new one.`);
  }
}

/**
 * Stop all running scrapers by killing browser processes and updating database status.
 */
export async function stopAllScrapers(client) {
  logger.info('[Scraper Utils] Stopping all scrapers...');

  // 1. Mark all 'started' events as 'cancelled'
  const result = await client.query(`
    UPDATE scrape_events 
    SET status = 'cancelled', 
        message = 'Stopped by user',
        duration_seconds = EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - created_at))
    WHERE status = 'started'
    RETURNING id
  `);

  logger.info({ count: result.rowCount }, '[Scraper Utils] Updated started events to cancelled');

  // 2. Kill Chromium/Chrome processes launched by the app
  // We look for processes with specific flags used by our scraper
  try {
    if (process.platform === 'darwin') {
      // macOS: target Chrome/Chromium with headless or automation flags
      await pkillQuiet('Google Chrome.*headless');
      await pkillQuiet('Chromium.*headless');
      await pkillQuiet('Chrome for Testing.*headless');
      await pkillQuiet('Google Chrome.*remote-debugging-port=9223');
      await pkillQuiet('Chrome for Testing.*remote-debugging-port=9223');
    } else {
      // Linux/others
      await pkillQuiet('chromium.*headless');
      await pkillQuiet('chrome.*headless');
      await pkillQuiet('Chrome for Testing.*headless');
    }
    logger.info('[Scraper Utils] Browser processes killed');
  } catch (err) {
    logger.error({ error: err.message }, '[Scraper Utils] Error killing browser processes');
  }
}

/**
 * Runs the scraper directly in the main process
 * @param {any} client - DB Client (optional, required for smart scraping)
 * @param {any} scraperOptions - Options for createScraper
 * @param {any} credentials - Scraper credentials
 * @param {Function | null} onProgress - Progress callback
 * @param {Function | null} [checkCancelled]
 */
export async function runScraper(client, scraperOptions, credentials, onProgress, checkCancelled = null) {
  logger.info({ companyId: scraperOptions.companyId }, '[Scraper] Starting Direct Scrape');

  // Fix non-serializable options
  const startDate = new Date(scraperOptions.startDate);
  const logRequests = scraperOptions.logRequests ?? false;
  const isRateLimited = scraperOptions.isRateLimited ?? false;

  // Check if we should use smart scraping for Isracard/Amex
  const isSmartVendor = ['isracard', 'amex'].includes(scraperOptions.companyId);

  // For these vendors, we ALWAYS want to use the 3-phase smart scraping to avoid blocking
  // and ensure categories are fetched efficiently. We ignore the generic setting for them.
  const useSmartScraping = isSmartVendor && client;

  // Honor vendor-specific detailed category scraping setting if available
  const shouldFetchDetailedCategories = (isSmartVendor && client)
    ? await getIsracardScrapeCategoriesSetting(client)
    : true;

  // For Hapoalim: extend timeout BEFORE creating the scraper so page.setDefaultTimeout uses it.
  // OTP flow can take up to MAX_OTP_ATTEMPTS (3) × OTP_USER_TIMEOUT_MS (180s) of user wait
  // plus per-attempt processing — give it generous headroom.
  const isHapoalim = scraperOptions.companyId === 'hapoalim';
  // OneZero only triggers OTP on first login or after token expiry, but we still budget for
  // a single 3-minute SMS wait. The scrape's global race promise enforces the real ceiling.
  const isOneZero = scraperOptions.companyId === 'onezero';
  const oneZeroNeedsOtp = isOneZero && !credentials?.otpLongTermToken;
  let effectiveTimeout = scraperOptions.timeout || DEFAULT_SCRAPER_TIMEOUT;
  if (isHapoalim) {
    const otpExtraTimeout = 600000; // 10 min headroom for the OTP flow (3 attempts × 3 min + slack)
    effectiveTimeout += otpExtraTimeout;
    logger.info({ originalTimeout: scraperOptions.timeout, effectiveTimeout }, '[Scraper] Extended timeout for Hapoalim OTP');
  } else if (oneZeroNeedsOtp) {
    effectiveTimeout += 240000; // 4 min headroom for one SMS round-trip + slack
    logger.info({ originalTimeout: scraperOptions.timeout, effectiveTimeout }, '[Scraper] Extended timeout for OneZero OTP');
  }

  let options = {
    ...scraperOptions,
    startDate,
    timeout: effectiveTimeout,
    defaultTimeout: effectiveTimeout,
    preparePage: getPreparePage({
      companyId: scraperOptions.companyId,
      timeout: effectiveTimeout,
      isRateLimited,
      logRequests,
      onProgress,
      forceSlowMode: scraperOptions.forceSlowMode ?? false,
      skipInterception: scraperOptions.skipInterception ?? false
    }),
  };

  if (useSmartScraping) {
    logger.info({ vendor: scraperOptions.companyId }, '[Scraper] Using Smart Hybrid Sweeping');
    // Disable built-in category fetching to avoid rate limits
    options.additionalTransactionInformation = false;

    // Vendor specific skip features
    if (scraperOptions.companyId === 'isracard' || scraperOptions.companyId === 'amex') {
      options.optInFeatures = ['isracard-amex:skipAdditionalTransactionInformation'];
    }

    options.preparePage = getPreparePage({
      companyId: scraperOptions.companyId,
      timeout: scraperOptions.timeout,
      isRateLimited,
      logRequests,
      onProgress,
      forceSlowMode: scraperOptions.forceSlowMode ?? false,
      skipInterception: true // CRITICAL: This solves the conflict while keeping logging/masking
    });
  }

  logger.info('[Scraper] Creating scraper instance');

  if (!options.companyId) {
    logger.error({ options }, '[Scraper] Missing companyId in options!');
    throw new Error(`Missing companyId in scraper options. Received: ${JSON.stringify(options)}`);
  }

  let scraper;
  if (options.companyId === 'visaCal') {
    const { default: CustomVisaCalScraper } = await import('../../../scrapers/CustomVisaCalScraper.js');
    // We need to manually initialize it similar to how createScraper does
    // createScraper code: return new Scraper(options);
    scraper = new CustomVisaCalScraper(options);
  } else {
    const libraryOptions = options.companyId === 'onezero'
      ? { ...options, companyId: 'oneZero' }
      : options;
    scraper = createScraper(libraryOptions);
  }

  if (scraper && typeof scraper.onProgress === 'function') {
    scraper.onProgress((companyId, progress) => {
      logger.debug({ companyId, progressType: progress?.type || 'unknown' }, '[Scraper] Progress event');
      if (onProgress) onProgress(companyId, progress);
    });
  } else {
    logger.warn('[Scraper] Could not register progress listener - onProgress not available');
  }

  // Monkey-patch terminate for smart scraping ONLY
  let originalTerminate = null;
  if (useSmartScraping) {
    originalTerminate = scraper.terminate.bind(scraper);
    scraper.terminate = async () => {
      logger.info('[Scraper] Prevented auto-termination for smart scraping phase');
      return;
    };
  }

  // For Hapoalim: monkey-patch terminate to keep browser alive for OTP
  if (isHapoalim && !useSmartScraping) {
    originalTerminate = scraper.terminate.bind(scraper);
    scraper.terminate = async () => {
      logger.info('[Scraper] Prevented auto-termination for Hapoalim OTP handling');
      return;
    };
  }

  // OneZero: native 2FA wiring.
  //   - When no long-term token exists, inject otpCodeRetriever that pipes through the
  //     shared waitForOtp() promise store (same channel the existing UI submits to).
  //   - Wrap getLongTermTwoFactorToken to capture the new long-term token and emit
  //     otpSuccess/otpFailed progress events for the UI.
  let capturedOneZeroToken = null;
  let oneZeroOtpFailed = false;
  if (oneZeroNeedsOtp) {
    const ONEZERO_OTP_USER_TIMEOUT_MS = 180_000;
    credentials = {
      ...credentials,
      otpCodeRetriever: async () => {
        logger.info('[Scraper] OneZero OTP requested by scraper, awaiting user input');
        if (onProgress) onProgress(scraperOptions.companyId, { type: 'otpRequired' });
        try {
          const code = await waitForOtp('onezero', ONEZERO_OTP_USER_TIMEOUT_MS);
          if (onProgress) onProgress(scraperOptions.companyId, { type: 'otpSubmitting' });
          return code;
        } catch (err) {
          logger.warn({ error: err.message }, '[Scraper] OneZero OTP wait failed/timed out');
          if (onProgress) onProgress(scraperOptions.companyId, { type: 'otpFailed' });
          oneZeroOtpFailed = true;
          throw err;
        }
      }
    };

    if (typeof scraper.getLongTermTwoFactorToken === 'function') {
      const originalGet = scraper.getLongTermTwoFactorToken.bind(scraper);
      scraper.getLongTermTwoFactorToken = async (otpCode) => {
        const tokenResult = await originalGet(otpCode);
        if (tokenResult?.success && tokenResult.longTermTwoFactorAuthToken) {
          capturedOneZeroToken = tokenResult.longTermTwoFactorAuthToken;
          logger.info('[Scraper] OneZero captured long-term OTP token for persistence');
          if (onProgress) onProgress(scraperOptions.companyId, { type: 'otpSuccess' });
        } else {
          logger.warn({ result: tokenResult }, '[Scraper] OneZero token exchange failed');
          if (onProgress) onProgress(scraperOptions.companyId, { type: 'otpFailed' });
          oneZeroOtpFailed = true;
        }
        return tokenResult;
      };
    }
  }

  // Capture provider non-2xx responses so the caller can classify failures
  // even when the upstream library swallows the response (e.g. via destructuring
  // a missing field on an error body).
  const fetchInterceptor = installScrapeFetchInterceptor();

  logger.info('[Scraper] Starting scrape execution');

  // Wrap the entire scrape process in a global timeout
  let globalTimeoutMs = options.timeout || DEFAULT_SCRAPER_TIMEOUT;

  // For Hapoalim with OTP, we need much more time (3 attempts × user wait + processing).
  if (isHapoalim) {
    globalTimeoutMs = Math.max(globalTimeoutMs, 720000); // 12 min ceiling — enough for 3 retries
    logger.info({ globalTimeoutMs }, '[Scraper] Increased timeout for Hapoalim OTP flow');
  }

  // For Hapoalim, we wrap the scrape in OTP-aware logic
  let scrapePromise;
  if (isHapoalim) {
    scrapePromise = (async () => {
      logger.info('[Scraper] Hapoalim scrape starting with OTP-aware logic');
      const result = await scraper.scrape(credentials);
      logger.info({
        success: result.success,
        errorType: result.errorType,
        errorMessage: result.errorMessage,
        hasPage: !!scraper.page,
      }, '[Scraper] Hapoalim scrape() returned');

      // If scrape failed, check if we're on an OTP page
      if (!result.success) {
        // Check if the error is specifically about waiting for redirect (strong OTP indicator)
        const isRedirectTimeout = result.errorMessage &&
          result.errorMessage.includes('waiting for redirect');

        if (isRedirectTimeout) {
          logger.info('[Scraper] Hapoalim failed with redirect timeout - likely OTP page shown on same URL');
        }

        // Check page availability
        const page = scraper.page;
        if (!page) {
          logger.warn('[Scraper] Hapoalim: No page available after failed login');
        } else {
          let pageClosed = false;
          try {
            pageClosed = page.isClosed();
          } catch (e) {
            logger.warn({ error: e.message }, '[Scraper] Failed to check page.isClosed()');
          }

          let pageUrl = 'UNKNOWN';
          try {
            pageUrl = pageClosed ? 'PAGE_CLOSED' : page.url();
          } catch (e) {
            logger.warn({ error: e.message }, '[Scraper] Failed to get page URL');
          }

          logger.info({
            pageUrl,
            pageClosed,
            isRedirectTimeout
          }, '[Scraper] Hapoalim page state after failed login');

          if (!pageClosed) {
            // Wait a moment for the page DOM to settle after the timeout
            // The bank may still be rendering the OTP form
            logger.info('[Scraper] Waiting 3s for page to settle before OTP detection...');
            await new Promise(resolve => setTimeout(resolve, 3000));

            // Take a screenshot for debugging (if possible)
            try {
              const screenshotPath = `/tmp/hapoalim_otp_debug_latest.png`;
              await page.screenshot({ path: screenshotPath, fullPage: true });
              logger.info({ screenshotPath }, '[Scraper] Debug screenshot saved');
            } catch (e) {
              logger.warn({ error: e.message }, '[Scraper] Failed to take debug screenshot');
            }

            const onOtpPage = await isOtpPage(page);
            logger.info({ onOtpPage }, '[Scraper] OTP page detection result');

            if (onOtpPage) {
              logger.info('[Scraper] Hapoalim login landed on OTP page, initiating 2FA flow');

              // Handle OTP with proper error catching to prevent retries on timeout
              let otpSuccess = false;
              let otpError = null;

              try {
                otpSuccess = await handleHapoalimOtp(page, onProgress);
              } catch (e) {
                otpError = e.message;
                logger.warn({ error: e.message }, '[Scraper] OTP handling threw an error (likely timeout)');
              }

              if (otpSuccess) {
                logger.info('[Scraper] OTP verification successful, fetching account data');

                try {
                  const data = await scraper.fetchData();
                  if (data && data.accounts) {
                    if (originalTerminate) {
                      await originalTerminate.call(scraper, true);
                      originalTerminate = null;
                    }
                    return { success: true, accounts: data.accounts };
                  }
                } catch (fetchError) {
                  logger.error({ error: fetchError.message }, '[Scraper] Failed to fetch data after OTP');
                  if (originalTerminate) {
                    await originalTerminate.call(scraper, false);
                    originalTerminate = null;
                  }
                  throw fetchError;
                }
              } else {
                if (originalTerminate) {
                  await originalTerminate.call(scraper, false);
                  originalTerminate = null;
                }
                // Return with otpPending flag so retry loop knows not to retry
                return {
                  success: false,
                  errorMessage: otpError || 'OTP verification failed or timed out',
                  otpPending: true
                };
              }
            } else if (isRedirectTimeout) {
              // The redirect timed out but we couldn't detect OTP elements.
              // This might still be an OTP page with unusual rendering.
              // Log as much info as possible for debugging.
              logger.warn('[Scraper] Redirect timeout but no OTP elements detected - possible false negative');
              try {
                const pageContent = await page.evaluate(() => ({
                  title: document.title,
                  bodyTextSnippet: (document.body?.innerText || '').substring(0, 500),
                  htmlSnippet: (document.body?.innerHTML || '').substring(0, 1000),
                  inputCount: document.querySelectorAll('input').length,
                  buttonCount: document.querySelectorAll('button').length,
                }));
                logger.info(pageContent, '[Scraper] Page content dump for debugging');
              } catch (e) {
                logger.warn({ error: e.message }, '[Scraper] Failed to dump page content');
              }
            } else {
              logger.info('[Scraper] Hapoalim failed but NOT on OTP page - normal login failure');
            }
          }
        }
      }

      // Terminate normally if we prevented it
      if (originalTerminate) {
        try {
          await originalTerminate.call(scraper, result.success);
        } catch (e) {
          logger.warn({ error: e.message }, '[Scraper] Error during deferred terminate');
        }
        originalTerminate = null;
      }

      return result;
    })();
  } else {
    scrapePromise = scraper.scrape(credentials);
  }

  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`Scraping timed out after ${globalTimeoutMs}ms (full process limit reached)`));
    }, globalTimeoutMs);
  });

  try {
    // Race between the scrape process and the global timeout
    const result = await Promise.race([scrapePromise, timeoutPromise]);
    clearTimeout(timeoutId);
    logger.info({ success: result?.success, errorType: result?.errorType, errorMessage: result?.errorMessage }, '[Scraper] Base scrape completed');

    if (result.success && result.accounts && !Array.isArray(result.accounts)) {
      result.accounts = [];
    }

    // --- PHASE 2 & 3: Smart Categorization ---
    if (useSmartScraping && result.success && result.accounts?.length > 0) {
      try {
        logger.info('[Scraper] Starting Phase 2: Local Categorization');

        // Load local data
        const cache = await loadCategoryCache(client);
        const rules = await loadCategorizationRules(client);

        const needsApiCall = [];
        let categorizedLocal = 0;

        for (const account of result.accounts) {
          const accountIdx = (account.index !== undefined) ? account.index : result.accounts.indexOf(account);
          logger.info({ accountNumber: account.accountNumber, cardIndex: accountIdx }, '[Scraper] Processing account categorization');

          for (const txn of account.txns || []) {
            const desc = (txn.description || '').trim();

            // 1. Rules (highest priority)
            const ruleMatch = matchCategoryRule(desc, rules);
            if (ruleMatch) {
              logger.info({ desc, category: ruleMatch.category }, '[Scraper] Phase 2 Match: Rule');
              txn.category = ruleMatch.category;
              categorizedLocal++;
              continue;
            }

            // 2. Cache (second priority)
            const cached = lookupCachedCategory(desc);
            if (cached && cached !== 'N/A') {
              logger.info({ desc, category: cached }, '[Scraper] Phase 2 Match: Cache');
              txn.category = cached;
              categorizedLocal++;
              continue;
            }

            // 3. Needs API (lowest priority)
            needsApiCall.push({ txn, accountIndex: accountIdx });
          }
        }

        logger.info({ categorizedLocal, needsApi: needsApiCall.length }, '[Scraper] Phase 2 Complete');

        // Phase 3: Selective API calls (only for supported vendors)
        const supportsCategoryAPI = scraperOptions.companyId === 'isracard' || scraperOptions.companyId === 'amex';
        if (supportsCategoryAPI && shouldFetchDetailedCategories && needsApiCall.length > 0 && scraper.page && !scraper.page.isClosed()) {
          logger.info('[Scraper] Starting Phase 3: Selective API Calls');

          // Deduplicate
          const uniqueMerchants = new Map();
          for (const item of needsApiCall) {
            if (!uniqueMerchants.has(item.txn.description)) {
              uniqueMerchants.set(item.txn.description, item);
            }
          }

          const MAX_CALLS = SCRAPER_PHASE3_MAX_CALLS;
          let calls = 0;
          const DELAY = SCRAPER_PHASE3_DELAY;
          const BATCH_SIZE = SCRAPER_PHASE3_BATCH_SIZE;

          const merchantEntries = Array.from(uniqueMerchants.entries());

          for (let i = 0; i < merchantEntries.length && calls < MAX_CALLS; i += BATCH_SIZE) {
            if (checkCancelled && checkCancelled()) {
              logger.info('[Scraper] Phase 3 cancelled by user');
              break;
            }

            const chunk = merchantEntries.slice(i, i + BATCH_SIZE);

            await Promise.all(chunk.map(async ([desc, item]) => {
              // Calculate moedChiuv (billing month)
              // Prioritize processedDate as it usually represents the billing date in Isracard
              const billingDate = new Date(item.txn.processedDate || item.txn.date);
              const moedChiuv = `${String(billingDate.getMonth() + 1).padStart(2, '0')}${billingDate.getFullYear()}`;

              try {
                if (onProgress) {
                  onProgress(scraperOptions.companyId, {
                    type: 'fetchingCategory',
                    message: `Fetching category: ${desc.substring(0, 20)}...`
                  });
                }
                const { category } = await fetchCategoryFromIsracard(scraper.page, item.txn, item.accountIndex, moedChiuv);

                if (category) {
                  logger.info({ desc, category }, '[Scraper] Phase 3 Match: API');
                  // Apply to all matchers
                  for (const t of needsApiCall) {
                    if (t.txn.description === desc) t.txn.category = category;
                  }
                } else {
                  logger.debug({ desc }, '[Scraper] Phase 3: API returned no category');
                }
              } catch (e) {
                logger.warn({ error: e.message, desc }, '[Scraper] API Fetch failed');
              }
            }));

            calls += chunk.length;
            if (i + BATCH_SIZE < merchantEntries.length) {
              await sleep(DELAY);
            }
          }
          logger.info({ callsMade: calls }, '[Scraper] Phase 3 Complete');
        }
      } catch (smartError) {
        logger.error({ error: smartError.message }, '[Scraper] Smart scraping error (continuing with partial results)');
        // Don't fail the whole scrape if smart part fails
      } finally {
        // Manual termination
        if (originalTerminate) {
          logger.info('[Scraper] Terminating browser after smart scrape');
          await originalTerminate();
        }
      }
    }

    clearActiveSession();
    if (capturedOneZeroToken) {
      result.persistentOtpToken = capturedOneZeroToken;
    }
    if (oneZeroOtpFailed && !result.success) {
      // Mark so the run-stream retry loop doesn't re-trigger an SMS for the user.
      result.otpPending = true;
    }
    if (fetchInterceptor.context.lastFailedResponse && !result.success) {
      result.capturedResponse = fetchInterceptor.context.lastFailedResponse;
    }
    fetchInterceptor.restore();
    return result;
  } catch (err) {
    clearTimeout(timeoutId);
    clearPendingOtp(); // Clean up any pending OTP request
    logger.error({
      error: err.message,
      stack: err.stack,
      name: err.name,
      vendor: scraperOptions.companyId
    }, '[Scraper] Fatal error during scrape');

    if (fetchInterceptor.context.lastFailedResponse) {
      err.capturedResponse = fetchInterceptor.context.lastFailedResponse;
    }

    // Ensure we close if error happened during smart scrape or OTP
    if (originalTerminate) await originalTerminate();
    clearActiveSession();
    fetchInterceptor.restore();

    throw err;
  }
}

// Re-export specific settings helpers


export async function getFetchCategoriesSetting(client) {
  const result = await client.query(FETCH_SETTING_SQL, [APP_SETTINGS_KEYS.FETCH_CATEGORIES]);
  return result.rows.length > 0 ? result.rows[0].value === true || result.rows[0].value === 'true' : true;
}

export async function getIsracardScrapeCategoriesSetting(client) {
  const result = await client.query(FETCH_SETTING_SQL, [APP_SETTINGS_KEYS.ISRACARD_SCRAPE_CATEGORIES]);
  return result.rows.length > 0 ? result.rows[0].value === true || result.rows[0].value === 'true' : true;
}

export async function getUpdateCategoryOnRescrapeSetting(client) {
  const result = await client.query(FETCH_SETTING_SQL, [APP_SETTINGS_KEYS.UPDATE_CATEGORY_ON_RESCRAPE]);
  return result.rows.length > 0 ? result.rows[0].value === true || result.rows[0].value === 'true' : false;
}

export async function getLogHttpRequestsSetting(client) {
  const result = await client.query(FETCH_SETTING_SQL, [APP_SETTINGS_KEYS.LOG_HTTP_REQUESTS]);
  return result.rows.length > 0 ? result.rows[0].value === true || result.rows[0].value === 'true' : false;
}

/**
 * The configured scraper time limit, raised to the company's minimum.
 * @param {any} client
 * @param {string} [vendor]
 */
export async function getScraperTimeout(client, vendor) {
  const result = await client.query(FETCH_SETTING_SQL, [APP_SETTINGS_KEYS.SCRAPER_TIMEOUT]);
  if (result.rows.length === 0 || result.rows[0].value === null || result.rows[0].value === undefined || result.rows[0].value === '') {
    return minTimeout(vendor, DEFAULT_SCRAPER_TIMEOUT);
  }
  const val = parseInt(result.rows[0].value, 10);
  return minTimeout(vendor, isNaN(val) ? DEFAULT_SCRAPER_TIMEOUT : val);
}

export async function getBillingCycleStartDay(client) {
  const result = await client.query(FETCH_SETTING_SQL, [APP_SETTINGS_KEYS.BILLING_CYCLE_START_DAY]);
  return result.rows.length > 0 ? parseInt(result.rows[0].value, 10) || 10 : 10;
}

export async function getScrapeRetries(client) {
  const result = await client.query(FETCH_SETTING_SQL, [APP_SETTINGS_KEYS.SCRAPE_RETRIES]);
  const value = result.rows.length > 0 ? parseInt(result.rows[0].value, 10) : DEFAULT_SCRAPE_RETRIES;

  // Validate: must be >= 0 and <= 10 (reasonable upper limit)
  if (isNaN(value) || value < 0) {
    logger.warn({ value }, '[Scraper Utils] Invalid scrape_retries value, using default');
    return DEFAULT_SCRAPE_RETRIES;
  }
  if (value > 10) {
    logger.warn({ value }, '[Scraper Utils] scrape_retries too high (max 10), capping at 10');
    return 10;
  }

  return value;
}



/**
 * Consolidate transaction processing logic from scrape handlers
 */
/**
 * Helper to warm up history cache (Identifiers + Business Keys) for a vendor.
 * Includes data from ALL cards to allow cross-card category matching while keeping deduplication per-card.
 */
async function fetchHistoryCache(client, vendor) {
  try {
    const result = await client.query(
      `SELECT identifier, name, price, date, category, category_source, account_number, installments_number, installments_total, provider_id, original_amount, original_currency, status
       FROM transactions
       WHERE vendor = $1
       AND date >= CURRENT_DATE - INTERVAL '120 days'
       ORDER BY date DESC LIMIT $2`,
      [vendor, HISTORY_CACHE_LIMIT]
    );

    const idMap = new Map(); // identifier -> { name, price, date, category, category_source, installments_number, installments_total }
    const businessKeys = new Map(); // date|name|price|account_number -> { category, category_source, installments_number, installments_total }
    const nameToCategory = new Map(); // name -> category (most recent)

    for (const row of result.rows) {
      const dateStr = row.date instanceof Date ? formatLocalDate(row.date) : String(row.date).split('T')[0];
      const name = (row.name || '').trim().toLowerCase();
      const priceVal = Math.abs(row.price || 0);
      const priceStr = priceVal.toFixed(2);
      const accNum = row.account_number || '';

      const installmentInfo = {
        category: row.category,
        category_source: row.category_source,
        installments_number: row.installments_number,
        installments_total: row.installments_total,
        status: row.status
      };

      if (row.identifier) {
        idMap.set(row.identifier, {
          account_number: accNum,
          name,
          price: row.price,
          date: dateStr,
          provider_id: row.provider_id,
          original_amount: row.original_amount,
          original_currency: row.original_currency,
          ...installmentInfo
        });
      }

      businessKeys.set(`${dateStr}|${name}|${priceStr}|${accNum}`, { ...installmentInfo, price: row.price });

      // Build name -> category map (skipping uncategorized)
      if (row.category && row.category !== 'N/A' && row.category !== '' && row.category.toLowerCase() !== 'uncategorized' && !nameToCategory.has(name)) {
        nameToCategory.set(name, row.category);
      }
    }

    return { idMap, businessKeys, nameToCategory };
  } catch (err) {
    logger.error({ error: err.message, vendor }, '[History Cache] Failed to fetch history');
    return { idMap: new Map(), businessKeys: new Map(), nameToCategory: new Map() };
  }
}

/** Runs inside the sync's transaction; a failure must not lose what was synced. */
async function settleStoredCardBills(client) {
  await client.query('SAVEPOINT card_bills');
  try {
    const settled = await settleCardBills(client);
    await client.query('RELEASE SAVEPOINT card_bills');
    if (settled > 0) logger.info({ settled }, '[Card Bills] Settled payments of stored card bills');
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT card_bills');
    logger.error({ error: err.message }, '[Card Bills] Settlement failed, rows left as they are');
  }
}

export async function processScrapedAccounts({
  client,
  accounts,
  companyId,
  credentialId,
  categorizationRules,
  categoryMappings,
  billingCycleStartDay,
  updateCategoryOnRescrape,
  isBank,
  onTransactionProcessed = null,
  onAccountStarted = null
}) {
  /** @type {{ accounts: number; transactions: number; savedTransactions: number; duplicateTransactions: number; updatedTransactions: number; bankTransactions: number; cachedCategories: number; ruleCategories: number; scraperCategories: number; skippedCards: number; changedOwnerCards: number; credentialId: number; returnedAccounts: string[]; processedTransactions: any[] }} */
  const stats = {
    accounts: 0,
    transactions: 0,
    savedTransactions: 0,
    duplicateTransactions: 0,
    updatedTransactions: 0,
    bankTransactions: 0,
    cachedCategories: 0,
    ruleCategories: 0,
    scraperCategories: 0,
    skippedCards: 0,
    changedOwnerCards: 0,
    // Read back by ownerStillReturns from the stored report
    credentialId,
    returnedAccounts: [],
    processedTransactions: []
  };

  if (!accounts || !Array.isArray(accounts)) return stats;
  stats.accounts = accounts.length;
  stats.returnedAccounts = accounts.map(account => String(account.accountNumber));

  // Ensure global category cache is loaded
  await loadCategoryCache(client);

  // Warm up history for ALL cards of this vendor (Identifier Map + Business Keys + Name-to-Category map)
  const historyCache = await fetchHistoryCache(client, companyId);

  try {
    await client.query('BEGIN');

    for (const account of accounts) {
      if (onAccountStarted && onAccountStarted(account) === false) break;

      const ownedByOther = await checkCardOwnership(client, account.accountNumber, companyId, credentialId);
      // A credit card is saved from whichever login returns it. Other vendors'
      // references are not reliable enough to merge two logins' rows, so they stay
      // with an owner that still returns the account.
      if (ownedByOther && !CREDIT_CARD_VENDORS.includes(companyId) &&
        await ownerStillReturns(client, ownedByOther.credential_id, account.accountNumber)) {
        logger.info({ accountNumber: account.accountNumber, ownedBy: ownedByOther }, '[Card Ownership] Skipping card - already owned by another credential');
        stats.skippedCards++;
        continue;
      }

      await claimCardOwnership(client, account.accountNumber, companyId, credentialId, account.balance);
      if (ownedByOther) {
        logger.info({ accountNumber: account.accountNumber, previousOwner: ownedByOther }, '[Card Ownership] Card changed owner');
        stats.changedOwnerCards++;
      }

      if (!account.txns || !Array.isArray(account.txns)) {
        logger.warn({
          accountNumber: account.accountNumber,
          txnsType: typeof account.txns
        }, '[Scraper] Account txns is not an array, skipping transactions');
        continue;
      }

      const syncContext = buildSyncContext(account.txns, companyId, account.accountNumber,
        value => calendarDay(companyId, value));

      const save = (txn, context) => insertTransaction(
        client,
        txn,
        companyId,
        account.accountNumber,
        txn.originalCurrency || txn.chargedCurrency || 'ILS',
        categorizationRules,
        updateCategoryOnRescrape,
        categoryMappings,
        isBank,
        billingCycleStartDay,
        historyCache,
        context
      );

      const record = (txn, insertResult) => {
        const effectiveSource = insertResult.categorySource || 'scraper';

        const reportItem = {
          description: txn.description,
          amount: effectiveAmount(txn, companyId),
          currency: txn.chargedCurrency || txn.originalCurrency || 'ILS',
          date: txn.date,
          category: insertResult.newCategory || insertResult.category || (insertResult.duplicated ? (txn.category || 'Uncategorized') : 'Uncategorized'),
          source: effectiveSource,
          rule: insertResult.ruleMatched,
          cardLast4: account.accountNumber,
          isUpdate: !!insertResult.updated,
          isDuplicate: !!insertResult.duplicated && !insertResult.updated,
          isBank: isBank,
          oldCategory: insertResult.oldCategory,
          installmentsNumber: txn.installmentsNumber || txn.installments?.number,
          installmentsTotal: txn.installmentsTotal || txn.installments?.total,
          totalAmount: txn.originalAmount
        };

        if (insertResult.updated) {
          stats.updatedTransactions++;
        } else if (insertResult.duplicated) {
          stats.duplicateTransactions++;
        } else {
          stats.savedTransactions++;
        }

        if (effectiveSource === 'cache') stats.cachedCategories++;
        else if (effectiveSource === 'rule') stats.ruleCategories++;
        else stats.scraperCategories++;

        stats.processedTransactions.push(reportItem);

        if (onTransactionProcessed) {
          onTransactionProcessed(reportItem, insertResult);
        }
      };

      // Completed purchases that pending rows could become, saved after the rest.
      const waiting = [];

      for (const txn of account.txns) {
        if (onTransactionProcessed && onTransactionProcessed(null, null, txn) === false) break;
        stats.transactions++;
        if (isBank) stats.bankTransactions++;

        const insertResult = await save(txn, { ...syncContext, collect: true });
        if (insertResult.waiting) waiting.push({ txn, ...insertResult.waiting });
        else record(txn, insertResult);
      }

      if (waiting.length > 0) {
        const bank = !updatesPurchases(companyId);
        if (bank) {
          // Read again after the whole batch, so that its order does not matter.
          for (const item of waiting) item.candidates = await findBankPendingRows(client, item.purchase);
        } else {
          // A row may have been completed by its own reference since it was listed.
          const stillThere = await client.query(
            `SELECT identifier FROM transactions WHERE vendor = $1 AND status = 'pending' AND identifier = ANY($2)`,
            [companyId, waiting.flatMap(item => item.candidates.map(row => row.identifier))]
          );
          const free = new Set(stillThere.rows.map(row => row.identifier));
          for (const item of waiting) item.candidates = item.candidates.filter(row => free.has(row.identifier));
        }

        const paired = bank ? pairBankPending(waiting, syncContext) : pairPending(waiting);
        // One row may hold the identifier or business key another is moving to,
        // so apply what is free and repeat while that frees more.
        let pairs = paired.filter(({ row }) => row);
        for (let progressed = true; progressed;) {
          progressed = false;
          const stuck = [];
          for (const pair of pairs) {
            const result = await save(pair.item.txn, { ...syncContext, pendingRow: pair.row, onlyPromote: true });
            if (result.blocked) {
              stuck.push(pair);
            } else {
              record(pair.item.txn, result);
              progressed = true;
            }
          }
          pairs = stuck;
        }
        // The rest take the normal path.
        for (const { item, row } of [...pairs, ...paired.filter(({ row }) => !row)]) {
          record(item.txn, await save(item.txn, { ...syncContext, pendingRow: row }));
        }
      }
    }

    // After any card company: either of the two can be synced first.
    if (CREDIT_CARD_VENDORS.includes(companyId)) await settleStoredCardBills(client);

    await client.query('COMMIT');
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK');
    }
    logger.error({ error: err.message }, '[Scraper Utils] Error in processScrapedAccounts, transaction rolled back');
    throw err;
  }

  return stats;
}
