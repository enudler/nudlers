// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { AppThemeProvider, useColorMode } from '../context/ThemeContext';
import { themeScript } from '../styles/themes/toCss';

const Probe = () => {
    const { mode, themeId, toggleColorMode, setThemeId } = useColorMode();
    return (
        <>
            <output>{`${themeId} ${mode}`}</output>
            <button onClick={toggleColorMode}>mode</button>
            <button onClick={() => setThemeId('departures')}>theme</button>
        </>
    );
};
const show = () => render(<AppThemeProvider><Probe /></AppThemeProvider>);
const state = () => screen.getByRole('status').textContent;
const attributes = () => [document.documentElement.getAttribute('data-look'), document.documentElement.getAttribute('data-theme')];

beforeEach(() => {
    localStorage.clear();
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as never;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('theme choice', () => {
    it('defaults to classic dark', () => {
        show();
        expect(state()).toBe('classic dark');
    });

    it('keeps an old saved light mode', () => {
        localStorage.setItem('themeMode', 'light');
        show();
        expect(state()).toBe('classic light');
    });

    it('saves the theme, and the mode switch keeps it', () => {
        show();
        fireEvent.click(screen.getByText('theme'));
        fireEvent.click(screen.getByText('mode'));
        expect(state()).toBe('departures light');
        expect(attributes()).toEqual(['departures', 'light']);
        cleanup();
        show();
        expect(state()).toBe('departures light');
    });

    it('ignores an unknown name and unavailable storage', () => {
        localStorage.setItem('themeName', 'nope');
        show();
        expect(state()).toBe('classic dark');
        cleanup();
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        show();
        expect(state()).toBe('classic dark');
    });

    it('follows another tab', () => {
        show();
        localStorage.setItem('themeName', 'departures');
        act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'themeName' })); });
        expect(state()).toBe('departures dark');
    });

    it.each([[null, null], ['light', 'departures'], ['dark', 'nope']])('the first-paint script agrees with the provider (%s, %s)', (mode, theme) => {
        if (mode) localStorage.setItem('themeMode', mode);
        if (theme) localStorage.setItem('themeName', theme);
        new Function(themeScript())();
        const before = attributes();
        show();
        expect(attributes()).toEqual(before);
    });
});
