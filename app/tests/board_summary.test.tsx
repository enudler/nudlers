// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import BoardSummary from '../components/summary/BoardSummary';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../context/LocaleContext', () => ({ useLocale: () => ({ locale: 'he', direction: 'rtl' }) }));

const respond = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;
const projection = {
    summary: { startingBalance: 1000 }, accounts: [{}],
    projection: [{ date: '2030-01-01' }, { date: '2030-01-02', bankRecurring: Array.from({ length: 7 }, (_, i) => ({ name: `made up ${i}`, amount: -10 })) }],
};
const show = () => render(<BoardSummary period={{ startDate: '', endDate: '', billingCycle: '2030-01' }} refreshKey={0} onOpenView={() => { }} />);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('board summary', () => {
    it('shows the board; "show all" changes the remainder', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url.includes('projection') ? projection : [])));
        const { container } = show();
        await waitFor(() => expect(screen.getByTestId('remaining').textContent).toContain('940'));
        expect(container.querySelectorAll('[data-next]')).toHaveLength(1);
        expect(container.querySelector('[data-next] .n-amount')).not.toBeNull();
        fireEvent.click(screen.getByText('board.showAll'));
        expect(screen.getByTestId('remaining').textContent).toContain('930');
    });

    it('offers a retry when the projection fails, and still shows the other sections', async () => {
        let fail = true;
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (!url.includes('projection')) return respond([]);
            return respond(projection, !fail);
        }));
        show();
        const retry = await screen.findByText('board.retry');
        expect(await screen.findByText('board.nothingWentOut')).toBeTruthy();
        fail = false;
        fireEvent.click(retry);
        expect(await screen.findByTestId('balance')).toBeTruthy();
    });

    it('does not invent a balance without bank accounts', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url.includes('projection') ? { accounts: [], projection: [] } : [])));
        show();
        expect(await screen.findByText('board.noAccounts')).toBeTruthy();
        expect(screen.queryByTestId('balance')).toBeNull();
    });
});
