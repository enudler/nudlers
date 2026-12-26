import React from 'react';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import DeleteIcon from '@mui/icons-material/Delete';
import CloseIcon from '@mui/icons-material/Close';
import { formatNumber } from './CategoryDashboard/utils/format';
import { dateUtils } from './CategoryDashboard/utils/dateUtils';
import { useTranslation } from 'react-i18next';

interface Transaction {
    name: string;
    price: number;
    date: string;
    category?: string;
    processed_date?: string;
}

interface DeleteConfirmationDialogProps {
    open: boolean;
    onClose: () => void;
    onConfirm: () => void;
    transaction: Transaction | null;
}

const DeleteConfirmationDialog: React.FC<DeleteConfirmationDialogProps> = ({
    open,
    onClose,
    onConfirm,
    transaction
}) => {
    const { t } = useTranslation('misc');
    if (!transaction) return null;

    const handleConfirm = () => {
        onConfirm();
        onClose();
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            maxWidth="sm"
            fullWidth
            slotProps={{
                backdrop: {
                    style: {
                        backgroundColor: 'var(--n-fill-112)',
                        backdropFilter: 'blur(8px)'
                    }
                },

                paper: {
                    sx: {
                        borderRadius: '24px',
                        padding: '8px',
                        background: 'var(--n-grad-169)',
                        backdropFilter: 'blur(20px)',
                        boxShadow: 'var(--n-shadow-170)',
                        border: '1px solid var(--n-line-171)',
                    }
                }
            }}>
            <DialogTitle sx={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                fontWeight: 700,
                color: 'var(--n-error)',
                paddingBottom: '8px'
            }}>
                <Box sx={{
                    width: '48px',
                    height: '48px',
                    borderRadius: '16px',
                    background: 'var(--n-grad-172)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: 'var(--n-shadow-173)'
                }}>
                    <WarningAmberIcon sx={{ color: 'var(--n-ink-30)', fontSize: '28px' }} />
                </Box>
                {t('deleteConfirm.title')}
            </DialogTitle>
            <DialogContent>
                <Box sx={{
                    marginTop: '16px',
                    padding: '20px',
                    borderRadius: '16px',
                    background: 'var(--n-grad-174)',
                    border: '1px solid var(--n-line-175)'
                }}>
                    <Typography sx={{
                        fontSize: '14px',
                        color: 'var(--n-ink-88)',
                        marginBottom: '16px',
                        fontWeight: 500
                    }}>
                        {t('deleteConfirm.prompt')}
                    </Typography>

                    <Box sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px',
                        padding: '16px',
                        borderRadius: '12px',
                        background: 'var(--n-fill-176)',
                        border: '1px solid var(--n-line-177)'
                    }}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Typography sx={{ fontSize: 'max(var(--n-font-min, 0px), 13px)', color: 'var(--n-ink-88)', fontWeight: 600 }}>
                                {t('deleteConfirm.fields.description')}
                            </Typography>
                            <Typography sx={{ fontSize: '14px', color: 'var(--n-ink-178)', fontWeight: 600 }}>
                                {transaction.name}
                            </Typography>
                        </Box>

                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Typography sx={{ fontSize: 'max(var(--n-font-min, 0px), 13px)', color: 'var(--n-ink-88)', fontWeight: 600 }}>
                                {t('deleteConfirm.fields.amount')}
                            </Typography>
                            <Typography sx={{
                                fontSize: '16px',
                                color: transaction.price < 0 ? 'var(--n-error)' : 'var(--n-success)',
                                fontWeight: 700
                            }}>
                                ₪{formatNumber(Math.abs(transaction.price))}
                            </Typography>
                        </Box>

                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Typography sx={{ fontSize: 'max(var(--n-font-min, 0px), 13px)', color: 'var(--n-ink-88)', fontWeight: 600 }}>
                                {t('deleteConfirm.fields.date')}
                            </Typography>
                            <Typography sx={{ fontSize: '14px', color: 'var(--n-ink-178)', fontWeight: 600 }}>
                                {dateUtils.formatDate(transaction.date)}
                            </Typography>
                        </Box>

                        {transaction.category && (
                            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <Typography sx={{ fontSize: 'max(var(--n-font-min, 0px), 13px)', color: 'var(--n-ink-88)', fontWeight: 600 }}>
                                    {t('deleteConfirm.fields.category')}
                                </Typography>
                                <Typography sx={{
                                    fontSize: 'max(var(--n-font-min, 0px), 13px)',
                                    color: 'var(--n-info)',
                                    fontWeight: 600,
                                    backgroundColor: 'var(--n-fill-55)',
                                    padding: '4px 10px',
                                    borderRadius: '6px'
                                }}>
                                    {transaction.category}
                                </Typography>
                            </Box>
                        )}
                    </Box>
                </Box>
            </DialogContent>
            <DialogActions sx={{ padding: '16px 24px', gap: '12px' }}>
                <Button
                    onClick={onClose}
                    startIcon={<CloseIcon />}
                    sx={{
                        borderRadius: '12px',
                        padding: '10px 20px',
                        textTransform: 'none',
                        fontWeight: 600,
                        color: 'var(--n-ink-88)',
                        border: '1px solid var(--n-line-177)',
                        '&:hover': {
                            backgroundColor: 'var(--n-fill-179)',
                            border: '1px solid var(--n-line-180)',
                        }
                    }}
                >
                    {t('common:actions.cancel')}
                </Button>
                <Button
                    onClick={handleConfirm}
                    variant="contained"
                    startIcon={<DeleteIcon />}
                    sx={{
                        borderRadius: '12px',
                        padding: '10px 20px',
                        textTransform: 'none',
                        fontWeight: 600,
                        background: 'var(--n-grad-172)',
                        boxShadow: 'var(--n-shadow-181)',
                        '&:hover': {
                            background: 'var(--n-grad-182)',
                            boxShadow: 'var(--n-shadow-183)',
                        }
                    }}
                >
                    {t('deleteConfirm.deleteButton')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default DeleteConfirmationDialog;
