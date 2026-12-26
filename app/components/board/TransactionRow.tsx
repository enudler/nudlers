import React, { useState } from 'react';
import { Box, ButtonBase, Collapse } from '@mui/material';
import { useLocale } from '../../context/LocaleContext';
import { money, SIZED_AMOUNT } from '../summary/format';

export interface TransactionRowProps {
    date: string;
    name: string;
    amount: number;
    /** The amount as sent, shown under the counted one. */
    sent?: React.ReactNode;
    /** Keeps the details open, e.g. while editing. */
    open?: boolean;
    children: React.ReactNode;
}

/** A timetable row on a phone: date, name, amount. Tapping it shows the details and actions. */
const TransactionRow: React.FC<TransactionRowProps> = ({ date, name, amount, sent, open, children }) => {
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    const [expanded, setExpanded] = useState(false);
    const shown = expanded || Boolean(open);

    return (
        <Box sx={{ width: '100%' }}>
            <ButtonBase
                onClick={() => setExpanded(!expanded)}
                aria-expanded={shown}
                sx={{ width: '100%', minHeight: 48, display: 'grid', gridTemplateColumns: '48px minmax(0, 1fr) auto', columnGap: '12px', textAlign: 'start', font: 'inherit' }}
            >
                <bdi dir="ltr">{new Date(date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' })}</bdi>
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700 }}>{name}</Box>
                <Box component="span" className="n-figure" sx={{ fontSize: '24px', ...SIZED_AMOUNT }}><div className="n-amount">{money(amount, tag, true, 2)}</div></Box>
                {/* spans the flexible name column, so it never widens the amount column */}
                {sent && <Box component="span" className="n-amount" sx={{ gridColumn: '2 / -1', justifySelf: 'end' }}>{sent}</Box>}
            </ButtonBase>
            <Collapse in={shown} unmountOnExit>{children}</Collapse>
        </Box>
    );
};

export default TransactionRow;
