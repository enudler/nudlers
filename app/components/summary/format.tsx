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

/** A balance. Below zero it says so with a sign, an icon and a word. */
export const Balance: React.FC<{ value: number; localeTag: string; overdrawn: string; symbol?: string }> = ({ value, localeTag, overdrawn, symbol }) => (
    <Box component="span" sx={value < 0 ? { color: 'error.main' } : undefined}>
        {value < 0 && <WarningAmberIcon titleAccess={overdrawn} sx={{ fontSize: '0.6em', verticalAlign: 'baseline', marginInlineEnd: '4px' }} />}
        <span dir="ltr">{money(value, localeTag, false, 0, symbol)}</span>
        {value < 0 && <Box component="span" sx={{ display: 'block', fontSize: '14px', fontStretch: 'normal' }}>{overdrawn}</Box>}
    </Box>
);
