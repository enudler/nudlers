// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import ThemePicker from '../components/ThemePicker';
import { AppThemeProvider } from '../context/ThemeContext';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../context/LocaleContext', () => ({ useLocale: () => ({ locale: 'en', direction: 'ltr' }) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('theme picker', () => {
    it('saves the choice at once, on the device only', () => {
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as never;
        render(<AppThemeProvider><ThemePicker /></AppThemeProvider>);
        const option = screen.getByRole('radio', { name: 'theme.departures' });
        fireEvent.click(option);
        expect((option as HTMLInputElement).checked).toBe(true);
        expect(localStorage.getItem('themeName')).toBe('departures');
        expect(fetch).not.toHaveBeenCalled();
    });
});
