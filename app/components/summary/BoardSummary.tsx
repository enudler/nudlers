import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../context/LocaleContext';
import { buildBoard, type Board } from '../../utils/board';
import { logger } from '../../utils/client-logger';
import DepartureBoard from './DepartureBoard';
import WentOutList, { type SpentRow } from './WentOutList';
import TopCategories, { type CategoryTotal } from './TopCategories';
import { Balance } from './format';
import type { SummaryHeadProps } from '../layouts/registry';

const SHOWN = 6;

type Load<T> = { status: 'loading' | 'error'; data?: undefined } | { status: 'ready'; data: T };

/** Loads one URL. A response for an earlier request never overwrites a later one. */
function useJson<T>(url: string | null, refreshKey: number): [Load<T>, () => void] {
    const [state, setState] = useState<Load<T>>({ status: 'loading' });
    const latest = useRef(0);
    const load = useCallback(async () => {
        if (!url) return;
        const id = ++latest.current;
        setState({ status: 'loading' });
        try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = (await response.json()) as T;
            if (id === latest.current) setState({ status: 'ready', data });
        } catch (error) {
            logger.error('Summary board request failed', error as Error);
            if (id === latest.current) setState({ status: 'error' });
        }
    }, [url]);
    useEffect(() => {
        queueMicrotask(load);
        window.addEventListener('dataRefresh', load);
        return () => window.removeEventListener('dataRefresh', load);
    }, [load, refreshKey]);
    return [state, load];
}

const Failed: React.FC<{ onRetry: () => void }> = ({ onRetry }) => {
    const { t } = useTranslation('views');
    return (
        <Box role="alert" sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', paddingBlock: 2, color: 'error.main' }}>
            <ErrorOutlineIcon />
            <span>{t('board.failed')}</span>
            <Button variant="outlined" onClick={onRetry}>{t('board.retry')}</Button>
        </Box>
    );
};

const Placeholder: React.FC<{ rows: number }> = ({ rows }) => {
    const { t } = useTranslation('views');
    return (
        <Box role="status" aria-label={t('board.loading')}>
            {Array.from({ length: rows }, (_, i) => (
                <Box key={i} sx={{ height: 56, backgroundColor: 'var(--n-bg-surface)', borderBottom: '1px solid', borderColor: 'divider' }} />
            ))}
        </Box>
    );
};

export const BoardHead: React.FC<{ board: Board; onOpenView: SummaryHeadProps['onOpenView'] }> = ({ board, onOpenView }) => {
    const { t } = useTranslation('views');
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    const [all, setAll] = useState(false);

    if (!board.accountCount) {
        return (
            <Box sx={{ paddingBlock: 3 }}>
                <Typography sx={{ mb: 1 }}>{t('board.noAccounts')}</Typography>
                <Button variant="outlined" onClick={() => onOpenView('accounts')}>{t('board.openAccounts')}</Button>
            </Box>
        );
    }
    const rows = all ? board.rows : board.rows.slice(0, SHOWN);
    const remaining = rows.length ? rows[rows.length - 1].remainsAfter : board.balance;
    return (
        <>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '8px 40px', paddingBlock: '16px', paddingInline: 'var(--n-edge, 16px)', borderBottom: '1px solid', borderColor: 'divider' }}>
                <Box>
                    <Typography color="text.secondary">{t('board.balance')}</Typography>
                    <Box className="n-figure" data-testid="balance" sx={{ fontSize: { xs: '68px', md: '116px' }, lineHeight: 1 }}>
                        <Balance symbol="₪" value={board.balance} localeTag={tag} overdrawn={t('board.overdrawn')} />
                    </Box>
                </Box>
                <Box>
                    <Typography color="text.secondary">{t('board.after')}</Typography>
                    <Box className="n-figure" data-testid="remaining" sx={{ fontSize: { xs: '34px', md: '48px' }, lineHeight: 1.1 }}>
                        <Balance symbol="₪" value={remaining} localeTag={tag} overdrawn={t('board.overdrawn')} />
                    </Box>
                </Box>
            </Box>
            {rows.length ? <DepartureBoard rows={rows} /> : <Typography sx={{ paddingBlock: 3 }}>{t('board.noEvents')}</Typography>}
            {board.rows.length > SHOWN && (
                <Button onClick={() => setAll(!all)}>{all ? t('board.showLess') : t('board.showAll', { count: board.rows.length })}</Button>
            )}
        </>
    );
};

const heading = { fontSize: '20px', fontWeight: 700, borderBottom: '1px solid', borderColor: 'divider', paddingBlock: '8px', paddingInline: 'var(--n-edge, 16px)' } as const;
const body = { paddingInline: 'var(--n-edge, 16px)' } as const;

const BoardSummary: React.FC<SummaryHeadProps> = ({ period, refreshKey, onOpenView, header }) => {
    const { t } = useTranslation('views');
    const query = new URLSearchParams(period.billingCycle
        ? { billingCycle: period.billingCycle }
        : { startDate: period.startDate, endDate: period.endDate }).toString();
    const ready = Boolean(period.billingCycle || (period.startDate && period.endDate));

    const [projection, retryProjection] = useJson<Parameters<typeof buildBoard>[0]>('/api/reports/projection', refreshKey);
    const [spent, retrySpent] = useJson<(SpentRow & { price: number | string })[]>(
        ready ? `/api/transactions?${query}&sortBy=date&sortOrder=desc&limit=100` : null, refreshKey);
    const [categories, retryCategories] = useJson<unknown>(
        ready ? `/api/reports/monthly-summary?${query}&groupBy=category&sortBy=total&sortOrder=asc&limit=6` : null, refreshKey);

    const now = new Date().toISOString();
    const wentOut = (spent.data ?? [])
        .map((tx) => ({ ...tx, price: Number(tx.price) }))
        .filter((tx) => tx.price < 0 && tx.date.slice(0, 10) <= now.slice(0, 10))
        .slice(0, 8);
    const raw = categories.data as { name?: string; category?: string; total?: number | string; card_expenses?: number | string }[] | { items?: unknown[] } | undefined;
    const list = (Array.isArray(raw) ? raw : (raw?.items ?? [])) as { name?: string; category?: string; total?: number | string }[];
    const top: CategoryTotal[] = list
        .map((c) => ({ name: c.category ?? c.name ?? '', total: Number(c.total ?? 0) }))
        .filter((c) => c.total < 0)
        .slice(0, 6);

    return (
        <Box sx={{ mb: 4 }}>
            {projection.status === 'loading' && <Placeholder rows={4} />}
            {projection.status === 'error' && <Failed onRetry={retryProjection} />}
            {projection.status === 'ready' && <BoardHead board={buildBoard(projection.data)} onOpenView={onOpenView} />}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1, paddingBlock: '4px', paddingInline: 'var(--n-edge, 16px)' }}>
                <Typography variant="caption" color="text.secondary">{t('board.note')}</Typography>
                <Button onClick={() => onOpenView('projection')}>{t('board.openForecast')}</Button>
            </Box>

            {/* the period drives what follows, not the balance or the board */}
            {header}

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 3fr) minmax(0, 2fr)' }, gap: '32px', mt: 3 }}>
                <Box component="section">
                    <Box component="h2" sx={heading}>{t('board.wentOut')}</Box>
                    <Box sx={body}>
                    {spent.status === 'loading' && <Placeholder rows={3} />}
                    {spent.status === 'error' && <Failed onRetry={retrySpent} />}
                    {spent.status === 'ready' && <WentOutList rows={wentOut} />}
                    <Button onClick={() => onOpenView('dashboard')}>{t('board.allTransactions')}</Button>
                    </Box>
                </Box>
                <Box component="section" sx={{ display: { xs: 'none', md: 'block' } }}>
                    <Box component="h2" sx={heading}>{t('board.categories')}</Box>
                    <Box sx={body}>
                    {categories.status === 'loading' && <Placeholder rows={3} />}
                    {categories.status === 'error' && <Failed onRetry={retryCategories} />}
                    {categories.status === 'ready' && <TopCategories categories={top} />}
                    </Box>
                </Box>
            </Box>
        </Box>
    );
};

export default BoardSummary;
