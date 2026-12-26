// @vitest-environment jsdom
// jsdom lays nothing out, but it does resolve the cascade: these read the computed padding.
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '../i18n/config';
import { NotificationProvider } from '../components/NotificationContext';
import MonthlySummary from '../components/MonthlySummary';
import { themeCss } from '../styles/themes/toCss';
import { THEMES } from '../styles/themes';

vi.mock('../context/LocaleContext', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('../context/DateSelectionContext', () => {
    const selection = {
        selectedYear: '2030', selectedMonth: '01', setSelectedYear: () => { }, setSelectedMonth: () => { },
        dateRangeMode: 'calendar', setDateRangeMode: () => { }, startDate: '2030-01-01', endDate: '2030-01-31',
        customStartDate: '', customEndDate: '', setCustomStartDate: () => { }, setCustomEndDate: () => { },
        uniqueYears: ['2030'], uniqueMonths: ['01'], allAvailableDates: ['2030-01'], billingStartDay: 10,
        loading: false,
    };
    return { useDateSelection: () => selection };
});
vi.mock('../context/AIContext', () => ({ useAI: () => ({ openAI: () => { }, setInitialPrompt: () => { } }) }));
vi.mock('../components/Layout', () => {
    const context = { setScreenContext: () => { } };
    return { useScreenContext: () => context, useView: () => ({ setCurrentView: () => { } }) };
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Departures summary content edge', () => {
    it('insets the total spend and the budgets, and nothing extra inside a card card', async () => {
        const card = { last4digits: '0000', transaction_vendor: 'max', bank_account_id: 1, bank_account_nickname: 'made up bank', card_expenses: 100, card_count: 1 };
        const manual = { ...card, last4digits: '1111', transaction_vendor: 'manual', card_expenses: 50 };
        vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
            ok: true, status: 200,
            json: async () => url.startsWith('/api/reports/monthly-summary') ? { items: [card, manual] }
                : url.startsWith('/api/reports/total-budget') ? {} : [],
        })));
        vi.stubGlobal('ResizeObserver', class { observe() { } unobserve() { } disconnect() { } });
        document.documentElement.setAttribute('data-look', 'departures');
        document.documentElement.setAttribute('data-theme', 'light');
        const style = document.head.appendChild(document.createElement('style'));
        style.textContent = themeCss(THEMES);

        render(
            <I18nextProvider i18n={i18n}>
                <NotificationProvider><div className="main-content"><MonthlySummary /></div></NotificationProvider>
            </I18nextProvider>,
        );
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

        const edges = (element: Element) => {
            const computed = getComputedStyle(element);
            return [computed.paddingLeft, computed.paddingRight];
        };
        const [budgetHeader, budgetList] = document.querySelectorAll('.n-budgets .n-flush');
        const totalSpend = screen.getByText('Total Card Spend').closest('.n-flush')!;
        for (const element of [totalSpend, budgetHeader, budgetList]) expect(edges(element)).toEqual(['16px', '16px']);
        const inCards = document.querySelectorAll('.n-row .n-flush, .n-row.n-flush');
        // the bank header, the card list, its card and the manual expenses
        expect(inCards.length).toBeGreaterThanOrEqual(4);
        for (const element of inCards) expect(edges(element)).toEqual(['0px', '0px']);
    });
});
