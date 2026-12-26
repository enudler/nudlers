import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import SummarizeIcon from '@mui/icons-material/Summarize';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import DonutSmallIcon from '@mui/icons-material/DonutSmall';
import ShowChartIcon from '@mui/icons-material/ShowChart';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useTranslation } from 'react-i18next';
import type { PhoneNavProps } from './layouts/registry';

export const ITEMS = [
    { view: 'summary', label: 'view.summary', Icon: SummarizeIcon },
    { view: 'dashboard', label: 'view.transactions', Icon: ReceiptLongIcon },
    { view: 'breakdown', label: 'view.breakdown', Icon: DonutSmallIcon },
    { view: 'projection', label: 'view.projection', Icon: ShowChartIcon },
] as const;

const item = { flex: 1, minWidth: 0, minHeight: 56, flexDirection: 'column', gap: '2px', fontSize: '14px', fontFamily: 'inherit', borderTop: '3px solid transparent' } as const;

/** The menu at the bottom of a phone, with a line over the active item. */
const PhoneTabBar: React.FC<PhoneNavProps> = ({ currentView, onViewChange, onMore }) => {
    const { t } = useTranslation('nav');
    return (
        <Box
            component="nav"
            sx={{
                display: { xs: 'flex', md: 'none' }, position: 'fixed', insetInline: 0, bottom: 0, zIndex: 1100,
                backgroundColor: 'var(--n-bg-surface)', borderTop: '1px solid', borderColor: 'divider',
                paddingBottom: 'env(safe-area-inset-bottom)',
            }}
        >
            {ITEMS.map(({ view, label, Icon }) => {
                const active = currentView === view;
                return (
                    <ButtonBase
                        key={view}
                        onClick={() => onViewChange(view)}
                        aria-current={active ? 'page' : undefined}
                        sx={{ ...item, ...(active && { borderTopColor: 'var(--n-accent)', fontWeight: 800 }) }}
                    >
                        <Icon fontSize="small" />
                        {t(label)}
                    </ButtonBase>
                );
            })}
            <ButtonBase onClick={onMore} sx={item}>
                <MoreHorizIcon fontSize="small" />
                {t('menu.more')}
            </ButtonBase>
        </Box>
    );
};

export default PhoneTabBar;
