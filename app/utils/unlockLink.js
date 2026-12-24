/**
 * The "open the unlock window" link sent in notifications, and how the app reads
 * it back. Used by both the server and the browser, so no Node or React imports.
 *
 * The link carries no secret: it only asks the app to show the unlock window.
 */

const UNLOCK_PARAM = 'unlock';

/**
 * The app's public address as it may appear in a message: origin only, so
 * nothing else from the setting can leak into it.
 *
 * @param {string | undefined} raw  Usually WEBAUTHN_ORIGIN.
 * @returns {string | null}         null unless `raw` is a plain https URL.
 */
export function getPublicAppUrl(raw) {
    if (!raw) return null;
    try {
        const url = new URL(raw);
        if (url.protocol !== 'https:' || url.username || url.password) return null;
        return `${url.origin}/`;
    } catch {
        return null;
    }
}

/**
 * @param {string} appUrl  As returned by getPublicAppUrl.
 * @returns {string}
 */
export function buildUnlockUrl(appUrl) {
    const url = new URL(appUrl);
    url.searchParams.set(UNLOCK_PARAM, '1');
    return url.toString();
}

/**
 * Read the unlock parameter off a relative path. Its value is only compared,
 * never returned or used.
 *
 * @param {string} path  e.g. `/?a=2&unlock=1#x`
 * @returns {{ present: boolean, requested: boolean, cleanedPath: string }}
 */
export function readUnlockParam(path) {
    const hashAt = path.indexOf('#');
    const hash = hashAt === -1 ? '' : path.slice(hashAt);
    const beforeHash = hashAt === -1 ? path : path.slice(0, hashAt);
    const queryAt = beforeHash.indexOf('?');
    const pathname = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
    const query = queryAt === -1 ? '' : beforeHash.slice(queryAt + 1);

    const params = new URLSearchParams(query);
    // Filter the raw segments so the other parameters are not re-encoded.
    const kept = query
        .split('&')
        .filter((segment) => !new URLSearchParams(segment).has(UNLOCK_PARAM))
        .join('&');
    // A leading `//` would make the cleaned path point at another host.
    const localPath = pathname.replace(/^[/\\]{2,}/, '/');

    return {
        present: params.has(UNLOCK_PARAM),
        requested: params.get(UNLOCK_PARAM) === '1',
        cleanedPath: `${localPath}${kept ? `?${kept}` : ''}${hash}`,
    };
}
