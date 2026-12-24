import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { telegramProvider, verifyTelegramToken } from '../utils/messaging/telegramProvider.js';
import logger from '../utils/logger.js';

vi.mock('../utils/logger.js', () => ({
    default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

const baseSettings = {
    whatsapp_enabled: false,
    whatsapp_to: '',
    whatsapp_notify_on_restart: false,
    telegram_enabled: true,
    telegram_bot_token: 'TEST_TOKEN',
    telegram_to: '12345',
    telegram_notify_on_restart: false,
};

describe('telegramProvider.isEnabled', () => {
    it('disabled when telegram_enabled is false', () => {
        expect(telegramProvider.isEnabled('daily_summary', { ...baseSettings, telegram_enabled: false })).toBe(false);
    });

    it('disabled when token is missing', () => {
        expect(telegramProvider.isEnabled('daily_summary', { ...baseSettings, telegram_bot_token: '' })).toBe(false);
    });

    it('disabled when no recipients', () => {
        expect(telegramProvider.isEnabled('daily_summary', { ...baseSettings, telegram_to: '' })).toBe(false);
    });

    it('enabled for daily_summary when fully configured', () => {
        expect(telegramProvider.isEnabled('daily_summary', baseSettings)).toBe(true);
    });

    it('restart_notify requires the dedicated opt-in toggle', () => {
        expect(telegramProvider.isEnabled('restart_notify', baseSettings)).toBe(false);
        expect(telegramProvider.isEnabled('restart_notify', { ...baseSettings, telegram_notify_on_restart: true })).toBe(true);
    });
});

describe('telegramProvider.send', () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    const origFetch = globalThis.fetch;

    beforeEach(() => {
        fetchMock = vi.fn();
        globalThis.fetch = fetchMock as unknown as typeof fetch;
    });
    afterEach(() => {
        globalThis.fetch = origFetch;
    });

    function jsonResponse(body: object, ok = true, status = 200) {
        return {
            ok,
            status,
            json: async () => body,
        } as unknown as Response;
    }

    it('POSTs to /sendMessage for a single recipient and returns success', async () => {
        fetchMock.mockResolvedValueOnce(
            jsonResponse({ ok: true, result: { message_id: 99 } })
        );

        const result = await telegramProvider.send(
            { body: 'hello', purpose: 'daily_summary' },
            baseSettings
        );

        expect(result.success).toBe(true);
        expect(result.sent).toBe(1);
        expect(result.total).toBe(1);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toContain('/botTEST_TOKEN/sendMessage');
        expect(init.method).toBe('POST');
        const payload = JSON.parse(init.body);
        expect(payload.chat_id).toBe('12345');
        expect(payload.text).toBe('hello');
        expect(payload.disable_web_page_preview).toBe(true);
    });

    it('handles multiple comma-separated recipients with partial failure', async () => {
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ ok: true, result: { message_id: 1 } }))
            .mockResolvedValueOnce(jsonResponse({ ok: false, description: 'chat not found' }, false, 400));

        const result = await telegramProvider.send(
            { body: 'fan-out', purpose: 'daily_summary' },
            { ...baseSettings, telegram_to: '12345, -1001234567890' }
        );

        expect(result.success).toBe(true);
        expect(result.sent).toBe(1);
        expect(result.total).toBe(2);
        expect(result.results).toHaveLength(2);
        expect(result.results![0].success).toBe(true);
        expect(result.results![1].success).toBe(false);
        expect(result.results![1].error).toContain('chat not found');
    });

    it('throws when ALL recipients fail (signals dispatcher to mark this provider failed)', async () => {
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ ok: false, description: 'forbidden' }, false, 403))
            .mockResolvedValueOnce(jsonResponse({ ok: false, description: 'forbidden' }, false, 403));

        await expect(
            telegramProvider.send(
                { body: 'fail', purpose: 'daily_summary' },
                { ...baseSettings, telegram_to: '1, 2' }
            )
        ).rejects.toThrow(/Telegram failed for all/);
    });

    it('throws when there are no recipients at all', async () => {
        await expect(
            telegramProvider.send({ body: 'hi', purpose: 'daily_summary' }, { ...baseSettings, telegram_to: '   ' })
        ).rejects.toThrow(/no recipients/i);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('survives non-JSON error bodies from Telegram', async () => {
        fetchMock.mockResolvedValueOnce({
            ok: false,
            status: 502,
            json: async () => { throw new Error('not json'); },
        } as unknown as Response);

        await expect(
            telegramProvider.send({ body: 'hi', purpose: 'daily_summary' }, baseSettings)
        ).rejects.toThrow();
    });
});

describe('telegramProvider.send with actions', () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    const origFetch = globalThis.fetch;

    const actions = [
        { label: 'Unlock', url: 'https://nudlers.example.com/?unlock=1' },
        { label: 'Open', url: 'https://nudlers.example.com/' },
    ];
    const message = { body: 'hello', purpose: 'restart_notify' as const, actions };

    beforeEach(() => {
        vi.clearAllMocks();
        fetchMock = vi.fn();
        globalThis.fetch = fetchMock as unknown as typeof fetch;
    });
    afterEach(() => {
        globalThis.fetch = origFetch;
    });

    const response = (status: number) => ({
        ok: status === 200,
        status,
        json: async () => status === 200
            ? { ok: true, result: { message_id: 7 } }
            : { ok: false, description: `error ${status}` },
    }) as unknown as Response;

    const payload = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body);

    it('adds one URL button per row', async () => {
        fetchMock.mockResolvedValueOnce(response(200));

        await telegramProvider.send(message, baseSettings);

        expect(payload(0)).toEqual({
            chat_id: '12345',
            text: 'hello',
            disable_web_page_preview: true,
            reply_markup: {
                inline_keyboard: [
                    [{ text: 'Unlock', url: 'https://nudlers.example.com/?unlock=1' }],
                    [{ text: 'Open', url: 'https://nudlers.example.com/' }],
                ],
            },
        });
    });

    it.each([undefined, []])('sends no reply_markup when actions are %j', async (none) => {
        fetchMock.mockResolvedValueOnce(response(200));

        await telegramProvider.send({ ...message, actions: none }, baseSettings);

        expect(payload(0)).not.toHaveProperty('reply_markup');
    });

    it('repeats a 400 once without the buttons', async () => {
        fetchMock.mockResolvedValueOnce(response(400)).mockResolvedValueOnce(response(200));

        const result = await telegramProvider.send(message, baseSettings);

        expect(result.sent).toBe(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(payload(1)).toEqual({ chat_id: '12345', text: 'hello', disable_web_page_preview: true });
        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('TEST_TOKEN');
    });

    it('fails the recipient after exactly two calls when both are rejected', async () => {
        fetchMock.mockResolvedValue(response(400));

        await expect(telegramProvider.send(message, baseSettings)).rejects.toThrow(/Telegram failed for all/);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it.each([403, 500])('does not retry a %i', async (status) => {
        fetchMock.mockResolvedValue(response(status));

        await expect(telegramProvider.send(message, baseSettings)).rejects.toThrow();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does not retry a network error', async () => {
        fetchMock.mockRejectedValue(new Error('network down'));

        await expect(telegramProvider.send(message, baseSettings)).rejects.toThrow();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('keeps going to the next recipient when one fails', async () => {
        fetchMock.mockResolvedValueOnce(response(403)).mockResolvedValueOnce(response(200));

        const result = await telegramProvider.send(message, { ...baseSettings, telegram_to: '1, 2' });

        expect(result.sent).toBe(1);
        expect(result.total).toBe(2);
    });
});

describe('verifyTelegramToken', () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    const origFetch = globalThis.fetch;

    beforeEach(() => {
        fetchMock = vi.fn();
        globalThis.fetch = fetchMock as unknown as typeof fetch;
    });
    afterEach(() => {
        globalThis.fetch = origFetch;
    });

    it('returns the bot info on success', async () => {
        fetchMock.mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({ ok: true, result: { id: 1, username: 'mybot' } }),
        } as unknown as Response);

        const result = await verifyTelegramToken('abc');
        expect(result.username).toBe('mybot');
    });

    it('throws on a 401 with description', async () => {
        fetchMock.mockResolvedValueOnce({
            ok: false,
            status: 401,
            json: async () => ({ ok: false, description: 'Unauthorized' }),
        } as unknown as Response);

        await expect(verifyTelegramToken('bad')).rejects.toThrow(/Unauthorized/);
    });

    it('rejects empty tokens without making a request', async () => {
        await expect(verifyTelegramToken('')).rejects.toThrow(/required/);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
