import React from 'react';
import { Box, Typography, LinearProgress, IconButton, Tooltip, useTheme } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import WarningIcon from '@mui/icons-material/Warning';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import { useTranslation } from 'react-i18next';
import OutlookLine from './OutlookLine';
import { useLayoutParts } from '../layouts/registry';
import { BudgetBar, BudgetMark } from '../BudgetState';

interface BudgetRowProps {
    category: string;
    limit: number;
    spent: number;
    remaining: number;
    percentUsed: number;
    isOverBudget: boolean;
    onEdit: () => void;
    onDelete: () => void;
    formatCurrency: (amount: number) => string;
    leftPerDay?: number | null;
    expectedEnd?: number | null;
    expectedOver?: boolean;
}

const BudgetRow: React.FC<BudgetRowProps> = ({
    category,
    limit,
    spent,
    remaining,
    percentUsed,
    isOverBudget,
    onEdit,
    onDelete,
    formatCurrency,
    leftPerDay,
    expectedEnd,
    expectedOver
}) => {
    const _theme = useTheme();
    const { t } = useTranslation('views');
    // a board layout says "over" and "near" with a word and an icon, and hatches the bar
    const marked = Boolean(useLayoutParts().BudgetLine);

    const getProgressColor = (percent: number) => {
        if (percent >= 100) return 'var(--n-error)';
        if (percent >= 80) return 'var(--n-warning)';
        return 'var(--n-success)';
    };

    const progressColor = getProgressColor(percentUsed);

    return (
        <Box
            className="n-card n-card-hover"
            sx={{
                display: 'flex',
                flexDirection: 'column',
                p: 2,
                mb: 2,
                gap: 1.5,
                position: 'relative',
                border: isOverBudget ? '1px solid var(--n-error-opacity)' : '1px solid var(--n-border)',
                background: isOverBudget
                    ? 'var(--n-grad-61)'
                    : 'var(--n-bg-surface)'
            }}
        >
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Box
                        sx={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            bgcolor: progressColor,
                            boxShadow: `0 0 10px ${progressColor}`
                        }}
                    />
                    <Typography variant="body1" sx={{ fontWeight: 700, color: 'var(--n-text-primary)' }}>
                        {category}
                    </Typography>
                </Box>

                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    <Box sx={{ textAlign: 'right' }}>
                        <Typography variant="body2" className="n-figure n-amount" sx={{ fontWeight: 800, color: isOverBudget ? 'var(--n-error)' : 'var(--n-text-primary)' }}>
                            {formatCurrency(spent)}
                        </Typography>
                        <Typography variant="caption" sx={{ color: 'var(--n-text-muted)', fontWeight: 600 }}>
                            {t('budget.ofAmount', { amount: formatCurrency(limit) })}
                        </Typography>
                    </Box>

                    <Box sx={{ display: 'flex', gap: 0.5 }}>
                        <Tooltip title={t('budget.tooltipEditBudget')}>
                            <IconButton size="small" onClick={onEdit} sx={{ color: 'var(--n-text-muted)', '&:hover': { color: 'var(--n-primary)' } }}>
                                <EditIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                        <Tooltip title={t('budget.tooltipDeleteBudget')}>
                            <IconButton size="small" onClick={onDelete} sx={{ color: 'var(--n-text-muted)', '&:hover': { color: 'var(--n-error)' } }}>
                                <DeleteIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    </Box>
                </Box>
            </Box>

            <Box sx={{ width: '100%', position: 'relative' }}>
                {marked ? <BudgetBar spent={spent} limit={limit} /> : <LinearProgress
                    variant="determinate"
                    value={Math.max(0, Math.min(percentUsed, 100))}
                    sx={{
                        height: 6,
                        borderRadius: 3,
                        bgcolor: 'var(--n-bg-surface-alt)',
                        '& .MuiLinearProgress-bar': {
                            borderRadius: 3,
                            background: `linear-gradient(90deg, color-mix(in srgb, ${progressColor} 86.67%, transparent) 0%, ${progressColor} 100%)`,
                        }
                    }}
                />}
            </Box>

            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    {marked && <BudgetMark spent={spent} limit={limit} />}
                    {isOverBudget ? (
                        <>
                            <WarningIcon sx={{ fontSize: 14, color: 'var(--n-error)' }} />
                            <Typography variant="caption" sx={{ color: 'var(--n-error)', fontWeight: 700 }}>
                                {t('budget.overBudgetByAmount', { amount: formatCurrency(Math.abs(remaining)) })}
                            </Typography>
                        </>
                    ) : (
                        <>
                            {!(marked && percentUsed >= 80) && <CheckCircleIcon sx={{ fontSize: 14, color: 'var(--n-success)' }} />}
                            <Typography variant="caption" sx={{ color: 'var(--n-success)', fontWeight: 700 }}>
                                {t('budget.remainingByAmount', { amount: formatCurrency(remaining) })}
                            </Typography>
                        </>
                    )}
                </Box>
                <Typography variant="caption" sx={{ color: 'var(--n-text-muted)', fontWeight: 700 }}>
                    {t('budget.percentUsed', { percent: percentUsed.toFixed(0) })}
                </Typography>
            </Box>

            <OutlookLine
                leftPerDay={leftPerDay}
                expectedEnd={expectedEnd}
                expectedOver={expectedOver}
                budget={limit}
                isOverBudget={isOverBudget}
                formatCurrency={formatCurrency}
            />
        </Box>
    );
};

export default BudgetRow;
