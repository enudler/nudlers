import React from 'react';
import { Box, useTheme } from '@mui/material';
import { CardVendorIcon } from './CardVendorsModal';
import { useCardVendors } from './CategoryDashboard/utils/useCardVendors';
import { useTranslation } from 'react-i18next';

interface AccountDisplayProps {
    /**
     * The transaction object containing account details.
     * Can be a full Transaction, Installment, or RecurringTransaction.
     */
    transaction: {
        vendor?: string;
        account_number?: string | null;
        transaction_type?: string | null;
        bank_nickname?: string | null;
        vendor_nickname?: string | null;
        bank_account_display?: string | null;
    };
    /**
     * Optional manual override for vendor if not available in transaction
     */
    vendorOverride?: string;
    /**
     * Show gradient background for the icon (more premium look)
     * Defaults to false (simple look)
     */
    premium?: boolean;
}

const BANK_VENDORS = ['hapoalim', 'leumi', 'mizrahi', 'discount', 'yahav', 'union', 'otsarHahayal', 'beinleumi', 'massad', 'pagi'];

/**
 * A unified component to display account or card information.
 * Handles both Bank accounts and Credit Cards.
 */
const AccountDisplay: React.FC<AccountDisplayProps & { compact?: boolean }> = React.memo(({ transaction, vendorOverride, premium = false, compact = false }) => {
    const theme = useTheme();
    const { t } = useTranslation('misc');
    const { getCardVendor, getCardNickname } = useCardVendors();

    // Determine if it's a bank account
    const isBank = transaction.transaction_type === 'bank' ||
        (transaction.vendor && BANK_VENDORS.includes(transaction.vendor));

    if (isBank) {
        const vendor = transaction.vendor || vendorOverride || 'unknown';
        const nickname = transaction.vendor_nickname || transaction.bank_nickname;
        const bankName = nickname || (BANK_VENDORS.includes(vendor) ? t(`accountDisplay.banks.${vendor}`, t('accountDisplay.fallbackBank')) : t('accountDisplay.fallbackBank'));
        const bankAccount = nickname ? null : (transaction.bank_account_display || transaction.account_number);

        return (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {premium ? (
                    <div style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '10px',
                        background: 'var(--n-grad-15)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: 'var(--n-shadow-39)'
                    }}>
                        <CardVendorIcon vendor={vendor} size={18} />
                    </div>
                ) : (
                    <CardVendorIcon vendor={vendor} size={24} />
                )}

                <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                    <span style={{
                        fontWeight: 700,
                        fontSize: compact ? 'max(var(--n-font-min, 0px), 11px)' : 'max(var(--n-font-min, 0px), 13px)',
                        color: theme.palette.text.primary,
                        whiteSpace: 'nowrap'
                    }}>
                        {bankName}
                    </span>
                    {bankAccount && (
                        <span style={{
                            fontSize: compact ? 'max(var(--n-font-min, 0px), 10px)' : 'max(var(--n-font-min, 0px), 11px)',
                            color: theme.palette.text.secondary,
                            fontWeight: 500
                        }}>
                            {bankAccount}
                        </span>
                    )}
                </Box>
            </Box>
        );
    }

    // It's a credit card (or unknown)
    if (transaction.account_number) {
        const last4 = transaction.account_number.slice(-4);
        const nickname = getCardNickname(transaction.account_number);
        const vendor = getCardVendor(transaction.account_number) || transaction.vendor || null;

        return (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {premium ? (
                    <div style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '10px',
                        background: 'var(--n-grad-40)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: 'var(--n-shadow-41)'
                    }}>
                        <CardVendorIcon vendor={vendor} size={18} />
                    </div>
                ) : (
                    <CardVendorIcon vendor={vendor} size={24} />
                )}

                {premium ? (
                    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                        {!compact && (
                            <span style={{
                                fontWeight: 700,
                                fontSize: 'max(var(--n-font-min, 0px), 13px)',
                                color: theme.palette.text.primary,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                maxWidth: '100px'
                            }}>
                                {nickname || vendor || t('accountDisplay.creditCard')}
                            </span>
                        )}
                        <span style={{
                            fontSize: 'max(var(--n-font-min, 0px), 11px)',
                            color: theme.palette.text.secondary,
                            fontFamily: 'monospace',
                            fontWeight: 500
                        }}>
                            •••• {last4}
                        </span>
                    </Box>
                ) : (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                        {nickname && (
                            <span style={{
                                fontWeight: 700,
                                color: theme.palette.text.primary,
                                fontSize: compact ? 'max(var(--n-font-min, 0px), 10px)' : 'max(var(--n-font-min, 0px), 12px)',
                                lineHeight: 1.1
                            }}>
                                {nickname}
                            </span>
                        )}
                        <span style={{
                            fontWeight: '500',
                            color: theme.palette.text.secondary,
                            backgroundColor: 'var(--n-fill-42)',
                            padding: compact ? '2px 4px' : '4px 8px',
                            borderRadius: '6px',
                            fontSize: compact ? 'max(var(--n-font-min, 0px), 10px)' : 'max(var(--n-font-min, 0px), 11px)',
                            display: 'inline-block',
                            width: 'fit-content'
                        }}>
                            •••• {last4}
                        </span>
                    </Box>
                )}
            </Box>
        );
    }

    return <span style={{ color: theme.palette.text.disabled }}>—</span>;
});

AccountDisplay.displayName = 'AccountDisplay';


export default AccountDisplay;
