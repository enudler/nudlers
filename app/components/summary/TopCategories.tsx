import React from 'react';
import { Box } from '@mui/material';
import { useLocale } from '../../context/LocaleContext';
import { money, amountColumn, SIZED_AMOUNT } from './format';

export interface CategoryTotal { name: string; total: number }

/** The largest categories as thin lines, each with its amount. */
const TopCategories: React.FC<{ categories: CategoryTotal[] }> = ({ categories }) => {
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    const largest = Math.max(1, ...categories.map((c) => Math.abs(c.total)));
    return (
        <Box component="ul" style={amountColumn(categories.map((c) => money(c.total, tag, false, 2)))} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {categories.map((c) => (
                <Box component="li" key={c.name} sx={{ paddingBlock: '8px', borderBottom: '1px solid', borderColor: 'divider' }}>
                    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'baseline', gap: 2 }}>
                        <span>{c.name}</span>
                        <Box component="span" className="n-figure" sx={{ fontSize: '24px', ...SIZED_AMOUNT }}><div className="n-amount">{money(c.total, tag, false, 2)}</div></Box>
                    </Box>
                    <Box aria-hidden sx={{ height: 3, width: `${(Math.abs(c.total) / largest) * 100}%`, backgroundColor: 'text.primary' }} />
                </Box>
            ))}
        </Box>
    );
};

export default TopCategories;
