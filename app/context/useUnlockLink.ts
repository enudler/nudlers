import { useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import { readUnlockParam } from '../utils/unlockLink';

/**
 * Open the unlock window when the app was opened with the unlock link
 * (`?unlock=1`), and take the parameter off the address.
 *
 * The router is used instead of `window.history`, because Next rewrites the
 * address itself after hydration and could put the parameter back.
 */
export function useUnlockLink(
    statusLoaded: boolean,
    isVaultLocked: boolean,
    isVaultInitialized: boolean,
    setIsVaultModalOpen: (open: boolean) => void
) {
    const router = useRouter();
    const hasRead = useRef(false);
    const isPending = useRef(false);

    useEffect(() => {
        if (!router.isReady || hasRead.current) return;
        hasRead.current = true;

        const { present, requested, cleanedPath } = readUnlockParam(router.asPath);
        if (!present) return;
        isPending.current = requested;
        router.replace(cleanedPath, undefined, { shallow: true });
    }, [router]);

    // Decided once, on the first known vault status: a later lock must not
    // reopen the window.
    useEffect(() => {
        if (!statusLoaded || !isPending.current) return;
        isPending.current = false;
        if (isVaultLocked && isVaultInitialized) {
            queueMicrotask(() => setIsVaultModalOpen(true));
        }
    }, [router.isReady, statusLoaded, isVaultLocked, isVaultInitialized, setIsVaultModalOpen]);
}
