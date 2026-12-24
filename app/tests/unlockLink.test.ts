import { describe, it, expect } from 'vitest';
import { getPublicAppUrl, buildUnlockUrl, readUnlockParam } from '../utils/unlockLink.js';

describe('getPublicAppUrl', () => {
    it('accepts an https origin and drops path, query and fragment', () => {
        expect(getPublicAppUrl('https://nudlers.example.com')).toBe('https://nudlers.example.com/');
        expect(getPublicAppUrl('https://nudlers.example.com/')).toBe('https://nudlers.example.com/');
        expect(getPublicAppUrl('https://nudlers.example.com:8443/app?token=x#y')).toBe('https://nudlers.example.com:8443/');
    });

    it.each([
        undefined,
        '',
        '   ',
        'not a url',
        'nudlers.example.com',
        'http://nudlers.example.com',
        'javascript:alert(1)',
        'https://user@nudlers.example.com',
        'https://user:pass@nudlers.example.com',
    ])('rejects %j', (raw) => {
        expect(getPublicAppUrl(raw)).toBeNull();
    });
});

describe('buildUnlockUrl', () => {
    it('adds unlock=1', () => {
        expect(buildUnlockUrl('https://nudlers.example.com/')).toBe('https://nudlers.example.com/?unlock=1');
    });
});

describe('readUnlockParam', () => {
    it('reports a request and keeps the other parameters and the hash', () => {
        expect(readUnlockParam('/?a=2&unlock=1&b=x%20y#x')).toEqual({
            present: true,
            requested: true,
            cleanedPath: '/?a=2&b=x%20y#x',
        });
    });

    it.each(['0', '', 'yes', 'https://evil.example.com', '<script>alert(1)</script>'])(
        'removes but does not act on the value %j',
        (value) => {
            expect(readUnlockParam(`/?unlock=${encodeURIComponent(value)}`)).toEqual({
                present: true,
                requested: false,
                cleanedPath: '/',
            });
        }
    );

    it('removes a repeated parameter entirely', () => {
        expect(readUnlockParam('/?unlock=1&a=2&unlock=0').cleanedPath).toBe('/?a=2');
    });

    it('leaves a path without the parameter alone', () => {
        expect(readUnlockParam('/?a=2#unlock=1')).toEqual({
            present: false,
            requested: false,
            cleanedPath: '/?a=2#unlock=1',
        });
    });

    it('never yields a protocol-relative path', () => {
        expect(readUnlockParam('//evil.example.com/?unlock=1').cleanedPath).toBe('/evil.example.com/');
    });
});
