import React, { useState, useEffect, useCallback, useRef } from 'react';
import { logger } from '../utils/client-logger';
import IconButton from '@mui/material/IconButton';
import Box from '@mui/material/Box';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import PageHeader from './PageHeader';
import Typography from '@mui/material/Typography';
import DeleteIcon from '@mui/icons-material/Delete';
import SaveIcon from '@mui/icons-material/Save';
import CloseIcon from '@mui/icons-material/Close';
import SavingsIcon from '@mui/icons-material/Savings';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import WarningIcon from '@mui/icons-material/Warning';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete';
import LinearProgress from '@mui/material/LinearProgress';
import CircularProgress from '@mui/material/CircularProgress';
import { useTheme } from '@mui/material/styles';
import { useNotification } from './NotificationContext';
import { useDateSelection, DateRangeMode } from '../context/DateSelectionContext';
import { useLocale } from '../context/LocaleContext';
import { useTranslation } from 'react-i18next';
import BudgetRow from './BudgetDashboard/BudgetRow';
import OutlookLine, { Outlook } from './BudgetDashboard/OutlookLine';
import { UNCATEGORIZED } from '../utils/cardSpend';

// Helper function removed (handled by context)

interface Budget {
  id: number;
  category: string;
  budget_limit: number;
}

interface BudgetWithSpending extends Budget {
  actual_spent: number;
  remaining: number;
  percent_used: number;
  is_over_budget: boolean;
}



interface TotalSpendBudget {
  is_set: boolean;
  budget_limit: number | null;
  actual_spent: number;
  remaining: number | null;
  percent_used: number | null;
  is_over_budget: boolean;
}

// Left per day and expected end, for the period currently on screen
interface PeriodOutlook {
  byCategory: Map<string, Outlook>;
  totalSpend: Outlook | null;
  budgetedOnly: Outlook | null;
}



const BudgetDashboard: React.FC = () => {
  const theme = useTheme();
  const { t } = useTranslation(['views', 'common']);
  const { locale } = useLocale();
  const dateLocale = locale === 'he' ? 'he-IL' : 'en-US';

  const currencyFormatter = React.useMemo(() => new Intl.NumberFormat(dateLocale, {
    style: 'currency',
    currency: 'ILS',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }), [dateLocale]);

  const formatCurrency = React.useCallback((amount: number): string => {
    return currencyFormatter.format(amount);
  }, [currencyFormatter]);

  const {
    selectedYear, setSelectedYear,
    selectedMonth, setSelectedMonth,
    dateRangeMode, setDateRangeMode,
    customStartDate, setCustomStartDate,
    customEndDate, setCustomEndDate,
    uniqueYears,
    uniqueMonths,
    startDate, endDate
  } = useDateSelection();

  const handleYearChange = (e: React.ChangeEvent<HTMLSelectElement>) => setSelectedYear(e.target.value);
  const handleMonthChange = (e: React.ChangeEvent<HTMLSelectElement>) => setSelectedMonth(e.target.value);
  const handleDateRangeModeChange = (mode: DateRangeMode) => setDateRangeMode(mode);
  const handleCustomDateChange = (type: 'start' | 'end', val: string) => {
    if (type === 'start') setCustomStartDate(val);
    else setCustomEndDate(val);
  };

  // Local state for data
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [budgetsWithSpending, setBudgetsWithSpending] = useState<BudgetWithSpending[]>([]);
  const [loading, setLoading] = useState(true);
  const [allCategories, setAllCategories] = useState<string[]>([]);


  // Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [newBudgetCategory, setNewBudgetCategory] = useState('');
  const [newBudgetLimit, setNewBudgetLimit] = useState('');
  const [limitAttempted, setLimitAttempted] = useState(false);
  const [savingBudget, setSavingBudget] = useState(false);



  // Total spend budget state
  const [totalSpendBudget, setTotalSpendBudget] = useState<TotalSpendBudget | null>(null);
  const [isTotalBudgetModalOpen, setIsTotalBudgetModalOpen] = useState(false);
  const [newTotalBudgetLimit, setNewTotalBudgetLimit] = useState('');
  const [savingTotalBudget, setSavingTotalBudget] = useState(false);

  const [outlook, setOutlook] = useState<PeriodOutlook | null>(null);
  const latestRequest = useRef(0);
  // Spending without a category; the budget rows below only cover budgeted categories
  const [uncategorizedSpent, setUncategorizedSpent] = useState(0);

  const { showNotification } = useNotification();

  const fetchBudgets = useCallback(async () => {
    try {
      const response = await fetch('/api/budgets');
      if (!response.ok) throw new Error('Failed to fetch budgets');
      const data = await response.json();
      setBudgets(data);
      return data;
    } catch (error) {
      logger.error('Error fetching budgets', error as Error);
      showNotification(t('budget.errorLoadBudgets'), 'error');
      return [];
    }
  }, [showNotification, t]);

  const fetchSpendingData = useCallback(async (year: string, month: string, mode: DateRangeMode, budgetList: Budget[]) => {
    const request = ++latestRequest.current;
    setLoading(true);
    // Never leave another period's forecast on screen
    setOutlook(null);
    setUncategorizedSpent(0);
    try {
      const url = new URL('/api/reports/budget-vs-actual', window.location.origin);

      if (mode === 'billing') {
        url.searchParams.append('billingCycle', `${year}-${month}`);
      } else {
        url.searchParams.append('startDate', startDate);
        url.searchParams.append('endDate', endDate);
      }

      const response = await fetch(url.toString());
      if (!response.ok) throw new Error('Failed to fetch spending data');
      const data = await response.json();
      // A newer request (another period or mode) replaces this one
      if (request !== latestRequest.current) return;

      const budgetsWithData: BudgetWithSpending[] = budgetList.map(budget => {
        const spendingData = data.categories.find((c: { category: string; actual_spent?: number }) => c.category === budget.category);
        const actualSpent = spendingData?.actual_spent || 0;
        const remaining = budget.budget_limit - actualSpent;
        const percentUsed = budget.budget_limit > 0 ? (actualSpent / budget.budget_limit) * 100 : 0;

        return {
          ...budget,
          actual_spent: actualSpent,
          remaining,
          percent_used: Math.round(percentUsed * 10) / 10,
          is_over_budget: actualSpent > budget.budget_limit
        };
      });

      budgetsWithData.sort((a, b) => b.percent_used - a.percent_used);
      setBudgetsWithSpending(budgetsWithData);
      setUncategorizedSpent(data.categories.find((c: { category: string; actual_spent?: number }) => c.category === UNCATEGORIZED)?.actual_spent || 0);
      setOutlook({
        byCategory: new Map(data.categories.map((c: Outlook & { category: string }) => [c.category, c])),
        totalSpend: data.total_spend_budget ?? null,
        budgetedOnly: data.totals?.budgeted_only ?? null
      });

      if (data.total_spend_budget) {
        setTotalSpendBudget(data.total_spend_budget);
      }
    } catch (error) {
      logger.error('Error fetching spending data', error as Error);
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [startDate, endDate]);

  // fetchAvailableMonths removed (managed by context)

  const fetchAllCategories = useCallback(async () => {
    try {
      const response = await fetch('/api/categories');
      const categories = await response.json();
      setAllCategories(categories.filter((c: string) => c !== 'Bank'));
    } catch (error) {
      logger.error('Error fetching categories', error as Error);
    }
  }, []);



  useEffect(() => {
    const init = async () => {
      // Always fetch budgets and categories
      const [budgetList] = await Promise.all([
        fetchBudgets(),
        fetchAllCategories()
      ]);

      // If we have selected dates from context, fetch data
      if (startDate && endDate && budgetList) {
        fetchSpendingData(selectedYear, selectedMonth, dateRangeMode, budgetList);
      }
    };
    init();
  }, [startDate, endDate, dateRangeMode, fetchBudgets, fetchAllCategories, fetchSpendingData, selectedMonth, selectedYear]);

  const handleRefresh = async () => {
    const budgetList = await fetchBudgets();
    if (selectedYear && selectedMonth) {
      fetchSpendingData(selectedYear, selectedMonth, dateRangeMode, budgetList);
    }
  };

  const handleSaveBudget = async () => {
    setLimitAttempted(true);
    if (!newBudgetLimit || parseFloat(newBudgetLimit) <= 0) {
      showNotification(t('budget.errorInvalidLimit'), 'error');
      return;
    }

    const category = editingBudget?.category || newBudgetCategory;
    if (!category) {
      showNotification(t('budget.errorSelectCategory'), 'error');
      return;
    }

    setSavingBudget(true);
    try {
      const response = await fetch('/api/budgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          budget_limit: parseFloat(newBudgetLimit)
        })
      });

      if (!response.ok) throw new Error('Failed to save budget');

      showNotification(editingBudget ? t('budget.successUpdated') : t('budget.successCreated'), 'success');
      setIsAddModalOpen(false);
      setEditingBudget(null);
      setNewBudgetCategory('');
      setNewBudgetLimit('');

      // Refresh data
      const budgetList = await fetchBudgets();
      if (selectedYear && selectedMonth) {
        fetchSpendingData(selectedYear, selectedMonth, dateRangeMode, budgetList);
      }
    } catch (error) {
      logger.error('Error saving budget', error as Error);
      showNotification(t('budget.errorSaveBudget'), 'error');
    } finally {
      setSavingBudget(false);
    }
  };

  const handleDeleteBudget = async (budgetId: number) => {
    if (!confirm(t('budget.confirmDeleteBudget'))) return;

    try {
      const response = await fetch(`/api/budgets/${budgetId}`, {
        method: 'DELETE'
      });

      if (!response.ok) throw new Error('Failed to delete budget');

      showNotification(t('budget.successDeleted'), 'success');
      const budgetList = await fetchBudgets();
      if (selectedYear && selectedMonth) {
        fetchSpendingData(selectedYear, selectedMonth, dateRangeMode, budgetList);
      }
    } catch (error) {
      logger.error('Error deleting budget', error as Error);
      showNotification(t('budget.errorDeleteBudget'), 'error');
    }
  };

  const handleEditBudget = (budget: Budget) => {
    setEditingBudget(budget);
    setNewBudgetLimit(budget.budget_limit.toString());
    setIsAddModalOpen(true);
    setLimitAttempted(false);
  };

  const handleOpenAddModal = () => {
    setEditingBudget(null);
    setNewBudgetCategory('');
    setNewBudgetLimit('');
    setIsAddModalOpen(true);
    setLimitAttempted(false);
  };

  const handleOpenTotalBudgetModal = () => {
    setNewTotalBudgetLimit(totalSpendBudget?.budget_limit?.toString() || '');
    setIsTotalBudgetModalOpen(true);
    setLimitAttempted(false);
  };

  const handleSaveTotalBudget = async () => {
    setLimitAttempted(true);
    if (!newTotalBudgetLimit || parseFloat(newTotalBudgetLimit) <= 0) {
      showNotification(t('budget.errorInvalidLimit'), 'error');
      return;
    }

    setSavingTotalBudget(true);
    try {
      const response = await fetch('/api/reports/total-budget', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          budget_limit: parseFloat(newTotalBudgetLimit)
        })
      });

      if (!response.ok) throw new Error('Failed to save total budget');

      showNotification(t('budget.successTotalSaved'), 'success');
      setIsTotalBudgetModalOpen(false);
      setNewTotalBudgetLimit('');

      // Refresh data
      if (selectedYear && selectedMonth) {
        fetchSpendingData(selectedYear, selectedMonth, dateRangeMode, budgets);
      }
    } catch (error) {
      logger.error('Error saving total budget', error as Error);
      showNotification(t('budget.errorSaveTotalBudget'), 'error');
    } finally {
      setSavingTotalBudget(false);
    }
  };

  const handleDeleteTotalBudget = async () => {
    if (!confirm(t('budget.confirmRemoveTotalBudget'))) return;

    try {
      const response = await fetch('/api/reports/total-budget', {
        method: 'DELETE'
      });

      if (!response.ok) throw new Error('Failed to delete total budget');

      showNotification(t('budget.successTotalRemoved'), 'success');
      setTotalSpendBudget(null);

      // Refresh data
      if (selectedYear && selectedMonth) {
        fetchSpendingData(selectedYear, selectedMonth, dateRangeMode, budgets);
      }
    } catch (error) {
      logger.error('Error deleting total budget', error as Error);
      showNotification(t('budget.errorRemoveTotalBudget'), 'error');
    }
  };

  const overBudgetCount = budgetsWithSpending.filter(b => b.is_over_budget).length;
  const totalBudget = budgets.reduce((sum, b) => sum + b.budget_limit, 0);
  const totalSpent = budgetsWithSpending.reduce((sum, b) => sum + b.actual_spent, 0);
  const totalRemaining = totalBudget - totalSpent;
  const totalPercentUsed = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;

  return (
    <Box sx={{
      minHeight: '100vh',
      position: 'relative',
      background: 'transparent',
      overflow: 'hidden'
    }}>
      {/* Animated background elements - hidden on mobile */}
      <Box sx={{ display: { xs: 'none', md: 'block' } }}>
        <div style={{
          position: 'absolute',
          top: '-10%',
          right: '-5%',
          width: '600px',
          height: '600px',
          background: 'radial-gradient(circle, rgba(59, 130, 246, 0.08) 0%, transparent 70%)',
          borderRadius: '50%',
          filter: 'blur(60px)',
          zIndex: 0
        }} />
        <div style={{
          position: 'absolute',
          bottom: '-10%',
          left: '-5%',
          width: '500px',
          height: '500px',
          background: 'radial-gradient(circle, rgba(59, 130, 246, 0.06) 0%, transparent 70%)',
          borderRadius: '50%',
          filter: 'blur(60px)',
          zIndex: 0
        }} />
      </Box>
      <Box sx={{
        padding: { xs: '12px 8px', sm: '16px 12px', md: '24px 16px' },
        maxWidth: '1440px',
        margin: '0 auto',
        position: 'relative',
        zIndex: 1
      }}>
        <PageHeader
          title={t('budget.title')}
          description={t('budget.description')}
          icon={<SavingsIcon sx={{ fontSize: '32px', color: '#ffffff' }} />}
          stats={
            <Box>
              <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                {t('budget.totalBudget')}
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 800, color: 'primary.main', lineHeight: 1, mt: 0.5 }}>
                ₪{new Intl.NumberFormat(dateLocale).format(totalBudget)}
              </Typography>
            </Box>
          }
          showDateSelectors={true}
          dateRangeMode={dateRangeMode}
          onDateRangeModeChange={handleDateRangeModeChange}
          selectedYear={selectedYear}
          onYearChange={handleYearChange}
          selectedMonth={selectedMonth}
          onMonthChange={handleMonthChange}
          uniqueYears={uniqueYears}
          uniqueMonths={uniqueMonths}
          customStartDate={customStartDate}
          onCustomStartDateChange={(val) => handleCustomDateChange('start', val)}
          customEndDate={customEndDate}
          onCustomEndDateChange={(val) => handleCustomDateChange('end', val)}
          onRefresh={handleRefresh}
          extraControls={
            <IconButton
              onClick={handleOpenAddModal}
              sx={{
                background: `linear-gradient(135deg, ${theme.palette.primary.main} 0%, ${theme.palette.primary.dark} 100%)`,
                padding: '10px',
                borderRadius: '12px',
                color: '#ffffff',
                transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                '&:hover': {
                  transform: 'translateY(-2px)',
                  boxShadow: '0 8px 24px rgba(59, 130, 246, 0.4)'
                }
              }}
            >
              <AddIcon />
            </IconButton>
          }
          startDate={startDate}
          endDate={endDate}
        />

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '80px' }}>
            <CircularProgress style={{ color: theme.palette.primary.main }} />
          </div>
        ) : (
          <>
            {/* Total Spend Budget - sleek hero row */}
            <Box
              className={`n-card n-card-hover ${totalSpendBudget?.is_over_budget ? '' : 'n-glass'}`}
              sx={{
                margin: '0 24px 24px',
                border: totalSpendBudget?.is_over_budget ? '2px solid var(--n-error)' : '1px solid var(--n-border)',
                background: totalSpendBudget?.is_over_budget
                  ? (theme.palette.mode === 'dark' ? 'linear-gradient(90deg, rgba(239, 68, 68, 0.1) 0%, var(--n-bg-surface) 100%)' : 'linear-gradient(90deg, rgba(239, 68, 68, 0.05) 0%, #fff 100%)')
                  : 'var(--n-glass-bg)',
                display: 'flex',
                flexDirection: { xs: 'column', lg: 'row' },
                alignItems: { xs: 'stretch', lg: 'center' },
                gap: 3,
                p: 3,
                position: 'relative',
                overflow: 'hidden'
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flex: '0 0 auto' }}>
                <Box sx={{
                  width: 56,
                  height: 56,
                  borderRadius: '16px',
                  background: totalSpendBudget?.is_over_budget
                    ? 'linear-gradient(135deg, var(--n-error) 0%, #b91c1c 100%)'
                    : 'linear-gradient(135deg, var(--n-primary) 0%, var(--n-primary-hover) 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)'
                }}>
                  <SavingsIcon sx={{ color: '#fff', fontSize: '32px' }} />
                </Box>
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 800, color: 'var(--n-text-primary)', lineHeight: 1.2 }}>
                    {t('budget.totalCreditCardBudget')}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'var(--n-text-muted)', fontWeight: 600 }}>
                    {t('budget.overallLimitAcrossCards')}
                  </Typography>
                </Box>
              </Box>

              {totalSpendBudget?.is_set ? (
                <>
                  <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', mb: 0.5 }}>
                      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5 }}>
                        <Typography variant="h4" sx={{ fontWeight: 800, color: totalSpendBudget.is_over_budget ? 'var(--n-error)' : 'var(--n-text-primary)' }}>
                          {formatCurrency(totalSpendBudget.actual_spent || 0)}
                        </Typography>
                        <Typography variant="body1" sx={{ color: 'var(--n-text-muted)', fontWeight: 600 }}>
                          / {formatCurrency(totalSpendBudget.budget_limit || 0)}
                        </Typography>
                      </Box>
                      <Box sx={{ textAlign: 'right' }}>
                        <Typography variant="body2" sx={{
                          fontWeight: 800,
                          color: (totalSpendBudget.remaining ?? 0) >= 0 ? 'var(--n-success)' : 'var(--n-error)'
                        }}>
                          {(totalSpendBudget.remaining ?? 0) >= 0
                            ? t('budget.leftAmount', { amount: formatCurrency(totalSpendBudget.remaining ?? 0) })
                            : t('budget.overAmount', { amount: formatCurrency(Math.abs(totalSpendBudget.remaining ?? 0)) })
                          }
                        </Typography>
                        <Typography variant="caption" sx={{ color: 'var(--n-text-muted)', fontWeight: 700 }}>
                          {t('budget.percentUsed', { percent: totalSpendBudget.percent_used?.toFixed(1) })}
                        </Typography>
                      </Box>
                    </Box>

                    <LinearProgress
                      variant="determinate"
                      value={Math.max(0, Math.min(totalSpendBudget.percent_used || 0, 100))}
                      sx={{
                        height: 10,
                        borderRadius: 5,
                        bgcolor: 'var(--n-bg-surface-alt)',
                        '& .MuiLinearProgress-bar': {
                          borderRadius: 5,
                          background: totalSpendBudget.is_over_budget
                            ? 'linear-gradient(90deg, var(--n-error) 0%, #b91c1c 100%)'
                            : (totalSpendBudget.percent_used ?? 0) >= 80
                              ? 'linear-gradient(90deg, var(--n-warning) 0%, #d97706 100%)'
                              : 'linear-gradient(90deg, var(--n-primary) 0%, var(--n-primary-hover) 100%)',
                        }
                      }}
                    />

                    <OutlookLine
                      leftPerDay={outlook?.totalSpend?.left_per_day}
                      expectedEnd={outlook?.totalSpend?.expected_end}
                      expectedOver={outlook?.totalSpend?.expected_over}
                      budget={totalSpendBudget.budget_limit || 0}
                      isOverBudget={totalSpendBudget.is_over_budget}
                      formatCurrency={formatCurrency}
                    />
                  </Box>

                  <Box sx={{ display: 'flex', gap: 1 }}>
                    <IconButton
                      size="small"
                      onClick={handleOpenTotalBudgetModal}
                      sx={{
                        color: 'var(--n-primary)',
                        bgcolor: 'rgba(99, 102, 241, 0.1)',
                        '&:hover': { bgcolor: 'rgba(99, 102, 241, 0.2)' }
                      }}
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      onClick={handleDeleteTotalBudget}
                      sx={{
                        color: 'var(--n-error)',
                        bgcolor: 'rgba(239, 68, 68, 0.1)',
                        '&:hover': { bgcolor: 'rgba(239, 68, 68, 0.2)' }
                      }}
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Box>
                </>
              ) : (
                <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Button
                    onClick={handleOpenTotalBudgetModal}
                    variant="contained"
                    startIcon={<AddIcon />}
                    className="n-btn n-btn-primary"
                    sx={{ borderRadius: '12px', textTransform: 'none' }}
                  >
                    {t('budget.setTotalBudget')}
                  </Button>
                </Box>
              )}
            </Box>

            {/* Summary Row - Horizontal & Minimal */}
            <Box sx={{
              display: 'flex',
              flexDirection: { xs: 'column', md: 'row' },
              gap: { xs: '12px', md: '20px' },
              marginBottom: { xs: '24px', md: '32px' },
              padding: { xs: '0 8px', md: '0 24px' }
            }}>
              {[
                {
                  label: t('budget.categoryBudgetsTotal'),
                  value: totalBudget,
                  icon: <SavingsIcon />,
                  color: 'var(--n-primary)',
                  subValue: t('budget.spentSummary', { amount: formatCurrency(totalSpent), percent: Math.round(totalPercentUsed) }),
                  footer: budgets.length > 0 && (
                    <OutlookLine
                      leftPerDay={outlook?.budgetedOnly?.left_per_day}
                      expectedEnd={outlook?.budgetedOnly?.expected_end}
                      expectedOver={outlook?.budgetedOnly?.expected_over}
                      budget={totalBudget}
                      isOverBudget={totalRemaining < 0}
                      formatCurrency={formatCurrency}
                    />
                  )
                },
                {
                  label: t('budget.remainingThisMonth'),
                  value: Math.abs(totalRemaining),
                  icon: totalRemaining >= 0 ? <TrendingUpIcon /> : <TrendingDownIcon />,
                  color: totalRemaining >= 0 ? 'var(--n-success)' : 'var(--n-error)',
                  subValue: totalRemaining < 0 ? t('budget.overLimit') : t('budget.underLimit')
                },
                {
                  label: t('budget.status'),
                  value: overBudgetCount > 0 ? t('budget.overCount', { count: overBudgetCount }) : t('budget.onTrack'),
                  icon: overBudgetCount > 0 ? <WarningIcon /> : <CheckCircleIcon />,
                  color: overBudgetCount > 0 ? 'var(--n-warning)' : 'var(--n-success)',
                  subValue: t('budget.budgetsSet', { count: budgets.length }),
                  isText: true
                }
              ].map((item, idx) => (
                <Box
                  key={idx}
                  className="n-glass"
                  sx={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 3,
                    p: 2.5,
                    borderRadius: 'var(--n-radius-xl)',
                    border: '1px solid var(--n-border)'
                  }}
                >
                  <Box sx={{
                    width: 44,
                    height: 44,
                    borderRadius: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: `${item.color}15`,
                    color: item.color
                  }}>
                    {item.icon}
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ color: 'var(--n-text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      {item.label}
                    </Typography>
                    <Typography variant="h5" sx={{ fontWeight: 800, color: item.isText ? item.color : 'var(--n-text-primary)' }}>
                      {item.isText ? item.value : formatCurrency(item.value as number)}
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'var(--n-text-muted)', fontWeight: 600 }}>
                      {item.subValue}
                    </Typography>
                    {item.footer}
                  </Box>
                </Box>
              ))}
            </Box>



            {/* Budget List */}
            {budgets.length > 0 ? (
              <Box sx={{ padding: { xs: '0 8px', md: '0 24px' }, marginBottom: { xs: '16px', md: '32px' } }}>
                <Box sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: { xs: '12px', md: '20px' }
                }}>
                  <Box sx={{
                    fontSize: { xs: '16px', md: '18px' },
                    fontWeight: 700,
                    color: 'var(--n-text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}>
                    <SavingsIcon style={{ fontSize: '20px' }} />
                    {t('budget.budgetLimits')}
                  </Box>
                  <Typography variant="caption" sx={{ color: 'var(--n-text-muted)', fontWeight: 600 }}>
                    {t('budget.categoriesCount', { count: budgets.length })}
                  </Typography>
                </Box>

                <Box sx={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px'
                }}>
                  {budgetsWithSpending.map((budget) => (
                    <BudgetRow
                      key={budget.id}
                      category={budget.category}
                      limit={budget.budget_limit}
                      spent={budget.actual_spent}
                      remaining={budget.remaining}
                      percentUsed={budget.percent_used}
                      isOverBudget={budget.is_over_budget}
                      onEdit={() => handleEditBudget(budget)}
                      onDelete={() => handleDeleteBudget(budget.id)}
                      formatCurrency={formatCurrency}
                      leftPerDay={outlook?.byCategory.get(budget.category)?.left_per_day}
                      expectedEnd={outlook?.byCategory.get(budget.category)?.expected_end}
                      expectedOver={outlook?.byCategory.get(budget.category)?.expected_over}
                    />
                  ))}
                </Box>
              </Box>
            ) : (
              <div style={{
                padding: '60px 24px',
                textAlign: 'center',
                background: theme.palette.mode === 'dark' ? 'rgba(30, 41, 59, 0.4)' : 'rgba(255, 255, 255, 0.7)',
                borderRadius: '24px',
                margin: '0 24px',
                border: `2px dashed ${theme.palette.divider}`
              }}>
                <SavingsIcon style={{ fontSize: '64px', color: theme.palette.text.disabled, marginBottom: '16px' }} />
                <h3 style={{ color: theme.palette.text.secondary, margin: '0 0 8px' }}>{t('budget.noBudgetsTitle')}</h3>
                <p style={{ color: theme.palette.text.secondary, margin: 0 }}>
                  {t('budget.noBudgetsHint')}
                </p>
              </div>
            )}

            {uncategorizedSpent !== 0 && !budgets.some(b => b.category === UNCATEGORIZED) && (
              <Box className="n-glass" sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                margin: { xs: '0 8px 16px', md: '0 24px 32px' },
                p: 2,
                borderRadius: 'var(--n-radius-lg)',
                border: '1px solid var(--n-border)'
              }}>
                <Typography variant="body2" sx={{ fontWeight: 700, color: 'var(--n-text-primary)' }}>
                  {t('breakdown.uncategorized')}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 800, color: 'var(--n-text-primary)' }}>
                  {formatCurrency(uncategorizedSpent)}
                </Typography>
              </Box>
            )}
          </>
        )}
      </Box>
      {/* Add/Edit Budget Modal */}
      <Dialog
        open={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        slotProps={{
          paper: {
            style: {
              borderRadius: '24px',
              padding: '8px',
              minWidth: '400px'
            }
          }
        }}
      >
        <DialogTitle style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          fontWeight: 700
        }}>
          <SavingsIcon style={{ color: theme.palette.success.main }} />
          {editingBudget ? t('budget.editBudget') : t('budget.addBudget')}
        </DialogTitle>
        <DialogContent>
          <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {!editingBudget && (
              <Autocomplete
                value={newBudgetCategory}
                onChange={(event, newValue) => {
                  if (typeof newValue === 'string') {
                    setNewBudgetCategory(newValue);
                  } else if (newValue && typeof newValue === 'object' && 'inputValue' in newValue) {
                    setNewBudgetCategory((newValue as { inputValue: string }).inputValue);
                  } else {
                    setNewBudgetCategory(newValue || '');
                  }
                }}
                filterOptions={(options, params) => {
                  const filter = createFilterOptions<string>();
                  const filtered = filter(options, params);

                  const { inputValue } = params;
                  const isExisting = options.some((option) => inputValue.toLowerCase() === option.toLowerCase());
                  if (inputValue !== '' && !isExisting) {
                    filtered.push(inputValue);
                  }

                  return filtered;
                }}
                selectOnFocus
                clearOnBlur
                handleHomeEndKeys
                freeSolo
                options={allCategories.filter(c => !budgets.find(b => b.category === c))}
                getOptionLabel={(option) => {
                  if (typeof option === 'string') return option;
                  if (option && typeof option === 'object' && 'inputValue' in option) {
                    return (option as { inputValue: string }).inputValue;
                  }
                  return '';
                }}
                renderOption={(props, option) => {
                  const existingCategories = allCategories.filter(c => !budgets.find(b => b.category === c));
                  const isNewOption = !existingCategories.includes(option);
                  return (
                    <li {...props}>
                      {isNewOption ? (
                        <span style={{ color: theme.palette.success.main, fontWeight: 600 }}>
                          {t('budget.addCategoryOption', { value: option })}
                        </span>
                      ) : (
                        option
                      )}
                    </li>
                  );
                }}
                fullWidth
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label={t('budget.categoryLabel')}
                    placeholder={t('budget.categoryPlaceholder')}
                  />
                )}
              />
            )}
            {editingBudget && (
              <TextField
                label={t('budget.categoryLabel')}
                value={editingBudget.category}
                disabled
                fullWidth
              />
            )}
            <TextField
              label={t('budget.monthlyBudgetLimit')}
              type="number"
              value={newBudgetLimit}
              error={newBudgetLimit === '' ? limitAttempted : !(parseFloat(newBudgetLimit) > 0)}
              onChange={(e) => setNewBudgetLimit(e.target.value)}
              fullWidth
              slotProps={{
                input: {
                  startAdornment: <span style={{ color: theme.palette.text.secondary, marginRight: '8px' }}>₪</span>
                }
              }}
            />
            <div style={{
              background: theme.palette.mode === 'dark' ? 'rgba(34, 197, 94, 0.2)' : 'rgba(34, 197, 94, 0.1)',
              padding: '12px 16px',
              borderRadius: '12px',
              fontSize: '14px',
              color: theme.palette.success.main
            }}>
              {t('budget.appliesEveryMonth')}
            </div>
          </div>
        </DialogContent>
        <DialogActions style={{ padding: '16px 24px' }}>
          <Button
            onClick={() => setIsAddModalOpen(false)}
            startIcon={<CloseIcon />}
          >
            {t('common:actions.cancel')}
          </Button>
          <Button
            onClick={handleSaveBudget}
            variant="contained"
            disabled={savingBudget}
            startIcon={savingBudget ? <CircularProgress size={16} /> : <SaveIcon />}
            sx={{
              background: `linear-gradient(135deg, ${theme.palette.success.main} 0%, ${theme.palette.success.dark} 100%)`,
              '&:hover': {
                background: `linear-gradient(135deg, ${theme.palette.success.dark} 0%, ${theme.palette.success.main} 100%)`
              }
            }}
          >
            {savingBudget ? t('common:status.saving') : t('budget.saveBudget')}
          </Button>
        </DialogActions>
      </Dialog>
      {/* Total Spend Budget Modal */}
      <Dialog
        open={isTotalBudgetModalOpen}
        onClose={() => setIsTotalBudgetModalOpen(false)}
        slotProps={{
          paper: {
            style: {
              borderRadius: '24px',
              padding: '8px',
              minWidth: '400px'
            }
          }
        }}
      >
        <DialogTitle style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          fontWeight: 700
        }}>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: '12px',
            background: `linear-gradient(135deg, ${theme.palette.secondary.main} 0%, ${theme.palette.secondary.light} 100%)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <SavingsIcon style={{ color: theme.palette.common.white, fontSize: '24px' }} />
          </div>
          {totalSpendBudget?.is_set ? t('budget.editTotalSpendBudget') : t('budget.setTotalSpendBudget')}
        </DialogTitle>
        <DialogContent>
          <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <TextField
              label={t('budget.totalMonthlySpendingLimit')}
              type="number"
              value={newTotalBudgetLimit}
              error={newTotalBudgetLimit === '' ? limitAttempted : !(parseFloat(newTotalBudgetLimit) > 0)}
              onChange={(e) => setNewTotalBudgetLimit(e.target.value)}
              fullWidth
              autoFocus
              helperText={t('budget.totalLimitHelper')}
              slotProps={{
                input: {
                  startAdornment: <span style={{ color: theme.palette.text.secondary, marginRight: '8px' }}>₪</span>
                }
              }}
            />
            <div style={{
              background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.1) 0%, rgba(168, 85, 247, 0.05) 100%)',
              padding: '16px',
              borderRadius: '12px',
              border: '1px solid rgba(139, 92, 246, 0.2)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <SavingsIcon style={{ color: theme.palette.secondary.main, fontSize: '20px' }} />
                <span style={{ fontWeight: 600, color: theme.palette.secondary.main }}>{t('budget.howItWorks')}</span>
              </div>
              <ul style={{
                margin: 0,
                paddingLeft: '20px',
                color: theme.palette.text.secondary,
                fontSize: '13px',
                lineHeight: '1.6'
              }}>
                <li>{t('budget.howItWorksItem1')}</li>
                <li>{t('budget.howItWorksItem2')}</li>
                <li>{t('budget.howItWorksItem3')}</li>
              </ul>
            </div>
          </div>
        </DialogContent>
        <DialogActions style={{ padding: '16px 24px' }}>
          <Button
            onClick={() => setIsTotalBudgetModalOpen(false)}
            startIcon={<CloseIcon />}
          >
            {t('common:actions.cancel')}
          </Button>
          <Button
            onClick={handleSaveTotalBudget}
            variant="contained"
            disabled={savingTotalBudget}
            startIcon={savingTotalBudget ? <CircularProgress size={16} /> : <SaveIcon />}
            sx={{
              background: `linear-gradient(135deg, ${theme.palette.secondary.main} 0%, ${theme.palette.secondary.light} 100%)`,
              '&:hover': {
                background: `linear-gradient(135deg, ${theme.palette.secondary.dark} 0%, ${theme.palette.secondary.main} 100%)`
              }
            }}
          >
            {savingTotalBudget ? t('common:status.saving') : t('budget.saveBudget')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default BudgetDashboard;
