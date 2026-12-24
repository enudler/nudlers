import React from 'react';
import { Box, Typography } from '@mui/material';
import WarningIcon from '@mui/icons-material/Warning';
import { useTranslation } from 'react-i18next';

export interface Outlook {
    left_per_day: number | null;
    expected_end: number | null;
    expected_over: boolean;
}

interface OutlookLineProps {
    leftPerDay?: number | null;
    expectedEnd?: number | null;
    expectedOver?: boolean;
    budget: number;
    isOverBudget: boolean;
    formatCurrency: (amount: number) => string;
}

const OutlookLine: React.FC<OutlookLineProps> = ({
    leftPerDay = null,
    expectedEnd = null,
    expectedOver = false,
    budget,
    isOverBudget,
    formatCurrency
}) => {
    const { t } = useTranslation('views');

    if (leftPerDay === null && expectedEnd === null) return null;

    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 2, rowGap: 0.5 }}>
            {leftPerDay !== null && (
                <Typography variant="caption" sx={{ color: 'var(--n-text-primary)', fontWeight: 700 }}>
                    {t('budget.leftPerDay', { amount: formatCurrency(leftPerDay) })}
                </Typography>
            )}
            {expectedEnd !== null && (
                <Typography variant="caption" sx={{ color: isOverBudget ? 'var(--n-error)' : 'var(--n-text-muted)', fontWeight: 700 }}>
                    {t('budget.expectedEnd', { amount: formatCurrency(expectedEnd) })}
                </Typography>
            )}
            {expectedEnd !== null && expectedOver && !isOverBudget && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <WarningIcon sx={{ fontSize: 14, color: 'var(--n-warning)' }} />
                    <Typography variant="caption" sx={{ color: 'var(--n-warning)', fontWeight: 700 }}>
                        {t('budget.expectedOver', { amount: formatCurrency(expectedEnd - budget) })}
                    </Typography>
                </Box>
            )}
        </Box>
    );
};

export default OutlookLine;
