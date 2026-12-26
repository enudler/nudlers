// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '../i18n/config';
import { NotificationProvider } from '../components/NotificationContext';
import ProjectionView from '../components/ProjectionView';
import TransactionsTable from '../components/CategoryDashboard/components/TransactionsTable';
import BudgetModule from '../components/BudgetModule';
import BudgetDashboard from '../components/BudgetDashboard';
import MonthlySummary from '../components/MonthlySummary';

vi.mock('../context/LocaleContext', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('../context/DateSelectionContext', () => {
    const selection = {
        selectedYear: '2026', selectedMonth: '01', setSelectedYear: () => { }, setSelectedMonth: () => { },
        dateRangeMode: 'calendar', setDateRangeMode: () => { }, startDate: '2026-01-01', endDate: '2026-01-31',
        customStartDate: '', customEndDate: '', setCustomStartDate: () => { }, setCustomEndDate: () => { },
        uniqueYears: ['2026'], uniqueMonths: ['01'], allAvailableDates: ['2026-01'], billingStartDay: 10,
        loading: false,
    };
    return { useDateSelection: () => selection };
});
vi.mock('../context/AIContext', () => ({ useAI: () => ({ openAI: () => { }, setInitialPrompt: () => { } }) }));
vi.mock('../components/Layout', () => {
    useView: () => ({ setCurrentView: () => { } }),
    const context = { setScreenContext: () => { } };
    return { useScreenContext: () => context };
});
vi.mock('../components/CategoryDashboard/utils/useCategories', () => ({
    useCategories: () => ({ categories: ['Fitness'] }),
}));
vi.mock('../components/CategoryDashboard/utils/useCardVendors', () => ({
    useCardVendors: () => ({ getCardVendor: () => null, getCardNickname: () => null }),
}));

let posts: { url: string; body: Record<string, unknown> }[] = [];
let postStatus = 200;

const fetchStub = vi.fn((url: string, init?: RequestInit) => {
    const isWrite = init?.method === 'POST';
    if (isWrite) posts.push({ url, body: JSON.parse(init.body as string) });
    const status = isWrite ? postStatus : 200;
    const body = url === '/api/reports/projection' ? { projection: [], accounts: [] }
        : isWrite || url.startsWith('/api/reports/total-budget') ? {} : [];
    return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const show = async (node: React.ReactNode) => {
    render(
        <I18nextProvider i18n={i18n}>
            <NotificationProvider>{node}</NotificationProvider>
        </I18nextProvider>
    );
    await settle();
};
const click = async (element: HTMLElement) => {
    fireEvent.click(element);
    await settle();
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const marked = (element: HTMLElement) => element.getAttribute('aria-invalid') === 'true';

beforeEach(() => {
    posts = [];
    postStatus = 200;
    vi.stubGlobal('fetch', fetchStub);
    vi.stubGlobal('ResizeObserver', class { observe() { } unobserve() { } disconnect() { } });
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('recurring payment dialog', () => {
    const openDialog = async () => {
        await show(<ProjectionView />);
        await click(button('Add Recurring'));
        return {
            name: screen.getByLabelText('Payment Name', { exact: false }),
            amount: screen.getByLabelText('Amount', { exact: false, selector: 'input' }),
            day: screen.getByLabelText('Day of Month', { exact: false }),
        };
    };

    it('marks an empty day or amount and sends nothing', async () => {
        const { name, amount, day } = await openDialog();
        change(name, 'Sample Gym');
        change(day, '');
        await click(button('Save Recurring'));

        expect((day as HTMLInputElement).value).toBe('');
        expect(marked(day)).toBe(true);
        expect(marked(amount)).toBe(true);
        expect(posts).toHaveLength(0);
    });

    it('sends numbers, and keeps the dialog and values when the server refuses', async () => {
        const { name, amount, day } = await openDialog();
        change(name, 'Sample Gym');
        change(amount, '123');
        change(day, '5');
        postStatus = 500;
        await click(button('Save Recurring'));

        expect(posts[0].body).toMatchObject({ name: 'Sample Gym', amount: 123, day_of_month: 5 });
        expect(screen.getByText('Failed to add recurring payment')).toBeTruthy();
        expect((amount as HTMLInputElement).value).toBe('123');
    });
});

describe('transaction price edit', () => {
    it.each(['', '-5'])('marks "%s" and does not update', async (value) => {
        const onUpdate = vi.fn();
        const transaction = { identifier: 'a1', vendor: 'sample', name: 'Sample Gym', price: -123, date: '2026-01-05', category: 'Fitness' };
        await show(<TransactionsTable transactions={[transaction]} onUpdate={onUpdate} />);
        await click(screen.getByTestId('EditIcon').closest('button')!);
        const price = screen.getByRole('spinbutton');
        change(price, value);
        await click(screen.getByTestId('CheckIcon').closest('button')!);

        expect(marked(price)).toBe(true);
        expect(onUpdate).not.toHaveBeenCalled();
        expect(posts).toHaveLength(0);
    });
});

describe('budget limit fields', () => {
    const expectRefused = async (field: () => HTMLElement, save: () => HTMLElement) => {
        expect(marked(field())).toBe(false);
        await click(save());
        expect(marked(field())).toBe(true);
        for (const value of ['0', '-5']) {
            change(field(), value);
            expect(marked(field())).toBe(true);
            await click(save());
        }
        change(field(), '123');
        expect(marked(field())).toBe(false);
        expect(posts).toHaveLength(0);
    };

    it('in the dashboard budget module', async () => {
        await show(<BudgetModule />);
        await click(screen.getByText('Create Your First Budget'));
        await expectRefused(() => screen.getByRole('spinbutton'), () => button('Save Budget'));
    });

    it('for a category on the budget page', async () => {
        await show(<BudgetDashboard />);
        await click(screen.getAllByTestId('AddIcon')[0].closest('button')!);
        await expectRefused(() => screen.getByRole('spinbutton'), () => button('Save Budget'));
    });

    it('for the total budget on the budget page', async () => {
        await show(<BudgetDashboard />);
        await click(button(/Set Total Budget/));
        await expectRefused(() => screen.getByRole('spinbutton'), () => button(/Save/));
    });

    it('on the monthly summary', async () => {
        await show(<MonthlySummary />);
        await click(button('Set Budget'));
        await expectRefused(
            () => screen.getByPlaceholderText('Set Budget...'),
            () => screen.getByTestId('CheckIcon').closest('button')!
        );
    });
});
