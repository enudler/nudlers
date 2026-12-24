import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildDailySummary, generateDailySummary } from '../utils/summary.js';
import { getDB } from '../pages/api/db.js';
import { generateText } from '../utils/aiClient.js';
import { getSyncAlertForSummary } from '../utils/syncAlertFragment.js';
import { getAnomalyPreambleForSummary } from '../utils/anomaly/summaryFragment.js';

const openaiMock = vi.hoisted(() => ({ constructed: vi.fn(), create: vi.fn() }));

vi.mock('openai', () => ({
    default: class {
        chat = { completions: { create: openaiMock.create } };
        constructor() { openaiMock.constructed(); }
    }
}));

vi.mock('../utils/syncAlertFragment.js', () => ({
    getSyncAlertForSummary: vi.fn()
}));

vi.mock('../utils/anomaly/summaryFragment.js', () => ({
    getAnomalyPreambleForSummary: vi.fn()
}));

vi.mock('../pages/api/db.js', () => ({
    getDB: vi.fn(),
}));

vi.mock('../utils/aiClient.js', () => ({
    generateText: vi.fn().mockResolvedValue({
        text: 'AI Summary',
        finishReason: 'stop',
        model: 'google/gemini-2.5-flash'
    })
}));

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}));

function getPromptFromLastCall(): string {
    const calls = (generateText as any).mock.calls;
    return calls[calls.length - 1][0].prompt;
}

describe('Summary Generation', () => {
    let mockClient: any;

    beforeEach(() => {
        vi.clearAllMocks();
        (getSyncAlertForSummary as any).mockResolvedValue({ text: '', markDelivered: vi.fn() });
        (getAnomalyPreambleForSummary as any).mockResolvedValue('');
        mockClient = {
            query: vi.fn(),
            release: vi.fn()
        };
        (getDB as any).mockResolvedValue(mockClient);
        (generateText as any).mockResolvedValue({
            text: 'AI Summary',
            finishReason: 'stop',
            model: 'google/gemini-2.5-flash'
        });
    });

    function setupDefaultSettings(overrides: Record<string, string> = {}) {
        const defaults: Record<string, string> = {
            whatsapp_summary_mode: '"calendar"',
            billing_cycle_start_day: '10',
            ...overrides
        };
        return {
            rows: Object.entries(defaults).map(([key, value]) => ({ key, value }))
        };
    }

    it('should calculate burndown rate and construct prompt correctly', async () => {
        mockClient.query.mockResolvedValueOnce(setupDefaultSettings());
        mockClient.query.mockResolvedValueOnce({
            rows: [
                { date: '2026-01-20', name: 'Test Shop', category: 'Food', price: 100, vendor: 'Visa' }
            ]
        });
        mockClient.query.mockResolvedValueOnce({
            rows: [{ category: 'Food', budget_limit: 1000 }]
        });
        mockClient.query.mockResolvedValueOnce({
            rows: [
                { category: 'Food', actual_spent: 200 },
                { category: 'Unbudgeted', actual_spent: 50 }
            ]
        });
        mockClient.query.mockResolvedValueOnce({
            rows: [{ budget_limit: 5000 }]
        });

        const result = await generateDailySummary();
        expect(result).toBe('AI Summary');

        const prompt = getPromptFromLastCall();
        expect(prompt).toContain('💰 *סיכום הוצאות יומי* 💰');
        expect(prompt).toContain('1️⃣ *10 עסקאות אחרונות');
        expect(prompt).toContain('חובה להציג את כל 10 העסקאות');
        expect(prompt).toContain('2️⃣ *סטטוס תקציב לפי קטגוריות');
        expect(prompt).toContain('3️⃣ *תמונת מצב תקציב כולל');
        expect(prompt).toContain('• *תקציב:* ₪5000');
        expect(prompt).toContain('*Food:* ₪200/₪1000');
        expect(prompt).not.toContain('Unbudgeted:');
        expect(prompt).toContain('20.01: Test Shop - ₪100 (Food)');
    });

    function setupEmptyCore() {
        mockClient.query.mockResolvedValueOnce(setupDefaultSettings());
        for (let i = 0; i < 4; i++) mockClient.query.mockResolvedValueOnce({ rows: [] });
    }

    function missingKeyError() {
        return Object.assign(new Error('AI provider API key not configured.'), { code: 'AI_API_KEY_MISSING' });
    }

    const AI_NOTE = 'ניתוח ה-AI לא זמין היום';

    it('should send the plain version without a note when no AI key is set', async () => {
        (generateText as any).mockRejectedValueOnce(missingKeyError());
        setupEmptyCore();
        mockClient.query.mockResolvedValueOnce({ rows: [{ name: 'Example Cafe', category: 'Food', price: -60 }] });
        mockClient.query.mockResolvedValueOnce({ rows: [{ total: null }] }); // uncategorized

        const result = await generateDailySummary();

        expect(result).toContain('*אתמול:* ₪60');
        expect(result).toContain('Example Cafe');
        expect(result).not.toContain(AI_NOTE);
        expect(result).not.toContain('API key');
        expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should make no AI request when no key is set', async () => {
        const real = await vi.importActual<typeof import('../utils/aiClient.js')>('../utils/aiClient.js');
        (generateText as any).mockImplementationOnce(real.generateText);
        vi.stubEnv('AI_API_KEY', '');
        vi.stubEnv('GEMINI_API_KEY', '');
        setupEmptyCore();
        mockClient.query.mockResolvedValueOnce({ rows: [] }); // AI settings
        mockClient.query.mockResolvedValueOnce({ rows: [] }); // yesterday
        mockClient.query.mockResolvedValueOnce({ rows: [{ total: null }] }); // uncategorized

        const result = await generateDailySummary();
        vi.unstubAllEnvs();

        expect(result).toContain('לא נרשמו הוצאות אתמול');
        expect(result).not.toContain(AI_NOTE);
        expect(openaiMock.constructed).not.toHaveBeenCalled();
        expect(openaiMock.create).not.toHaveBeenCalled();
    });

    it.each([
        ['provider error', new Error('401 bad key for account 123456789')],
        ['timeout', new Error('Request timed out.')],
        ['empty response', Object.assign(new Error('Provider returned an empty response.'), { code: 'AI_EMPTY_RESPONSE' })]
    ])('should send the plain version with a note on %s', async (_, error) => {
        (generateText as any).mockRejectedValueOnce(error);
        setupEmptyCore();
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockResolvedValueOnce({ rows: [{ total: null }] });

        const result = await generateDailySummary();

        expect(result).toContain(AI_NOTE);
        expect(result).toContain('סיכום הוצאות יומי');
        expect(result).not.toContain(error.message);
        expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should bound the AI call', async () => {
        setupEmptyCore();
        await generateDailySummary();
        expect(generateText).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 90_000, maxRetries: 1 }));
    });

    it('should return exactly the AI text and skip the yesterday query', async () => {
        setupEmptyCore();
        expect(await generateDailySummary()).toBe('AI Summary');
        expect(mockClient.query).toHaveBeenCalledTimes(5);
    });

    it('should put the fragments before the body and hand back markDelivered', async () => {
        const markDelivered = vi.fn();
        (getSyncAlertForSummary as any).mockResolvedValue({ text: 'SYNC\n', markDelivered });
        (getAnomalyPreambleForSummary as any).mockResolvedValue('ANOMALY\n');
        setupEmptyCore();

        const result = await buildDailySummary();

        expect(result.text).toBe('SYNC\nANOMALY\nAI Summary');
        expect(result.markDelivered).toBe(markDelivered);
        expect(markDelivered).not.toHaveBeenCalled();
    });

    it('should still return the message when a fragment throws', async () => {
        (getSyncAlertForSummary as any).mockRejectedValueOnce(new Error('sync broke'));
        (getAnomalyPreambleForSummary as any).mockRejectedValueOnce(new Error('anomaly broke'));
        setupEmptyCore();

        const result = await buildDailySummary();

        expect(result.text).toBe('AI Summary');
        await expect(result.markDelivered()).resolves.toBeUndefined();
    });

    it('should still return the message when a fragment fails to import', async () => {
        vi.resetModules();
        vi.doMock('../utils/syncAlertFragment.js', () => { throw new Error('cannot load'); });
        vi.doMock('../utils/anomaly/summaryFragment.js', () => { throw new Error('cannot load'); });
        const db = await import('../pages/api/db.js');
        (db.getDB as any).mockResolvedValue(mockClient);
        const ai = await import('../utils/aiClient.js');
        (ai.generateText as any).mockResolvedValue({ text: 'AI Summary' });
        const fresh = await import('../utils/summary.js');
        setupEmptyCore();

        await expect(fresh.generateDailySummary()).resolves.toBe('AI Summary');

        vi.doUnmock('../utils/syncAlertFragment.js');
        vi.doUnmock('../utils/anomaly/summaryFragment.js');
        vi.resetModules();
    });

    it('should leave out yesterday when its query fails', async () => {
        (generateText as any).mockRejectedValueOnce(missingKeyError());
        setupEmptyCore();
        mockClient.query.mockRejectedValueOnce(new Error('query failed'));
        mockClient.query.mockResolvedValueOnce({ rows: [{ total: null }] });

        const result = await generateDailySummary();

        expect(result).toContain('מתחילת החודש');
        expect(result).not.toContain('אתמול');
        expect(result).not.toContain('query failed');
    });

    it('should count an uncategorized purchase in both yesterday and the month so far', async () => {
        (generateText as any).mockRejectedValueOnce(missingKeyError());
        const purchase = { name: 'Example Cafe', category: null, price: -180 };
        // Answer by query, as the database would for this single purchase.
        mockClient.query.mockImplementation(async (sql: string) => {
            if (sql.includes('FROM total_budget')) return { rows: [{ budget_limit: 1800 }] };
            if (sql.includes('SUM(price) AS total')) return { rows: [{ total: '-180' }] };
            if (sql.includes('SELECT name, category, price')) return { rows: [purchase] };
            return { rows: [] };
        });

        const result = await generateDailySummary();

        expect(result).toContain('*אתמול:* ₪180');
        expect(result).toContain('*מתחילת החודש:* ₪180 מתוך ₪1800 (10%)');
        expect(result).toContain(`*קצב:* ₪${Math.round(180 / new Date().getDate())}/יום`);

        const [sql, params] = mockClient.query.mock.calls.find(([q]: [string]) => q.includes('SUM(price) AS total'));
        expect(sql).toContain("category IS NULL OR category = ''");
        expect(sql).toContain('vendor != ALL($3)'); // bank rows stay out
        expect(params).toHaveLength(3);
    });

    it('should leave the uncategorized spending out of the AI prompt', async () => {
        setupEmptyCore();
        await generateDailySummary();
        expect(mockClient.query.mock.calls.some(([q]: [string]) => q.includes('SUM(price) AS total'))).toBe(false);
    });

    it('should leave out the month figures when the uncategorized query fails', async () => {
        (generateText as any).mockRejectedValueOnce(missingKeyError());
        setupEmptyCore();
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockRejectedValueOnce(new Error('query failed'));

        const result = await generateDailySummary();

        expect(result).toContain('לא נרשמו הוצאות אתמול');
        expect(result).not.toContain('מתחילת החודש');
        expect(result).not.toContain('query failed');
    });

    it('should still reject and release the client when a core query fails', async () => {
        mockClient.query.mockResolvedValueOnce(setupDefaultSettings());
        mockClient.query.mockRejectedValueOnce(new Error('db down'));

        await expect(generateDailySummary()).rejects.toThrow('db down');
        expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should handle zero transactions in period', async () => {
        mockClient.query.mockResolvedValueOnce(setupDefaultSettings());
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockResolvedValueOnce({ rows: [{ category: 'Food', budget_limit: 1000 }] });
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockResolvedValueOnce({ rows: [{ budget_limit: 5000 }] });

        const result = await generateDailySummary();
        expect(result).toBe('AI Summary');

        const prompt = getPromptFromLastCall();
        expect(prompt).toContain('💰 *סיכום הוצאות יומי* 💰');
        expect(prompt).toContain('₪0/₪1000');
        expect(prompt).toContain('*הוצאות:* ₪0');
    });

    it('should handle all categories over budget', async () => {
        mockClient.query.mockResolvedValueOnce(setupDefaultSettings());
        mockClient.query.mockResolvedValueOnce({
            rows: [{ date: '2024-01-20', name: 'Store', category: 'Food', price: 500, vendor: 'visaCal' }]
        });
        mockClient.query.mockResolvedValueOnce({
            rows: [
                { category: 'Food', budget_limit: 100 },
                { category: 'Transport', budget_limit: 200 }
            ]
        });
        mockClient.query.mockResolvedValueOnce({
            rows: [
                { category: 'Food', actual_spent: 500 },
                { category: 'Transport', actual_spent: 400 }
            ]
        });
        mockClient.query.mockResolvedValueOnce({ rows: [{ budget_limit: 300 }] });

        const result = await generateDailySummary();
        expect(result).toBe('AI Summary');

        const prompt = getPromptFromLastCall();
        expect(prompt).toContain('⚠️ חריגה!');
        expect(prompt).toContain('*Food:*');
        expect(prompt).toContain('*Transport:*');
    });

    it('should handle missing total budget', async () => {
        mockClient.query.mockResolvedValueOnce(setupDefaultSettings());
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockResolvedValueOnce({
            rows: [{ category: 'Food', actual_spent: 100 }]
        });
        mockClient.query.mockResolvedValueOnce({ rows: [] });

        const result = await generateDailySummary();
        expect(result).toBe('AI Summary');

        const prompt = getPromptFromLastCall();
        expect(prompt).toContain('*תקציב:* ₪0');
        expect(prompt).not.toContain('מצוין ✅');
    });

    it('should use billing cycle mode when configured', async () => {
        mockClient.query.mockResolvedValueOnce(
            setupDefaultSettings({ whatsapp_summary_mode: '"cycle"' })
        );
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockResolvedValueOnce({ rows: [{ budget_limit: 5000 }] });

        const result = await generateDailySummary();
        expect(result).toBe('AI Summary');

        const actualQuery = mockClient.query.mock.calls[3];
        const [, params] = actualQuery;
        expect(params).toHaveLength(2);
        expect(params[0]).toMatch(/^\d{4}-\d{2}$/);
        expect(Array.isArray(params[1])).toBe(true); // bank vendor exclusion list
    });

    it('should exclude unbudgeted categories from budget status', async () => {
        mockClient.query.mockResolvedValueOnce(setupDefaultSettings());
        mockClient.query.mockResolvedValueOnce({ rows: [] });
        mockClient.query.mockResolvedValueOnce({
            rows: [{ category: 'Food', budget_limit: 1000 }]
        });
        mockClient.query.mockResolvedValueOnce({
            rows: [
                { category: 'Food', actual_spent: 300 },
                { category: 'Shopping', actual_spent: 500 }
            ]
        });
        mockClient.query.mockResolvedValueOnce({ rows: [{ budget_limit: 5000 }] });

        const result = await generateDailySummary();
        expect(result).toBe('AI Summary');

        const prompt = getPromptFromLastCall();
        expect(prompt).toContain('*Food:* ₪300/₪1000');
        expect(prompt).not.toContain('*Shopping:*');
    });
});
