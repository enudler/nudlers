/** Where themes differ in layout, not only in tokens. This is the only reader of `theme.layout`. */
import type React from 'react';
import { useTheme } from '@mui/material/styles';
import type { LayoutVariant } from '../../styles/themes';
import BoardSummary from '../summary/BoardSummary';
import PhoneTabBar from '../PhoneTabBar';
import { BoardSample, ClassicSample } from '../design/SummarySamples';
import BoardForecast, { type ForecastBodyProps } from '../board/BoardForecast';
import AccountRow from '../board/AccountRow';
import BudgetLine, { type BudgetLineProps } from '../board/BudgetLine';
import type { AccountCardProps } from '../AccountCard';
import TransactionRow, { type TransactionRowProps } from '../board/TransactionRow';
import PlainHeader from '../board/PlainHeader';
import type { PageHeaderProps } from '../PageHeader';

export interface SummaryHeadProps {
    period: { startDate: string; endDate: string; billingCycle?: string };
    refreshKey: number;
    onOpenView: (view: 'accounts' | 'projection' | 'dashboard') => void;
    /** The title and period controls, placed where the layout wants them. */
    header?: React.ReactNode;
}

export interface PhoneNavProps {
    currentView: string;
    onViewChange: (view: 'summary' | 'dashboard' | 'breakdown' | 'projection') => void;
    onMore: () => void;
}

export interface LayoutParts {
    /** Shown above the summary's own sections. */
    SummaryHead: React.ComponentType<SummaryHeadProps> | null;
    showRecentTransactions: boolean;
    /** The summary with made-up data, for /design. */
    Sample: React.ComponentType;
    PhoneNav: React.ComponentType<PhoneNavProps> | null;
    /** Replacements for parts whose shape differs; null keeps the screen's own. */
    ForecastBody: React.ComponentType<ForecastBodyProps> | null;
    AccountRow: React.ComponentType<AccountCardProps> | null;
    BudgetLine: React.ComponentType<BudgetLineProps> | null;
    PageHeader: React.ComponentType<PageHeaderProps> | null;
    TransactionRow: React.ComponentType<TransactionRowProps> | null;
}

export const LAYOUTS: Record<LayoutVariant, LayoutParts> = {
    classic: { SummaryHead: null, showRecentTransactions: true, Sample: ClassicSample, PhoneNav: null, ForecastBody: null, AccountRow: null, BudgetLine: null, PageHeader: null, TransactionRow: null },
    board: { SummaryHead: BoardSummary, showRecentTransactions: false, Sample: BoardSample, PhoneNav: PhoneTabBar, ForecastBody: BoardForecast, AccountRow, BudgetLine, PageHeader: PlainHeader, TransactionRow },
};

export const useLayoutParts = (): LayoutParts => LAYOUTS[useTheme().layout ?? 'classic'];
