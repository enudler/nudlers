import { safeName } from './messageText.js';

const MAX_ROWS = 10;
// Right-to-left mark: keeps lines with Latin merchant or category names in order.
const RLM = '\u200F';

/**
 * The daily summary without AI, as readable Hebrew text.
 *
 * @param {object} data
 * @param {Array<{name: string, category: string|null, price: number|string}>|null} data.yesterday
 *        Yesterday's transactions, or null when they could not be loaded.
 * @param {Array<{category: string, budget: number, actual: number, percentUsed: number, isOverBudget: boolean}>} data.categoryBudgets
 * @param {number} data.totalActual Card spending in the period; negative is a net refund.
 * @param {number} [data.uncategorizedSpent] The part without a category, when no budget line shows it.
 * @param {number|null} data.totalBudget
 * @param {number} data.daysPassed
 * @param {number} data.totalDays
 * @param {number} data.burnRate
 * @param {number} data.budgetRate
 * @param {string} data.summaryMode
 * @param {boolean} data.aiFailed
 * @returns {string}
 */
export function formatPlainSummary({
    yesterday, categoryBudgets, totalActual, uncategorizedSpent = 0, totalBudget,
    daysPassed, totalDays, burnRate, budgetRate,
    summaryMode, aiFailed
}) {
    const sections = [];
    if (aiFailed) sections.push(['ℹ️ ניתוח ה-AI לא זמין היום, זו הגרסה הפשוטה.']);
    sections.push(['💰 *סיכום הוצאות יומי* 💰']);
    if (yesterday) sections.push(formatYesterday(yesterday));

    const period = summaryMode === 'cycle' ? 'מתחילת המחזור' : 'מתחילת החודש';
    let month = [`📊 *${period}:* ${formatSpent(totalActual)}`];
    if (totalBudget) {
        month = [
            `${month[0]} מתוך ₪${totalBudget} (${Math.round((totalActual / totalBudget) * 100)}%)`,
            `• *ימים:* ${daysPassed}/${totalDays} | *קצב:* ₪${Math.round(burnRate)}/יום (יעד: ₪${Math.round(budgetRate)})`,
            burnRate <= budgetRate ? '• הקצב בתוך היעד ✅' : '• קצב גבוה מהיעד ⚠️'
        ];
    }
    if (uncategorizedSpent) month.push(`${RLM}• ללא קטגוריה: ${formatSpent(uncategorizedSpent)}`);
    sections.push(month);

    if (categoryBudgets.length > 0) {
        sections.push([
            '🎯 *תקציבים:*',
            ...categoryBudgets.map((c) => {
                const status = c.isOverBudget ? '⚠️ חריגה!' : (c.percentUsed > 80 ? '🟡 קרוב' : '✅ תקין');
                return `${RLM}• *${c.category}:* ₪${c.actual}/₪${c.budget} (${c.percentUsed}%) ${status}`;
            })
        ]);
    }

    return sections.map((lines) => lines.join('\n')).join('\n\n');
}

// A negative amount spent is a net refund.
export function formatSpent(amount) {
    const total = Math.round(amount);
    return total < 0 ? `זיכוי ₪${-total}` : `₪${total}`;
}

function formatYesterday(rows) {
    if (rows.length === 0) return ['🗓️ לא נרשמו הוצאות אתמול'];

    // Expenses are negative prices, refunds positive.
    const heading = formatSpent(-rows.reduce((sum, t) => sum + (parseFloat(t.price) || 0), 0));

    const lines = rows.slice(0, MAX_ROWS).map((t) => {
        const price = parseFloat(t.price) || 0;
        const name = safeName(t.name) || 'ללא שם';
        const refund = price > 0 ? ' (זיכוי)' : '';
        return `${RLM}• ₪${Math.abs(price).toFixed(0)} · ${name} (${t.category || 'ללא קטגוריה'})${refund}`;
    });
    if (rows.length > MAX_ROWS) lines.push(`ועוד ${rows.length - MAX_ROWS}`);

    return [`🗓️ *אתמול:* ${heading}`, ...lines];
}
