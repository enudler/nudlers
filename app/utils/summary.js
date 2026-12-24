import { getDB } from '../pages/api/db.js';
import logger from './logger.js';
import { getBillingCycleSql } from "./transaction_logic.js";
import { format, subDays } from 'date-fns';
import { generateText } from './aiClient.js';
import { BANK_VENDORS } from './constants.js';
import { unwrapSettingValue } from './settingsValue.js';
import { formatPlainSummary } from './summaryPlain.js';

const AI_TIMEOUT_MS = 90_000;

/**
 * Generates the daily financial summary, using AI when it is available.
 * Does not record the sync alert as delivered, so it is safe for previews.
 * @returns {Promise<string>} The generated summary text
 */
export async function generateDailySummary() {
    return (await buildDailySummary()).text;
}

/**
 * Builds the daily message. Call `markDelivered()` once it was sent.
 * @returns {Promise<{ text: string, markDelivered: () => Promise<void> }>}
 */
export async function buildDailySummary() {
    const client = await getDB();

    try {
        // Get summary mode + billing cycle settings (AI provider config is resolved by aiClient)
        const settingsResult = await client.query(
            'SELECT key, value FROM app_settings WHERE key IN ($1, $2)',
            ['whatsapp_summary_mode', 'billing_cycle_start_day']
        );

        const settings = {};
        for (const row of settingsResult.rows) {
            settings[row.key] = unwrapSettingValue(row.value);
        }

        const summaryMode = settings.whatsapp_summary_mode || 'calendar';
        const startDay = parseInt(settings.billing_cycle_start_day, 10) || 10;

        // Calculate Date Range & Column
        let startDate, endDate, dateColumn;
        let effectiveMonthSql = null;
        let queryParams = [];
        let whereClause = '';

        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth(); // 0-11

        if (summaryMode === 'cycle') {
            effectiveMonthSql = getBillingCycleSql(startDay, 'date', 'processed_date');

            // Billing Cycle Mode
            // Logic: Identify the "Target Billing Month" (when the charge happens).
            // UPDATE: Cycle is now named after the START month.
            // If today >= startDay (e.g. Jan 15, Start 10), we are in the Jan Cycle (Starts Jan 10).
            // If today < startDay (e.g. Jan 5, Start 10), we are in the Dec Cycle (Starts Dec 10).

            let targetMonth = currentMonth;
            let targetYear = currentYear;

            if (now.getDate() < startDay) {
                targetMonth = currentMonth - 1;
                if (targetMonth < 0) {
                    targetMonth = 11;
                    targetYear--;
                }
            }

            // Format target cycle as YYYY-MM
            const targetCycle = `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}`;

            whereClause = `(${effectiveMonthSql}) = $1`;
            queryParams = [targetCycle];

            // For display/logging purposes (optional)
            startDate = targetCycle;
            endDate = targetCycle;

        } else {
            // Calendar Month Mode (Default)
            // 1st of current month to Last of current month
            // Filter by 'date' (transaction date)
            const start = new Date(currentYear, currentMonth, 1);
            const end = new Date(currentYear, currentMonth + 1, 0);

            startDate = format(start, 'yyyy-MM-dd');
            endDate = format(end, 'yyyy-MM-dd');
            dateColumn = 'date';

            whereClause = `${dateColumn} >= $1 AND ${dateColumn} <= $2`;
            queryParams = [startDate, endDate];
        }

        // Get last 7 days of transactions (Independent of cycle, for context)
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        const sevenDaysAgoStr = format(sevenDaysAgo, 'yyyy-MM-dd');

        const transactionsResult = await client.query(
            `SELECT date, name, category, price, vendor
       FROM transactions
       WHERE (installments_number IS NULL OR installments_number = 1)
         AND date >= $1
         AND vendor != ALL($2)
       ORDER BY date DESC
       LIMIT 10`,
            [sevenDaysAgoStr, BANK_VENDORS]
        );

        // Get actual spent for the calculated period
        const budgetResult = await client.query(
            `SELECT category, budget_limit FROM budgets`
        );

        const actualResult = await client.query(
            `SELECT category, 
            ABS(ROUND(SUM(price))) as actual_spent
       FROM transactions
       WHERE ${whereClause}
         AND category IS NOT NULL 
         AND category != ''
         AND category != 'Bank'
         AND vendor != ALL($${queryParams.length + 1})
       GROUP BY category
       ORDER BY actual_spent DESC`,
            [...queryParams, BANK_VENDORS]
        );

        const totalBudgetResult = await client.query(
            `SELECT budget_limit FROM total_budget LIMIT 1`
        );

        // Build budget comparison
        const budgetMap = new Map();
        for (const row of budgetResult.rows) {
            budgetMap.set(row.category, parseFloat(row.budget_limit) || 0);
        }

        const actualMap = new Map();
        for (const row of actualResult.rows) {
            actualMap.set(row.category, parseFloat(row.actual_spent) || 0);
        }

        const allCategories = new Set([...budgetMap.keys(), ...actualMap.keys()]);
        const categoryBudgets = [];
        let totalActual = 0;

        for (const category of allCategories) {
            const budget = budgetMap.get(category) || 0;
            const actual = actualMap.get(category) || 0;
            totalActual += actual;

            if (budget > 0) {
                categoryBudgets.push({
                    category,
                    budget,
                    actual,
                    remaining: budget - actual,
                    percentUsed: budget > 0 ? Math.round((actual / budget) * 100) : 0,
                    isOverBudget: budget > 0 && actual > budget
                });
            }
        }

        const totalBudget = totalBudgetResult.rows.length > 0
            ? parseFloat(totalBudgetResult.rows[0].budget_limit)
            : null;

        // Sort by spending
        categoryBudgets.sort((a, b) => b.actual - a.actual);
        const top3 = categoryBudgets.slice(0, 3);

        // Format last 10 transactions
        const last10Transactions = transactionsResult.rows
            .map(t => {
                const dateStr = new Date(t.date).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' });
                return `  • ${dateStr}: ${t.name} - ₪${Math.abs(parseFloat(t.price)).toFixed(0)} (${t.category || 'ללא קטגוריה'})`;
            })
            .join('\n');

        // Calculate Burndown Rate
        let daysPassed, totalDays;
        if (summaryMode === 'cycle') {
            const periodStart = new Date(now.getFullYear(), now.getMonth(), startDay);
            if (now.getDate() < startDay) {
                periodStart.setMonth(periodStart.getMonth() - 1);
            }
            const periodEnd = new Date(periodStart.getFullYear(), periodStart.getMonth() + 1, startDay - 1);
            daysPassed = Math.max(1, Math.ceil((now - periodStart) / (1000 * 60 * 60 * 24)));
            totalDays = Math.ceil((periodEnd - periodStart) / (1000 * 60 * 60 * 24)) + 1;
        } else {
            daysPassed = now.getDate();
            totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        }

        const burnRate = totalActual / daysPassed;
        const budgetRate = totalBudget ? totalBudget / totalDays : 0;
        const burndownStatus = totalBudget ? (burnRate <= budgetRate ? 'GOOD' : 'BEHIND') : 'N/A';
        const expectedSpendAtThisPoint = budgetRate * daysPassed;

        const defaultPrompt = `צור סיכום פיננסי מעוצב, ישיר ומרשים לוואטסאפ (עברית).
אל תתחיל בהקדמות כמו "הנה הסיכום", התחל ישר בתוכן.

💰 *סיכום הוצאות יומי* 💰

1️⃣ *10 עסקאות אחרונות (אשראי בלבד):*
חובה להציג את כל 10 העסקאות הבאות ברשימה:
${last10Transactions}

2️⃣ *סטטוס תקציב לפי קטגוריות:*
${categoryBudgets.map(c => {
            const status = c.isOverBudget ? '⚠️ חריגה!' : (c.percentUsed > 80 ? '🟡 קרוב' : '✅ תקין');
            return `*${c.category}:* ₪${c.actual}/₪${c.budget} (${c.percentUsed}%) | ${status}`;
        }).join('\n')}

3️⃣ *תמונת מצב תקציב כולל:*
📊 *סיכום:*
• *תקציב:* ₪${totalBudget || 0} | *הוצאות:* ₪${totalActual} (${totalBudget ? Math.round((totalActual / totalBudget) * 100) : 0}%)
• *ימים:* ${daysPassed}/${totalDays} | *קצב:* ₪${Math.round(burnRate)}/יום (יעד: ₪${Math.round(budgetRate)})

🧨 *בורנדאון:* ${burndownStatus === 'GOOD' ? 'מצוין ✅' : 'חריגה צפויה ⚠️'}

---
📝 *ניתוח ותובנות:*
תן סיכום קצרצר (2 משפטים) והמלצה אחת בסוף. השתמש בפורמט וואטסאפ (בולד, אימוג'ים).`;

        const prompt = defaultPrompt;

        let body;
        try {
            // Higher token cap to accommodate thinking models (e.g. Gemini 2.5 Flash via OpenRouter)
            // which spend part of the budget on hidden reasoning before producing visible output.
            ({ text: body } = await generateText({
                prompt,
                temperature: 0.7,
                maxTokens: 8000,
                timeoutMs: AI_TIMEOUT_MS,
                maxRetries: 1
            }));
        } catch (aiError) {
            // No key is a normal setup, not a failure worth mentioning. The
            // error text itself never goes into the message.
            const aiFailed = aiError.code !== 'AI_API_KEY_MISSING';
            if (aiFailed) {
                logger.warn({ err: aiError.message }, 'AI summary failed; sending the plain version');
            }
            const yesterday = await getYesterdayTransactions(client, now);
            // The plain month figures count uncategorized spending too, so they
            // agree with the yesterday list. The prompt's figures do not.
            const uncategorized = await getUncategorizedSpent(client, whereClause, queryParams);
            const plainTotal = uncategorized === null ? null : totalActual + uncategorized;
            body = formatPlainSummary({
                yesterday,
                categoryBudgets,
                totalActual: plainTotal,
                totalBudget,
                daysPassed,
                totalDays,
                burnRate: plainTotal === null ? null : plainTotal / daysPassed,
                budgetRate,
                summaryMode,
                aiFailed
            });
        }

        // Each fragment is optional: none of them may stop the daily message.
        const syncAlert = await loadSyncAlert();
        const preamble = await loadAnomalyPreamble();

        return {
            text: syncAlert.text + preamble + body,
            markDelivered: syncAlert.markDelivered
        };

    } catch (error) {
        logger.error({ error: error.message, stack: error.stack }, 'Error generating daily summary');
        throw error;
    } finally {
        client.release();
    }
}

async function getYesterdayTransactions(client, now) {
    try {
        const result = await client.query(
            `SELECT name, category, price FROM transactions
       WHERE date = $1 AND (installments_number IS NULL OR installments_number = 1)
         AND vendor != ALL($2) AND (category IS NULL OR category != 'Bank')
       ORDER BY ABS(price) DESC`,
            [format(subDays(now, 1), 'yyyy-MM-dd'), BANK_VENDORS]
        );
        return result.rows;
    } catch (error) {
        logger.warn({ err: error.message }, "Failed to load yesterday's transactions; leaving them out");
        return null;
    }
}

/**
 * Net spending without a category in the period; refunds lower it.
 * @returns {Promise<number|null>} null when it could not be loaded
 */
async function getUncategorizedSpent(client, whereClause, queryParams) {
    try {
        const result = await client.query(
            `SELECT SUM(price) AS total FROM transactions
       WHERE ${whereClause}
         AND (category IS NULL OR category = '')
         AND vendor != ALL($${queryParams.length + 1})`,
            [...queryParams, BANK_VENDORS]
        );
        return 0 - (parseFloat(result.rows[0]?.total) || 0);
    } catch (error) {
        logger.warn({ err: error.message }, 'Failed to load uncategorized spending; leaving out the month figures');
        return null;
    }
}

async function loadSyncAlert() {
    try {
        const { getSyncAlertForSummary } = await import('./syncAlertFragment.js');
        return await getSyncAlertForSummary();
    } catch (error) {
        logger.warn({ err: error.message }, 'Failed to load the sync alert; continuing without it');
        return { text: '', markDelivered: async () => { } };
    }
}

async function loadAnomalyPreamble() {
    try {
        const { getAnomalyPreambleForSummary } = await import('./anomaly/summaryFragment.js');
        return await getAnomalyPreambleForSummary();
    } catch (error) {
        logger.warn({ err: error.message }, 'Failed to load the anomaly preamble; continuing without it');
        return '';
    }
}
