import React from 'react';
import { Box } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';

/** Whole shekels unless `digits` asks for agorot, with an explicit sign so meaning never rests on colour. */
export const money = (n: number, localeTag: string, plus = false, digits = 0, symbol = '') => {
    const factor = 10 ** digits;
    const rounded = Math.round(n * factor) / factor;
    const sign = rounded < 0 ? '−' : plus && rounded > 0 ? '+' : '';
    return `${sign}${symbol}${Math.abs(rounded).toLocaleString(localeTag, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

/**
 * Sizes an amount column to the widest amount in its list: set `amountColumn` once on the list and
 * `SIZED_AMOUNT` on each amount, in a grid column that is `auto`. The hidden copy of the longest
 * amount is measured in the amounts' own font.
 */
export const amountColumn = (amounts: string[]) => {
    // separators are about half as wide as digits and signs
    const width = (s: string) => s.length - (s.match(/[.,\s]/g)?.length ?? 0) / 2;
    const longest = amounts.reduce((a, b) => (width(b) > width(a) ? b : a), '');
    return { '--n-longest': JSON.stringify(longest) } as React.CSSProperties;
};
export const SIZED_AMOUNT = {
    whiteSpace: 'nowrap',
    '&::before': { content: 'var(--n-longest)', display: 'block', height: 0, overflow: 'hidden', visibility: 'hidden' },
} as const;

/** A balance. Below zero it says so with a sign, an icon and a word. */
export const Balance: React.FC<{ value: number; localeTag: string; overdrawn: string; symbol?: string }> = ({ value, localeTag, overdrawn, symbol }) => (
    <Box component="span" sx={value < 0 ? { color: 'error.main' } : undefined}>
        {value < 0 && <WarningAmberIcon titleAccess={overdrawn} sx={{ fontSize: '0.6em', verticalAlign: 'baseline', marginInlineEnd: '4px' }} />}
        <span dir="ltr">{money(value, localeTag, false, 0, symbol)}</span>
        {value < 0 && <Box component="span" sx={{ display: 'block', fontSize: '14px', fontStretch: 'normal' }}>{overdrawn}</Box>}
    </Box>
);
