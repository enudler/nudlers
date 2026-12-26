import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../utils/client-logger';
import {
  Dialog,
  DialogContent,
  Box,
  Typography,
  Button,
  Chip,
  CircularProgress,
  Alert,
  LinearProgress,
  Skeleton,
  TextField,
  InputAdornment,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  useTheme,
  alpha
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import AddIcon from '@mui/icons-material/Add';
import ModalHeader from './ModalHeader';
import { useCategoryColors } from './CategoryDashboard/utils/categoryUtils';

interface UncategorizedDescription {
  description: string;
  count: number;
  totalAmount: number;
}

interface Transaction {
  name: string;
  price: number;
  date: string;
  processed_date: string;
  vendor: string;
  vendor_nickname?: string;
  account_number?: string;
  card6_digits?: string;
  installments_number?: number;
  installments_total?: number;
  original_amount?: number;
  original_currency?: string;
}

interface QuickCategoryModalProps {
  open: boolean;
  onClose: () => void;
  onComplete?: () => void;
}

const QuickCategoryModal: React.FC<QuickCategoryModalProps> = ({
  open,
  onClose,
  onComplete
}) => {
  const theme = useTheme();
  const { t } = useTranslation(['misc', 'common']);
  const [descriptions, setDescriptions] = useState<UncategorizedDescription[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [totalProcessed, setTotalProcessed] = useState(0);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [showNewCategoryInput, setShowNewCategoryInput] = useState(false);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isLoadingTransactions, setIsLoadingTransactions] = useState(false);
  const categoryColors = useCategoryColors();

  const fetchData = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      const [descriptionsRes, categoriesRes] = await Promise.all([
        fetch('/api/categories/uncategorized'),
        fetch('/api/categories')
      ]);

      if (!descriptionsRes.ok || !categoriesRes.ok) {
        throw new Error('Failed to fetch data');
      }

      const descriptionsData = await descriptionsRes.json();
      const categoriesData = await categoriesRes.json();

      setDescriptions(descriptionsData);
      setCategories(categoriesData);
      setCurrentIndex(0);
    } catch (err) {
      logger.error('Error fetching data', err as Error);
      setError(t('misc:quickCategory.loadFailed'));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!open) return;
    queueMicrotask(() => {
      setTotalProcessed(0);
      fetchData();
    });
  }, [open, fetchData]);

  // Fetch transactions when current description changes
  const fetchTransactions = useCallback(async (description: string) => {
    try {
      setIsLoadingTransactions(true);
      const response = await fetch(
        `/api/transactions?description=${encodeURIComponent(description)}&uncategorizedOnly=true`
      );
      if (!response.ok) {
        throw new Error('Failed to fetch transactions');
      }
      const data = await response.json();
      setTransactions(data);
    } catch (err) {
      logger.error('Error fetching transactions', err as Error);
      setTransactions([]);
    } finally {
      setIsLoadingTransactions(false);
    }
  }, []);

  useEffect(() => {
    const currentDescription = descriptions[currentIndex];
    queueMicrotask(() => {
      if (currentDescription?.description) {
        fetchTransactions(currentDescription.description);
      } else {
        setTransactions([]);
      }
    });
  }, [currentIndex, descriptions, fetchTransactions]);

  const handleCategorySelect = async (category: string) => {
    if (!descriptions[currentIndex]) return;

    const description = descriptions[currentIndex].description;

    try {
      setIsSaving(true);
      setError(null);

      const response = await fetch('/api/categories/update-by-description', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          description,
          newCategory: category,
          createRule: true
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || t('misc:quickCategory.updateFailed'));
      }

      const result = await response.json();
      setSuccess(t('misc:quickCategory.updateSuccess', { count: result.transactionsUpdated, category }));
      setTotalProcessed(prev => prev + 1);

      // Move to next description
      moveToNext();

      // Clear success message after a short delay
      setTimeout(() => setSuccess(null), 1500);
    } catch (err) {
      logger.error('Error updating category', err as Error);
      setError(err instanceof Error ? err.message : t('misc:quickCategory.updateFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSkip = () => {
    moveToNext();
  };

  const handleAddNewCategory = () => {
    const trimmedCategory = newCategoryInput.trim();
    if (trimmedCategory && !categories.includes(trimmedCategory)) {
      // Add to categories list and select it
      setCategories(prev => [...prev, trimmedCategory]);
      handleCategorySelect(trimmedCategory);
      setNewCategoryInput('');
      setShowNewCategoryInput(false);
    } else if (categories.includes(trimmedCategory)) {
      // Category already exists, just select it
      handleCategorySelect(trimmedCategory);
      setNewCategoryInput('');
      setShowNewCategoryInput(false);
    }
  };

  const moveToNext = () => {
    if (currentIndex < descriptions.length - 1) {
      setCurrentIndex(prev => prev + 1);
    } else {
      // All done!
      onComplete?.();
    }
  };

  const handleClose = () => {
    if (totalProcessed > 0) {
      window.dispatchEvent(new CustomEvent('dataRefresh'));
    }
    onClose();
  };

  const currentDescription = descriptions[currentIndex];
  const remaining = descriptions.length - currentIndex;
  const progress = descriptions.length > 0
    ? ((currentIndex) / descriptions.length) * 100
    : 0;

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('he-IL', {
      style: 'currency',
      currency: 'ILS',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(amount);
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('he-IL', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit'
    });
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="md"
      fullWidth
      slotProps={{
        paper: {
          style: {
            backgroundColor: 'var(--n-fill-226)',
            borderRadius: '24px',
            boxShadow: 'var(--n-shadow-90)',
            minHeight: '600px',
            maxHeight: '90vh',
            backgroundImage: 'var(--n-grad-227)',
          }
        }
      }}
    >
      <ModalHeader
        title={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <span>{t('misc:quickCategory.title')}</span>
            {descriptions.length > 0 && (
              <Chip
                label={t('misc:quickCategory.remaining', { count: remaining })}
                size="small"
                sx={{
                  backgroundColor: 'var(--n-fill-55)',
                  color: 'var(--n-info)',
                  fontWeight: 600
                }}
              />
            )}
          </Box>
        }
        onClose={handleClose}
      />
      {descriptions.length > 0 && (
        <LinearProgress
          variant="determinate"
          value={progress}
          sx={{
            height: 4,
            backgroundColor: 'var(--n-fill-55)',
            '& .MuiLinearProgress-bar': {
              backgroundColor: 'var(--n-info)'
            }
          }}
        />
      )}
      <DialogContent sx={{ padding: '24px 32px 32px' }}>
        {error && (
          <Alert severity="error" sx={{ marginBottom: 2 }}>
            {error}
          </Alert>
        )}

        {success && (
          <Alert
            severity="success"
            icon={<CheckIcon />}
            sx={{ marginBottom: 2 }}
          >
            {success}
          </Alert>
        )}

        {isLoading ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <Skeleton variant="rounded" height={120} />
            <Skeleton variant="rounded" height={200} />
          </Box>
        ) : descriptions.length === 0 ? (
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '64px 32px',
              textAlign: 'center'
            }}
          >
            <CheckIcon sx={{ fontSize: 64, color: 'var(--n-ink-101)', marginBottom: 2 }} />
            <Typography variant="h5" sx={{ fontWeight: 600, marginBottom: 1 }}>
              {t('misc:quickCategory.allDone')}
            </Typography>
            <Typography color="textSecondary">
              {t('misc:quickCategory.allDoneDescription')}
            </Typography>
            {totalProcessed > 0 && (
              <Typography color="textSecondary" sx={{ marginTop: 1 }}>
                {t('misc:quickCategory.sessionInline', { count: totalProcessed })}
              </Typography>
            )}
          </Box>
        ) : !currentDescription ? (
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '64px 32px',
              textAlign: 'center'
            }}
          >
            <CheckIcon sx={{ fontSize: 64, color: 'var(--n-ink-101)', marginBottom: 2 }} />
            <Typography variant="h5" sx={{ fontWeight: 600, marginBottom: 1 }}>
              {t('misc:quickCategory.sessionComplete')}
            </Typography>
            <Typography color="textSecondary">
              {t('misc:quickCategory.sessionSummary', { count: totalProcessed })}
            </Typography>
          </Box>
        ) : (
          <>
            {/* Current Description Card */}
            <Box
              sx={{
                backgroundColor: 'var(--n-fill-228)',
                borderRadius: '16px',
                padding: '24px',
                marginBottom: '24px',
                border: `1px solid ${theme.palette.divider}`,
                position: 'relative'
              }}
            >
              {isSaving && (
                <Box
                  sx={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundColor: 'var(--n-fill-229)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '16px',
                    zIndex: 1
                  }}
                >
                  <CircularProgress size={32} />
                </Box>
              )}

              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
                <Typography
                  variant="h5"
                  sx={{
                    fontWeight: 600,
                    color: theme.palette.text.primary,
                    wordBreak: 'break-word'
                  }}
                >
                  {currentDescription.description}
                </Typography>
                <Box sx={{ display: 'flex', gap: 2, flexShrink: 0, marginLeft: 2 }}>
                  <Chip
                    label={t('misc:quickCategory.transactionsChip', { count: currentDescription.count })}
                    size="small"
                    sx={{
                      backgroundColor: 'var(--n-fill-55)',
                      color: 'var(--n-info)',
                      fontWeight: 600
                    }}
                  />
                  <Chip
                    label={formatCurrency(currentDescription.totalAmount)}
                    size="small"
                    sx={{
                      backgroundColor: 'var(--n-fill-11)',
                      color: 'var(--n-error)',
                      fontWeight: 600
                    }}
                  />
                </Box>
              </Box>

              {/* Transactions Table */}
              {isLoadingTransactions ? (
                <Box sx={{ display: 'flex', justifyContent: 'center', padding: 2 }}>
                  <CircularProgress size={24} />
                </Box>
              ) : transactions.length > 0 ? (
                <TableContainer
                  component={Paper}
                  sx={{
                    maxHeight: 200,
                    boxShadow: 'none',
                    border: `1px solid ${theme.palette.divider}`,
                    borderRadius: '8px',
                    backgroundColor: 'var(--n-fill-230)'
                  }}
                >
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600, backgroundColor: 'var(--n-fill-12)', color: theme.palette.text.secondary }}>{t('misc:quickCategory.table.date')}</TableCell>
                        <TableCell sx={{ fontWeight: 600, backgroundColor: 'var(--n-fill-12)', color: theme.palette.text.secondary }}>{t('misc:quickCategory.table.amount')}</TableCell>
                        <TableCell sx={{ fontWeight: 600, backgroundColor: 'var(--n-fill-12)', color: theme.palette.text.secondary }}>{t('misc:quickCategory.table.card')}</TableCell>
                        <TableCell sx={{ fontWeight: 600, backgroundColor: 'var(--n-fill-12)', color: theme.palette.text.secondary }}>{t('misc:quickCategory.table.details')}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {transactions.map((tx, idx) => (
                        <TableRow key={idx} sx={{ '&:hover': { backgroundColor: 'var(--n-fill-231)' } }}>
                          <TableCell sx={{ color: theme.palette.text.secondary, fontSize: 'max(var(--n-font-min, 0px), 13px)' }}>
                            {formatDate(tx.date)}
                          </TableCell>
                          <TableCell sx={{ color: tx.price < 0 ? 'var(--n-error)' : 'var(--n-ink-101)', fontWeight: 600, fontSize: 'max(var(--n-font-min, 0px), 13px)' }}>
                            {formatCurrency(Math.abs(tx.price))}
                          </TableCell>
                          <TableCell sx={{ color: theme.palette.text.secondary, fontSize: 'max(var(--n-font-min, 0px), 13px)' }}>
                            {tx.vendor_nickname || tx.vendor}
                            {tx.card6_digits && ` (${tx.card6_digits.slice(-4)})`}
                          </TableCell>
                          <TableCell sx={{ color: theme.palette.text.secondary, fontSize: 'max(var(--n-font-min, 0px), 13px)' }}>
                            {tx.installments_total && tx.installments_total > 1 && (
                              <Chip
                                label={`${tx.installments_number}/${tx.installments_total}`}
                                size="small"
                                sx={{
                                  height: '20px',
                                  fontSize: 'max(var(--n-font-min, 0px), 11px)',
                                  backgroundColor: 'var(--n-fill-232)',
                                  color: 'var(--n-ink-46)'
                                }}
                              />
                            )}
                            {tx.original_currency && tx.original_currency !== 'ILS' && (
                              <Chip
                                label={`${tx.original_amount} ${tx.original_currency}`}
                                size="small"
                                sx={{
                                  height: '20px',
                                  fontSize: 'max(var(--n-font-min, 0px), 11px)',
                                  marginLeft: tx.installments_total && tx.installments_total > 1 ? '4px' : 0,
                                  backgroundColor: 'var(--n-fill-233)',
                                  color: 'var(--n-warning)'
                                }}
                              />
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              ) : (
                <Typography variant="body2" color="textSecondary" sx={{ textAlign: 'center', padding: 2 }}>
                  {t('misc:quickCategory.noTransactionsFound')}
                </Typography>
              )}
            </Box>

            {/* Skip Button */}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '16px' }}>
              <Button
                onClick={handleSkip}
                disabled={isSaving}
                startIcon={<SkipNextIcon />}
                sx={{
                  color: theme.palette.text.secondary,
                  textTransform: 'none',
                  fontWeight: 500,
                  '&:hover': {
                    backgroundColor: 'var(--n-fill-234)'
                  }
                }}
              >
                {t('misc:quickCategory.skipForNow')}
              </Button>
            </Box>

            {/* Category Buttons */}
            <Typography
              variant="subtitle2"
              sx={{ color: theme.palette.text.secondary, marginBottom: '12px', fontWeight: 500 }}
            >
              {t('misc:quickCategory.selectCategory')}
            </Typography>

            <Box
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '8px',
                maxHeight: '280px',
                overflow: 'auto',
                padding: '4px'
              }}
            >
              {categories.map((category) => (
                <Button
                  key={category}
                  onClick={() => handleCategorySelect(category)}
                  disabled={isSaving}
                  sx={{
                    backgroundColor: categoryColors[category] || 'var(--n-info)',
                    color: 'var(--n-ink-30)',
                    textTransform: 'none',
                    fontWeight: 600,
                    padding: '10px 20px',
                    borderRadius: '12px',
                    fontSize: '14px',
                    minWidth: 'auto',
                    transition: 'all 0.2s ease-in-out',
                    '&:hover': {
                      backgroundColor: categoryColors[category] || 'var(--n-info)',
                      filter: 'brightness(1.1)',
                      transform: 'translateY(-2px)',
                      boxShadow: `0 4px 12px color-mix(in srgb, ${categoryColors[category] || 'var(--n-info)'} 25.1%, transparent)`
                    },
                    '&:active': {
                      transform: 'translateY(0)'
                    },
                    '&:disabled': {
                      backgroundColor: theme.palette.action.disabledBackground,
                      color: theme.palette.text.disabled
                    }
                  }}
                >
                  {category}
                </Button>
              ))}

              {/* Add New Category Button/Input */}
              {showNewCategoryInput ? (
                <TextField
                  size="small"
                  value={newCategoryInput}
                  onChange={(e) => setNewCategoryInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newCategoryInput.trim()) {
                      handleAddNewCategory();
                    } else if (e.key === 'Escape') {
                      setShowNewCategoryInput(false);
                      setNewCategoryInput('');
                    }
                  }}
                  autoFocus
                  placeholder={t('misc:quickCategory.newCategoryPlaceholder')}
                  disabled={isSaving}
                  sx={{
                    minWidth: '200px',
                    '& .MuiOutlinedInput-root': {
                      borderRadius: '12px',
                      backgroundColor: 'var(--n-fill-235)',
                      '& fieldset': {
                        borderColor: 'var(--n-line-106)',
                        borderWidth: '2px'
                      },
                      '&:hover fieldset': {
                        borderColor: 'var(--n-line-236)'
                      },
                      '&.Mui-focused fieldset': {
                        borderColor: 'var(--n-line-106)'
                      }
                    }
                  }}
                  slotProps={{
                    input: {
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton
                            size="small"
                            onClick={handleAddNewCategory}
                            disabled={!newCategoryInput.trim() || isSaving}
                            sx={{ color: 'var(--n-ink-101)' }}
                          >
                            <CheckIcon fontSize="small" />
                          </IconButton>
                        </InputAdornment>
                      )
                    }
                  }}
                />
              ) : (
                <Button
                  onClick={() => setShowNewCategoryInput(true)}
                  disabled={isSaving}
                  startIcon={<AddIcon />}
                  sx={{
                    backgroundColor: 'transparent',
                    color: 'var(--n-ink-101)',
                    border: '2px dashed var(--n-line-106)',
                    textTransform: 'none',
                    fontWeight: 600,
                    padding: '8px 16px',
                    borderRadius: '12px',
                    fontSize: '14px',
                    minWidth: 'auto',
                    transition: 'all 0.2s ease-in-out',
                    '&:hover': {
                      backgroundColor: 'var(--n-fill-80)',
                      borderColor: 'var(--n-line-236)',
                      transform: 'translateY(-2px)'
                    },
                    '&:disabled': {
                      borderColor: theme.palette.action.disabled,
                      color: theme.palette.text.disabled
                    }
                  }}
                >
                  {t('misc:quickCategory.addNew')}
                </Button>
              )}
            </Box>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default QuickCategoryModal;
