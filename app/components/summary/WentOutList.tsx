import React from 'react';
import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../context/LocaleContext';
import { money, amountColumn, SIZED_AMOUNT } from './format';

export interface SpentRow { date: string; name: string; price: number }

const row = { display: 'grid', columnGap: '12px', alignItems: 'center', minHeight: 44, borderBottom: '1px solid', borderColor: 'divider' } as const;

const WentOutList: React.FC<{ rows: SpentRow[] }> = ({ rows }) => {
    const { t } = useTranslation('views');
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    if (!rows.length) return <Typography sx={{ paddingBlock: 2 }}>{t('board.nothingWentOut')}</Typography>;
    return (
        <Box component="ul" style={amountColumn(rows.map((tx) => money(tx.price, tag, false, 2)))} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {rows.map((tx, index) => (
                <Box component="li" key={`${tx.date}-${index}`} sx={{ ...row, gridTemplateColumns: '3.5em minmax(0, 1fr) auto' }}>
                    <Box component="span" className="n-figure" dir="ltr" sx={{ fontSize: '22px' }}>
                        {new Date(tx.date).toLocaleDateString(tag, { day: '2-digit', month: '2-digit' })}
                    </Box>
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tx.name}</Box>
                    <Box component="span" className="n-figure" sx={{ fontSize: '24px', ...SIZED_AMOUNT }}><div className="n-amount">{money(tx.price, tag, false, 2)}</div></Box>
                </Box>
            ))}
        </Box>
    );
};

export default WentOutList;
