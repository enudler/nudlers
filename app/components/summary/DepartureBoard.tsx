import React from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../context/LocaleContext';
import type { BoardRow } from '../../utils/board';
import { Balance, money } from './format';

// One grid for the heading and the rows, in px: em would follow each row's own font size.
// The board's own width picks the columns, not the window's: side panels narrow the board.
export const BOARD_COLUMNS = {
    /** A phone, or a board squeezed by a side panel: "remains" goes under the name. */
    narrow: '64px minmax(0, 1fr) 96px',
    /** The day is dropped so the name keeps its room. */
    mid: '88px minmax(0, 1fr) 100px 130px',
    wide: '120px 72px minmax(0, 1fr) 130px 150px',
} as const;
const MID = '@container (min-width: 800px)';
/** From these board widths the name keeps at least 260px with all five columns. */
const wideFrom = (action: boolean) => `@container (min-width: ${action ? 920 : 860}px)`;
/** `mid` adds to the mid-width rule: a second MID key would replace the columns and gap. */
export const boardGrid = (action: boolean, mid: { minHeight?: number } = {}) => {
    const columns = (value: string) => (action ? `${value} 44px` : value);
    return {
        display: 'grid',
        // on a narrow board the row's action sits under the name, not in its own column
        gridTemplateColumns: BOARD_COLUMNS.narrow,
        columnGap: '12px',
        alignItems: 'center',
        paddingInline: 'var(--n-edge, 16px)',
        [MID]: { gridTemplateColumns: columns(BOARD_COLUMNS.mid), columnGap: '20px', ...mid },
        [wideFrom(action)]: { gridTemplateColumns: columns(BOARD_COLUMNS.wide) },
    };
};
const wide = { display: 'none', [MID]: { display: 'block' } };
const dayCell = (action: boolean) => ({ display: 'none', [wideFrom(action)]: { display: 'block' } });
const narrow = { display: 'block', [MID]: { display: 'none' } };

/** The next payment is the amber row; the ones after it follow on the board surface. */
const DepartureBoard: React.FC<{ rows: BoardRow[]; action?: (row: BoardRow) => React.ReactNode }> = ({ rows, action }) => {
    const { t } = useTranslation('views');
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    const day = (date: string, options: Intl.DateTimeFormatOptions) =>
        new Date(`${date}T00:00:00Z`).toLocaleDateString(tag, { ...options, timeZone: 'UTC' });

    return (
        <Box role="table" aria-label={t('board.title')} sx={{ containerType: 'inline-size' }}>
            <Box role="row" sx={{ ...boardGrid(Boolean(action)), fontSize: '14px', color: 'text.secondary', paddingBlock: '4px', borderBottom: '1px solid', borderColor: 'divider' }}>
                <span role="columnheader">{t('board.when')}</span>
                <Box role="columnheader" sx={dayCell(Boolean(action))}>{t('board.day')}</Box>
                <span role="columnheader">{t('board.what')}</span>
                <Box role="columnheader" sx={wide}><div className="n-amount">{t('board.remains')}</div></Box>
                <span role="columnheader"><div className="n-amount">{t('board.amount')}</div></span>
                {action && <Box component="span" role="columnheader" sx={wide} />}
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
                            ...boardGrid(Boolean(action), { minHeight: 68 }),
                            minHeight: 56,
                            paddingBlock: '6px',
                            '& .n-board-figure': { fontSize: '28px', [MID]: { fontSize: '44px' } },
                            lineHeight: 1.1,
                            borderBottom: '1px solid',
                            borderColor: 'divider',
                            backgroundColor: 'var(--n-bg-surface)',
                            // on the amber row everything is ink, including income and error marks
                            ...(row.isNext && { backgroundColor: 'var(--n-accent)', color: 'var(--n-on-accent)', '& *': { color: 'inherit !important' } }),
                        }}
                    >
                        {/* the isolate keeps the date's order while the cell stays at the start edge */}
                        <span role="cell" className="n-board-figure"><bdi dir="ltr">{day(row.date, { day: '2-digit', month: '2-digit' })}</bdi></span>
                        <Box role="cell" sx={{ ...dayCell(Boolean(action)), fontSize: '17px', fontStretch: 'normal', fontWeight: 400, color: 'text.secondary' }}>
                            {day(row.date, { weekday: 'short' }).replace(/^יום\s+/, '')}
                        </Box>
                        <Box role="cell" sx={{ minWidth: 0 }}>
                            {row.isNext && <Box component="span" sx={{ display: 'block', fontSize: '14px', fontStretch: 'normal', whiteSpace: 'nowrap' }}>{t('board.next')}</Box>}
                            {/* break-word splits a word only when it alone is wider than the column */}
                            <Box component="span" className="n-board-figure" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'break-word' }}>
                                {row.name}
                            </Box>
                            {row.manual && <Box component="span" sx={{ display: 'block', fontSize: '14px', fontStretch: 'normal', fontWeight: 400 }}>{t('projection.manualBadge')}</Box>}
                            <Box sx={{ ...narrow, fontSize: '16px', fontStretch: 'normal', fontWeight: 400 }}>
                                {t('board.remains')} {remains}
                            </Box>
                        </Box>
                        <Box role="cell" sx={{ ...wide, fontSize: '32px', fontWeight: 500, color: 'text.secondary' }}><div className="n-amount">{remains}</div></Box>
                        <Box role="cell" sx={{ color: incoming ? 'var(--n-income)' : undefined, fontSize: '28px', [MID]: { fontSize: '48px' }, fontWeight: 750 }}>
                            <div className="n-amount">{money(row.amount, tag, true)}</div>
                        </Box>
                        {action && <Box component="span" role="cell" sx={{ gridColumn: '2', justifySelf: 'start', [MID]: { gridColumn: 'auto' } }}>{action(row)}</Box>}
                    </Box>
                );
            })}
        </Box>
    );
};

export default DepartureBoard;
