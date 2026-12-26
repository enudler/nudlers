import React, { useState, useEffect } from 'react';
import { logger } from '../utils/client-logger';
import CircularProgress from '@mui/material/CircularProgress';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import { useSnackbar } from './hooks/useSnackbar';
import SnackbarFeedback from './SnackbarFeedback';

import RepeatIcon from '@mui/icons-material/Repeat';
import CreditScoreIcon from '@mui/icons-material/CreditScore';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import EditIcon from '@mui/icons-material/Edit';
import BlockIcon from '@mui/icons-material/Block';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import DeleteIcon from '@mui/icons-material/Delete';
import IconButton from '@mui/material/IconButton';

import { fetchCategories } from './CategoryDashboard/utils/categoryUtils';
import CategoryAutocomplete from './CategoryAutocomplete';
import AccountDisplay from './AccountDisplay';
import Table from './Table';
import PageHeader from './PageHeader';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../context/LocaleContext';

interface Installment {
    name: string;
    price: number;
    original_amount: number | null;
    original_currency: string | null;
    category: string | null;
    vendor: string;
    account_number: string | null;
    current_installment: number;
    total_installments: number;
    last_charge_date: string;
    last_billing_date: string | null;
    next_payment_date: string | null;
    last_payment_date: string;
    status: 'active' | 'completed';
    transaction_type?: string | null;
    bank_nickname?: string | null;
    bank_account_display?: string | null;
}

interface RecurringTransaction {
    name: string;
    price: number;
    category: string | null;
    vendor: string;
    account_number: string | null;
    month_count: number;
    last_charge_date: string;
    last_billing_date: string | null;
    months: string[];
    frequency: 'monthly' | 'bi-monthly';
    next_payment_date: string;
    occurrences: Array<{ date: string; amount: number }>;
    transaction_type?: string | null;
    bank_nickname?: string | null;
    bank_account_display?: string | null;
}

interface Exclusion {
    id: number;
    name: string;
    account_number: string | null;
    created_at: string;
    vendor?: string;
    bank_nickname?: string | null;
    bank_account_display?: string | null;
    transaction_type?: string | null;
}

const formatNumber = (num: number): string => {
    return new Intl.NumberFormat('he-IL').format(Math.round(Math.abs(num)));
};

const RecurringPaymentsView: React.FC = () => {
    const { t } = useTranslation('views');
    const { locale } = useLocale();
    const dateLocale = locale === 'he' ? 'he-IL' : 'en-US';

    const formatDate = (dateStr: string): string => {
        const date = new Date(dateStr);
        return date.toLocaleDateString(dateLocale, {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
        });
    };

    const [loading, setLoading] = useState(true);
    const [installments, setInstallments] = useState<Installment[]>([]);
    const [recurring, setRecurring] = useState<RecurringTransaction[]>([]);
    const [exclusions, setExclusions] = useState<Exclusion[]>([]);
    const [activeTab, setActiveTab] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

    const [installmentSortBy, setInstallmentSortBy] = useState<'status' | 'amount' | 'next_payment_date' | 'name'>('status');
    const [installmentSortOrder, setInstallmentSortOrder] = useState<'asc' | 'desc'>('desc');
    const [recurringSortBy, setRecurringSortBy] = useState<'amount' | 'month_count' | 'name' | 'last_charge_date'>('amount');
    const [recurringSortOrder, setRecurringSortOrder] = useState<'asc' | 'desc'>('desc');

    const PAGE_SIZE = 25;
    const installmentPageRef = React.useRef(0);
    const recurringPageRef = React.useRef(0);
    const [hasMoreInstallments, setHasMoreInstallments] = useState(true);
    const [hasMoreRecurring, setHasMoreRecurring] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [totalInstallments, setTotalInstallments] = useState(0);
    const [totalRecurring, setTotalRecurring] = useState(0);
    const [totalExclusions, setTotalExclusions] = useState<number | null>(null);

    const [activeInstallmentsCount, setActiveInstallmentsCount] = useState(0);
    const [activeInstallmentsAmount, setActiveInstallmentsAmount] = useState(0);

    const [categories, setCategories] = useState<string[]>([]);
    const [editingItem, setEditingItem] = useState<{ type: 'installment' | 'recurring', index: number, item: Installment | RecurringTransaction } | null>(null);
    const [editCategory, setEditCategory] = useState('');
    const { snackbar, showSnackbar, hideSnackbar } = useSnackbar();

    const theme = useTheme();

    useEffect(() => {
        const loadCategories = async () => {
            try {
                const cats = await fetchCategories();
                setCategories(cats);
            } catch (err) {
                logger.error('Failed to load categories', err as Error);
            }
        };
        loadCategories();
    }, []);

    const fetchData = async (isLoadMore = false) => {
        try {
            if (!isLoadMore) {
                setLoading(true);
                if (activeTab === 0) {
                    installmentPageRef.current = 0;
                    setInstallments([]);
                } else {
                    recurringPageRef.current = 0;
                    setRecurring([]);
                }
            } else {
                setLoadingMore(true);
            }

            setError(null);

            if (activeTab === 2) {
                const response = await fetch('/api/reports/non-recurring-exclusions');
                if (!response.ok) throw new Error('Failed to fetch exclusions');
                const data = await response.json();
                setExclusions(data.exclusions || []);
                setTotalExclusions(data.total || 0);
                return;
            }

            const type = activeTab === 0 ? 'installments' : 'recurring';
            const sortBy = activeTab === 0 ? installmentSortBy : recurringSortBy;
            const sortOrder = activeTab === 0 ? installmentSortOrder : recurringSortOrder;
            const currentPage = isLoadMore
                ? (activeTab === 0 ? installmentPageRef.current + 1 : recurringPageRef.current + 1)
                : 0;
            const offset = currentPage * PAGE_SIZE;

            const params = new URLSearchParams({
                type,
                sortBy,
                sortOrder,
                limit: String(PAGE_SIZE),
                offset: String(offset),
            });

            const response = await fetch(`/api/reports/recurring-payments?${params}`);
            if (!response.ok) throw new Error('Failed to fetch recurring payments');
            const data = await response.json();

            if (activeTab === 0) {
                const newItems = data.installments || [];
                if (isLoadMore) {
                    setInstallments(prev => [...prev, ...newItems]);
                    installmentPageRef.current = currentPage;
                } else {
                    setInstallments(newItems);
                }
                setTotalInstallments(data.pagination?.totalInstallments || 0);
                setHasMoreInstallments(newItems.length === PAGE_SIZE);
                setActiveInstallmentsCount(data.summary?.activeInstallmentsCount || 0);
                setActiveInstallmentsAmount(data.summary?.activeInstallmentsAmount || 0);
            } else {
                const newItems = data.recurring || [];
                if (isLoadMore) {
                    setRecurring(prev => [...prev, ...newItems]);
                    recurringPageRef.current = currentPage;
                } else {
                    setRecurring(newItems);
                }
                setTotalRecurring(data.pagination?.totalRecurring || 0);
                setHasMoreRecurring(newItems.length === PAGE_SIZE);
            }
        } catch (err) {
            logger.error('Error fetching recurring payments', err as Error);
            setError(err instanceof Error ? err.message : t('recurring.errorGeneric'));
        } finally {
            setLoading(false);
            setLoadingMore(false);
        }
    };

    useEffect(() => {
        queueMicrotask(() => fetchData(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchData is stable; including it would cause re-runs when refs change
    }, [activeTab, installmentSortBy, installmentSortOrder, recurringSortBy, recurringSortOrder]);

    const handleTabChange = (event: React.SyntheticEvent, newValue: number) => {
        setActiveTab(newValue);
    };

    const toggleRow = (id: string) => {
        const newExpanded = new Set(expandedRows);
        if (newExpanded.has(id)) {
            newExpanded.delete(id);
        } else {
            newExpanded.add(id);
        }
        setExpandedRows(newExpanded);
    };

    const handleRecurringSort = (field: string) => {
        const sortField: typeof recurringSortBy = field === 'price' ? 'amount' : (field as typeof recurringSortBy);
        if (recurringSortBy === sortField) {
            setRecurringSortOrder(recurringSortOrder === 'desc' ? 'asc' : 'desc');
        } else {
            setRecurringSortBy(sortField);
            setRecurringSortOrder('desc');
        }
    };

    const handleInstallmentSort = (field: string) => {
        const sortField: typeof installmentSortBy = field === 'price' ? 'amount' : (field as typeof installmentSortBy);
        if (installmentSortBy === sortField) {
            setInstallmentSortOrder(installmentSortOrder === 'desc' ? 'asc' : 'desc');
        } else {
            setInstallmentSortBy(sortField);
            setInstallmentSortOrder('desc');
        }
    };

    const renderAccountInfo = (item: Installment | RecurringTransaction | Exclusion) => {
        return <AccountDisplay transaction={item} premium={true} />;
    };

    const handleCategoryClick = (event: React.MouseEvent<HTMLElement>, item: Installment | RecurringTransaction, index: number, type: 'installment' | 'recurring') => {
        event.stopPropagation();
        setEditingItem({ type, index, item });
        setEditCategory(item.category || '');
    };

    const handleSaveCategory = async () => {
        if (!editingItem) return;
        try {
            const response = await fetch('/api/categories/update-by-description', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    description: editingItem.item.name,
                    newCategory: editCategory,
                    createRule: true
                }),
            });
            if (!response.ok) throw new Error('Failed to update category');
            const result = await response.json();
            if (editCategory && !categories.includes(editCategory)) {
                setCategories(prev => [...prev, editCategory].sort());
            }
            const updateItem = <T,>(item: T): T => ({ ...item, category: editCategory });
            if (editingItem.type === 'installment') {
                const newInstallments = [...installments];
                newInstallments[editingItem.index] = updateItem(newInstallments[editingItem.index]);
                setInstallments(newInstallments);
            } else {
                const newRecurring = [...recurring];
                newRecurring[editingItem.index] = updateItem(newRecurring[editingItem.index]);
                setRecurring(newRecurring);
            }
            const message = result.transactionsUpdated > 1
                ? t('recurring.snackbarTransactionsUpdated', { count: result.transactionsUpdated, name: editingItem.item.name, category: editCategory })
                : t('recurring.snackbarCategoryUpdated', { category: editCategory });
            showSnackbar(message, 'success');
            window.dispatchEvent(new CustomEvent('dataRefresh'));
        } catch (err) {
            logger.error('Error updating category', err as Error);
            showSnackbar(t('recurring.snackbarFailedUpdateCategory'), 'error');
        } finally {
            setEditingItem(null);
            setEditCategory('');
        }
    };

    const handleCancelCategory = () => {
        setEditingItem(null);
        setEditCategory('');
    };

    const handleMarkNotRecurring = async (item: RecurringTransaction) => {
        try {
            const response = await fetch('/api/reports/non-recurring-exclusions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: item.name,
                    account_number: item.account_number
                }),
            });
            if (!response.ok) throw new Error('Failed to mark as non-recurring');
            showSnackbar(t('recurring.snackbarMarkedNonRecurring', { name: item.name }), 'success');
            fetchData(false);
            window.dispatchEvent(new CustomEvent('dataRefresh'));
        } catch (err) {
            logger.error('Error marking as non-recurring', err as Error);
            showSnackbar(t('recurring.snackbarFailedMarkNonRecurring'), 'error');
        }
    };

    const handleRestoreExclusion = async (item: Exclusion) => {
        try {
            const response = await fetch('/api/reports/non-recurring-exclusions', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: item.name,
                    account_number: item.account_number
                }),
            });
            if (!response.ok) throw new Error('Failed to restore payment');
            showSnackbar(t('recurring.snackbarRestored', { name: item.name }), 'success');
            fetchData(false);
            window.dispatchEvent(new CustomEvent('dataRefresh'));
        } catch (err) {
            logger.error('Error restoring exclusion', err as Error);
            showSnackbar(t('recurring.snackbarFailedRestore'), 'error');
        }
    };

    return (
        <Box sx={{
            padding: { xs: '12px 8px', sm: '16px 12px', md: '24px 16px' },
            maxWidth: '1440px',
            margin: '0 auto',
            position: 'relative',
            zIndex: 1
        }}>
            <PageHeader
                title={t('recurring.title')}
                description={t('recurring.description')}
                icon={<RepeatIcon sx={{ fontSize: '32px', color: 'var(--n-ink-47)' }} />}
            />
            <Box sx={{
                borderRadius: '32px',
                border: `1px solid ${theme.palette.divider}`,
                overflow: 'hidden',
                background: 'var(--n-fill-48)',
                backdropFilter: 'blur(20px)',
                boxShadow: 'var(--n-shadow-239)'
            }}>
                <Box sx={{ borderBottom: 1, borderColor: theme.palette.divider, px: 3, pt: 2 }}>
                    <Tabs
                        value={activeTab}
                        onChange={handleTabChange}
                        sx={{
                            '& .MuiTab-root': {
                                textTransform: 'none',
                                fontWeight: 700,
                                fontSize: '15px',
                                color: theme.palette.text.secondary,
                                minHeight: '48px',
                                '&.Mui-selected': { color: theme.palette.primary.main }
                            },
                            '& .MuiTabs-indicator': { backgroundColor: theme.palette.primary.main, height: '3px', borderRadius: '3px 3px 0 0' }
                        }}
                    >
                        <Tab label={t('recurring.tabInstallments', { count: totalInstallments || t('recurring.loadingPlaceholder') })} icon={<CreditScoreIcon sx={{ fontSize: '18px' }} />} iconPosition="start" />
                        <Tab label={t('recurring.tabRecurring', { count: totalRecurring || t('recurring.loadingPlaceholder') })} icon={<RepeatIcon sx={{ fontSize: '18px' }} />} iconPosition="start" />
                        <Tab label={t('recurring.tabHidden', { count: totalExclusions === null ? t('recurring.loadingPlaceholder') : totalExclusions })} icon={<VisibilityOffIcon sx={{ fontSize: '18px' }} />} iconPosition="start" />
                    </Tabs>
                </Box>

                <Box sx={{ p: { xs: 1, md: 3 } }}>
                    <Typography variant="body2" sx={{
                        mb: 3,
                        p: 2,
                        borderRadius: '16px',
                        bgcolor: 'var(--n-fill-240)',
                        border: `1px solid ${'var(--n-line-241)'}`,
                        color: 'text.secondary',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 2
                    }}>
                        <InfoOutlinedIcon sx={{ color: 'primary.main', fontSize: '20px' }} />
                        {activeTab === 0
                            ? t('recurring.infoInstallments')
                            : activeTab === 1
                                ? t('recurring.infoRecurring')
                                : t('recurring.infoHidden')
                        }
                    </Typography>
                    {error ? (
                        <Box sx={{ p: 4, textAlign: 'center', color: 'error.main' }}>{t('recurring.errorPrefix', { message: error })}</Box>
                    ) : (
                        <>
                            {activeTab === 0 && (
                                <Box sx={{
                                    display: 'flex',
                                    gap: 3,
                                    mb: 3,
                                    p: 2,
                                    borderRadius: 2,
                                    bgcolor: 'var(--n-fill-242)',
                                    border: `1px solid ${theme.palette.divider}`
                                }}>
                                    <Box sx={{ textAlign: 'center', flex: 1 }}>
                                        <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, letterSpacing: '0.05em' }}>
                                            {t('recurring.summaryActiveInstallments')}
                                        </Typography>
                                        <Typography variant="h5" sx={{ fontWeight: 800, color: theme.palette.primary.main }}>
                                            {activeInstallmentsCount}
                                        </Typography>
                                    </Box>
                                    <Box sx={{ width: '1px', bgcolor: 'divider' }} />
                                    <Box sx={{ textAlign: 'center', flex: 1 }}>
                                        <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, letterSpacing: '0.05em' }}>
                                            {t('recurring.summaryMonthlyTotal')}
                                        </Typography>
                                        <Typography variant="h5" sx={{ fontWeight: 800, color: theme.palette.success.main }}>
                                            ₪{formatNumber(activeInstallmentsAmount)}
                                        </Typography>
                                    </Box>
                                </Box>
                            )}

                            <Box
                                onScroll={(e) => {
                                    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
                                    if (scrollHeight - scrollTop <= clientHeight + 100) {
                                        const hasMore = activeTab === 0 ? hasMoreInstallments : hasMoreRecurring;
                                        if (hasMore && !loading && !loadingMore) {
                                            fetchData(true);
                                        }
                                    }
                                }}
                                sx={{
                                    maxHeight: '70vh',
                                    overflow: 'auto',
                                    borderRadius: '24px',
                                    '&::-webkit-scrollbar': { width: '8px' },
                                    '&::-webkit-scrollbar-track': { background: 'transparent' },
                                    '&::-webkit-scrollbar-thumb': {
                                        background: 'var(--n-fill-50)',
                                        borderRadius: '10px',
                                        border: '2px solid transparent',
                                        backgroundClip: 'content-box'
                                    },
                                    '&:hover::-webkit-scrollbar-thumb': {
                                        background: 'var(--n-fill-51)',
                                        backgroundClip: 'content-box'
                                    }
                                }}
                            >
                                {loading && !loadingMore ? (
                                    <Box sx={{ display: 'flex', justifyContent: 'center', p: 8 }}><CircularProgress /></Box>
                                ) : activeTab === 0 ? (
                                    <Table
                                        rows={installments}
                                        rowKey={(row) => `${row.name}-${row.current_installment}-${row.total_installments}`}
                                        emptyMessage={t('recurring.emptyInstallments')}
                                        onSort={handleInstallmentSort}
                                        sortField={installmentSortBy === 'amount' ? 'price' : installmentSortBy}
                                        sortDirection={installmentSortOrder}
                                        stickyHeader
                                        maxHeight="none"
                                        columns={[
                                            { id: 'name', label: t('recurring.columnDescription'), sortable: true, format: (val) => <span style={{ fontWeight: 600 }}>{val}</span> },
                                            { id: 'account', label: t('recurring.columnAccount'), format: (_, row) => renderAccountInfo(row) },
                                            {
                                                id: 'category',
                                                label: t('recurring.columnCategory'),
                                                format: (_, row: Installment,) => {
                                                    const index = installments.indexOf(row);
                                                    if (editingItem?.type === 'installment' && editingItem.index === index) {
                                                        return (
                                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                                <CategoryAutocomplete value={editCategory} onChange={setEditCategory} options={categories} autoFocus placeholder={t('recurring.categoryPlaceholder')} />
                                                                <CheckIcon fontSize="small" sx={{ cursor: 'pointer', color: 'success.main' }} onClick={handleSaveCategory} />
                                                                <CloseIcon fontSize="small" sx={{ cursor: 'pointer', color: 'error.main' }} onClick={handleCancelCategory} />
                                                            </Box>
                                                        );
                                                    }
                                                    return (
                                                        <Box
                                                            onClick={(e) => handleCategoryClick(e, row, index, 'installment')}
                                                            sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', bgcolor: theme.palette.primary.main, color: 'var(--n-ink-1)', px: 1, py: 0.5, borderRadius: 1.5, cursor: 'pointer', fontSize: 'max(var(--n-font-min, 0px), 12px)', fontWeight: 600 }}
                                                        >
                                                            {row.category || t('recurring.uncategorized')} <EditIcon sx={{ fontSize: 'max(var(--n-font-min, 0px), 12px)' }} />
                                                        </Box>
                                                    );
                                                }
                                            },
                                            {
                                                id: 'progress',
                                                label: t('recurring.columnProgress'),
                                                align: 'center',
                                                format: (_, row) => {
                                                    const progressPercent = Math.round((row.current_installment / row.total_installments) * 100);
                                                    return (
                                                        <Tooltip title={t('recurring.tooltipProgress', { current: row.current_installment, total: row.total_installments })}>
                                                            <Box>
                                                                <Typography variant="caption" sx={{ fontWeight: 600 }}>{row.current_installment}/{row.total_installments}</Typography>
                                                                <Box sx={{ width: '60px', height: '6px', bgcolor: 'action.hover', borderRadius: 3, mx: 'auto', mt: 0.5, overflow: 'hidden' }}>
                                                                    <Box sx={{ width: `${progressPercent}%`, height: '100%', bgcolor: row.status === 'completed' ? 'success.main' : 'primary.main' }} />
                                                                </Box>
                                                            </Box>
                                                        </Tooltip>
                                                    );
                                                }
                                            },
                                            { id: 'price', label: t('recurring.columnMonthly'), align: 'right', sortable: true, format: (val) => <span style={{ fontWeight: 700, color: theme.palette.primary.main }}>₪{formatNumber(val)}</span> },
                                            { id: 'next_payment_date', label: t('recurring.columnNext'), align: 'center', sortable: true, format: (val) => val ? formatDate(val) : t('recurring.completed') },
                                            { id: 'status', label: t('recurring.columnStatus'), align: 'center', sortable: true, format: (val) => <Chip label={val === 'completed' ? t('recurring.statusCompleted') : t('recurring.statusActive')} size="small" color={val === 'completed' ? 'success' : 'primary'} sx={{ fontWeight: 600, borderRadius: '8px' }} /> }
                                        ]}
                                        mobileCardRenderer={(row) => {
                                            const index = installments.indexOf(row);
                                            const isEditing = editingItem?.type === 'installment' && editingItem.index === index;
                                            return (
                                                <Box>
                                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                                                        <Typography variant="subtitle2" sx={{
                                                            fontWeight: 700
                                                        }}>{row.name}</Typography>
                                                        <Typography variant="subtitle2" sx={{ fontWeight: 800, color: theme.palette.primary.main }}>
                                                            ₪{formatNumber(row.price)}
                                                        </Typography>
                                                    </Box>
                                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                                                        <Box sx={{ flex: 1 }}>
                                                            {isEditing ? (
                                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', mt: 1 }}>
                                                                    <CategoryAutocomplete value={editCategory} onChange={setEditCategory} options={categories} autoFocus placeholder={t('recurring.categoryPlaceholder')} />
                                                                    <CheckIcon fontSize="small" sx={{ cursor: 'pointer', color: 'success.main' }} onClick={(e) => { e.stopPropagation(); handleSaveCategory(); }} />
                                                                    <CloseIcon fontSize="small" sx={{ cursor: 'pointer', color: 'error.main' }} onClick={(e) => { e.stopPropagation(); handleCancelCategory(); }} />
                                                                </Box>
                                                            ) : (
                                                                <Box
                                                                    onClick={(e) => handleCategoryClick(e, row, index, 'installment')}
                                                                    sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', bgcolor: theme.palette.primary.main, color: 'var(--n-ink-1)', px: 1, py: 0.5, borderRadius: 1.5, cursor: 'pointer', fontSize: 'max(var(--n-font-min, 0px), 10px)', fontWeight: 600 }}
                                                                >
                                                                    {row.category || t('recurring.uncategorized')} <EditIcon sx={{ fontSize: 'max(var(--n-font-min, 0px), 10px)' }} />
                                                                </Box>
                                                            )}
                                                        </Box>
                                                        <Box className="n-figure n-amount" sx={{ textAlign: 'right' }}>
                                                            <Typography
                                                                variant="caption"
                                                                sx={{
                                                                    color: "text.secondary",
                                                                    display: "block"
                                                                }}>
                                                                {row.current_installment}/{row.total_installments}
                                                            </Typography>
                                                            <Typography variant="caption" sx={{
                                                                color: "text.secondary"
                                                            }}>
                                                                {row.next_payment_date ? formatDate(row.next_payment_date) : t('recurring.completed')}
                                                            </Typography>
                                                        </Box>
                                                    </Box>
                                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                            {renderAccountInfo(row)}
                                                            <Chip
                                                                label={row.status === 'completed' ? t('recurring.statusCompleted') : t('recurring.statusActive')}
                                                                size="small"
                                                                color={row.status === 'completed' ? 'success' : 'primary'}
                                                                sx={{ height: 20, fontSize: 'max(var(--n-font-min, 0px), 10px)', borderRadius: '4px' }}
                                                            />
                                                        </Box>
                                                        {!isEditing && (
                                                            <IconButton
                                                                size="small"
                                                                onClick={(e) => handleCategoryClick(e, row, index, 'installment')}
                                                                sx={{ color: 'primary.main', p: 0.5 }}
                                                            >
                                                                <EditIcon fontSize="small" />
                                                            </IconButton>
                                                        )}
                                                    </Box>
                                                </Box>
                                            );
                                        }}
                                    />
                                ) : activeTab === 1 ? (
                                    <Table
                                        rows={recurring}
                                        rowKey={(row) => `${row.name}-${row.month_count}`}
                                        emptyMessage={t('recurring.emptyRecurring')}
                                        onSort={handleRecurringSort}
                                        sortField={recurringSortBy === 'amount' ? 'price' : recurringSortBy}
                                        sortDirection={recurringSortOrder}
                                        expandedRowIds={expandedRows}
                                        onRowToggle={(rowKey) => toggleRow(rowKey as string)}
                                        stickyHeader
                                        maxHeight="none"
                                        columns={[
                                            { id: 'name', label: t('recurring.columnDescription'), format: (val) => <span style={{ fontWeight: 600 }}>{val}</span> },
                                            { id: 'account', label: t('recurring.columnAccount'), format: (_, row) => renderAccountInfo(row) },
                                            {
                                                id: 'category',
                                                label: t('recurring.columnCategory'),
                                                format: (_, row) => {
                                                    const index = recurring.indexOf(row);
                                                    if (editingItem?.type === 'recurring' && editingItem.index === index) {
                                                        return (
                                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                                <CategoryAutocomplete value={editCategory} onChange={setEditCategory} options={categories} autoFocus placeholder={t('recurring.categoryPlaceholder')} />
                                                                <CheckIcon fontSize="small" sx={{ cursor: 'pointer', color: 'success.main' }} onClick={handleSaveCategory} />
                                                                <CloseIcon fontSize="small" sx={{ cursor: 'pointer', color: 'error.main' }} onClick={handleCancelCategory} />
                                                            </Box>
                                                        );
                                                    }
                                                    return (
                                                        <Box
                                                            onClick={(e) => handleCategoryClick(e, row, index, 'recurring')}
                                                            sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', bgcolor: theme.palette.primary.main, color: 'var(--n-ink-1)', px: 1, py: 0.5, borderRadius: 1.5, cursor: 'pointer', fontSize: 'max(var(--n-font-min, 0px), 12px)', fontWeight: 600 }}
                                                        >
                                                            {row.category || t('recurring.uncategorized')} <EditIcon sx={{ fontSize: 'max(var(--n-font-min, 0px), 12px)' }} />
                                                        </Box>
                                                    );
                                                }
                                            },
                                            { id: 'price', label: t('recurring.columnAmountAvg'), align: 'right', sortable: true, format: (val) => <span style={{ fontWeight: 700, color: theme.palette.primary.main }}>₪{formatNumber(val)}</span> },
                                            { id: 'last_charge_date', label: t('recurring.columnLastCharge'), align: 'center', sortable: true, format: (val) => formatDate(val) },
                                            { id: 'month_count', label: t('recurring.columnMonths'), align: 'center', sortable: true, format: (val) => <span style={{ fontWeight: 500 }}>{val}</span> },
                                            {
                                                id: 'actions',
                                                label: '',
                                                align: 'center',
                                                format: (_, row) => (
                                                    <Tooltip title={t('recurring.tooltipNotRecurring')}>
                                                        <IconButton size="small" onClick={(e) => { e.stopPropagation(); handleMarkNotRecurring(row); }}>
                                                            <BlockIcon fontSize="small" />
                                                        </IconButton>
                                                    </Tooltip>
                                                )
                                            }
                                        ]}
                                        mobileCardRenderer={(row) => {
                                            const index = recurring.indexOf(row);
                                            const isEditing = editingItem?.type === 'recurring' && editingItem.index === index;
                                            return (
                                                <Box>
                                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                                                        <Typography variant="subtitle2" sx={{
                                                            fontWeight: 700
                                                        }}>{row.name}</Typography>
                                                        <Typography variant="subtitle2" sx={{ fontWeight: 800, color: theme.palette.primary.main }}>
                                                            ₪{formatNumber(row.price)}
                                                        </Typography>
                                                    </Box>
                                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                                                        <Box sx={{ flex: 1 }}>
                                                            {isEditing ? (
                                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', mt: 1 }}>
                                                                    <CategoryAutocomplete value={editCategory} onChange={setEditCategory} options={categories} autoFocus placeholder={t('recurring.categoryPlaceholder')} />
                                                                    <CheckIcon fontSize="small" sx={{ cursor: 'pointer', color: 'success.main' }} onClick={(e) => { e.stopPropagation(); handleSaveCategory(); }} />
                                                                    <CloseIcon fontSize="small" sx={{ cursor: 'pointer', color: 'error.main' }} onClick={(e) => { e.stopPropagation(); handleCancelCategory(); }} />
                                                                </Box>
                                                            ) : (
                                                                <Box
                                                                    onClick={(e) => handleCategoryClick(e, row, index, 'recurring')}
                                                                    sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', bgcolor: theme.palette.primary.main, color: 'var(--n-ink-1)', px: 1, py: 0.5, borderRadius: 1.5, cursor: 'pointer', fontSize: 'max(var(--n-font-min, 0px), 10px)', fontWeight: 600 }}
                                                                >
                                                                    {row.category || t('recurring.uncategorized')} <EditIcon sx={{ fontSize: 'max(var(--n-font-min, 0px), 10px)' }} />
                                                                </Box>
                                                            )}
                                                        </Box>
                                                        <Box className="n-figure n-amount" sx={{ textAlign: 'right' }}>
                                                            <Typography
                                                                variant="caption"
                                                                sx={{
                                                                    color: "text.secondary",
                                                                    display: "block"
                                                                }}>
                                                                {t('recurring.monthsLabel', { count: row.month_count })}
                                                            </Typography>
                                                            <Typography variant="caption" sx={{
                                                                color: "text.secondary"
                                                            }}>
                                                                {t('recurring.lastLabel', { date: formatDate(row.last_charge_date) })}
                                                            </Typography>
                                                        </Box>
                                                    </Box>
                                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                            {renderAccountInfo(row)}
                                                            {!isEditing && (
                                                                <Chip
                                                                    label={row.category || t('recurring.uncategorized')}
                                                                    size="small"
                                                                    sx={{ height: 20, fontSize: 'max(var(--n-font-min, 0px), 10px)', borderRadius: '4px' }}
                                                                />
                                                            )}
                                                        </Box>
                                                        <Box sx={{ display: 'flex', gap: 0.5 }}>
                                                            {!isEditing && (
                                                                <IconButton
                                                                    size="small"
                                                                    onClick={(e) => handleCategoryClick(e, row, index, 'recurring')}
                                                                    sx={{ color: 'primary.main', p: 0.5 }}
                                                                >
                                                                    <EditIcon fontSize="small" />
                                                                </IconButton>
                                                            )}
                                                            <Tooltip title={t('recurring.tooltipNotRecurring')}>
                                                                <IconButton size="small" onClick={(e) => { e.stopPropagation(); handleMarkNotRecurring(row); }} sx={{ p: 0.5 }}>
                                                                    <BlockIcon fontSize="small" />
                                                                </IconButton>
                                                            </Tooltip>
                                                        </Box>
                                                    </Box>
                                                </Box>
                                            );
                                        }}
                                    />
                                ) : (
                                    <Table
                                        rows={exclusions}
                                        rowKey={(row) => String(row.id)}
                                        emptyMessage={t('recurring.emptyHidden')}
                                        stickyHeader
                                        maxHeight="none"
                                        columns={[
                                            { id: 'name', label: t('recurring.columnName'), format: (val) => <span style={{ fontWeight: 600 }}>{val}</span> },
                                            {
                                                id: 'account_number',
                                                label: t('recurring.columnAccount'),
                                                format: (_, row) => renderAccountInfo(row)
                                            },
                                            {
                                                id: 'created_at',
                                                label: t('recurring.columnDisabledOn'),
                                                format: (val) => formatDate(val)
                                            },
                                            {
                                                id: 'actions',
                                                label: '',
                                                align: 'right',
                                                format: (_, row) => (
                                                    <Tooltip title={t('recurring.tooltipRestore')}>
                                                        <IconButton size="small" onClick={() => handleRestoreExclusion(row)} color="primary">
                                                            <DeleteIcon fontSize="small" />
                                                        </IconButton>
                                                    </Tooltip>
                                                )
                                            }
                                        ]}
                                        mobileCardRenderer={(row) => (
                                            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <Box>
                                                    <Typography variant="subtitle2" sx={{
                                                        fontWeight: 700
                                                    }}>{row.name}</Typography>
                                                    <Box sx={{ mt: 0.5 }}>
                                                        {renderAccountInfo(row)}
                                                    </Box>
                                                    <Typography
                                                        variant="caption"
                                                        sx={{
                                                            color: "text.secondary",
                                                            display: "block",
                                                            mt: 0.5
                                                        }}>
                                                        {t('recurring.disabledLabel', { date: formatDate(row.created_at) })}
                                                    </Typography>
                                                </Box>
                                                <IconButton size="small" onClick={() => handleRestoreExclusion(row)} color="primary">
                                                    <DeleteIcon fontSize="small" />
                                                </IconButton>
                                            </Box>
                                        )}
                                    />
                                )}
                                {(loadingMore || (loading && (activeTab === 2 ? exclusions.length > 0 : (installments.length > 0 || recurring.length > 0)))) && (
                                    <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
                                        <CircularProgress size={32} thickness={4} />
                                    </Box>
                                )}
                                {!loading && activeTab !== 2 && !(activeTab === 0 ? hasMoreInstallments : hasMoreRecurring) && (installments.length > 0 || recurring.length > 0) && (
                                    <Box sx={{ p: 4, textAlign: 'center' }}>
                                        <Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 500 }}>
                                            {t('recurring.endOfList')}
                                        </Typography>
                                    </Box>
                                )}
                            </Box>
                        </>
                    )}
                </Box>
            </Box>
            <SnackbarFeedback
                snackbar={snackbar}
                onClose={hideSnackbar}
                alertSx={{ borderRadius: '12px', fontWeight: 600 }}
                showAlertClose={false}
            />
        </Box>
    );
};

export default RecurringPaymentsView;
