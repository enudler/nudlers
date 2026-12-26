/** How a budget stands, said with a word and an icon, and its bar. Colour never says it alone. */
import React from 'react';
import { Box } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { useTranslation } from 'react-i18next';

export const budgetState = (spent: number, limit: number) =>
    limit <= 0 ? 'none' : spent > limit ? 'over' : spent / limit >= 0.8 ? 'near' : 'ok';

export const BudgetMark: React.FC<{ spent: number; limit: number }> = ({ spent, limit }) => {
    const { t } = useTranslation('views');
    const state = budgetState(spent, limit);
    if (state !== 'over' && state !== 'near') return null;
    const Icon = state === 'over' ? ErrorOutlineIcon : WarningAmberIcon;
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '14px', fontWeight: 700, whiteSpace: 'nowrap', color: state === 'over' ? 'error.main' : 'warning.main' }}>
            <Icon sx={{ fontSize: 18 }} />
            {state === 'over' ? t('budget.overLabel') : t('budget.nearLimit')}
        </Box>
    );
};

export const BudgetBar: React.FC<{ spent: number; limit: number }> = ({ spent, limit }) => {
    const state = budgetState(spent, limit);
    const colour = state === 'over' ? 'var(--n-error)' : state === 'near' ? 'var(--n-warning)' : 'var(--n-text-primary)';
    return (
        <Box aria-hidden sx={{ height: 8, backgroundColor: 'var(--n-border)' }}>
            <Box sx={{
                height: '100%',
                width: `${limit > 0 ? Math.max(0, Math.min((spent / limit) * 100, 100)) : 0}%`,
                backgroundColor: colour,
                // hatching marks "over" without relying on the colour
                ...(state === 'over' && { backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 4px, var(--n-bg-main) 4px 6px)' }),
            }} />
        </Box>
    );
};
