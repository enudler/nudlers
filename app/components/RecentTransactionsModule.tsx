import React, { useState, useEffect, useCallback } from 'react';
import { Box, Typography, CircularProgress, useTheme } from '@mui/material';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import TransactionsTable, { Transaction } from './CategoryDashboard/components/TransactionsTable';
import { useDateSelection } from '../context/DateSelectionContext';
import { logger } from '../utils/client-logger';
import { useTranslation } from 'react-i18next';

const PAGE_SIZE = 50;

const RecentTransactionsModule: React.FC = () => {
    const theme = useTheme();
    const { t } = useTranslation('misc');
    const {
        startDate,
        endDate,
        billingCycle
    } = useDateSelection();

    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [page, setPage] = useState(0);
    const [hasMore, setHasMore] = useState(true);
    // Incrementing request id — responses from superseded fetches are ignored
    const requestIdRef = React.useRef(0);

    const fetchRecentTransactions = useCallback(async (isLoadMore: boolean = false) => {
        const requestId = ++requestIdRef.current;
        if (!isLoadMore) {
            setLoading(true);
            setPage(0);
        } else {
            setLoadingMore(true);
        }

        try {
            const currentPage = isLoadMore ? page + 1 : 0;
            const params = new URLSearchParams();
            if (billingCycle) {
                params.set('billingCycle', billingCycle);
            } else if (startDate && endDate) {
                params.set('startDate', startDate);
                params.set('endDate', endDate);
            }
            params.set('limit', PAGE_SIZE.toString());
            params.set('offset', (currentPage * PAGE_SIZE).toString());

            const response = await fetch(`/api/transactions?${params.toString()}`);
            if (!response.ok) throw new Error('Failed to fetch transactions');
            const data = await response.json();
            if (requestId !== requestIdRef.current) return; // stale response — a newer fetch is in flight

            if (isLoadMore) {
                setTransactions(prev => [...prev, ...data]);
                setPage(currentPage);
            } else {
                setTransactions(data);
            }

            setHasMore(data.length === PAGE_SIZE);
        } catch (error) {
            logger.error('Error fetching recent transactions', error as Error);
        } finally {
            if (requestId === requestIdRef.current) {
                setLoading(false);
                setLoadingMore(false);
            }
        }
    }, [billingCycle, startDate, endDate, page]);

    useEffect(() => {
        if (!billingCycle && !(startDate && endDate)) return;
        queueMicrotask(() => fetchRecentTransactions(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchRecentTransactions intentionally excluded; it depends on page which would loop
    }, [billingCycle, startDate, endDate]);

    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
        const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
        if (scrollHeight - scrollTop <= clientHeight + 100 && !loading && !loadingMore && hasMore) {
            fetchRecentTransactions(true);
        }
    };

    return (
        <Box className="n-panel" sx={{
            height: '100%',
            background: 'var(--n-fill-48)',
            backdropFilter: 'blur(8px)',
            borderRadius: '20px',
            border: `1px solid ${theme.palette.divider}`,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
        }}>
            <Box sx={{
                p: 1.2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: `1px solid ${theme.palette.divider}`,
                bgcolor: 'var(--n-fill-237)',
            }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <ReceiptLongIcon sx={{ color: 'primary.main', fontSize: 20 }} />
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, fontSize: 'max(var(--n-font-min, 0px), 0.8rem)' }}>{t('recentTransactions.title')}</Typography>
                </Box>
                {transactions.length > 0 && (
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>
                        {t('recentTransactions.itemsCount', { count: transactions.length })}
                    </Typography>
                )}
            </Box>
            <Box
                onScroll={handleScroll}
                sx={{
                    flexGrow: 1,
                    overflowY: 'auto',
                    maxHeight: '480px',
                    '&::-webkit-scrollbar': { width: '6px' },
                    '&::-webkit-scrollbar-track': { background: 'transparent' },
                    '&::-webkit-scrollbar-thumb': {
                        background: 'var(--n-fill-201)',
                        borderRadius: '10px'
                    },
                    '&:hover::-webkit-scrollbar-thumb': {
                        background: 'var(--n-fill-238)'
                    }
                }}>
                {loading && page === 0 ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', p: 4 }}>
                        <CircularProgress size={24} />
                    </Box>
                ) : transactions.length === 0 ? (
                    <Box sx={{ p: 4, textAlign: 'center', color: 'text.secondary' }}>
                        <Typography variant="body2">{t('recentTransactions.empty')}</Typography>
                    </Box>
                ) : (
                    <>
                        <TransactionsTable
                            transactions={transactions}
                            groupByDate={true}
                            disableWrapper={true}
                            hideActions={false}
                            hideInstallmentsColumn={true}
                            onUpdate={async (t, updates) => {
                                try {
                                    const response = await fetch(`/api/transactions/${t.identifier}|${t.vendor}`, {
                                        method: 'PUT',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify(updates),
                                    });
                                    if (response.ok) {
                                        setTransactions(prev => prev.map(item =>
                                            item.identifier === t.identifier && item.vendor === t.vendor
                                                ? { ...item, ...updates }
                                                : item
                                        ));
                                    }
                                } catch (error) {
                                    logger.error('Error updating transaction in module', error as Error);
                                }
                            }}
                        />
                        {loadingMore && (
                            <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
                                <CircularProgress size={20} />
                            </Box>
                        )}
                        {!hasMore && transactions.length > PAGE_SIZE && (
                            <Box sx={{ p: 2, textAlign: 'center' }}>
                                <Typography variant="caption" sx={{
                                    color: "text.secondary"
                                }}>
                                    {t('recentTransactions.endOfList')}
                                </Typography>
                            </Box>
                        )}
                    </>
                )}
            </Box>
        </Box>
    );
};

export default RecentTransactionsModule;
