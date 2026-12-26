import React from 'react';
import { Box } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';

/** Whole shekels, with an explicit sign so meaning never rests on colour. */
export const money = (n: number, localeTag: string, plus = false) => {
    const rounded = Math.round(n);
    const sign = rounded < 0 ? '−' : plus && rounded > 0 ? '+' : '';
    return `${sign}${Math.abs(rounded).toLocaleString(localeTag)}`;
};

/** A balance. Below zero it says so with a sign, an icon and a word. */
export const Balance: React.FC<{ value: number; localeTag: string; overdrawn: string }> = ({ value, localeTag, overdrawn }) => (
    <Box component="span" sx={value < 0 ? { color: 'error.main' } : undefined}>
        {value < 0 && <WarningAmberIcon titleAccess={overdrawn} sx={{ fontSize: '0.6em', verticalAlign: 'baseline', marginInlineEnd: '4px' }} />}
        <span dir="ltr">{money(value, localeTag)}</span>
        {value < 0 && <Box component="span" sx={{ display: 'block', fontSize: '14px', fontStretch: 'normal' }}>{overdrawn}</Box>}
    </Box>
);
