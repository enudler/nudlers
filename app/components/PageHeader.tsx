import React from 'react';
import { Box, Typography, IconButton, Tooltip, useTheme, TextField, CircularProgress } from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import DateRangeIcon from '@mui/icons-material/DateRange';
import TuneIcon from '@mui/icons-material/Tune';
import SearchIcon from '@mui/icons-material/Search';
import { DateRangeMode } from '../context/DateSelectionContext';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../context/LocaleContext';
import { useLayoutParts } from './layouts/registry';

export interface PageHeaderProps {
    title: string;
    description?: string;
    icon: React.ReactNode;
    stats?: React.ReactNode;

    // Date Selection
    showDateSelectors?: boolean;
    dateRangeMode?: DateRangeMode;
    onDateRangeModeChange?: (mode: DateRangeMode) => void;

    selectedYear?: string;
    onYearChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
    selectedMonth?: string;
    onMonthChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
    uniqueYears?: string[];
    uniqueMonths?: string[];

    // Custom Date Range
    customStartDate?: string;
    onCustomStartDateChange?: (value: string) => void;
    customEndDate?: string;
    onCustomEndDateChange?: (value: string) => void;

    // Refresh & Search
    onRefresh?: () => void;
    showSearch?: boolean;
    searchQuery?: string;
    onSearchQueryChange?: (query: string) => void;
    onSearchSubmit?: (e: React.FormEvent) => void;
    isSearching?: boolean;

    // Extra actions/controls (actions takes precedence over extraControls)
    extraControls?: React.ReactNode;
    actions?: React.ReactNode;

    // Billing info display
    startDate?: string;
    endDate?: string;
}

/** A theme's layout may replace the header. */
const PageHeader: React.FC<PageHeaderProps> = (props) => {
    const { PageHeader: Replacement } = useLayoutParts();
    return Replacement ? <Replacement {...props} /> : <BoxedHeader {...props} />;
};

const BoxedHeader: React.FC<PageHeaderProps> = ({
    title,
    description,
    icon,
    stats,
    showDateSelectors,
    dateRangeMode,
    onDateRangeModeChange,
    selectedYear,
    onYearChange,
    selectedMonth,
    onMonthChange,
    uniqueYears = [],
    uniqueMonths = [],
    customStartDate,
    onCustomStartDateChange,
    customEndDate,
    onCustomEndDateChange,
    onRefresh,
    showSearch,
    searchQuery,
    onSearchQueryChange,
    onSearchSubmit,
    isSearching,
    extraControls,
    actions,
    startDate,
    endDate
}) => {
    const theme = useTheme();
    const { t } = useTranslation('pageHeader');
    const { locale } = useLocale();
    const dateLocale = locale === 'he' ? 'he-IL' : 'en-US';

    return (
        <Box sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: '24px',
            padding: { xs: '20px', md: '32px' },
            borderRadius: '32px',
            marginBottom: '24px',
            marginTop: { xs: '56px', md: '40px' },
            marginLeft: { xs: '8px', md: '24px' },
            marginRight: { xs: '8px', md: '24px' },
            border: '1px solid var(--n-glass-border)',
            position: 'relative',
            overflow: 'hidden',
            boxShadow: 'var(--n-shadow-217)',
            background: 'var(--n-fill-116)',
            backdropFilter: 'blur(8px)',
        }} className="n-glass">

            {/* Background Decor */}
            <Box sx={{
                position: 'absolute',
                top: -100, right: -100,
                width: 400, height: 400,
                background: 'var(--n-grad-62)',
                zIndex: 0,
                pointerEvents: 'none'
            }} />

            {/* Row 1: Title & Stats */}
            <Box sx={{
                display: 'flex',
                flexDirection: { xs: 'column', md: 'row' },
                justifyContent: 'space-between',
                alignItems: { xs: 'flex-start', md: 'center' },
                gap: 3,
                position: 'relative',
                zIndex: 1
            }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                    <Box sx={{
                        background: 'var(--n-grad-95)',
                        width: 56, height: 56,
                        borderRadius: '16px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: 'var(--n-shadow-218)'
                    }}>
                        {icon}
                    </Box>
                    <Box>
                        <Box component="h1" className="gradient-text" sx={{
                            fontSize: { xs: '24px', md: '32px' },
                            fontWeight: 800,
                            margin: 0,
                            lineHeight: 1.2
                        }}>
                            {title}
                            {dateRangeMode !== 'custom' && selectedMonth && selectedYear && (
                                <Box component="span" sx={{
                                    display: { xs: 'none', sm: 'inline' },
                                    opacity: 0.9,
                                    fontSize: 'max(var(--n-font-min, 0px), 0.8em)',
                                    ml: 1.5,
                                    fontWeight: 500,
                                    color: theme.palette.text.secondary,
                                    textFillColor: 'initial',
                                    background: 'none',
                                    WebkitTextFillColor: 'currentColor'
                                }}>
                                    • {new Date(`2024-${selectedMonth}-01`).toLocaleDateString(dateLocale, { month: 'long' })} {selectedYear}
                                </Box>
                            )}
                        </Box>
                        {description && (
                            <Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 500, mt: 0.5 }}>
                                {description}
                            </Typography>
                        )}
                    </Box>
                </Box>

                {stats && (
                    <Box sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 3,
                        bgcolor: 'var(--n-fill-219)',
                        borderRadius: '20px',
                        padding: '12px 24px',
                        border: `1px solid ${theme.palette.divider}`,
                        minWidth: '200px'
                    }}>
                        {stats}
                    </Box>
                )}
            </Box>

            {/* Divider */}
            <Box sx={{ height: '1px', bgcolor: theme.palette.divider, opacity: 0.5 }} />

            {/* Row 2: Controls Toolbar */}
            <Box sx={{
                display: 'flex',
                flexDirection: { xs: 'column', lg: 'row' },
                justifyContent: 'space-between',
                alignItems: { xs: 'stretch', lg: 'center' },
                gap: 2,
                position: 'relative',
                zIndex: 1
            }}>

                {/* Left Group: Toggles & Pickers */}
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
                    {showDateSelectors && onDateRangeModeChange && (
                        <div style={{
                            display: 'flex',
                            background: 'var(--n-fill-220)',
                            padding: '4px',
                            borderRadius: '14px',
                            border: `1px solid ${theme.palette.divider}`
                        }}>
                            {[
                                { id: 'calendar', icon: <CalendarMonthIcon sx={{ fontSize: 18 }} />, label: t('dateMode.calendar') },
                                { id: 'billing', icon: <DateRangeIcon sx={{ fontSize: 18 }} />, label: t('dateMode.billing') },
                                { id: 'custom', icon: <TuneIcon sx={{ fontSize: 18 }} />, label: t('dateMode.custom') }
                            ].map((mode) => (
                                <button
                                    key={mode.id}
                                    onClick={() => onDateRangeModeChange(mode.id as DateRangeMode)}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '10px',
                                        border: 'none', cursor: 'pointer', fontSize: 'max(var(--n-font-min, 0px), 13px)', fontWeight: 600,
                                        background: dateRangeMode === mode.id ? 'var(--n-primary)' : 'transparent',
                                        color: dateRangeMode === mode.id ? 'var(--n-ink-47)' : theme.palette.text.secondary,
                                        transition: 'all 0.2s ease',
                                        boxShadow: dateRangeMode === mode.id ? 'var(--n-shadow-221)' : 'none'
                                    }}
                                >
                                    {mode.icon} {mode.label}
                                </button>
                            ))}
                        </div>
                    )}

                    {showDateSelectors && dateRangeMode !== 'custom' && onYearChange && onMonthChange && (
                        <Box sx={{ display: 'flex', gap: 1 }}>
                            <select
                                value={selectedYear}
                                onChange={onYearChange}
                                className="n-glass n-select"
                                style={{ minWidth: '110px' }}
                                aria-label={t('ariaYear')}
                            >
                                {uniqueYears.map(y => <option key={y} value={y}>{y}</option>)}
                            </select>
                            <select
                                value={selectedMonth}
                                onChange={onMonthChange}
                                className="n-glass n-select"
                                style={{ minWidth: '140px' }}
                                aria-label={t('ariaMonth')}
                            >
                                {uniqueMonths.map(m => (
                                    <option key={m} value={m}>
                                        {new Date(`2024-${m}-01`).toLocaleDateString(dateLocale, { month: 'long' })}
                                    </option>
                                ))}
                            </select>
                        </Box>
                    )}

                    {showDateSelectors && dateRangeMode === 'custom' && onCustomStartDateChange && onCustomEndDateChange && (
                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                            <TextField
                                type="date"
                                size="small"
                                value={customStartDate}
                                onChange={(e) => onCustomStartDateChange(e.target.value)}
                                sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px', bgcolor: 'background.paper', height: '40px' } }}
                            />
                            <Typography sx={{ color: 'text.secondary' }}>-</Typography>
                            <TextField
                                type="date"
                                size="small"
                                value={customEndDate}
                                onChange={(e) => onCustomEndDateChange(e.target.value)}
                                sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px', bgcolor: 'background.paper', height: '40px' } }}
                            />
                        </Box>
                    )}
                </Box>

                {/* Right Group: Search, Extra & Refresh */}
                <Box sx={{
                    display: 'flex',
                    gap: 2,
                    alignItems: 'center',
                    width: { xs: '100%', lg: 'auto' },
                    flexGrow: { lg: 1 },
                    justifyContent: { lg: 'flex-end' }
                }}>
                    {actions || extraControls}

                    {showSearch && onSearchSubmit && (
                        <Box
                            component="form"
                            onSubmit={onSearchSubmit}
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                background: 'var(--n-fill-220)',
                                padding: '4px 8px 4px 16px',
                                borderRadius: '14px',
                                border: `1px solid ${theme.palette.divider}`,
                                width: '100%',
                                maxWidth: '300px',
                                height: '40px',
                                transition: 'all 0.2s',
                                '&:focus-within': { borderColor: 'primary.main', boxShadow: 'var(--n-shadow-222)' }
                            }}
                        >
                            <input
                                type="text"
                                placeholder={t('search')}
                                value={searchQuery}
                                onChange={(e) => onSearchQueryChange?.(e.target.value)}
                                style={{
                                    border: 'none', background: 'transparent', outline: 'none', fontSize: '14px',
                                    width: '100%', color: theme.palette.text.primary, fontWeight: 500
                                }}
                            />
                            <IconButton type="submit" size="small" disabled={isSearching} sx={{ padding: '4px' }}>
                                {isSearching ? <CircularProgress size={18} /> : <SearchIcon fontSize="small" />}
                            </IconButton>
                        </Box>
                    )}

                    {onRefresh && (
                        <Tooltip title={t('refresh')}>
                            <IconButton
                                onClick={onRefresh}
                                className="n-glass"
                                sx={{
                                    borderRadius: '12px',
                                    color: 'primary.main',
                                    width: 40, height: 40,
                                    '&:hover': { transform: 'rotate(180deg)', bgcolor: 'primary.soft' }
                                }}
                            >
                                <RefreshIcon />
                            </IconButton>
                        </Tooltip>
                    )}
                </Box>
            </Box>

            {/* Date Range Badge - Row 3 */}
            {showDateSelectors && (
                <Box sx={{
                    display: 'flex',
                    justifyContent: 'center',
                    mt: -1,
                    position: 'relative',
                    zIndex: 1
                }}>
                    {dateRangeMode === 'billing' ? (
                        <span style={{
                            background: 'var(--n-fill-223)',
                            padding: '6px 16px',
                            borderRadius: '12px',
                            border: `1px solid ${theme.palette.primary.main}`,
                            color: theme.palette.primary.main,
                            fontSize: 'max(var(--n-font-min, 0px), 13px)',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px'
                        }}>
                            {t('badge.billingCycle', { label: selectedMonth && selectedYear ? new Date(parseInt(selectedYear), parseInt(selectedMonth) - 1, 1).toLocaleDateString(dateLocale, { month: 'long', year: 'numeric' }) : '' })}
                            {startDate && endDate && (
                                <Box component="span" sx={{ opacity: 0.7, fontWeight: 500, fontSize: 'max(var(--n-font-min, 0px), 12px)' }}>
                                    ({new Date(startDate).toLocaleDateString(dateLocale, { month: 'short', day: 'numeric' })} - {new Date(endDate).toLocaleDateString(dateLocale, { month: 'short', day: 'numeric', year: 'numeric' })})
                                </Box>
                            )}
                        </span>
                    ) : (
                        <span style={{
                            background: 'var(--n-fill-223)',
                            padding: '6px 16px',
                            borderRadius: '12px',
                            border: `1px solid ${theme.palette.primary.main}`,
                            color: theme.palette.primary.main,
                            fontSize: 'max(var(--n-font-min, 0px), 13px)',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px'
                        }}>
                            {dateRangeMode === 'custom' ? <TuneIcon sx={{ fontSize: 16 }} /> : <CalendarMonthIcon sx={{ fontSize: 16 }} />}
                            {t('badge.rangePrefixWithLabel', {
                                label: dateRangeMode === 'custom' ? t('badge.customRange') : t('badge.fullMonth'),
                                range: startDate && endDate ? `${new Date(startDate).toLocaleDateString(dateLocale, { month: 'short', day: 'numeric' })} - ${new Date(endDate).toLocaleDateString(dateLocale, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''
                            })}
                        </span>
                    )}
                </Box>
            )}
        </Box>
    );
};

export default PageHeader;
