import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Box, Typography, CircularProgress, Chip, IconButton, Tooltip as MuiTooltip } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { LineChart } from '@mui/x-charts/LineChart';
import PageHeader from './PageHeader';
import { useLayoutParts } from './layouts/registry';
import TimelineIcon from '@mui/icons-material/Timeline';
import CreditCardIcon from '@mui/icons-material/CreditCard';
import RepeatIcon from '@mui/icons-material/Repeat';
import BlockIcon from '@mui/icons-material/Block';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import { format } from 'date-fns';
import { Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button, MenuItem, Select, FormControl, InputLabel } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../context/LocaleContext';
import { useSnackbar, SnackbarState } from './hooks/useSnackbar';
import SnackbarFeedback from './SnackbarFeedback';

export interface ProjectionData {
    date: string;
    balances: Record<string, number>;
    totalBalance: number;
    bankRecurring: Array<{ name: string; amount: number; category: string; account_number: string }>;
    ccPayments: Array<{ name: string; displayName: string; amount: number; vendor: string; account_number: string; count: number }>;
    dailyChange: number;
}

interface NewRecurringState {
    name: string;
    amount: string;
    category: string;
    account_number: string;
    day_of_month: string;
    frequency: string;
}

const isDayOfMonth = (raw: string) => /^\d+$/.test(raw.trim()) && Number(raw) >= 1 && Number(raw) <= 31;

const recurringFieldErrors = (recurring: NewRecurringState) => ({
    name: recurring.name.trim() === '',
    amount: recurring.amount.trim() === '' || !Number.isFinite(Number(recurring.amount)),
    day: !isDayOfMonth(recurring.day_of_month),
});

interface ProjectionViewContentProps {
    addAttempted?: boolean;
    loading: boolean;
    data: ProjectionData[];
    accounts: Array<{ id?: number; account_number: string; nickname?: string; credential_id?: number; balance?: number }>;
    selectedAccount: string | 'total';
    setSelectedAccount: (val: string | 'total') => void;
    categories: string[];
    isAddDialogOpen: boolean;
    setIsAddDialogOpen: (open: boolean) => void;
    newRecurring: NewRecurringState;
    setNewRecurring: React.Dispatch<React.SetStateAction<NewRecurringState>>;
    snackbar: SnackbarState;
    hideSnackbar: () => void;
    onRefresh: () => void;
    onToggleVisibility: (accountId: number, e: React.MouseEvent) => void;
    onMarkNotRecurring: (name: string, account_number: string) => void;
    onAddRecurring: () => void;
}

export const ProjectionViewContent: React.FC<ProjectionViewContentProps> = ({
    loading,
    data,
    accounts,
    selectedAccount,
    setSelectedAccount,
    categories,
    isAddDialogOpen,
    setIsAddDialogOpen,
    newRecurring,
    addAttempted = false,
    setNewRecurring,
    snackbar,
    hideSnackbar,
    onRefresh,
    onToggleVisibility: _onToggleVisibility,
    onMarkNotRecurring,
    onAddRecurring
}) => {
    const theme = useTheme();
    const { ForecastBody } = useLayoutParts();
    const { t } = useTranslation(['views', 'common']);
    const { locale } = useLocale();
    const dateLocale = locale === 'he' ? 'he-IL' : 'en-US';

    // Refs for synchronization
    const graphScrollRef = useRef<HTMLDivElement>(null);
    const listScrollRef = useRef<HTMLDivElement>(null);
    const isInteracting = useRef<'graph' | 'list' | null>(null);

    const fieldErrors = recurringFieldErrors(newRecurring);

    const formatCurrency = (amount: number) => {
        return new Intl.NumberFormat(dateLocale, { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(amount);
    };

    // Sync scroll from graph to list
    const onGraphScroll = useCallback(() => {
        if (isInteracting.current === 'list') return;
        isInteracting.current = 'graph';

        if (graphScrollRef.current && listScrollRef.current) {
            const { scrollLeft, scrollWidth, clientWidth } = graphScrollRef.current;
            const maxScrollLeft = scrollWidth - clientWidth;
            if (maxScrollLeft <= 0) return;

            const ratio = scrollLeft / maxScrollLeft;
            const { scrollHeight, clientHeight } = listScrollRef.current;
            listScrollRef.current.scrollTop = ratio * (scrollHeight - clientHeight);
        }

        setTimeout(() => { isInteracting.current = null; }, 50);
    }, []);

    // Sync scroll from list to graph
    const onListScroll = useCallback(() => {
        if (isInteracting.current === 'graph') return;
        isInteracting.current = 'list';

        if (graphScrollRef.current && listScrollRef.current) {
            const { scrollTop, scrollHeight, clientHeight } = listScrollRef.current;
            const maxScrollTop = scrollHeight - clientHeight;
            if (maxScrollTop <= 0) return;

            const ratio = scrollTop / maxScrollTop;
            const { scrollWidth, clientWidth } = graphScrollRef.current;
            graphScrollRef.current.scrollLeft = ratio * (scrollWidth - clientWidth);
        }

        setTimeout(() => { isInteracting.current = null; }, 50);
    }, []);

    if (loading) {
        return (
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '80vh' }}>
                <CircularProgress />
            </Box>
        );
    }

    const chartLabels = data.map(d => format(new Date(d.date), 'dd/MM'));

    // Calculate Y range for dynamic gradient
    const allValues = selectedAccount === 'total'
        ? data.map(d => d.totalBalance)
        : data.map(d => d.balances[selectedAccount] || 0);
    const minVal = Math.min(...allValues, 0);
    const maxVal = Math.max(...allValues, 0);
    const range = maxVal - minVal;
    const zeroPos = range === 0 ? 0 : (maxVal / range) * 100;

    // Prepare chart series based on selection
    const chartSeries = [];
    if (selectedAccount === 'total') {
        chartSeries.push({
            data: data.map(d => d.totalBalance),
            label: t('projection.totalBalance'),
            area: true,
            color: theme.palette.primary.main,
            showMark: true,
            valueFormatter: (v: number | null) => formatCurrency(v || 0),
        });
    } else {
        const acc = accounts.find(a => a.account_number === selectedAccount);
        chartSeries.push({
            data: data.map(d => d.balances[selectedAccount] || 0),
            label: acc?.nickname || t('projection.accountFallbackName'),
            area: true,
            color: theme.palette.primary.main,
            showMark: true,
            valueFormatter: (v: number | null) => formatCurrency(v || 0),
        });
    }

    return (
        <Box sx={ForecastBody
            ? { maxWidth: '1600px', margin: '0 auto', p: { xs: '8px', md: '16px' } }
            : { p: { xs: 2, md: 4 }, maxWidth: '1600px', margin: '0 auto', height: { xs: 'auto', md: 'calc(100vh - 60px)' }, minHeight: { xs: '100vh', md: 0 }, display: 'flex', flexDirection: 'column' }}>
            <PageHeader
                title={t('projection.title')}
                description={t('projection.description')}
                icon={<TimelineIcon sx={{ fontSize: 32 }} className="gradient-text" />}
                onRefresh={onRefresh}
            />
            {ForecastBody ? (
                <ForecastBody
                    data={data}
                    accounts={accounts}
                    selected={selectedAccount}
                    onSelect={setSelectedAccount}
                    onAdd={() => setIsAddDialogOpen(true)}
                    onExclude={onMarkNotRecurring}
                />
            ) : (
            <Box sx={{
                display: 'flex',
                flexDirection: { xs: 'column', md: 'row' },
                gap: 4,
                flexGrow: 1,
                minHeight: 0,
            }}>
                {/* LEFT SIDE: Sticky Graph & Accounts */}
                <Box sx={{
                    flex: { lg: 1.8, md: 1.5, xs: 1 },
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                    height: { xs: 'auto', md: '100%' },
                    position: { xs: 'static', md: 'sticky' },
                    top: 0
                }}>
                    {/* Account Quick Select */}
                    <Box className="n-glass" sx={{ p: 2, borderRadius: '20px', display: 'flex', gap: 1, overflowX: 'auto', flexShrink: 0 }}>
                        <Chip
                            label={t('projection.unifiedView')}
                            onClick={() => setSelectedAccount('total')}
                            className={selectedAccount === 'total' ? 'n-btn-primary' : ''}
                            sx={{
                                fontWeight: 600,
                                borderRadius: '12px',
                                background: selectedAccount === 'total' ? undefined : 'transparent'
                            }}
                            variant={selectedAccount === 'total' ? 'filled' : 'outlined'}
                        />
                        {accounts.map(acc => (
                            <Chip
                                key={acc.account_number}
                                label={acc.nickname}
                                onClick={() => setSelectedAccount(acc.account_number)}
                                color={selectedAccount === acc.account_number ? 'primary' : 'default'}
                                variant={selectedAccount === acc.account_number ? 'filled' : 'outlined'}
                                sx={{ fontWeight: 600, borderRadius: '12px' }}
                            />
                        ))}
                    </Box>

                    {/* Main Chart Container */}
                    <Box className="n-card n-glass" sx={{
                        flexGrow: 1,
                        p: 3,
                        borderRadius: '32px',
                        display: 'flex',
                        flexDirection: 'column',
                        minHeight: { xs: '450px', md: 0 },
                        position: 'relative',
                        overflow: 'hidden'
                    }}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                            <Typography variant="h6" sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
                                <TimelineIcon color="primary" /> {t('projection.balanceProjection')}
                            </Typography>
                            <Box sx={{ display: 'flex', gap: 1 }}>
                                <Button
                                    variant="contained"
                                    size="small"
                                    startIcon={<AddIcon />}
                                    onClick={() => setIsAddDialogOpen(true)}
                                    sx={{
                                        borderRadius: '12px',
                                        textTransform: 'none',
                                        background: 'var(--n-primary)',
                                        fontWeight: 700
                                    }}
                                >
                                    {t('projection.addRecurring')}
                                </Button>
                            </Box>
                        </Box>

                        <Box
                            ref={graphScrollRef}
                            onScroll={onGraphScroll}
                            sx={{
                                flexGrow: 1,
                                overflowX: 'auto',
                                overflowY: 'hidden',
                                '&::-webkit-scrollbar': { height: '6px' },
                                '&::-webkit-scrollbar-thumb': { background: theme.palette.divider, borderRadius: '10px' }
                            }}
                        >
                            <Box sx={{ width: '200%', height: { xs: '320px', md: '100%' } }}>
                                <LineChart
                                    xAxis={[{
                                        data: chartLabels,
                                        scaleType: 'point',
                                        tickLabelStyle: { fill: theme.palette.text.secondary, fontSize: 'max(var(--n-font-min, 0px), 10px)', fontWeight: 600 }
                                    }]}
                                    series={chartSeries.map(s => ({
                                        ...s,
                                        area: true,
                                    }))}
                                    margin={{ left: 70, right: 30, top: 20, bottom: 40 }}
                                    sx={{
                                        '& .MuiAreaElement-root': {
                                            fill: `url(#areaGradient)`,
                                        },
                                        '& .MuiLineElement-root': {
                                            strokeWidth: 4,
                                            stroke: `url(#lineGradient)`,
                                        },
                                        '& .MuiMarkElement-root': {
                                            stroke: theme.palette.primary.main,
                                            strokeWidth: 2,
                                            fill: theme.palette.background.paper,
                                            scale: '0.6',
                                        }
                                    }}
                                    hideLegend
                                >
                                    <defs>
                                        <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset={`${zeroPos}%`} stopColor={theme.palette.primary.main} stopOpacity={0.6} />
                                            <stop offset={`${zeroPos}%`} stopColor={theme.palette.error.main} stopOpacity={0.6} />
                                        </linearGradient>
                                        <linearGradient id="lineGradient" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset={`${zeroPos}%`} stopColor={theme.palette.primary.main} />
                                            <stop offset={`${zeroPos}%`} stopColor={theme.palette.error.main} />
                                        </linearGradient>
                                    </defs>
                                </LineChart>
                            </Box>
                        </Box>

                        {/* Legend/Info */}
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 2, alignItems: 'center' }}>
                            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>
                                {t('projection.slideHint')}
                            </Typography>
                            <Box sx={{ display: 'flex', gap: 3 }}>
                                {accounts.map(acc => (
                                    <Box key={acc.account_number} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'primary.main' }} />
                                        <Typography variant="caption" sx={{ fontWeight: 700 }}>{formatCurrency(acc.balance ?? 0)}</Typography>
                                    </Box>
                                ))}
                            </Box>
                        </Box>
                    </Box>
                </Box>

                {/* RIGHT SIDE: Scrollable Ledger */}
                <Box sx={{
                    flex: 1.2,
                    display: 'flex',
                    flexDirection: 'column',
                    height: { xs: 'auto', md: '100%' },
                    minHeight: 0
                }}>
                    <Typography variant="h6" sx={{ fontWeight: 800, mb: 2, px: 1 }}>
                        {t('projection.upcomingMovements')}
                    </Typography>

                    <Box
                        ref={listScrollRef}
                        onScroll={onListScroll}
                        sx={{
                            flexGrow: 1,
                            overflowY: { xs: 'visible', md: 'auto' },
                            pr: 2,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 2,
                            '&::-webkit-scrollbar': { width: '6px' },
                            '&::-webkit-scrollbar-thumb': { background: theme.palette.divider, borderRadius: '10px' }
                        }}
                    >
                        {data.map((day, idx) => {
                            const movements = [...day.bankRecurring, ...day.ccPayments].filter(m => selectedAccount === 'total' || m.account_number === selectedAccount);
                            if (movements.length === 0) return null;

                            return (
                                <Box
                                    key={idx}
                                    id={`day-ledger-${idx}`}
                                    className="n-card n-card-hover"
                                    sx={{
                                        p: 2.5,
                                        borderRadius: '24px',
                                        background: 'var(--n-fill-224)'
                                    }}
                                >
                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2, alignItems: 'center' }}>
                                        <Box>
                                            <Typography variant="subtitle2" sx={{ fontWeight: 800, color: 'primary.main' }}>
                                                {format(new Date(day.date), 'EEEE')}
                                            </Typography>
                                            <Typography variant="h6" sx={{ fontWeight: 800 }}>
                                                {format(new Date(day.date), 'MMM do')}
                                            </Typography>
                                        </Box>
                                        <Box sx={{ textAlign: 'right' }}>
                                            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>{t('projection.projectedBalance')}</Typography>
                                            <Typography variant="subtitle1" className="n-figure n-amount" sx={{ fontWeight: 800 }}>
                                                {formatCurrency(selectedAccount === 'total' ? day.totalBalance : day.balances[selectedAccount])}
                                            </Typography>
                                        </Box>
                                    </Box>

                                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                                        {day.bankRecurring
                                            .filter(br => selectedAccount === 'total' || br.account_number === selectedAccount)
                                            .map((br, i) => (
                                                <Box key={`br-${i}`} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                                                    <Box sx={{ p: 0.8, borderRadius: '10px', background: 'var(--n-fill-70)', display: 'flex' }}>
                                                        <RepeatIcon sx={{ fontSize: 18, color: 'primary.main' }} />
                                                    </Box>
                                                    <Box sx={{ flexGrow: 1 }}>
                                                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                                            {br.name}
                                                            {(br as { is_manual?: boolean }).is_manual && <Chip label={t('projection.manualBadge')} size="small" sx={{ height: 16, fontSize: 'max(var(--n-font-min, 0px), 9px)', ml: 1, bgcolor: 'secondary.main', color: 'var(--n-ink-1)' }} />}
                                                        </Typography>
                                                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>{t('projection.standardRecurring')}</Typography>
                                                    </Box>
                                                    <Typography variant="body2" color={br.amount < 0 ? "error.main" : "success.main"} sx={{ fontWeight: 800 }}>
                                                        {br.amount > 0 ? '+' : ''}{formatCurrency(br.amount)}
                                                    </Typography>
                                                    <MuiTooltip title={t('projection.stopProjectingTooltip')}>
                                                        <IconButton
                                                            size="small"
                                                            sx={{ ml: 1, opacity: 0.1, '&:hover': { opacity: 1, color: 'error.main' } }}
                                                            onClick={(e) => { e.stopPropagation(); onMarkNotRecurring(br.name, br.account_number); }}
                                                        >
                                                            <BlockIcon sx={{ fontSize: 16 }} />
                                                        </IconButton>
                                                    </MuiTooltip>
                                                </Box>
                                            ))}

                                        {day.ccPayments
                                            .filter(cc => selectedAccount === 'total' || cc.account_number === selectedAccount)
                                            .map((cc, i) => (
                                                <Box key={`cc-${i}`} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                                                    <Box sx={{ p: 0.8, borderRadius: '10px', background: 'var(--n-fill-225)', display: 'flex' }}>
                                                        <CreditCardIcon sx={{ fontSize: 18, color: 'var(--n-ink-186)' }} />
                                                    </Box>
                                                    <Box sx={{ flexGrow: 1 }}>
                                                        <Typography variant="body2" sx={{ fontWeight: 700 }}>{cc.displayName}</Typography>
                                                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>{t('projection.ccSettlement', { count: cc.count })}</Typography>
                                                    </Box>
                                                    <Typography variant="body2" color={cc.amount < 0 ? "error.main" : "success.main"} sx={{ fontWeight: 800 }}>
                                                        {cc.amount > 0 ? '+' : ''}{formatCurrency(cc.amount)}
                                                    </Typography>
                                                </Box>
                                            ))}
                                    </Box>
                                </Box>
                            );
                        })}
                    </Box>
                </Box>
            </Box>
            )}
            <SnackbarFeedback
                snackbar={snackbar}
                onClose={hideSnackbar}
                autoHideDuration={4000}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                alertSx={{ borderRadius: '12px', fontWeight: 600 }}
                showAlertClose={false}
            />
            {/* Add Recurring Dialog */}
            <Dialog
                open={isAddDialogOpen}
                onClose={() => setIsAddDialogOpen(false)}
                slotProps={{
                    paper: {
                        className: 'n-glass',
                        sx: { borderRadius: '24px', width: { xs: '100%', sm: '400px' }, maxWidth: '100%', m: 2 }
                    }
                }}
            >
                <DialogTitle sx={{ fontWeight: 800 }}>{t('projection.dialogTitle')}</DialogTitle>
                <DialogContent>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
                        <TextField
                            label={t('projection.fieldPaymentName')}
                            fullWidth
                            variant="outlined"
                            value={newRecurring.name}
                            error={addAttempted && fieldErrors.name}
                            helperText={addAttempted && fieldErrors.name ? t('projection.errorName') : undefined}
                            onChange={(e) => setNewRecurring(prev => ({ ...prev, name: e.target.value }))}
                        />
                        <TextField
                            label={t('projection.fieldAmount')}
                            type="number"
                            fullWidth
                            variant="outlined"
                            value={newRecurring.amount}
                            error={addAttempted && fieldErrors.amount}
                            helperText={addAttempted && fieldErrors.amount ? t('projection.errorAmount') : undefined}
                            onChange={(e) => setNewRecurring(prev => ({ ...prev, amount: e.target.value }))}
                        />
                        <FormControl fullWidth>
                            <InputLabel>{t('projection.fieldCategory')}</InputLabel>
                            <Select
                                value={newRecurring.category}
                                label={t('projection.fieldCategory')}
                                onChange={(e) => setNewRecurring(prev => ({ ...prev, category: e.target.value }))}
                            >
                                {categories.map(cat => (
                                    <MenuItem key={cat} value={cat}>{cat}</MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                        <FormControl fullWidth>
                            <InputLabel>{t('projection.fieldBankAccount')}</InputLabel>
                            <Select
                                value={newRecurring.account_number}
                                label={t('projection.fieldBankAccount')}
                                onChange={(e) => setNewRecurring(prev => ({ ...prev, account_number: e.target.value }))}
                            >
                                {accounts.map(acc => (
                                    <MenuItem key={acc.account_number} value={acc.account_number}>{acc.nickname} (..{acc.account_number.slice(-4)})</MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                        <TextField
                            label={t('projection.fieldDayOfMonth')}
                            type="number"
                            fullWidth
                            variant="outlined"
                            value={newRecurring.day_of_month}
                            onChange={(e) => setNewRecurring(prev => ({ ...prev, day_of_month: e.target.value }))}
                            error={fieldErrors.day}
                            helperText={fieldErrors.day ? t('projection.errorDay') : undefined}
                            slotProps={{
                                htmlInput: { min: 1, max: 31 }
                            }}
                        />
                    </Box>
                </DialogContent>
                <DialogActions sx={{ p: 3 }}>
                    <Button onClick={() => setIsAddDialogOpen(false)} color="inherit">{t('common:actions.cancel')}</Button>
                    <Button
                        onClick={onAddRecurring}
                        variant="contained"
                        color="primary"
                        startIcon={<SaveIcon />}
                        sx={{ borderRadius: '12px' }}
                    >
                        {t('projection.saveRecurring')}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};

const ProjectionView: React.FC = () => {
    const { t } = useTranslation('views');
    const [loading, setLoading] = useState(true);
    const [data, setData] = useState<ProjectionData[]>([]);
    const [accounts, setAccounts] = useState<ProjectionViewContentProps['accounts']>([]);
    const [selectedAccount, setSelectedAccount] = useState<string | 'total'>('total');
    const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
    const [categories, setCategories] = useState<string[]>([]);
    const [addAttempted, setAddAttempted] = useState(false);
    const [newRecurring, setNewRecurring] = useState({
        name: '',
        amount: '',
        category: '',
        account_number: '',
        day_of_month: String(new Date().getDate()),
        frequency: 'monthly'
    });

    const { snackbar, showSnackbar, hideSnackbar } = useSnackbar();

    const fetchProjection = async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/reports/projection');
            const result = await res.json();
            setData(result.projection);
            setAccounts(result.accounts);
        } catch (err) {
            console.error('Failed to fetch projection', err);
        } finally {
            setLoading(false);
        }
    };

    const handleToggleVisibility = async (accountId: number, e: React.MouseEvent) => {
        e.stopPropagation();
        try {
            const response = await fetch(`/api/accounts/${accountId}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ is_hidden: true }),
            });

            if (response.ok) {
                fetchProjection();
                window.dispatchEvent(new CustomEvent('dataRefresh'));
            }
        } catch (err) {
            console.error('Failed to hide account', err);
        }
    };

    const handleMarkNotRecurring = async (name: string, account_number: string) => {
        try {
            const response = await fetch('/api/reports/non-recurring-exclusions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name,
                    account_number
                }),
            });
            if (!response.ok) throw new Error('Failed to mark as non-recurring');
            showSnackbar(t('projection.snackbarExcludedFromProjections', { name }), 'success');
            fetchProjection();
            window.dispatchEvent(new CustomEvent('dataRefresh'));
        } catch (err) {
            console.error('Error marking as non-recurring', err);
            showSnackbar(t('projection.snackbarFailedExclude'), 'error');
        }
    };

    const fetchCategories = async () => {
        try {
            const res = await fetch('/api/categories');
            const result = await res.json();
            if (Array.isArray(result)) {
                setCategories(result.map((c: { name?: string } | string) => (typeof c === 'string' ? c : c.name || '')));
            }
        } catch (err) {
            console.error('Failed to fetch categories', err);
        }
    };

    const openAddDialog = (open: boolean) => {
        setAddAttempted(false);
        setIsAddDialogOpen(open);
    };

    const handleAddRecurring = async () => {
        setAddAttempted(true);
        if (Object.values(recurringFieldErrors(newRecurring)).some(Boolean)) return;
        try {
            const res = await fetch('/api/finance/recurring', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...newRecurring,
                    amount: Number(newRecurring.amount),
                    day_of_month: Number(newRecurring.day_of_month)
                }),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);

            showSnackbar(t('projection.snackbarRecurringAdded'), 'success');
            setIsAddDialogOpen(false);
            setNewRecurring({
                name: '',
                amount: '',
                category: '',
                account_number: '',
                day_of_month: String(new Date().getDate()),
                frequency: 'monthly'
            });
            fetchProjection();
        } catch (err) {
            console.error('Failed to add recurring', err);
            showSnackbar(t('projection.snackbarFailedAddRecurring'), 'error');
        }
    };

    useEffect(() => {
        queueMicrotask(() => {
            fetchProjection();
            fetchCategories();
        });
    }, []);

    return (
        <ProjectionViewContent
            loading={loading}
            data={data}
            accounts={accounts}
            selectedAccount={selectedAccount}
            setSelectedAccount={setSelectedAccount}
            categories={categories}
            isAddDialogOpen={isAddDialogOpen}
            setIsAddDialogOpen={openAddDialog}
            addAttempted={addAttempted}
            newRecurring={newRecurring}
            setNewRecurring={setNewRecurring}
            snackbar={snackbar}
            hideSnackbar={hideSnackbar}
            onRefresh={fetchProjection}
            onToggleVisibility={handleToggleVisibility}
            onMarkNotRecurring={handleMarkNotRecurring}
            onAddRecurring={handleAddRecurring}
        />
    );
};


export default ProjectionView;
