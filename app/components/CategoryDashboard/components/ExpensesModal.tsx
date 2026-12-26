import React from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../../../utils/client-logger';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import ModalHeader from '../../ModalHeader';

import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { ExpensesModalProps, Expense } from '../types';
import Box from '@mui/material/Box';
import TransactionsTable from './TransactionsTable';
import { useSnackbar } from '../../hooks/useSnackbar';
import SnackbarFeedback from '../../SnackbarFeedback';

type SortField = 'date' | 'processed_date' | 'price' | 'installments_number' | 'name' | 'category' | 'card';
type SortDirection = 'asc' | 'desc';



const ExpensesModal: React.FC<ExpensesModalProps> = ({ open, onClose, data, setModalData }) => {
  const theme = useTheme();
  const { t } = useTranslation('tx');
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const { snackbar, showSnackbar, hideSnackbar } = useSnackbar<'success' | 'error' | 'info'>();
  const [sortField, setSortField] = React.useState<SortField>('date');
  const [sortDirection, setSortDirection] = React.useState<SortDirection>('desc');

  // Sort function for expenses
  const getSortedData = React.useCallback((expenses: Expense[]) => {
    if (!Array.isArray(expenses)) return expenses;

    return [...expenses].sort((a, b) => {
      let comparison = 0;

      switch (sortField) {
        case 'date':
          comparison = new Date(a.date).getTime() - new Date(b.date).getTime();
          break;
        case 'processed_date':
          comparison = new Date(a.processed_date || 0).getTime() - new Date(b.processed_date || 0).getTime();
          break;
        case 'price':
          // Sort by actual value (including sign) - negative amounts come before positive in ascending order
          comparison = a.price - b.price;
          break;
        case 'installments_number':
          const installA = a.installments_total || 0;
          const installB = b.installments_total || 0;
          comparison = installA - installB;
          break;
        case 'name':
          comparison = (a.name || '').localeCompare(b.name || '');
          break;
        case 'category':
          comparison = (a.category || '').localeCompare(b.category || '');
          break;
        case 'card':
          const cardA = a.vendor_nickname || a.vendor || '';
          const cardB = b.vendor_nickname || b.vendor || '';
          comparison = cardA.localeCompare(cardB);
          break;
      }

      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [sortField, sortDirection]);

  const handleSortChange = (field: string) => {
    const sField = field as SortField;
    if (sField === sortField) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(sField);
      setSortDirection('desc');
    }
  };

  const handleUpdateTransaction = async (expense: Expense, updates: Partial<Expense>) => {
    try {
      const response = await fetch(`/api/transactions/${expense.identifier}|${expense.vendor}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });

      if (response.ok) {
        // Update the local data
        const updatedData = data.data.map((item: Expense) =>
          item.identifier === expense.identifier && item.vendor === expense.vendor
            ? { ...item, ...updates }
            : item
        );

        setModalData?.({
          ...data,
          data: updatedData
        });

        // Trigger a refresh of the dashboard data
        window.dispatchEvent(new CustomEvent('dataRefresh'));
      } else {
        showSnackbar(t('snackbar.updateTransactionFailed'), 'error');
      }
    } catch (error) {
      logger.error('Error updating transaction', error as Error);
      showSnackbar(t('snackbar.updateTransactionError'), 'error');
    }
  };

  const sortedExpenses = React.useMemo(() => getSortedData(data.data), [data.data, getSortedData]);



  // Returns success/failure so TransactionsTable can show the right snackbar
  const handleDeleteTransaction = async (expense: Expense): Promise<boolean> => {
    try {
      if (expense.identifier && expense.vendor) {
        const response = await fetch(`/api/transactions/${expense.identifier}|${expense.vendor}`, {
          method: 'DELETE',
        });

        if (response.ok) {
          // Remove the transaction from the local data
          const updatedData = data.data.filter((item: Expense) =>
            !(item.identifier === expense.identifier && item.vendor === expense.vendor)
          );

          // Update the modal data if setModalData is provided
          setModalData?.({
            ...data,
            data: updatedData
          });

          window.dispatchEvent(new CustomEvent('dataRefresh'));
          return true;
        }
        return false;
      }
      logger.error('Cannot delete transaction: missing identifier or vendor', expense);
      return false;
    } catch (error) {
      logger.error('Error deleting transaction', error as Error);
      return false;
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="lg"
      fullWidth
      fullScreen={isMobile}
      slotProps={{
        backdrop: {
          style: {
            backgroundColor: 'var(--n-fill-112)',
            backdropFilter: 'blur(8px)'
          }
        },

        paper: {
          sx: {
            background: 'var(--n-grad-113)',
            backdropFilter: 'blur(20px)',
            borderRadius: isMobile ? 0 : '28px',
            boxShadow: 'var(--n-shadow-114)',
            border: isMobile ? 'none' : `1px solid ${theme.palette.divider}`,
            margin: isMobile ? 0 : undefined,
          }
        }
      }}>
      <ModalHeader title={data.type} onClose={onClose} />
      <DialogContent sx={{ padding: { xs: '12px', sm: '16px', md: '32px' } }}>



        <Box sx={{
          borderRadius: '20px',
          overflow: 'hidden',
          border: `1px solid ${theme.palette.divider}`,
          boxShadow: 'var(--n-shadow-115)',
          background: 'var(--n-fill-116)',
          backdropFilter: 'blur(20px)'
        }}>
          <TransactionsTable
            transactions={sortedExpenses}
            onUpdate={handleUpdateTransaction}
            onDelete={handleDeleteTransaction}
            sortBy={sortField}
            sortOrder={sortDirection}
            onSort={handleSortChange}
            showProcessedDate={true}
            isBankView={data.isBank}
            disableWrapper={true}
          />
        </Box>
      </DialogContent >
      <SnackbarFeedback
        snackbar={snackbar}
        onClose={hideSnackbar}
        autoHideDuration={5000}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        alertSx={{
          width: '100%',
          borderRadius: '12px',
          boxShadow: 'var(--n-shadow-117)'
        }}
      />
    </Dialog >
  );
};

export default ExpensesModal; 