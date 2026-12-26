import React, { useState } from 'react';
import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    Button,
    Box,
    Typography,
    TextField,
    Checkbox,
    FormControlLabel,
    CircularProgress,
    Alert
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import DownloadIcon from '@mui/icons-material/Download';
import { getTodayISODate } from '../utils/dateUtils';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import { useTranslation } from 'react-i18next';

interface DeleteAllTransactionsDialogProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
}

const DeleteAllTransactionsDialog: React.FC<DeleteAllTransactionsDialogProps> = ({
    open,
    onClose,
    onSuccess
}) => {
    const theme = useTheme();
    const { t } = useTranslation(['misc', 'common']);
    const [confirmText, setConfirmText] = useState('');
    const [createBackup, setCreateBackup] = useState(true);
    const [backupDownloaded, setBackupDownloaded] = useState(false);
    const [isDownloading, setIsDownloading] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleClose = () => {
        if (!isDownloading && !isDeleting) {
            setConfirmText('');
            setCreateBackup(true);
            setBackupDownloaded(false);
            setError(null);
            onClose();
        }
    };

    const handleDownloadBackup = async () => {
        setIsDownloading(true);
        setError(null);

        try {
            const response = await fetch('/api/maintenance/database/export');
            if (!response.ok) {
                throw new Error(t('misc:deleteAll.errors.exportFailed'));
            }

            const data = await response.json();

            // Create a blob and download it
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `database-backup-${getTodayISODate()}.json`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);

            setBackupDownloaded(true);
        } catch (err) {
            setError(err instanceof Error ? err.message : t('misc:deleteAll.errors.downloadFailed'));
        } finally {
            setIsDownloading(false);
        }
    };

    const handleDelete = async () => {
        if (confirmText !== 'DELETE') {
            setError(t('misc:deleteAll.errors.typeDelete'));
            return;
        }

        if (createBackup && !backupDownloaded) {
            setError(t('misc:deleteAll.errors.downloadFirst'));
            return;
        }

        setIsDeleting(true);
        setError(null);

        try {
            const response = await fetch('/api/transactions', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ confirm: true })
            });

            if (!response.ok) {
                throw new Error('Failed to delete transactions');
            }

            const _result = await response.json();
            onSuccess();
            handleClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : t('misc:deleteAll.errors.deleteFailed'));
        } finally {
            setIsDeleting(false);
        }
    };

    const isDeleteEnabled = confirmText === 'DELETE' && (!createBackup || backupDownloaded);

    return (
        <Dialog
            open={open}
            onClose={handleClose}
            maxWidth="sm"
            fullWidth
            slotProps={{
                paper: {
                    style: {
                        borderRadius: '16px',
                        background: 'var(--n-grad-168)',
                        backdropFilter: 'blur(20px)',
                        border: `2px solid ${theme.palette.error.main}`
                    }
                }
            }}
        >
            <DialogTitle sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                color: theme.palette.error.main,
                fontWeight: 600,
                borderBottom: `1px solid ${theme.palette.divider}`,
                pb: 2
            }}>
                <WarningAmberIcon />
                {t('misc:deleteAll.title')}
            </DialogTitle>
            <DialogContent sx={{ pt: 3 }}>
                {error && (
                    <Alert severity="error" icon={<ErrorIcon />} sx={{ mb: 2 }}>
                        {error}
                    </Alert>
                )}

                <Box sx={{ mb: 3 }}>
                    <Typography variant="body1" sx={{ mb: 2, fontWeight: 500 }}>
                        ⚠️ {t('misc:deleteAll.warningPrimary')}
                    </Typography>
                    <Typography variant="body2" sx={{ color: theme.palette.text.secondary, mb: 2 }}>
                        {t('misc:deleteAll.warningSecondary')}
                    </Typography>
                </Box>

                <FormControlLabel
                    control={
                        <Checkbox
                            checked={createBackup}
                            onChange={(e) => {
                                setCreateBackup(e.target.checked);
                                if (!e.target.checked) {
                                    setBackupDownloaded(false);
                                }
                            }}
                            sx={{
                                color: theme.palette.primary.main,
                                '&.Mui-checked': {
                                    color: theme.palette.primary.main,
                                },
                            }}
                        />
                    }
                    label={t('misc:deleteAll.backupOption')}
                    sx={{ mb: 2 }}
                />

                {createBackup && (
                    <Box sx={{ mb: 3, pl: 4 }}>
                        <Button
                            variant="outlined"
                            startIcon={isDownloading ? <CircularProgress size={16} /> : backupDownloaded ? <CheckCircleIcon /> : <DownloadIcon />}
                            onClick={handleDownloadBackup}
                            disabled={isDownloading || backupDownloaded}
                            sx={{
                                borderColor: backupDownloaded ? 'var(--n-line-106)' : theme.palette.primary.main,
                                color: backupDownloaded ? 'var(--n-ink-101)' : theme.palette.primary.main,
                                '&:hover': {
                                    borderColor: backupDownloaded ? 'var(--n-line-106)' : theme.palette.primary.dark,
                                    backgroundColor: backupDownloaded ? 'var(--n-fill-80)' : 'var(--n-fill-55)'
                                }
                            }}
                        >
                            {isDownloading ? t('misc:deleteAll.downloading') : backupDownloaded ? t('misc:deleteAll.backupDownloaded') : t('misc:deleteAll.downloadBackup')}
                        </Button>
                    </Box>
                )}

                <Box sx={{ mb: 2 }}>
                    <Typography variant="body2" sx={{ mb: 1, fontWeight: 500 }}>
                        {t('misc:deleteAll.typeToConfirm')}
                    </Typography>
                    <TextField
                        fullWidth
                        value={confirmText}
                        onChange={(e) => setConfirmText(e.target.value.toUpperCase())}
                        placeholder={t('misc:deleteAll.placeholder')}
                        variant="outlined"
                        size="small"
                        autoComplete="off"
                        sx={{
                            '& .MuiOutlinedInput-root': {
                                color: theme.palette.text.primary,
                                '& fieldset': {
                                    borderColor: confirmText === 'DELETE' ? theme.palette.error.main : theme.palette.divider,
                                },
                            }
                        }}
                    />
                </Box>
            </DialogContent>
            <DialogActions sx={{ p: 2, borderTop: `1px solid ${theme.palette.divider}` }}>
                <Button
                    onClick={handleClose}
                    disabled={isDownloading || isDeleting}
                    sx={{ color: theme.palette.text.secondary }}
                >
                    {t('common:actions.cancel')}
                </Button>
                <Button
                    onClick={handleDelete}
                    disabled={!isDeleteEnabled || isDeleting}
                    variant="contained"
                    startIcon={isDeleting ? <CircularProgress size={16} color="inherit" /> : <DeleteSweepIcon />}
                    sx={{
                        backgroundColor: theme.palette.error.main,
                        '&:hover': {
                            backgroundColor: theme.palette.error.dark,
                        },
                        '&:disabled': {
                            backgroundColor: theme.palette.action.disabledBackground,
                            color: theme.palette.action.disabled
                        }
                    }}
                >
                    {isDeleting ? t('misc:deleteAll.deleting') : t('misc:deleteAll.deleteButton')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default DeleteAllTransactionsDialog;
