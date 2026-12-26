/** Where themes differ in layout, not only in tokens. This is the only reader of `theme.layout`. */
import type React from 'react';
import { useTheme } from '@mui/material/styles';
import type { LayoutVariant } from '../../styles/themes';
import BoardSummary from '../summary/BoardSummary';
import PhoneTabBar from '../PhoneTabBar';
import { BoardSample, ClassicSample } from '../design/SummarySamples';

export interface SummaryHeadProps {
    period: { startDate: string; endDate: string; billingCycle?: string };
    refreshKey: number;
    onOpenView: (view: 'accounts' | 'projection' | 'budget') => void;
}

export interface PhoneNavProps {
    currentView: string;
    onViewChange: (view: 'summary' | 'budget' | 'breakdown' | 'projection') => void;
    onMore: () => void;
}

export interface LayoutParts {
    /** Shown above the summary's own sections. */
    SummaryHead: React.ComponentType<SummaryHeadProps> | null;
    showRecentTransactions: boolean;
    /** The summary with made-up data, for /design. */
    Sample: React.ComponentType;
    PhoneNav: React.ComponentType<PhoneNavProps> | null;
}

export const LAYOUTS: Record<LayoutVariant, LayoutParts> = {
    classic: { SummaryHead: null, showRecentTransactions: true, Sample: ClassicSample, PhoneNav: null },
    board: { SummaryHead: BoardSummary, showRecentTransactions: false, Sample: BoardSample, PhoneNav: PhoneTabBar },
};

export const useLayoutParts = (): LayoutParts => LAYOUTS[useTheme().layout ?? 'classic'];
