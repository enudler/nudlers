import React from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../context/LocaleContext';
import type { BoardRow } from '../../utils/board';
import { Balance, money } from './format';

// One grid for the heading and the rows, in px: em would follow each row's own font size.
export const BOARD_COLUMNS = {
    xs: '64px minmax(0, 1fr) 96px',
    /** 900 to 1199px: the day is dropped so the name keeps its room. */
    md: '88px minmax(0, 1fr) 100px 130px',
    lg: '120px 72px minmax(0, 1fr) 130px 150px',
} as const;
const columns = (action: boolean) => Object.fromEntries(
    Object.entries(BOARD_COLUMNS).map(([size, value]) => [size, action ? `${value} 44px` : value]),
);
const grid = (action: boolean) => ({
    display: 'grid',
    gridTemplateColumns: columns(action),
    columnGap: { xs: '12px', lg: '20px' },
    alignItems: 'center',
    paddingInline: 'var(--n-edge, 16px)',
});
const wide = { display: { xs: 'none', md: 'block' } };
const dayCell = { display: { xs: 'none', lg: 'block' } };
const narrow = { display: { xs: 'block', md: 'none' } };

/** The next payment is the amber row; the ones after it follow on the board surface. */
const DepartureBoard: React.FC<{ rows: BoardRow[]; action?: (row: BoardRow) => React.ReactNode }> = ({ rows, action }) => {
    const { t } = useTranslation('views');
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    const day = (date: string, options: Intl.DateTimeFormatOptions) =>
        new Date(`${date}T00:00:00Z`).toLocaleDateString(tag, { ...options, timeZone: 'UTC' });

    return (
        <Box role="table" aria-label={t('board.title')}>
            <Box role="row" sx={{ ...grid(Boolean(action)), fontSize: '14px', color: 'text.secondary', paddingBlock: '4px', borderBottom: '1px solid', borderColor: 'divider' }}>
                <span role="columnheader">{t('board.when')}</span>
                <Box role="columnheader" sx={dayCell}>{t('board.day')}</Box>
                <span role="columnheader">{t('board.what')}</span>
                <Box role="columnheader" sx={wide}><div className="n-amount">{t('board.remains')}</div></Box>
                <span role="columnheader"><div className="n-amount">{t('board.amount')}</div></span>
                {action && <span role="columnheader" />}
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
                            ...grid(Boolean(action)),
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
                        {/* the isolate keeps the date's order while the cell stays at the start edge */}
                        <span role="cell"><bdi dir="ltr">{day(row.date, { day: '2-digit', month: '2-digit' })}</bdi></span>
                        <Box role="cell" sx={{ ...dayCell, fontSize: '17px', fontStretch: 'normal', fontWeight: 400, color: 'text.secondary' }}>
                            {day(row.date, { weekday: 'short' }).replace(/^יום\s+/, '')}
                        </Box>
                        <Box role="cell" sx={{ minWidth: 0 }}>
                            {row.isNext && <Box component="span" sx={{ display: 'block', fontSize: '14px', fontStretch: 'normal', whiteSpace: 'nowrap' }}>{t('board.next')}</Box>}
                            <Box component="span" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>
                                {row.name}
                            </Box>
                            {row.manual && <Box component="span" sx={{ display: 'block', fontSize: '14px', fontStretch: 'normal', fontWeight: 400 }}>{t('projection.manualBadge')}</Box>}
                            <Box sx={{ ...narrow, fontSize: '16px', fontStretch: 'normal', fontWeight: 400 }}>
                                {t('board.remains')} {remains}
                            </Box>
                        </Box>
                        <Box role="cell" sx={{ ...wide, fontSize: '32px', fontWeight: 500, color: 'text.secondary' }}><div className="n-amount">{remains}</div></Box>
                        <Box role="cell" sx={{ color: incoming ? 'var(--n-income)' : undefined, fontSize: { xs: '28px', md: '48px' }, fontWeight: 750 }}>
                            <div className="n-amount">{money(row.amount, tag, true)}</div>
                        </Box>
                        {action && <span role="cell">{action(row)}</span>}
                    </Box>
                );
            })}
        </Box>
    );
};

export default DepartureBoard;
