// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '../i18n/config';
import SettingsModal from '../components/SettingsModal';
import { NotificationProvider } from '../components/NotificationContext';
import { NUMBER_RULES } from '../utils/settings-form';

vi.mock('../context/StatusContext', () => ({
    useStatus: () => ({ isVaultLocked: false, passkeysCount: 0, supportsWebAuthn: false }),
}));
vi.mock('../context/LocaleContext', () => ({
    useLocale: () => ({ locale: 'en', setLocale: () => { } }),
}));

const json = (body: unknown, status = 200) =>
    Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });

type Put = (init: RequestInit) => Promise<unknown>;
let putQueue: Put[] = [];
let puts: { settings: Record<string, unknown>; keepalive?: boolean }[] = [];
let loadStatus = 200;
const stored = { sync_days_back: '14', sync_hour: '5' };

const fetchStub = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/settings' && init?.method === 'PUT') {
        puts.push({ ...JSON.parse(init.body as string), keepalive: init.keepalive });
        return (putQueue.shift() ?? (() => json({ success: true })))(init);
    }
    if (url === '/api/settings') return json({ settings: stored }, loadStatus);
    return json({ status: 'READY' });
});

const fail: Put = () => json({}, 500);
const reject: Put = () => Promise.reject(new Error('offline'));
const hang: Put = (init) => new Promise((_resolve, rejectRequest) => {
    init.signal?.addEventListener('abort', () => rejectRequest(new Error('aborted')));
});

const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const field = (key: string) => document.querySelector<HTMLInputElement>(`[data-setting="${key}"]`)!;
const type = (key: string, value: string) => fireEvent.change(field(key), { target: { value } });
const click = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
    await tick();
};

const open = async () => {
    const onClose = vi.fn();
    const view = render(
        <I18nextProvider i18n={i18n}>
            <NotificationProvider>
                <SettingsModal open onClose={onClose} />
            </NotificationProvider>
        </I18nextProvider>
    );
    await tick();
    return { ...view, onClose };
};

const unloadPrevented = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
};

beforeEach(() => {
    vi.useFakeTimers();
    putQueue = [];
    puts = [];
    loadStatus = 200;
    vi.stubGlobal('fetch', fetchStub);
});

afterEach(async () => {
    cleanup();
    await vi.runOnlyPendingTimersAsync();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('SettingsModal saving', () => {
    it('saves only the changed key at once on Close, then notifies', async () => {
        const { onClose } = await open();
        type('sync_days_back', '45');
        await click('Close');

        expect(puts).toEqual([{ settings: { sync_days_back: 45 }, keepalive: true }]);
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(screen.getByText('Settings saved')).toBeTruthy();
    });

    it('saves after one second and shows Saved only after a save', async () => {
        await open();
        expect(screen.queryByText('Saved')).toBeNull();

        type('sync_hour', '7');
        expect(screen.getByText('Unsaved changes')).toBeTruthy();
        await tick(999);
        expect(puts).toHaveLength(0);
        await tick(1);

        expect(puts.map((p) => p.settings)).toEqual([{ sync_hour: 7 }]);
        expect(screen.getByText('Saved')).toBeTruthy();
    });

    it.each([['returns 500', fail], ['rejects', reject], ['hangs', hang]])(
        'keeps the edit and stays open when the save %s, and Retry saves it',
        async (_name, behaviour) => {
            const { onClose } = await open();
            putQueue = [behaviour];
            type('sync_days_back', '45');
            await click('Close');
            await tick(10000);

            expect(screen.getByText('Not saved')).toBeTruthy();
            expect(field('sync_days_back').value).toBe('45');
            expect(onClose).not.toHaveBeenCalled();
            expect(unloadPrevented()).toBe(true);

            await click('Retry');
            expect(puts[1].settings).toEqual({ sync_days_back: 45 });
            expect(screen.getByText('Saved')).toBeTruthy();
            expect(unloadPrevented()).toBe(false);
        }
    );

    it('Close without saving sends nothing more and closes', async () => {
        const { onClose } = await open();
        putQueue = [fail];
        type('sync_days_back', '45');
        await click('Close');
        await click('Close without saving');
        await tick(5000);

        expect(puts).toHaveLength(1);
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(field('sync_days_back').value).toBe('14');
    });

    it('resends the failed key together with the next edit, even if it was restored', async () => {
        await open();
        putQueue = [fail];
        type('sync_days_back', '45');
        await tick(1000);
        type('sync_days_back', '14');
        type('sync_hour', '7');
        await tick(1000);

        expect(puts[1].settings).toEqual({ sync_days_back: 14, sync_hour: 7 });
    });

    it.each(Object.keys(NUMBER_RULES))('leaves %s empty and marked, and never sends it', async (key) => {
        const { onClose } = await open();
        type(key, '');
        fireEvent.click(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
        await tick(1000);

        expect(field(key).value).toBe('');
        expect(field(key).getAttribute('aria-invalid')).toBe('true');
        expect(puts.map((p) => p.settings)).toEqual([{ sync_enabled: true }]);
        expect(unloadPrevented()).toBe(true);

        await click('Close');
        expect(onClose).not.toHaveBeenCalled();

        type(key, '2');
        await tick(1000);
        expect(puts[1].settings).toEqual({ [key]: key === 'scraper_timeout' ? 2000 : 2 });
    });

    it('sends the newest value only after a slow request has finished', async () => {
        await open();
        let finish: () => void = () => { };
        putQueue = [() => new Promise((resolve) => { finish = () => resolve(json({})); })];
        type('sync_days_back', '45');
        await tick(1000);
        type('sync_days_back', '60');
        await tick(2000);
        expect(puts).toHaveLength(1);

        finish();
        await tick();
        expect(puts.map((p) => p.settings.sync_days_back)).toEqual([45, 60]);
    });

    it('sends one request and closes once on repeated close events', async () => {
        const { onClose } = await open();
        let finish: () => void = () => { };
        putQueue = [() => new Promise((resolve) => { finish = () => resolve(json({})); })];
        type('sync_days_back', '45');
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        await tick();
        finish();
        await tick();

        expect(puts).toHaveLength(1);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('sends a pending edit when the page is hidden', async () => {
        await open();
        type('sync_days_back', '45');
        expect(unloadPrevented()).toBe(false);
        window.dispatchEvent(new Event('pagehide'));

        expect(puts).toEqual([{ settings: { sync_days_back: 45 }, keepalive: true }]);
    });

    /** Makes the next PUT wait until the returned function is called. */
    const holdPut = () => {
        let finish: () => void = () => { };
        putQueue = [() => new Promise((resolve) => { finish = () => resolve(json({})); })];
        return () => finish();
    };

    // onClose is a stub here, so the form stays usable as it is after reopening
    const discardDuringSlowSave = async () => {
        const view = await open();
        const finish = holdPut();
        type('sync_hour', '7');
        await tick(1000);
        type('scrape_retries', '');
        await click('Close without saving');
        return { ...view, finish };
    };

    it('sends an edit made after Close without saving while the old request runs', async () => {
        const { finish } = await discardDuringSlowSave();
        type('sync_days_back', '45');
        await tick(1000);
        expect(screen.queryByText('Saved')).toBeNull();

        finish();
        await tick();
        expect(puts.map((p) => p.settings)).toEqual([{ sync_hour: 7 }, { sync_days_back: 45 }]);
        expect(screen.getByText('Saved')).toBeTruthy();
    });

    it('closes only after the new edit is sent when Close is pressed while the old request runs', async () => {
        const { finish, onClose } = await discardDuringSlowSave();
        onClose.mockClear();
        type('sync_days_back', '45');
        await click('Close');
        expect(onClose).not.toHaveBeenCalled();

        finish();
        await tick();
        expect(puts.map((p) => p.settings)).toEqual([{ sync_hour: 7 }, { sync_days_back: 45 }]);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('sends a value restored after Close without saving, not the one of the old request', async () => {
        const { finish } = await discardDuringSlowSave();
        type('sync_hour', '9');
        type('sync_hour', '5');
        expect(screen.queryByText('Saved')).toBeNull();

        finish();
        await tick();
        expect(puts.map((p) => p.settings)).toEqual([{ sync_hour: 7 }, { sync_hour: 5 }]);
        expect(field('sync_hour').value).toBe('5');
    });

    it('sends a key of a running request again when the page is hidden after it was changed back', async () => {
        await open();
        const finish = holdPut();
        type('sync_days_back', '45');
        await tick(1000);
        type('sync_days_back', '14');
        act(() => { window.dispatchEvent(new Event('pagehide')); });

        expect(puts[1]).toEqual({ settings: { sync_days_back: 14 }, keepalive: true });
        finish();
        await tick();
    });

    it.each([
        ['whatsapp_to', 'Enter number or group ID'],
        ['telegram_to', 'Enter chat ID'],
    ])('sends text typed into %s without Enter when the page is hidden', async (key, placeholder) => {
        await open();
        const input = screen.getByPlaceholderText(placeholder);
        act(() => input.focus());
        fireEvent.change(input, { target: { value: ' 15550000001 ' } });
        act(() => { window.dispatchEvent(new Event('pagehide')); });

        expect(puts).toEqual([{ settings: { [key]: '15550000001' }, keepalive: true }]);
    });

    it('sends nothing for blank recipient text when the page is hidden', async () => {
        await open();
        const input = screen.getByPlaceholderText('Enter number or group ID');
        act(() => input.focus());
        fireEvent.change(input, { target: { value: '   ' } });
        act(() => { window.dispatchEvent(new Event('pagehide')); });

        expect(puts).toHaveLength(0);
    });

    it('sends a pending edit when unmounted', async () => {
        const { unmount } = await open();
        type('sync_days_back', '45');
        unmount();

        expect(puts.map((p) => p.settings)).toEqual([{ sync_days_back: 45 }]);
    });

    it('shows a load error with Retry instead of the form', async () => {
        loadStatus = 500;
        const { onClose } = await open();
        expect(screen.getByText('Failed to load settings')).toBeTruthy();
        expect(field('sync_days_back')).toBeNull();

        loadStatus = 200;
        await click('Retry');
        expect(field('sync_days_back').value).toBe('14');
        await click('Close');
        expect(puts).toHaveLength(0);
        expect(onClose).toHaveBeenCalled();
    });

    it('saves a recipient typed without Enter when closing', async () => {
        await open();
        const input = screen.getByPlaceholderText('Enter number or group ID');
        act(() => input.focus());
        fireEvent.change(input, { target: { value: '15550000001' } });
        await click('Close');

        expect(puts.map((p) => p.settings)).toEqual([{ whatsapp_to: '15550000001' }]);
    });
});
