import React from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../context/LocaleContext';
import type { BoardRow } from '../../utils/board';
import { Balance, money } from './format';

const grid = {
    display: 'grid',
    gridTemplateColumns: { xs: '3.2em minmax(0, 1fr) auto', md: '4em 3em minmax(0, 1fr) 7em 7em' },
    columnGap: { xs: '12px', md: '24px' },
    alignItems: 'center',
    paddingInline: { xs: '12px', md: '16px' },
} as const;
const wide = { display: { xs: 'none', md: 'block' } };
const narrow = { display: { xs: 'block', md: 'none' } };

/** The next payment is the amber row; the ones after it follow on the board surface. */
const DepartureBoard: React.FC<{ rows: BoardRow[] }> = ({ rows }) => {
    const { t } = useTranslation('views');
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    const day = (date: string, options: Intl.DateTimeFormatOptions) =>
        new Date(`${date}T00:00:00Z`).toLocaleDateString(tag, { ...options, timeZone: 'UTC' });

    return (
        <Box role="table" aria-label={t('board.title')}>
            <Box role="row" sx={{ ...grid, fontSize: '14px', color: 'text.secondary', paddingBlock: '4px', borderBottom: '1px solid', borderColor: 'divider' }}>
                <span role="columnheader">{t('board.when')}</span>
                <Box role="columnheader" sx={wide}>{t('board.day')}</Box>
                <span role="columnheader">{t('board.what')}</span>
                <Box role="columnheader" sx={wide}><div className="n-amount">{t('board.remains')}</div></Box>
                <span role="columnheader"><div className="n-amount">{t('board.amount')}</div></span>
            </Box>
            {rows.map((row, index) => {
                const incoming = row.amount > 0;
                const remains = <Balance value={row.remainsAfter} localeTag={tag} overdrawn={t('board.overdrawn')} />;
                return (
                    <Box
                        role="row"
                        key={`${row.date}-${index}`}
                        className={row.isNext ? 'n-figure n-accent' : 'n-figure'}
                        data-next={row.isNext || undefined}
                        sx={{
                            ...grid,
                            minHeight: { xs: 56, md: 68 },
                            paddingBlock: '6px',
                            fontSize: { xs: '28px', md: '44px' },
                            lineHeight: 1.1,
                            borderBottom: '1px solid',
                            borderColor: 'divider',
                            backgroundColor: 'var(--n-bg-surface)',
                            // on the amber row everything is ink, including income and error marks
                            ...(row.isNext && { backgroundColor: 'var(--n-accent)', color: 'var(--n-on-accent)', '& *': { color: 'inherit !important' } }),
                        }}
                    >
                        <span role="cell" dir="ltr">{day(row.date, { day: '2-digit', month: '2-digit' })}</span>
                        <Box role="cell" sx={wide}>{day(row.date, { weekday: 'short' })}</Box>
                        <Box role="cell" sx={{ minWidth: 0 }}>
                            {row.isNext && <Box component="span" sx={{ display: 'block', fontSize: '14px', fontStretch: 'normal' }}>{t('board.next')}</Box>}
                            <Box component="span" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>
                                {row.name}
                            </Box>
                            <Box sx={{ ...narrow, fontSize: '16px', fontStretch: 'normal', fontWeight: 400 }}>
                                {t('board.remains')} {remains}
                            </Box>
                        </Box>
                        <Box role="cell" sx={wide}><div className="n-amount">{remains}</div></Box>
                        <Box role="cell" sx={{ color: incoming ? 'var(--n-income)' : undefined, fontSize: { xs: '28px', md: '48px' } }}>
                            <div className="n-amount">{money(row.amount, tag, true)}</div>
                        </Box>
                    </Box>
                );
            })}
        </Box>
    );
};

export default DepartureBoard;
