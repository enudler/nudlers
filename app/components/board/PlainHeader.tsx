import React, { useState } from 'react';
import { Box, CircularProgress, IconButton, TextField, ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import SearchIcon from '@mui/icons-material/Search';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../context/LocaleContext';
import type { PageHeaderProps } from '../PageHeader';

const select = { minHeight: 44, width: 'auto' } as const;

/** A title line on the ground with the period controls under it, closed by one rule. */
const PlainHeader: React.FC<PageHeaderProps> = ({
    title, stats, showDateSelectors, dateRangeMode, onDateRangeModeChange, selectedYear, onYearChange,
    selectedMonth, onMonthChange, uniqueYears = [], uniqueMonths = [], customStartDate, onCustomStartDateChange,
    customEndDate, onCustomEndDateChange, onRefresh, showSearch, searchQuery, onSearchQueryChange, onSearchSubmit,
    isSearching, extraControls, actions, startDate, endDate,
}) => {
    const { t } = useTranslation('pageHeader');
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    const day = (date: string) => new Date(date).toLocaleDateString(tag, { day: 'numeric', month: 'short' });
    const custom = dateRangeMode === 'custom';
    // on a phone the search field would add a fourth row, so it waits behind its icon
    const [searching, setSearching] = useState(false);
    const searchable = Boolean(showSearch && onSearchSubmit);
    const searchShown = searching || Boolean(searchQuery);

    return (
        <Box component="header" sx={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingBlock: '8px', paddingInline: 'var(--n-edge, 16px)', marginBottom: '8px', borderBottom: '1px solid', borderColor: 'divider' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1.5, flex: 1, minWidth: 0 }}>
                    <Box component="h1" sx={{ margin: 0, fontSize: '24px', fontWeight: 700 }}>{title}</Box>
                    {showDateSelectors && startDate && endDate && (
                        <Box component="span" sx={{ fontSize: '14px', color: 'text.secondary' }}>{day(startDate)} – {day(endDate)}</Box>
                    )}
                </Box>
                {stats}
                {searchable && (
                    <IconButton aria-label={t('search')} aria-expanded={searchShown} onClick={() => setSearching(!searching)} sx={{ display: { sm: 'none' } }}>
                        <SearchIcon />
                    </IconButton>
                )}
                {onRefresh && (
                    <Tooltip title={t('refresh')}>
                        <IconButton aria-label={t('refresh')} onClick={onRefresh}><RefreshIcon /></IconButton>
                    </Tooltip>
                )}
            </Box>

            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                {showDateSelectors && onDateRangeModeChange && (
                    <ToggleButtonGroup exclusive size="small" value={dateRangeMode} onChange={(_, mode) => mode && onDateRangeModeChange(mode)}>
                        {(['calendar', 'billing', 'custom'] as const).map((mode) => (
                            <ToggleButton key={mode} value={mode} sx={{ paddingInline: '10px' }}>{t(`dateMode.${mode}`)}</ToggleButton>
                        ))}
                    </ToggleButtonGroup>
                )}
                {showDateSelectors && !custom && onYearChange && onMonthChange && (
                    <Box sx={{ display: 'flex', gap: 1 }}>
                        <select value={selectedYear} onChange={onYearChange} className="n-select" style={select} aria-label={t('ariaYear')}>
                            {uniqueYears.map((y) => <option key={y} value={y}>{y}</option>)}
                        </select>
                        <select value={selectedMonth} onChange={onMonthChange} className="n-select" style={select} aria-label={t('ariaMonth')}>
                            {uniqueMonths.map((m) => <option key={m} value={m}>{new Date(`2024-${m}-01`).toLocaleDateString(tag, { month: 'long' })}</option>)}
                        </select>
                    </Box>
                )}
                {showDateSelectors && custom && onCustomStartDateChange && onCustomEndDateChange && (
                    <Box sx={{ display: 'flex', gap: 1, flex: '1 1 240px', maxWidth: 360, '& .MuiTextField-root': { flex: 1, minWidth: 0 }, '& .MuiInputBase-root': { minHeight: 44 } }}>
                        <TextField type="date" size="small" value={customStartDate} onChange={(e) => onCustomStartDateChange(e.target.value)} />
                        <TextField type="date" size="small" value={customEndDate} onChange={(e) => onCustomEndDateChange(e.target.value)} />
                    </Box>
                )}
                {actions || extraControls}
                {showSearch && onSearchSubmit && (
                    <Box component="form" onSubmit={onSearchSubmit} sx={{ display: { xs: searchShown ? 'flex' : 'none', sm: 'flex' }, gap: 1, flex: '1 1 200px', maxWidth: 320 }}>
                        <TextField size="small" fullWidth placeholder={t('search')} value={searchQuery ?? ''} onChange={(e) => onSearchQueryChange?.(e.target.value)} />
                        <IconButton type="submit" aria-label={t('search')} disabled={isSearching}>
                            {isSearching ? <CircularProgress size={18} /> : <SearchIcon />}
                        </IconButton>
                    </Box>
                )}
            </Box>
        </Box>
    );
};

export default PlainHeader;
