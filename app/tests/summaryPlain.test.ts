import { describe, it, expect } from 'vitest';
import { formatPlainSummary } from '../utils/summaryPlain.js';

const base = {
    yesterday: [
        { name: 'סופר לדוגמה', category: 'מזון', price: -120 },
        { name: 'Example Cafe', category: null, price: '-60' }
    ],
    categoryBudgets: [
        { category: 'מזון', budget: 1500, actual: 900, percentUsed: 60, isOverBudget: false }
    ],
    totalActual: 2400,
    totalBudget: 5000,
    daysPassed: 12,
    totalDays: 31,
    burnRate: 200,
    budgetRate: 5000 / 31,
    summaryMode: 'calendar',
    aiFailed: false
};

describe('formatPlainSummary', () => {
    it('shows yesterday, the month so far and the budgets', () => {
        expect(formatPlainSummary(base)).toBe([
            '💰 *סיכום הוצאות יומי* 💰',
            '',
            '🗓️ *אתמול:* ₪180',
            '\u200F• ₪120 · סופר לדוגמה (מזון)',
            '\u200F• ₪60 · Example Cafe (ללא קטגוריה)',
            '',
            '📊 *מתחילת החודש:* ₪2400 מתוך ₪5000 (48%)',
            '• *ימים:* 12/31 | *קצב:* ₪200/יום (יעד: ₪161)',
            '• קצב גבוה מהיעד ⚠️',
            '',
            '🎯 *תקציבים:*',
            '\u200F• *מזון:* ₪900/₪1500 (60%) ✅ תקין'
        ].join('\n'));
    });

    it('mentions AI only when it failed', () => {
        expect(formatPlainSummary(base)).not.toContain('AI');
        expect(formatPlainSummary({ ...base, aiFailed: true }))
            .toMatch(/^ℹ️ ניתוח ה-AI לא זמין היום, זו הגרסה הפשוטה\.\n\n💰/);
    });

    it('handles a day with no transactions', () => {
        expect(formatPlainSummary({ ...base, yesterday: [] })).toContain('לא נרשמו הוצאות אתמול');
    });

    it('leaves the section out when yesterday could not be loaded', () => {
        const text = formatPlainSummary({ ...base, yesterday: null });
        expect(text).not.toContain('אתמול');
        expect(text).toContain('מתחילת החודש');
    });

    it('lists 10 rows but totals all of them', () => {
        const yesterday = Array.from({ length: 13 }, (_, i) => ({ name: `Shop ${i}`, category: 'X', price: -10 }));
        const text = formatPlainSummary({ ...base, yesterday });
        expect(text).toContain('*אתמול:* ₪130');
        expect(text).toContain('Shop 9');
        expect(text).not.toContain('Shop 10');
        expect(text).toContain('ועוד 3');
    });

    it('marks refunds', () => {
        const text = formatPlainSummary({ ...base, yesterday: [{ name: 'Store', category: 'X', price: 50 }] });
        expect(text).toContain('*אתמול:* זיכוי ₪50');
        expect(text).toContain('₪50 · Store (X) (זיכוי)');
    });

    it('shows a net refund in the month so far as a credit', () => {
        const text = formatPlainSummary({ ...base, totalBudget: null, totalActual: -50 });
        expect(text).toContain('*מתחילת החודש:* זיכוי ₪50');
    });

    it('hides account numbers in merchant names', () => {
        const yesterday = [{ name: 'העברה 123456789', category: null, price: -5 }];
        expect(formatPlainSummary({ ...base, yesterday })).not.toContain('123456789');
    });

    it('shows only the spent amount without a total budget', () => {
        const text = formatPlainSummary({ ...base, totalBudget: null, budgetRate: 0, categoryBudgets: [] });
        expect(text).toMatch(/\*מתחילת החודש:\* ₪2400$/);
        expect(text).not.toContain('%');
        expect(text).not.toContain('קצב');
        expect(text).not.toContain('תקציבים');
    });

    it('names the billing cycle in cycle mode', () => {
        expect(formatPlainSummary({ ...base, summaryMode: 'cycle' })).toContain('*מתחילת המחזור:*');
    });
});
