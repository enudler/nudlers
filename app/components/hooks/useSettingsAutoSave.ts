import { useCallback, useEffect, useRef, useState } from 'react';
import { logger } from '../../utils/client-logger';
import { buildPatch, Settings, SettingsPatch } from '../../utils/settings-form';

export const SAVE_DEBOUNCE_MS = 1000;
export const SAVE_TIMEOUT_MS = 10000;

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

const putSettings = (patch: SettingsPatch, signal?: AbortSignal) =>
    fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: patch }),
        // lets the request finish when the tab is closed
        keepalive: true,
        signal,
    });

const sendPatch = async (patch: SettingsPatch): Promise<boolean> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SAVE_TIMEOUT_MS);
    try {
        const response = await putSettings(patch, controller.signal);
        if (!response.ok) {
            logger.error('Failed to save settings', new Error(`HTTP ${response.status}`));
        }
        return response.ok;
    } catch (error) {
        logger.error('Failed to save settings', error as Error);
        return false;
    } finally {
        clearTimeout(timeout);
    }
};

/**
 * Saves the settings form: debounced, only the changed keys, one request at a time.
 * A failed save keeps the edit and is retried by the next edit or `flush`.
 * `beforePageHide` lets the form commit input it has not passed to `update` yet.
 */
export function useSettingsAutoSave(beforePageHide?: () => void) {
    const [draft, setDraft] = useState<Settings | null>(null);
    const [saved, setSaved] = useState<Settings | null>(null);
    const [status, setStatus] = useState<SaveStatus>('idle');

    const draftRef = useRef<Settings | null>(null);
    const savedRef = useRef<Settings | null>(null);
    const statusRef = useRef<SaveStatus>('idle');
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const inFlightRef = useRef<Promise<boolean> | null>(null);
    // keys of a failed save, sent again even if the user has since restored the old value
    const unconfirmedRef = useRef(new Set<keyof Settings>());
    const discardCountRef = useRef(0);
    const editedSinceDiscardRef = useRef(new Set<keyof Settings>());
    // form values of the running request
    const sendingRef = useRef<Partial<Settings> | null>(null);
    const hasSavedRef = useRef(false);

    const changeStatus = useCallback((next: SaveStatus) => {
        statusRef.current = next;
        setStatus(next);
    }, []);

    const changeDraft = useCallback((next: Settings) => {
        draftRef.current = next;
        setDraft(next);
    }, []);

    const changeSaved = useCallback((next: Settings) => {
        savedRef.current = next;
        setSaved(next);
    }, []);

    const pending = useCallback(() => {
        if (!draftRef.current || !savedRef.current) return null;
        return buildPatch(draftRef.current, savedRef.current, unconfirmedRef.current);
    }, []);

    const hasUnsent = useCallback(() => Object.keys(pending()?.patch ?? {}).length > 0, [pending]);

    /** Keys the running request is about to overwrite with something else than the draft holds. */
    const differingFromSending = useCallback(() => (Object.keys(sendingRef.current ?? {}) as (keyof Settings)[])
        .filter((key) => draftRef.current?.[key] !== sendingRef.current?.[key]), []);

    const clearTimer = useCallback(() => {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = null;
    }, []);

    /** Saves now. Resolves false when saving failed. */
    const flush = useCallback((): Promise<boolean> => {
        clearTimer();
        if (inFlightRef.current) return inFlightRef.current;

        const run = async () => {
            for (let next = pending(); next && Object.keys(next.patch).length > 0; next = pending()) {
                const { patch, sentForm } = next;
                const keys = Object.keys(patch) as (keyof Settings)[];
                const discardCount = discardCountRef.current;

                changeStatus('saving');
                sendingRef.current = sentForm;
                const ok = await sendPatch(patch);
                sendingRef.current = null;
                const discarded = discardCount !== discardCountRef.current;

                if (!ok) {
                    if (discarded) continue;
                    keys.forEach((key) => unconfirmedRef.current.add(key));
                    changeStatus('error');
                    return false;
                }

                keys.forEach((key) => unconfirmedRef.current.delete(key));
                hasSavedRef.current = true;
                if (discarded) {
                    // the request could not be recalled: show what the server now holds
                    const current = { ...(draftRef.current as Settings) };
                    keys.filter((key) => !editedSinceDiscardRef.current.has(key))
                        .forEach((key) => Object.assign(current, { [key]: sentForm[key] }));
                    changeDraft(current);
                }
                changeSaved({ ...(savedRef.current as Settings), ...sentForm });
            }
            changeStatus(hasSavedRef.current ? 'saved' : 'idle');
            return true;
        };

        const request = run().finally(() => {
            inFlightRef.current = null;
        });
        inFlightRef.current = request;
        return request;
    }, [changeDraft, changeSaved, changeStatus, clearTimer, pending]);

    /** Takes freshly loaded values. Edits that are not saved yet are kept. */
    const load = useCallback((form: Settings) => {
        const next = { ...form };
        const oldDraft = draftRef.current;
        const oldSaved = savedRef.current;
        if (oldDraft && oldSaved) {
            (Object.keys(form) as (keyof Settings)[])
                .filter((key) => oldDraft[key] !== oldSaved[key])
                .forEach((key) => Object.assign(next, { [key]: oldDraft[key] }));
        }
        changeDraft(next);
        changeSaved(form);
        if (statusRef.current === 'saved') changeStatus('idle');
    }, [changeDraft, changeSaved, changeStatus]);

    const update = useCallback((partial: Partial<Settings>) => {
        if (!draftRef.current) return;
        changeDraft({ ...draftRef.current, ...partial });
        Object.keys(partial).forEach((key) => editedSinceDiscardRef.current.add(key as keyof Settings));
        // an error stays visible until the next attempt
        if (statusRef.current !== 'saving' && statusRef.current !== 'error') {
            const unsent = hasUnsent() || differingFromSending().length > 0;
            changeStatus(unsent ? 'pending' : hasSavedRef.current ? 'saved' : 'idle');
        }
        clearTimer();
        timerRef.current = setTimeout(() => { flush(); }, SAVE_DEBOUNCE_MS);
    }, [changeDraft, changeStatus, clearTimer, differingFromSending, flush, hasUnsent]);

    /** Drops everything that is not saved. */
    const discard = useCallback(() => {
        clearTimer();
        discardCountRef.current += 1;
        unconfirmedRef.current.clear();
        editedSinceDiscardRef.current.clear();
        if (savedRef.current) changeDraft(savedRef.current);
        changeStatus('idle');
    }, [changeDraft, changeStatus, clearTimer]);

    const hasUnsaved = useCallback(() => inFlightRef.current !== null || hasUnsent(), [hasUnsent]);

    const getInvalid = useCallback(() => pending()?.invalid ?? [], [pending]);

    useEffect(() => {
        const handlePageHide = () => {
            beforePageHide?.();
            if (!draftRef.current || !savedRef.current) return;
            // a key restored while its request is running equals the saved value, but must still be sent
            const force = new Set([...unconfirmedRef.current, ...differingFromSending()]);
            const next = buildPatch(draftRef.current, savedRef.current, force);
            if (Object.keys(next.patch).length === 0) return;
            // no time to wait for a running request: send right away
            putSettings(next.patch).catch((error) => logger.error('Failed to save settings', error as Error));
        };
        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            if (statusRef.current === 'error' || getInvalid().length > 0) {
                event.preventDefault();
                event.returnValue = '';
            }
        };
        window.addEventListener('pagehide', handlePageHide);
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => {
            window.removeEventListener('pagehide', handlePageHide);
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, [beforePageHide, differingFromSending, getInvalid]);

    useEffect(() => () => { flush(); }, [flush]);

    const invalid = draft && saved ? buildPatch(draft, saved).invalid : [];

    return { draft, saved, status, invalid, load, update, flush, discard, hasUnsaved, getInvalid };
}
