// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import DepartureBoard, { BOARD_COLUMNS } from '../components/summary/DepartureBoard';
import PhoneTabBar, { ITEMS } from '../components/PhoneTabBar';
import BudgetLine from '../components/board/BudgetLine';
import WentOutList from '../components/summary/WentOutList';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../context/LocaleContext', () => ({ useLocale: () => ({ locale: 'he', direction: 'rtl' }) }));
afterEach(cleanup);

describe('board grid', () => {
    // jsdom lays out no grid, so the template itself is checked
    it('is in px: em would follow each row\'s font size and leave the name no width', () => {
        for (const template of Object.values(BOARD_COLUMNS)) {
            expect(template).not.toMatch(/\d(em|rem)\b/);
            expect(template).toContain('minmax(0, 1fr)');
        }
        expect(BOARD_COLUMNS.wide).toBe('120px 72px minmax(0, 1fr) 130px 150px');
    });

    it('writes the weekday without "יום"', () => {
        render(<DepartureBoard rows={[{ date: '2030-01-07', name: 'made up', amount: -10, kind: 'recurring', remainsAfter: 5, isNext: true }]} />);
        expect(document.body.textContent).not.toContain('יום');
        expect(screen.getByText('made up')).toBeTruthy();
    });
});

/** jsdom has no container queries, so apply the emitted rules of an element's class for a board width. */
function gridAt(element: Element, width: number) {
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('');
    const resolved = { template: '', gap: '' };
    for (const [, min, selector, body] of css.matchAll(/(?:@container \(min-width: ?(\d+)px\) ?\{)?([^{}@]+)\{([^{}]*)\}/g)) {
        if (Number(min ?? 0) > width || ![...element.classList].some((c) => selector.trim() === `.${c}`)) continue;
        resolved.template = /grid-template-columns:([^;]+)/.exec(body)?.[1] ?? resolved.template;
        resolved.gap = /column-gap:([^;]+)/.exec(body)?.[1] ?? resolved.gap;
    }
    return resolved;
}

describe('board heading and rows', () => {
    const rows = [true, false].map((isNext) => ({ date: '2030-01-07', name: 'made up', amount: -10, kind: 'recurring' as const, remainsAfter: 5, isNext }));
    const { narrow, mid, wide } = BOARD_COLUMNS;

    it.each([
        { action: false, width: 360, template: narrow, gap: '12px' },
        { action: false, width: 800, template: mid, gap: '20px' },
        { action: false, width: 860, template: wide, gap: '20px' },
        { action: false, width: 1100, template: wide, gap: '20px' },
        { action: true, width: 660, template: narrow, gap: '12px' },
        { action: true, width: 860, template: `${mid} 44px`, gap: '20px' },
        { action: true, width: 920, template: `${wide} 44px`, gap: '20px' },
    ])('share template and gap at $width px (action: $action)', ({ action, width, template, gap }) => {
        render(<DepartureBoard rows={rows} action={action ? () => null : undefined} />);
        for (const row of screen.getAllByRole('row')) expect(gridAt(row, width)).toEqual({ template, gap });
    });
});

describe('amount column', () => {
    it('is as wide as the longest amount of its list', () => {
        render(<WentOutList rows={[{ date: '2030-01-07', name: 'made up', price: -5 }, { date: '2030-01-07', name: 'other', price: -1234.5 }]} />);
        expect(screen.getByRole('list').style.getPropertyValue('--n-longest')).toBe('"−1,234.50"');
    });
});

describe('phone tab bar', () => {
    const menu = fs.readFileSync(path.resolve(__dirname, '../components/menu.tsx'), 'utf8');

    it.each(ITEMS)('$label opens the view the side menu opens', ({ view, label }) => {
        const match = new RegExp(`label: t\\('${label.replace('.', '\\.')}'\\)[^\\n]*?view: '(\\w+)'`).exec(menu);
        expect(match?.[1]).toBe(view);
    });

    it('passes the view on', () => {
        const onViewChange = vi.fn();
        render(<PhoneTabBar currentView="summary" onViewChange={onViewChange} onMore={() => { }} />);
        fireEvent.click(screen.getByText('view.transactions'));
        expect(onViewChange).toHaveBeenCalledWith('dashboard');
    });
});

describe('budget line', () => {
    it.each([[1368, 1200, 'budget.overLabel'], [900, 1000, 'budget.nearLimit']])('says in words that %i of %i is over or near', (spent, limit, word) => {
        render(<BudgetLine category="made up" spent={spent} limit={limit} onEdit={() => { }} onView={() => { }} />);
        expect(screen.getByText(word)).toBeTruthy();
    });
});
