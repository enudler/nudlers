// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { I18nextProvider } from 'react-i18next';
import i18n from '../i18n/config';
import TransactionsTable from '../components/CategoryDashboard/components/TransactionsTable';
import { buildTheme } from '../styles/theme';

vi.mock('../context/LocaleContext', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('@mui/material', async (original) => ({ ...await original<typeof import('@mui/material')>(), useMediaQuery: () => true }));
vi.mock('../components/CategoryDashboard/utils/useCategories', () => ({
    useCategories: () => ({ categories: ['Fitness'] }),
}));
vi.mock('../components/CategoryDashboard/utils/useCardVendors', () => ({
    useCardVendors: () => ({ getCardVendor: () => null, getCardNickname: () => null }),
}));

const row = {
    identifier: 'a1', vendor: 'visaCal', name: 'ישראכרט גביה', price: -12, original_amount: -1012,
    original_currency: 'ILS', date: '2026-01-05', category: 'Fitness',
};
const show = (transaction: typeof row) => render(
    <I18nextProvider i18n={i18n}>
        <ThemeProvider theme={buildTheme('departures', 'light', 'ltr')}>
            <TransactionsTable transactions={[transaction]} />
        </ThemeProvider>
    </I18nextProvider>
);

afterEach(cleanup);

describe('the Departures phone row of a bill payment', () => {
    it('shows what was charged without opening the row', () => {
        show(row);
        expect(screen.getByRole('button', { expanded: false }).textContent).toContain('(₪1,012.00)');
    });

    it.each([
        ['counted in full', { ...row, price: -1012 }],
        ['in a foreign currency, as on main', { ...row, name: 'Sample Gym', original_currency: 'USD' }],
    ])('has no second amount when %s', (_label, transaction) => {
        show(transaction);
        expect(screen.getByRole('button', { expanded: false }).textContent).not.toContain('1,012.00)');
    });
});
