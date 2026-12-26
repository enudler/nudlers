// @vitest-environment jsdom
// jsdom lays nothing out, so these check what the screen faults came from.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import BoardForecast from '../components/board/BoardForecast';
import { themeCss } from '../styles/themes/toCss';
import { THEMES } from '../styles/themes';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../context/LocaleContext', () => ({ useLocale: () => ({ locale: 'he', direction: 'rtl' }) }));

beforeAll(() => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addListener: () => { }, removeListener: () => { }, addEventListener: () => { }, removeEventListener: () => { } }) as never;
    vi.stubGlobal('ResizeObserver', class { observe() { } unobserve() { } disconnect() { } });
    // the chart takes its size from its container
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 300 });
});
afterEach(cleanup);

const data = Array.from({ length: 31 }, (_, i) => ({
    date: new Date(Date.UTC(2030, 0, 1 + i)).toISOString().slice(0, 10),
    balances: {}, totalBalance: 1000 + i, bankRecurring: [], ccPayments: [], dailyChange: 0,
}));

describe('forecast chart', () => {
    it('keeps left-to-right anchors in Hebrew and shows a few dates', () => {
        const { container } = render(
            <ThemeProvider theme={createTheme({ direction: 'rtl' })}>
                <BoardForecast data={data} accounts={[]} selected="total" onSelect={() => { }} onAdd={() => { }} onExclude={() => { }} />
            </ThemeProvider>,
        );
        const labels = [...container.querySelectorAll<SVGTextElement>('.MuiChartsAxis-tickLabel')];
        const dates = labels.filter((l) => /^\d{2}\.\d{2}$/.test(l.textContent ?? ''));
        expect(dates.length).toBe(5);
        const amounts = labels.filter((l) => !dates.includes(l) && l.textContent);
        expect(amounts.length).toBeGreaterThan(0);
        for (const label of amounts) expect(label.getAttribute('text-anchor')).toBe('end');
    });
});

describe('theme CSS', () => {
    const css = themeCss(THEMES);

    it('gives a nested Classic preview no accent from the theme around it', () => {
        const reset = /:where\(\[data-look='classic'\]\)\{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(reset).toContain('--n-accent:initial;');
        expect(reset).toContain('--n-on-accent:initial;');
    });

    it('does not flatten a filled paper, such as the user\'s chat bubble', () => {
        expect(css).toContain('.MuiPaper-root:not(.MuiAlert-root):not(.n-filled)');
    });
});
