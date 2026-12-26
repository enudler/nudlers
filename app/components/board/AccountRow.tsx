import React from 'react';
import { Box, Button, IconButton, Switch, Tooltip, Typography } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import SyncIcon from '@mui/icons-material/Sync';
import DeleteIcon from '@mui/icons-material/Delete';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../context/LocaleContext';
import { BANK_VENDORS } from '../../utils/constants';
import type { AccountCardProps } from '../AccountCard';

/** An account as a flat row: name, number, last sync, actions. */
const AccountRow: React.FC<AccountCardProps> = ({
    account, isVaultLocked, ownedCards = [], onEdit, onSync, onTruncate, onDelete, onToggleActive, onToggleCardVisibility,
}) => {
    const { t } = useTranslation('views');
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    const isBank = BANK_VENDORS.includes(account.vendor);
    const synced = account.last_synced_at
        ? new Date(account.last_synced_at).toLocaleString(tag, { dateStyle: 'short', timeStyle: 'short' })
        : t('accounts.neverSynced');
    const action = (label: string, icon: React.ReactNode, onClick: () => void, disabled: boolean) => (
        <Tooltip title={label}>
            <span><IconButton aria-label={label} onClick={onClick} disabled={disabled}>{icon}</IconButton></span>
        </Tooltip>
    );

    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 3, rowGap: 0.5, paddingBlock: '10px', paddingInline: 'var(--n-edge, 16px)', borderBottom: '1px solid', borderColor: 'divider' }}>
            <Box sx={{ flex: '1 1 200px', minWidth: 0 }}>
                <Typography sx={{ fontWeight: 700 }}>{account.nickname || account.vendor}</Typography>
                <Typography variant="caption" color="text.secondary">
                    {isBank ? t('accounts.bankAccount') : t('accounts.creditCard')}
                    {isBank && account.bank_account_number && <> · <bdi dir="ltr">{account.bank_account_number}</bdi></>}
                </Typography>
            </Box>
            <Box sx={{ flex: '0 1 200px' }}>
                <Typography variant="caption" color="text.secondary" component="div">{t('accounts.lastSynced')}</Typography>
                <Typography variant="body2">{synced}</Typography>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
                <Switch checked={account.is_active} onChange={() => onToggleActive(account)} />
                {action(isVaultLocked ? t('accounts.unlockToSync') : t('accounts.syncNow'), <SyncIcon />, () => onSync(account), !account.is_active || isVaultLocked)}
                {action(isVaultLocked ? t('accounts.unlockToEdit') : t('accounts.edit'), <EditIcon />, () => onEdit(account), isVaultLocked)}
                {action(isVaultLocked ? t('accounts.unlockToDelete') : t('accounts.deleteAllData'), <DeleteSweepIcon />, () => onTruncate(account), isVaultLocked)}
                {action(isVaultLocked ? t('accounts.unlockToRemove') : t('accounts.remove'), <DeleteIcon />, () => onDelete(account.id), isVaultLocked)}
            </Box>
            {ownedCards.length > 0 && (
                <Box sx={{ flexBasis: '100%', display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                    {ownedCards.map((card) => {
                        const last4 = card.account_number.slice(-4);
                        return (
                            <Tooltip key={card.id} title={card.is_hidden ? t('accounts.card.hiddenClickToShow', { last4 }) : t('accounts.card.visibleClickToHide', { last4 })}>
                                <Button
                                    variant="outlined"
                                    aria-pressed={!card.is_hidden}
                                    startIcon={card.is_hidden ? <VisibilityOffIcon /> : <VisibilityIcon />}
                                    onClick={() => onToggleCardVisibility?.(card.id, !card.is_hidden)}
                                    sx={card.is_hidden ? { textDecoration: 'line-through', color: 'text.secondary' } : undefined}
                                >
                                    <bdi dir="ltr">{last4}</bdi>
                                </Button>
                            </Tooltip>
                        );
                    })}
                </Box>
            )}
        </Box>
    );
};

export default AccountRow;
