// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import DesignPage from '../pages/design';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }), initReactI18next: { type: '3rdParty', init: () => { } } }));
vi.mock('../context/LocaleContext', () => ({ useLocale: () => ({ locale: 'en', direction: 'ltr', setLocale: () => { } }) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('/design', () => {
    it('renders every theme in both versions with no database behind it', async () => {
        // the transactions table asks for card vendors and carries on without them
        const fetch = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
        vi.stubGlobal('fetch', fetch);
        vi.stubGlobal('ResizeObserver', class { observe() { } unobserve() { } disconnect() { } });
        window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: () => { }, removeEventListener: () => { } }) as never;
        render(<DesignPage />);
        for (const id of ['classic-light', 'classic-dark', 'departures-light', 'departures-dark']) {
            expect(await screen.findByTestId(`design-${id}`)).toBeTruthy();
        }
    });
});
