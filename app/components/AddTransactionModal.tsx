import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../utils/client-logger';
import {
  Dialog,
  DialogContent,
  DialogActions,
  Box,
  Button,
  Alert,
  TextField,
  MenuItem,
  CircularProgress,
  useTheme
} from '@mui/material';
import ModalHeader from './ModalHeader';

interface AddTransactionModalProps {
  open: boolean;
  onClose: () => void;
  onAdded?: () => void;
}

const AddTransactionModal: React.FC<AddTransactionModalProps> = ({ open, onClose, onAdded }) => {
  const theme = useTheme();
  const { t } = useTranslation(['views', 'common']);

  const todayStr = new Date().toISOString().split('T')[0];

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState(todayStr);
  const [category, setCategory] = useState('');
  const [memo, setMemo] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = useCallback(() => {
    setName('');
    setPrice('');
    setDate(todayStr);
    setCategory('');
    setMemo('');
    setError(null);
  }, [todayStr]);

  useEffect(() => {
    if (!open) return;
    resetForm();
    queueMicrotask(async () => {
      try {
        const response = await fetch('/api/categories');
        if (response.ok) {
          setCategories(await response.json());
        }
      } catch (err) {
        logger.error('Error fetching categories', err as Error);
      }
    });
  }, [open, resetForm]);

  const handleClose = () => {
    if (isSaving) return;
    onClose();
  };

  const handleSubmit = async () => {
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t('views:transactions.addModal.errorNameRequired'));
      return;
    }
    const numericPrice = Number(price);
    if (price === '' || isNaN(numericPrice)) {
      setError(t('views:transactions.addModal.errorPriceInvalid'));
      return;
    }
    if (!date) {
      setError(t('views:transactions.addModal.errorDateRequired'));
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch('/api/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          price: numericPrice,
          date,
          category: category || undefined,
          memo: memo.trim() || undefined
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || t('views:transactions.addModal.errorSaveFailed'));
      }

      window.dispatchEvent(new CustomEvent('dataRefresh'));
      onAdded?.();
      onClose();
    } catch (err) {
      logger.error('Error adding manual transaction', err as Error);
      setError(err instanceof Error ? err.message : t('views:transactions.addModal.errorSaveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="sm"
      fullWidth
      slotProps={{
        paper: {
          style: {
            backgroundColor: theme.palette.mode === 'dark' ? theme.palette.background.paper : '#ffffff',
            borderRadius: '24px',
            boxShadow: '0 8px 32px rgba(0, 0, 0, 0.1)',
            backgroundImage: theme.palette.mode === 'dark' ? 'linear-gradient(rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.05))' : 'none',
          }
        }
      }}
    >
      <ModalHeader title={t('views:transactions.addModal.title')} onClose={handleClose} />
      <DialogContent sx={{ padding: '24px 32px 8px' }}>
        {error && (
          <Alert severity="error" sx={{ marginBottom: 2 }}>
            {error}
          </Alert>
        )}

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <TextField
            label={t('views:transactions.addModal.fieldName')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={isSaving}
            autoFocus
            fullWidth
          />
          <Box sx={{ display: 'flex', gap: 2 }}>
            <TextField
              label={t('views:transactions.addModal.fieldAmount')}
              type="number"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              disabled={isSaving}
              helperText={t('views:transactions.addModal.fieldAmountHelper')}
              fullWidth
            />
            <TextField
              label={t('views:transactions.addModal.fieldDate')}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={isSaving}
              fullWidth
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Box>
          <TextField
            select
            label={t('views:transactions.addModal.fieldCategory')}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={isSaving}
            fullWidth
          >
            <MenuItem value="">
              {t('views:transactions.addModal.fieldCategoryNone')}
            </MenuItem>
            {categories.map((cat) => (
              <MenuItem key={cat} value={cat}>{cat}</MenuItem>
            ))}
          </TextField>
          <TextField
            label={t('views:transactions.addModal.fieldMemo')}
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            disabled={isSaving}
            multiline
            minRows={2}
            fullWidth
          />
        </Box>
      </DialogContent>
      <DialogActions sx={{ padding: '16px 32px 24px' }}>
        <Button onClick={handleClose} disabled={isSaving} sx={{ textTransform: 'none' }}>
          {t('common:actions.cancel')}
        </Button>
        <Button
          onClick={handleSubmit}
          disabled={isSaving}
          variant="contained"
          sx={{ textTransform: 'none' }}
          startIcon={isSaving ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {isSaving ? t('views:transactions.addModal.saving') : t('views:transactions.addModal.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default AddTransactionModal;
