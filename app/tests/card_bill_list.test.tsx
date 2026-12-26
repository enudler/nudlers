// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '../i18n/config';
import TransactionsTable from '../components/CategoryDashboard/components/TransactionsTable';

vi.mock('../context/LocaleContext', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('../components/CategoryDashboard/utils/useCategories', () => ({
    useCategories: () => ({ categories: ['Fitness'] }),
}));
vi.mock('../components/CategoryDashboard/utils/useCardVendors', () => ({
    useCardVendors: () => ({ getCardVendor: () => null, getCardNickname: () => null }),
}));

const row = (price: number, extra: Record<string, unknown> = {}) => ({
    identifier: 'a1', vendor: 'visaCal', name: 'ישראכרט גביה', price, original_amount: -1012,
    original_currency: 'ILS', date: '2026-01-05', category: 'Fitness', ...extra
});
const show = (transaction: ReturnType<typeof row>, onUpdate = vi.fn()) => render(
    <I18nextProvider i18n={i18n}>
        <TransactionsTable transactions={[transaction]} onUpdate={onUpdate} />
    </I18nextProvider>
);
const click = (icon: string) => act(async () => { fireEvent.click(screen.getByTestId(icon).closest('button')!); });

afterEach(cleanup);

describe('a bill payment in the list', () => {
    it.each([[0, '₪0.00'], [-12, '₪12.00']])('shows what it counts (%i) and what was charged', (price, shown) => {
        show(row(price));
        expect(screen.getByText(shown)).toBeTruthy();
        expect(screen.getByText('(₪1,012.00)')).toBeTruthy();
    });

    it.each([
        ['in full', row(-1012)],
        ['of an ordinary purchase', row(0, { name: 'Sample Gym' })]
    ])('has no second amount %s', (_label, transaction) => {
        show(transaction);
        expect(screen.queryByText('(₪1,012.00)')).toBeNull();
    });

    it('saves a charge, not a refund, when a row of 0 is restored', async () => {
        const onUpdate = vi.fn();
        show(row(0), onUpdate);
        await click('EditIcon');
        fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '1012' } });
        await click('CheckIcon');
        expect(onUpdate).toHaveBeenCalledWith(expect.anything(), { price: -1012 });
    });
});
