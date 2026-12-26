import { useLayoutParts } from '../../layouts/registry';
import React from 'react';
import { logger } from '../../../utils/client-logger';
import { useTheme, type Theme } from '@mui/material/styles';
import { Table, TableBody, TableCell, TableHead, TableRow, Paper, Box, Typography, IconButton, TextField, Tooltip, TableSortLabel, useMediaQuery, Button } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import { formatNumber } from '../utils/format';
import { dateUtils } from '../utils/dateUtils';
import { useCategories } from '../utils/useCategories';
import { useCardVendors } from '../utils/useCardVendors';
import { isCardBillPayment } from '../../../utils/cardBillPayments.js';
import StarIcon from '@mui/icons-material/Star';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import NotesIcon from '@mui/icons-material/Notes';
import { CardVendorIcon } from '../../CardVendorsModal';
import { getTableHeaderCellStyle, getTableBodyCellStyle, TABLE_ROW_HOVER_STYLE, getTableRowHoverBackground } from '../utils/tableStyles';
import DeleteConfirmationDialog from '../../DeleteConfirmationDialog';
import CategoryAutocomplete from '../../CategoryAutocomplete';
import AccountDisplay from '../../AccountDisplay';
import MobileSortableTable, { SortOption } from '../../MobileSortableTable';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../../context/LocaleContext';
import { useSnackbar } from '../../hooks/useSnackbar';
import SnackbarFeedback from '../../SnackbarFeedback';
import { money, amountColumn } from '../../summary/format';

const getCurrencySymbol = (currency?: string) => {
  if (!currency) return '₪';
  if (['EUR', '€'].includes(currency)) return '€';
  if (['USD', '$'].includes(currency)) return '$';
  if (['GBP', '£'].includes(currency)) return '£';
  if (['ILS', '₪', 'NIS'].includes(currency)) return '₪';
  return currency + ' ';
};

export interface Transaction {
  name: string;
  price: number;
  date: string;
  category: string;
  identifier: string;
  vendor: string;
  installments_number?: number;
  installments_total?: number;
  vendor_nickname?: string;
  original_amount?: number;
  original_currency?: string;
  charged_currency?: string;
  account_number?: string;
  processed_date?: string;
  is_favorite?: boolean;
  notes?: string;
}

export interface TransactionsTableProps {
  transactions: Transaction[];
  isLoading?: boolean;
  onDelete?: (transaction: Transaction) => void | boolean | Promise<void | boolean>;
  onUpdate?: (transaction: Transaction, updates: Partial<Transaction>) => void;
  groupByDate?: boolean;
  disableWrapper?: boolean;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSort?: (field: string) => void;
  hideActions?: boolean;
  hideInstallmentsColumn?: boolean;
  showProcessedDate?: boolean;
  isBankView?: boolean;
}

const isShekel = (currency?: string) => !currency || ['ILS', '₪', 'NIS'].includes(currency);

/** A payment of another card company's bill that counts less, or more, than was charged. */
const isAdjustedBillPayment = (transaction: Transaction) =>
  isCardBillPayment(transaction.vendor, transaction.name) && isShekel(transaction.original_currency) &&
  transaction.original_amount != null &&
  Math.abs(Math.abs(transaction.price) - Math.abs(transaction.original_amount)) >= 0.005;

/** The amount as sent, under the counted one, where the two differ in a way worth showing. */
const SentAmount = ({ transaction }: { transaction: Transaction }) => {
  const foreign = !isShekel(transaction.original_currency);
  if (!transaction.original_amount || !(foreign || isAdjustedBillPayment(transaction))) return null;
  return (
    <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', fontSize: 'max(var(--n-font-min, 0px), 0.7rem)' }}>
      ({getCurrencySymbol(transaction.original_currency)}{formatNumber(Math.abs(transaction.original_amount))})
    </Typography>
  );
};

const isValidPrice = (raw: string) => raw.trim() !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0;

const TransactionsTable: React.FC<TransactionsTableProps> = ({
  transactions,
  isLoading,
  onDelete,
  onUpdate,
  groupByDate,
  disableWrapper,
  sortBy,
  sortOrder,
  onSort,
  hideActions,
  hideInstallmentsColumn,
  showProcessedDate = false,
  isBankView = false
}) => {
  const theme = useTheme();
  const { TransactionRow: PhoneRow } = useLayoutParts();
  const { t } = useTranslation(['tx', 'common']);
  const { locale } = useLocale();
  const dateLocale = locale === 'he' ? 'he-IL' : 'en-US';
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [editingTransaction, setEditingTransaction] = React.useState<Transaction | null>(null);
  const [editPrice, setEditPrice] = React.useState<string>('');
  const [editCategory, setEditCategory] = React.useState<string>('');
  const [applyToAll, setApplyToAll] = React.useState<boolean>(false);
  const { categories: availableCategories } = useCategories();
  const { getCardVendor, getCardNickname } = useCardVendors();
  const { snackbar, showSnackbar, hideSnackbar } = useSnackbar<'success' | 'error' | 'info'>();
  const [confirmDeleteTransaction, setConfirmDeleteTransaction] = React.useState<Transaction | null>(null);
  const [editingNotes, setEditingNotes] = React.useState<{ identifier: string; vendor: string; content: string } | null>(null);

  const handleToggleFavorite = React.useCallback((transaction: Transaction) => {
    onUpdate?.(transaction, { is_favorite: !transaction.is_favorite });
  }, [onUpdate]);

  const handleNotesUpdate = React.useCallback((transaction: Transaction, notes: string) => {
    onUpdate?.(transaction, { notes });
    setEditingNotes(null);
  }, [onUpdate]);

  const handleDeleteClick = React.useCallback(async () => {
    if (!confirmDeleteTransaction) return;
    setConfirmDeleteTransaction(null);
    try {
      const result = await onDelete?.(confirmDeleteTransaction);
      if (result === false) {
        showSnackbar(t('tx:snackbar.deleteError'), 'error');
      } else {
        showSnackbar(t('tx:snackbar.deleteSuccess'), 'success');
      }
    } catch (error) {
      logger.error('Error deleting transaction', error as Error);
      showSnackbar(t('tx:snackbar.deleteError'), 'error');
    }
  }, [confirmDeleteTransaction, onDelete, showSnackbar, t]);

  const handleEditClick = React.useCallback((transaction: Transaction) => {
    setEditingTransaction(transaction);
    setEditPrice(Math.abs(transaction.price).toString());
    setEditCategory(transaction.category);
    setApplyToAll(false);
  }, []);

  const saveClick = React.useCallback(async () => {
    // an empty or negative price keeps the row in edit mode, with the field marked
    if (editingTransaction && isValidPrice(editPrice)) {
      const newPrice = Number(editPrice);
      // A price of 0 has no sign: the sent amount has it, so that restoring a charge is no refund.
      const sign = Math.sign(Number(editingTransaction.price) || Number(editingTransaction.original_amount) || -1);
      const priceWithSign = sign * newPrice;
      const categoryChanged = editCategory !== editingTransaction.category;
      const priceChanged = priceWithSign !== editingTransaction.price;

      try {
        if (categoryChanged) {
          if (applyToAll) {
            const response = await fetch('/api/categories/update-by-description', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                description: editingTransaction.name,
                newCategory: editCategory,
                createRule: true
              }),
            });

            if (response.ok) {
              const result = await response.json();
              showSnackbar(
                result.transactionsUpdated > 1
                  ? t('tx:snackbar.updatedManyAndRule', { count: result.transactionsUpdated })
                  : t('tx:snackbar.categoryUpdatedAndRule'),
                'success'
              );
              onUpdate?.(editingTransaction, { category: editCategory, price: priceWithSign });
              window.dispatchEvent(new CustomEvent('dataRefresh'));
            }
          } else {
            onUpdate?.(editingTransaction, { category: editCategory, price: priceWithSign });
          }
        } else if (priceChanged) {
          onUpdate?.(editingTransaction, { price: priceWithSign });
        }
      } catch (error) {
        logger.error('Error updating transaction', error as Error);
        showSnackbar(t('tx:snackbar.updateError'), 'error');
      }
      setEditingTransaction(null);
    }
  }, [editingTransaction, editPrice, editCategory, applyToAll, onUpdate, showSnackbar, t]);

  // Stable refs so row handlers keep a constant identity and React.memo on rows stays effective
  const saveClickRef = React.useRef(saveClick);
  const editingTransactionRef = React.useRef(editingTransaction);
  React.useEffect(() => {
    saveClickRef.current = saveClick;
    editingTransactionRef.current = editingTransaction;
  }, [saveClick, editingTransaction]);

  const handleSaveClick = React.useCallback(() => { saveClickRef.current(); }, []);

  const handleCancelClick = React.useCallback(() => {
    setEditingTransaction(null);
  }, []);

  const handleRowClick = React.useCallback((transaction: Transaction) => {
    const editing = editingTransactionRef.current;
    if (editing && (editing.identifier !== transaction.identifier || editing.vendor !== transaction.vendor)) {
      saveClickRef.current();
    }
  }, []);

  const groupedTransactions = React.useMemo(() => {
    if (!groupByDate) return { 'all': transactions };
    const groups: { [date: string]: Transaction[] } = {};
    transactions.forEach(transaction => {
      const d = new Date(transaction.date);
      const dateKey = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(transaction);
    });
    return groups;
  }, [transactions, groupByDate]);

  const sortedDates = React.useMemo(() => {
    if (!groupByDate) return [];
    return Object.keys(groupedTransactions).sort((a, b) => b.localeCompare(a));
  }, [groupedTransactions, groupByDate]);

  const formatDateHeader = (dateStr: string) => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.getTime() === today.getTime()) return t('tx:groupHeader.today');
    if (date.getTime() === yesterday.getTime()) return t('tx:groupHeader.yesterday');
    return date.toLocaleDateString(dateLocale, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  };

  const mobileSortOptions: SortOption[] = React.useMemo(() => [
    { id: 'date', label: t('tx:table.sortByDate'), defaultDirection: 'desc' },
    { id: 'price', label: t('tx:table.sortByAmount'), defaultDirection: 'desc' },
    { id: 'name', label: t('tx:table.sortByName'), defaultDirection: 'asc' },
    { id: 'category', label: t('tx:table.sortByCategory'), defaultDirection: 'asc' },
  ], [t]);

  const handleMobileSort = React.useCallback((field: string) => {
    if (onSort) onSort(field);
  }, [onSort]);

  if (isLoading) return <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}><Typography>{t('tx:table.loading')}</Typography></Box>;
  if (!transactions || transactions.length === 0) return <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}><Typography>{t('tx:table.empty')}</Typography></Box>;

  const columnWidths = { description: '35%', category: '15%', amount: '12%', installment: '8%', card: '12%', date: '10%', actions: '8%' };
  const tableHeaderBaseStyle = getTableHeaderCellStyle(theme);

  const renderSortableHeader = (label: string, field: string, align: 'left' | 'right' = 'left', width?: string) => {
    const isSorted = sortBy === field;
    return (
      <TableCell align={align} style={{ ...tableHeaderBaseStyle, cursor: 'pointer', position: 'sticky', top: 0, zIndex: 10, width }} sortDirection={isSorted ? sortOrder : false}>
        {onSort ? (
          <TableSortLabel active={isSorted} direction={isSorted ? sortOrder : 'desc'} onClick={() => onSort(field)}>
            {label}
          </TableSortLabel>
        ) : label}
      </TableCell>
    );
  };

  const content = (
    <Box sx={{ width: '100%' }} style={PhoneRow && isMobile ? amountColumn(transactions.map((tx) => money(tx.price, dateLocale, true, 2))) : undefined}>
      {isMobile ? (
        <MobileSortableTable
          sortOptions={mobileSortOptions}
          rows={transactions}
          loading={isLoading}
          sortField={sortBy || 'date'}
          sortDirection={sortOrder || 'desc'}
          onSort={handleMobileSort}
          rowKey={(t) => `${t.identifier}-${t.vendor}`}
          renderCard={(t) => {
            const details = (
              <TransactionMobileCardContent
                transaction={t}
                theme={theme}
                onEdit={() => handleEditClick(t)}
                onDelete={onDelete ? () => setConfirmDeleteTransaction(t) : undefined}
                onToggleFavorite={() => handleToggleFavorite(t)}
                onNotesUpdate={(notes) => handleNotesUpdate(t, notes)}
                getCardVendor={getCardVendor}
                getCardNickname={getCardNickname}
                showDate={!groupByDate}
                isEditing={editingTransaction?.identifier === t.identifier && editingTransaction?.vendor === t.vendor}
                editCategory={editCategory}
                setEditCategory={setEditCategory}
                availableCategories={availableCategories}
                applyToAll={applyToAll}
                setApplyToAll={setApplyToAll}
                editPrice={editPrice}
                setEditPrice={setEditPrice}
                onSave={handleSaveClick}
                onCancel={handleCancelClick}
              />
            );
            return PhoneRow ? (
              <PhoneRow
                date={t.date} name={t.name} amount={t.price}
                sent={isAdjustedBillPayment(t) ? <SentAmount transaction={t} /> : undefined}
                open={editingTransaction?.identifier === t.identifier && editingTransaction?.vendor === t.vendor}
              >
                {details}
              </PhoneRow>
            ) : details;
          }}
        />
      ) : (
        <Table size={disableWrapper ? "small" : "medium"} stickyHeader>
          <TableHead>
            <TableRow>
              {renderSortableHeader(t('tx:table.columnDescription'), 'name', 'left', columnWidths.description)}
              {renderSortableHeader(t('tx:table.columnCategory'), 'category', 'left', columnWidths.category)}
              {renderSortableHeader(t('tx:table.columnAmount'), 'price', 'right', columnWidths.amount)}
              {!hideInstallmentsColumn && <TableCell style={{ ...tableHeaderBaseStyle, width: columnWidths.installment }}>{t('tx:table.columnInstallments')}</TableCell>}
              {renderSortableHeader(t('tx:table.columnCard'), 'account_number', 'left', columnWidths.card)}
              {!groupByDate && renderSortableHeader(t('tx:table.columnDate'), 'date', 'left', columnWidths.date)}
              {!hideActions && <TableCell align="right" style={{ ...tableHeaderBaseStyle, width: columnWidths.actions }}>{t('tx:table.columnActions')}</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {groupByDate ? sortedDates.map(date => (
              <React.Fragment key={date}>
                <TableRow sx={{ background: 'var(--n-fill-53)', position: 'sticky', top: 53, zIndex: 9 }}>
                  <TableCell colSpan={7} sx={{ fontWeight: 700, p: 1 }}>{formatDateHeader(date)}</TableCell>
                </TableRow>
                {groupedTransactions[date].map((t) => {
                  const isRowEditing = editingTransaction?.identifier === t.identifier && editingTransaction?.vendor === t.vendor;
                  const isRowNotes = editingNotes?.identifier === t.identifier && editingNotes?.vendor === t.vendor;
                  return (
                    <TransactionRow
                      key={`${t.identifier}-${t.vendor}`}
                      transaction={t}
                      theme={theme}
                      editingTransaction={isRowEditing ? editingTransaction : null}
                      editCategory={isRowEditing ? editCategory : ''}
                      setEditCategory={setEditCategory}
                      availableCategories={availableCategories}
                      applyToAll={isRowEditing ? applyToAll : false}
                      setApplyToAll={setApplyToAll}
                      handleRowClick={handleRowClick}
                      handleEditClick={handleEditClick}
                      editPrice={isRowEditing ? editPrice : ''}
                      setEditPrice={setEditPrice}
                      handleSaveClick={handleSaveClick}
                      handleCancelClick={handleCancelClick}
                      setConfirmDeleteTransaction={onDelete ? setConfirmDeleteTransaction : undefined}
                      onToggleFavorite={handleToggleFavorite}
                      onNotesUpdate={handleNotesUpdate}
                      editingNotes={isRowNotes ? editingNotes : null}
                      setEditingNotes={setEditingNotes}
                      getCardVendor={getCardVendor}
                      getCardNickname={getCardNickname}
                      isWidget={disableWrapper}
                      hideActions={hideActions}
                      hideInstallmentsColumn={hideInstallmentsColumn}
                      showProcessedDate={showProcessedDate}
                      groupByDate={true}
                    />
                  );
                })}
              </React.Fragment>
            )) : transactions.map((t) => {
              const isRowEditing = editingTransaction?.identifier === t.identifier && editingTransaction?.vendor === t.vendor;
              const isRowNotes = editingNotes?.identifier === t.identifier && editingNotes?.vendor === t.vendor;
              return (
                <TransactionRow
                  key={`${t.identifier}-${t.vendor}`}
                  transaction={t}
                  theme={theme}
                  editingTransaction={isRowEditing ? editingTransaction : null}
                  editCategory={isRowEditing ? editCategory : ''}
                  setEditCategory={setEditCategory}
                  availableCategories={availableCategories}
                  applyToAll={isRowEditing ? applyToAll : false}
                  setApplyToAll={setApplyToAll}
                  handleRowClick={handleRowClick}
                  handleEditClick={handleEditClick}
                  editPrice={isRowEditing ? editPrice : ''}
                  setEditPrice={setEditPrice}
                  handleSaveClick={handleSaveClick}
                  handleCancelClick={handleCancelClick}
                  setConfirmDeleteTransaction={onDelete ? setConfirmDeleteTransaction : undefined}
                  onToggleFavorite={handleToggleFavorite}
                  onNotesUpdate={handleNotesUpdate}
                  editingNotes={isRowNotes ? editingNotes : null}
                  setEditingNotes={setEditingNotes}
                  getCardVendor={getCardVendor}
                  getCardNickname={getCardNickname}
                  isWidget={disableWrapper}
                  hideActions={hideActions}
                  hideInstallmentsColumn={hideInstallmentsColumn}
                  showProcessedDate={showProcessedDate}
                  isBankView={isBankView}
                  groupByDate={false}
                />
              );
            })}
          </TableBody>
        </Table>
      )}
      <SnackbarFeedback snackbar={snackbar} onClose={hideSnackbar} />
      <DeleteConfirmationDialog
        open={!!confirmDeleteTransaction}
        onClose={() => setConfirmDeleteTransaction(null)}
        onConfirm={handleDeleteClick}
        transaction={confirmDeleteTransaction}
      />
    </Box>
  );

  return disableWrapper ? content : <Paper elevation={0} sx={{ p: 2, borderRadius: '16px' }}>{content}</Paper>;
};

interface TransactionRowProps {
  transaction: Transaction;
  theme: Theme;
  editingTransaction: Transaction | null;
  editCategory: string;
  setEditCategory: (val: string) => void;
  availableCategories: string[];
  applyToAll: boolean;
  setApplyToAll: (val: boolean) => void;
  handleRowClick: (t: Transaction) => void;
  handleEditClick: (t: Transaction) => void;
  editPrice: string;
  setEditPrice: (val: string) => void;
  handleSaveClick: () => void;
  handleCancelClick: () => void;
  setConfirmDeleteTransaction?: (t: Transaction) => void;
  getCardVendor: (accountNumber: string | undefined | null) => string | null;
  getCardNickname: (accountNumber: string | undefined | null) => string | null | undefined;
  onToggleFavorite: (t: Transaction) => void;
  onNotesUpdate: (t: Transaction, notes: string) => void;
  editingNotes: { identifier: string; vendor: string; content: string } | null;
  setEditingNotes: (val: { identifier: string; vendor: string; content: string } | null) => void;
  isWidget?: boolean;
  hideActions?: boolean;
  hideInstallmentsColumn?: boolean;
  showProcessedDate?: boolean;
  isBankView?: boolean;
  groupByDate?: boolean;
}

const TransactionRow = React.memo(({
  transaction,
  theme,
  editingTransaction,
  editCategory,
  setEditCategory,
  availableCategories,
  applyToAll,
  setApplyToAll,
  handleRowClick,
  handleEditClick,
  editPrice,
  setEditPrice,
  handleSaveClick,
  handleCancelClick,
  setConfirmDeleteTransaction,
  getCardVendor: _getCardVendor,
  getCardNickname: _getCardNickname,
  onToggleFavorite,
  onNotesUpdate,
  editingNotes,
  setEditingNotes,
  isWidget,
  hideActions,
  hideInstallmentsColumn,
  showProcessedDate: _showProcessedDate,
  isBankView,
  groupByDate
}: TransactionRowProps) => {
  const { t } = useTranslation(['tx', 'common']);
  const cellStyle = { ...getTableBodyCellStyle(theme), fontSize: isWidget ? 'max(var(--n-font-min, 0px), 0.75rem)' : '0.875rem', p: isWidget ? '4px 12px' : '8px 16px' };

  return (
    <TableRow onClick={() => handleRowClick(transaction)} style={TABLE_ROW_HOVER_STYLE} onMouseEnter={(e) => e.currentTarget.style.background = getTableRowHoverBackground(theme)} onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
      <TableCell style={{ ...cellStyle, maxWidth: '300px' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Tooltip title={transaction.is_favorite ? t('tx:tooltips.unfavorite') : t('tx:tooltips.favorite')}>
            <IconButton
              size="small"
              onClick={(e) => { e.stopPropagation(); onToggleFavorite(transaction); }}
              sx={{
                color: transaction.is_favorite ? 'var(--n-ink-118)' : theme.palette.text.disabled,
                transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                p: '4px',
                '&:hover': {
                  transform: 'scale(1.2) rotate(5deg)',
                  color: 'var(--n-ink-118)',
                  background: 'var(--n-fill-119)'
                },
                '& svg': {
                  filter: transaction.is_favorite ? 'drop-shadow(0 0 2px var(--n-ink-120))' : 'none'
                }
              }}
            >
              {transaction.is_favorite ? <StarIcon fontSize="small" /> : <StarBorderIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{transaction.name}</Typography>
            {transaction.notes && (
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                  fontStyle: 'italic',
                  fontSize: 'max(var(--n-font-min, 0px), 0.7rem)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.5,
                  mt: 0.25
                }}
                noWrap
              >
                <NotesIcon sx={{ fontSize: 'max(var(--n-font-min, 0px), 0.75rem)', opacity: 0.7 }} />
                {transaction.notes}
              </Typography>
            )}
          </Box>
        </Box>
      </TableCell>
      <TableCell style={cellStyle}>
        {editingTransaction?.identifier === transaction.identifier && !hideActions ? (
          <CategoryAutocomplete value={editCategory} onChange={setEditCategory} options={availableCategories} applyToAll={applyToAll} onApplyToAllChange={setApplyToAll} showApplyToAll={editCategory !== editingTransaction.category} />
        ) : <span style={{ cursor: 'pointer', color: 'var(--n-info)' }} onClick={(e) => { e.stopPropagation(); handleEditClick(transaction); }}>{transaction.category}</span>}
      </TableCell>
      <TableCell align="right" className="n-figure n-amount" style={{
        ...cellStyle,
        color: transaction.price < 0 ? 'var(--n-error)' : 'var(--n-success)',
        fontWeight: 600
      }}>
        {editingTransaction?.identifier === transaction.identifier && !hideActions ? (
          <TextField value={editPrice} onChange={(e) => setEditPrice(e.target.value)} error={!isValidPrice(editPrice)} size="small" type="number" sx={{ width: '80px' }} slotProps={{ htmlInput: { min: 0, 'aria-label': t('tx:table.columnAmount') } }} />
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <span>{isBankView && transaction.price >= 0 ? '+' : ''}₪{formatNumber(Math.abs(transaction.price))}</span>
            <SentAmount transaction={transaction} />
          </Box>
        )}
      </TableCell>
      {!hideInstallmentsColumn && (
        <TableCell align="center" style={cellStyle}>
          {transaction.installments_total && transaction.installments_total > 1 ? `${transaction.installments_number}/${transaction.installments_total}` : '—'}
        </TableCell>
      )}
      <TableCell style={cellStyle}>
        <AccountDisplay transaction={transaction} compact={isWidget} />
      </TableCell>
      {!groupByDate && (
        <TableCell style={cellStyle}>
          {dateUtils.formatDate(transaction.date)}
        </TableCell>
      )}
      {!hideActions && (
        <TableCell align="right" style={cellStyle}>
          {editingTransaction?.identifier === transaction.identifier ? (
            <>
              <Tooltip title={t('common:actions.save')}>
                <IconButton onClick={handleSaveClick} sx={{ color: 'var(--n-ink-54)' }}><CheckIcon /></IconButton>
              </Tooltip>
              <Tooltip title={t('common:actions.cancel')}>
                <IconButton onClick={handleCancelClick} sx={{ color: 'var(--n-error)' }}><CloseIcon /></IconButton>
              </Tooltip>
            </>
          ) : (
            <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Tooltip title={t('tx:tooltips.editTransaction')}>
                <IconButton onClick={(e) => { e.stopPropagation(); handleEditClick(transaction); }} size="small" sx={{ color: 'var(--n-info)' }}><EditIcon fontSize="small" /></IconButton>
              </Tooltip>
              <Tooltip title={transaction.notes ? t('tx:tooltips.viewNotes') : t('tx:tooltips.openNotes')}>
                <IconButton onClick={(e) => { e.stopPropagation(); setEditingNotes({ identifier: transaction.identifier, vendor: transaction.vendor, content: transaction.notes || '' }); }} size="small" sx={{ color: transaction.notes ? theme.palette.primary.main : theme.palette.text.disabled }}><NotesIcon fontSize="small" /></IconButton>
              </Tooltip>
              {setConfirmDeleteTransaction && (
                <Tooltip title={t('tx:tooltips.deleteTransaction')}>
                  <IconButton onClick={(e) => { e.stopPropagation(); setConfirmDeleteTransaction(transaction); }} size="small" sx={{ color: 'var(--n-error)' }}><DeleteIcon fontSize="small" /></IconButton>
                </Tooltip>
              )}
            </Box>
          )}
          {editingNotes?.identifier === transaction.identifier && editingNotes?.vendor === transaction.vendor && (
            <Box onClick={(e) => e.stopPropagation()} sx={{ position: 'fixed', zIndex: 1000, bgcolor: 'background.paper', p: 2, borderRadius: 2, boxShadow: 3, border: 1, borderColor: 'divider', width: 250, right: 50 }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('tx:notes.title')}</Typography>
              <TextField fullWidth multiline rows={3} placeholder={t('tx:notes.placeholder')} value={editingNotes.content} onChange={(e) => setEditingNotes({ ...editingNotes, content: e.target.value })} size="small" sx={{ mb: 1 }} />
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
                <Button size="small" onClick={() => setEditingNotes(null)}>{t('common:actions.cancel')}</Button>
                <Button variant="contained" size="small" onClick={() => onNotesUpdate(transaction, editingNotes.content)}>{t('common:actions.save')}</Button>
              </Box>
            </Box>
          )}
        </TableCell>
      )}
    </TableRow>
  );
});
TransactionRow.displayName = 'TransactionRow';

interface TransactionMobileCardProps {
  transaction: Transaction;
  theme: Theme;
  onEdit: () => void;
  onDelete?: () => void;
  getCardVendor: (accountNumber: string | undefined | null) => string | null;
  getCardNickname: (accountNumber: string | undefined | null) => string | null | undefined;
  showDate?: boolean;
  isEditing?: boolean;
  editCategory?: string;
  setEditCategory?: (val: string) => void;
  availableCategories?: string[];
  applyToAll?: boolean;
  setApplyToAll?: (val: boolean) => void;
  editPrice?: string;
  setEditPrice?: (val: string) => void;
  onSave?: () => void;
  onCancel?: () => void;
  onToggleFavorite?: () => void;
  onNotesUpdate?: (notes: string) => void;
  isBankView?: boolean;
}

const TransactionMobileCardContent = ({
  transaction,
  theme,
  onEdit,
  onDelete,
  onToggleFavorite,
  onNotesUpdate,
  getCardVendor,
  getCardNickname,
  showDate,
  isEditing,
  editCategory,
  setEditCategory,
  availableCategories,
  applyToAll,
  setApplyToAll,
  editPrice: _editPrice,
  setEditPrice: _setEditPrice,
  onSave,
  onCancel,
  isBankView = false
}: TransactionMobileCardProps) => {
  const { t } = useTranslation(['tx', 'common']);
  const [showNoteInput, setShowNoteInput] = React.useState(false);
  const [noteContent, setNoteContent] = React.useState(transaction.notes || '');

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', flex: 1 }}>
          <IconButton
            size="small"
            onClick={(e) => { e.stopPropagation(); onToggleFavorite?.(); }}
            sx={{
              color: transaction.is_favorite ? 'var(--n-ink-118)' : theme.palette.text.disabled,
              transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
              p: '4px',
              '&:hover': {
                transform: 'scale(1.1)',
                color: 'var(--n-ink-118)',
              }
            }}
          >
            {transaction.is_favorite ? <StarIcon fontSize="small" /> : <StarBorderIcon fontSize="small" />}
          </IconButton>
          <Box sx={{ ml: 1, minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap sx={{ fontWeight: 700 }}>{transaction.name}</Typography>
            {showDate && <Typography
              variant="caption"
              sx={{
                display: "block",
                color: "text.secondary"
              }}>{dateUtils.formatDate(transaction.date)}</Typography>}
            {transaction.notes && !showNoteInput && <Typography
              variant="caption"
              sx={{
                fontStyle: "italic",
                color: "text.secondary",
                display: "block"
              }}>{transaction.notes}</Typography>}
          </Box>
        </Box>
        <Box sx={{ textAlign: 'right' }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 800, color: transaction.price < 0 ? 'var(--n-error)' : 'var(--n-success)' }}>
            {isBankView && transaction.price >= 0 ? '+' : ''}₪{formatNumber(Math.abs(transaction.price))}
          </Typography>
          {isAdjustedBillPayment(transaction) && <SentAmount transaction={transaction} />}
        </Box>
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
        {isEditing ? (
          <CategoryAutocomplete value={editCategory || ''} onChange={setEditCategory || (() => { })} options={availableCategories || []} applyToAll={applyToAll || false} onApplyToAllChange={setApplyToAll || (() => { })} showApplyToAll={editCategory !== transaction.category} />
        ) : <Typography variant="caption" sx={{ color: 'var(--n-info)', background: 'var(--n-fill-55)', p: '2px 8px', borderRadius: 1 }}>{transaction.category}</Typography>}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          <CardVendorIcon vendor={getCardVendor(transaction.account_number)} size={16} />
          <Typography variant="caption" sx={{ ml: 1, color: 'text.secondary' }}>{getCardNickname(transaction.account_number) || t('tx:table.fallbackCardLabel')}</Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          {isEditing ? (
            <>
              <Tooltip title={t('common:actions.save')}>
                <IconButton size="small" onClick={onSave} sx={{ color: 'var(--n-success)' }}><CheckIcon fontSize="small" /></IconButton>
              </Tooltip>
              <Tooltip title={t('common:actions.cancel')}>
                <IconButton size="small" onClick={onCancel} sx={{ color: 'var(--n-error)' }}><CloseIcon fontSize="small" /></IconButton>
              </Tooltip>
            </>
          ) : (
            <>
              <Tooltip title={t('tx:tooltips.editTransaction')}>
                <IconButton size="small" onClick={onEdit} sx={{ color: 'var(--n-info)' }}><EditIcon fontSize="small" /></IconButton>
              </Tooltip>
              <Tooltip title={transaction.notes ? t('tx:tooltips.viewNotes') : t('tx:tooltips.openNotes')}>
                <IconButton size="small" onClick={() => setShowNoteInput(!showNoteInput)} sx={{ color: transaction.notes ? theme.palette.primary.main : theme.palette.text.disabled }}><NotesIcon fontSize="small" /></IconButton>
              </Tooltip>
              {onDelete && (
                <Tooltip title={t('tx:tooltips.deleteTransaction')}>
                  <IconButton size="small" onClick={onDelete} sx={{ color: 'var(--n-error)' }}><DeleteIcon fontSize="small" /></IconButton>
                </Tooltip>
              )}
            </>
          )}
        </Box>
      </Box>
      {showNoteInput && (
        <Box sx={{ mt: 1 }}>
          <TextField fullWidth multiline rows={2} size="small" placeholder={t('tx:notes.placeholder')} value={noteContent} onChange={(e) => setNoteContent(e.target.value)} />
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 1 }}>
            <Button size="small" onClick={() => setShowNoteInput(false)}>{t('common:actions.cancel')}</Button>
            <Button size="small" variant="contained" onClick={() => { onNotesUpdate?.(noteContent); setShowNoteInput(false); }}>{t('common:actions.save')}</Button>
          </Box>
        </Box>
      )}
    </Box>
  );
};

export default TransactionsTable;