import React, { useState } from 'react';
import { TableVirtuoso } from 'react-virtuoso';
import Alert from '@mui/material/Alert';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import RuleIcon from '@mui/icons-material/Rule';
import CreditCardIcon from '@mui/icons-material/CreditCard';
import StorageIcon from '@mui/icons-material/Storage';
import Tooltip from '@mui/material/Tooltip';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../context/LocaleContext';

export interface ScrapeReportTransaction {
    date: string;
    accountName?: string;
    cardLast4?: string;
    description?: string;
    name?: string;
    amount: number;
    isUpdate?: boolean;
    oldCategory?: string;
    category?: string;
    isDuplicate?: boolean;
    source?: string;
    rule?: string;
    installmentsNumber?: number;
    installmentsTotal?: number;
    totalAmount?: number;
}

export interface ScrapeReportSummary {
    savedTransactions?: number;
    updatedTransactions?: number;
    duplicateTransactions?: number;
    durationSeconds?: number;
    duration_seconds?: number;
    cachedCategories?: number;
    ruleCategories?: number;
    scraperCategories?: number;
    changedOwnerCards?: number;
}

interface ScrapeReportProps {
    report: ScrapeReportTransaction[];
    summary?: ScrapeReportSummary;
}

// Custom table components for Virtuoso to preserve styling
const Scroller = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>((props, ref) => (
    <div {...props} ref={ref} style={{ ...props.style, overflowY: 'auto' }} />
));
Scroller.displayName = 'VirtuosoScroller';

const Table = (props: React.HTMLAttributes<HTMLTableElement>) => (
    <table {...props} style={{ ...props.style, width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 'max(var(--n-font-min, 0px), 0.8rem)', tableLayout: 'fixed' }} />
);
Table.displayName = 'VirtuosoTable';

const TableHead = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>((props, ref) => (
    <thead {...props} ref={ref} style={{
        ...props.style,
        position: 'sticky',
        top: 0,
        backgroundColor: 'var(--table-header-bg)',
        zIndex: 10,
        boxShadow: '0 2px 4px var(--table-header-shadow)'
    }} />
));
TableHead.displayName = 'VirtuosoTableHead';

const TableRow = (props: React.HTMLAttributes<HTMLTableRowElement>) => <tr {...props} />;
TableRow.displayName = 'VirtuosoTableRow';

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>((props, ref) => <tbody {...props} ref={ref} />);
TableBody.displayName = 'VirtuosoTableBody';

const VirtuosoTableComponents = {
    Scroller,
    Table,
    TableHead,
    TableRow,
    TableBody,
};

export default function ScrapeReport({ report, summary }: ScrapeReportProps) {
    const [activeTab, setActiveTab] = useState(0);
    const theme = useTheme();
    const { t } = useTranslation(['scrape', 'common']);
    const { locale } = useLocale();
    const dateLocale = locale === 'he' ? 'he-IL' : 'en-US';

    // Set CSS variables for Virtuoso components to access theme colors
    const virtuosoStyles = {
        '--table-header-bg': theme.palette.background.paper,
        '--table-header-shadow': 'var(--n-shadow-273)',
    } as React.CSSProperties;

    const reportData = report || [];

    const counts = {
        all: reportData.length,
        new: reportData.filter(t => !t.isDuplicate && !t.isUpdate).length,
        updated: reportData.filter(t => t.isUpdate).length,
        duplicates: reportData.filter(t => t.isDuplicate).length
    };

    // Calculate categorization stats from report if not provided in summary
    const reportStats = {
        cachedCategories: reportData.filter(t => t.source === 'cache').length,
        ruleCategories: reportData.filter(t => t.source === 'rule').length,
        scraperCategories: reportData.filter(t => (t.source === 'scraper' || !t.source)).length,
    };

    // Use passed summary or calculate from items
    const stats = {
        savedTransactions: summary?.savedTransactions ?? counts.new,
        updatedTransactions: summary?.updatedTransactions ?? counts.updated,
        duplicateTransactions: summary?.duplicateTransactions ?? counts.duplicates,
        durationSeconds: summary?.durationSeconds ?? summary?.duration_seconds ?? 0,
        cachedCategories: summary?.cachedCategories ?? reportStats.cachedCategories,
        ruleCategories: summary?.ruleCategories ?? reportStats.ruleCategories,
        scraperCategories: summary?.scraperCategories ?? reportStats.scraperCategories,
    };

    const ownerChangedNotice = !!summary?.changedOwnerCards && (
        <Alert severity="info" sx={{ mb: 3 }}>
            {t('scrape:report.ownerChanged', { count: summary.changedOwnerCards })}
        </Alert>
    );

    const formatDuration = (seconds: number) => {
        if (seconds === undefined || seconds === null) return '--';
        const min = Math.floor(seconds / 60);
        const sec = Math.round(seconds % 60);
        return `${min}:${sec.toString().padStart(2, '0')}`;
    };

    if (reportData.length === 0) {
        return (
            <Box sx={{ width: '100%' }}>
                {ownerChangedNotice}
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 2, mb: 3 }}>
                    <Paper elevation={0} sx={{ p: 2, bgcolor: 'var(--n-fill-274)', border: `1px solid ${'var(--n-line-275)'}`, borderRadius: 3, textAlign: 'center' }}>
                        <Typography variant="h4" sx={{ color: 'var(--n-ink-276)', fontWeight: 700, mb: 0.5 }}>0</Typography>
                        <Typography variant="caption" sx={{ color: 'var(--n-ink-276)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('scrape:report.stats.new')}</Typography>
                    </Paper>
                    <Paper elevation={0} sx={{ p: 2, bgcolor: 'var(--n-fill-277)', border: `1px solid ${'var(--n-line-278)'}`, borderRadius: 3, textAlign: 'center' }}>
                        <Typography variant="h4" sx={{ color: 'var(--n-ink-279)', fontWeight: 700, mb: 0.5 }}>0</Typography>
                        <Typography variant="caption" sx={{ color: 'var(--n-ink-279)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('scrape:report.stats.updated')}</Typography>
                    </Paper>
                    <Paper elevation={0} sx={{ p: 2, bgcolor: 'var(--n-fill-280)', border: `1px solid ${'var(--n-line-281)'}`, borderRadius: 3, textAlign: 'center' }}>
                        <Typography variant="h4" sx={{ color: 'var(--n-ink-282)', fontWeight: 700, mb: 0.5 }}>{stats.duplicateTransactions}</Typography>
                        <Typography variant="caption" sx={{ color: 'var(--n-ink-282)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('scrape:report.stats.duplicates')}</Typography>
                    </Paper>
                    <Paper elevation={0} sx={{ p: 2, bgcolor: 'var(--n-fill-283)', border: `1px solid ${'var(--n-line-284)'}`, borderRadius: 3, textAlign: 'center' }}>
                        <Typography variant="h4" sx={{ color: 'var(--n-ink-285)', fontWeight: 700, mb: 0.5 }}>
                            {formatDuration(stats.durationSeconds)}
                        </Typography>
                        <Typography variant="caption" sx={{ color: 'var(--n-ink-285)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('scrape:report.stats.time')}</Typography>
                    </Paper>
                </Box>
                <Box sx={{ p: 4, textAlign: 'center', color: 'var(--n-ink-245)', border: `1px dashed ${theme.palette.divider}`, borderRadius: 3 }}>
                    <Typography variant="body1" sx={{ mb: 1, fontWeight: 500 }}>{t('scrape:report.empty.noTransactions')}</Typography>
                    <Typography variant="body2">{t('scrape:report.empty.noTransactionsHint')}</Typography>
                </Box>
            </Box>
        );
    }

    const getFilteredTransactions = () => {
        switch (activeTab) {
            case 0: return reportData;
            case 1: return reportData.filter(t => !t.isDuplicate && !t.isUpdate);
            case 2: return reportData.filter(t => t.isUpdate);
            case 3: return reportData.filter(t => t.isDuplicate);
            default: return reportData;
        }
    };

    const filteredTransactions = getFilteredTransactions();

    const renderTableHeader = () => (
        <tr style={{ color: theme.palette.text.secondary }}>
            <th style={{ padding: '10px 12px', fontWeight: 600, width: '90px', textAlign: 'left', borderBottom: `1px solid ${theme.palette.divider}` }}>{t('scrape:report.table.date')}</th>
            <th style={{ padding: '10px 12px', fontWeight: 600, width: '120px', textAlign: 'left', borderBottom: `1px solid ${theme.palette.divider}` }}>{t('scrape:report.table.account')}</th>
            <th style={{ padding: '10px 12px', fontWeight: 600, width: '200px', textAlign: 'left', borderBottom: `1px solid ${theme.palette.divider}` }}>{t('scrape:report.table.description')}</th>
            <th style={{ padding: '10px 12px', fontWeight: 600, textAlign: 'right', width: '100px', borderBottom: `1px solid ${theme.palette.divider}` }}>{t('scrape:report.table.amount')}</th>
            <th style={{ padding: '10px 12px', fontWeight: 600, width: '100px', textAlign: 'center', borderBottom: `1px solid ${theme.palette.divider}` }}>{t('scrape:report.table.installments')}</th>
            <th style={{ padding: '10px 12px', fontWeight: 600, width: '150px', textAlign: 'left', borderBottom: `1px solid ${theme.palette.divider}` }}>{t('scrape:report.table.category')}</th>
            <th style={{ padding: '10px 12px', fontWeight: 600, width: '100px', textAlign: 'left', borderBottom: `1px solid ${theme.palette.divider}` }}>{t('scrape:report.table.status')}</th>
        </tr>
    );

    const renderRow = (_idx: number, tx: ScrapeReportTransaction) => (
        <>
            <td style={{ padding: '6px 12px', color: theme.palette.text.secondary, whiteSpace: 'nowrap' }}>
                {new Date(tx.date).toLocaleDateString(dateLocale, { month: '2-digit', day: '2-digit', year: '2-digit' })}
            </td>
            <td style={{ padding: '6px 12px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {tx.accountName ? (
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        {tx.accountName}
                    </Typography>
                ) : tx.cardLast4 ? (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <CreditCardIcon sx={{ fontSize: 'max(var(--n-font-min, 0px), 12px)', color: 'text.disabled' }} />
                        <Typography variant="caption" sx={{ color: 'var(--n-ink-268)', fontFamily: 'monospace' }}>
                            ••••{tx.cardLast4}
                        </Typography>
                    </Box>
                ) : '-'}
            </td>
            <td style={{ padding: '6px 12px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                <Typography variant="caption" sx={{ color: 'text.primary' }} title={tx.description || tx.name || '-'}>
                    {tx.description || tx.name || '-'}
                </Typography>
            </td>
            <td style={{ padding: '6px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                <Typography variant="body2" sx={{
                    color: tx.amount < 0 ? 'var(--n-error)' : 'var(--n-ink-101)',
                    fontSize: 'max(var(--n-font-min, 0px), 0.8rem)',
                    fontWeight: 600
                }}>
                    {Math.abs(tx.amount).toFixed(2)}
                </Typography>
            </td>
            <td style={{ padding: '6px 12px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                {tx.installmentsTotal && tx.installmentsTotal > 1 ? (
                    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <Typography variant="caption" sx={{
                            color: theme.palette.text.secondary,
                            bgcolor: 'var(--n-fill-286)',
                            px: 1,
                            py: 0.25,
                            borderRadius: 1,
                            fontWeight: 600,
                            border: `1px solid ${theme.palette.divider}`
                        }}>
                            {tx.installmentsNumber} / {tx.installmentsTotal}
                        </Typography>
                        {tx.totalAmount && Math.abs(tx.totalAmount) !== Math.abs(tx.amount) && (
                            <Typography variant="caption" sx={{ color: 'text.disabled', fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', mt: 0.5 }}>
                                {t('scrape:report.table.ofTotal', { amount: Math.abs(tx.totalAmount).toFixed(0) })}
                            </Typography>
                        )}
                    </Box>
                ) : (
                    <Typography variant="caption" sx={{ color: 'text.disabled' }}>-</Typography>
                )}
            </td>
            <td style={{ padding: '6px 12px' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography variant="caption" sx={{
                        color: theme.palette.text.primary,
                        width: 'fit-content',
                        fontSize: 'max(var(--n-font-min, 0px), 0.75rem)',
                        bgcolor: tx.isUpdate
                            ? ('var(--n-fill-277)')
                            : ('var(--n-fill-287)'),
                        px: 1,
                        py: 0.25,
                        borderRadius: 1,
                        border: tx.isUpdate
                            ? `1px solid ${'var(--n-line-278)'}`
                            : '1px solid transparent',
                        whiteSpace: 'nowrap',
                        maxWidth: '100%',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                    }}>
                        {tx.isUpdate && tx.oldCategory ? (
                            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                <span style={{ textDecoration: 'line-through', opacity: 0.5 }}>
                                    {tx.oldCategory}
                                </span>
                                <span style={{ color: 'var(--n-ink-245)' }}>→</span>
                                <span style={{ fontWeight: 600, color: 'var(--n-ink-288)' }}>
                                    {tx.category || '-'}
                                </span>
                            </Box>
                        ) : (
                            tx.category || '-'
                        )}
                    </Typography>
                </Box>
            </td>
            <td style={{ padding: '6px 12px', whiteSpace: 'nowrap' }}>
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'nowrap', alignItems: 'center' }}>
                    {tx.isUpdate ? (
                        <Chip size="small" label={t('scrape:report.status.updated')} sx={{ height: 18, fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', bgcolor: 'var(--n-fill-289)', color: 'var(--n-ink-288)' }} />
                    ) : tx.isDuplicate ? (
                        <Chip size="small" label={t('scrape:report.status.duplicate')} sx={{ height: 18, fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', bgcolor: 'var(--n-fill-290)', color: 'var(--n-ink-268)' }} />
                    ) : null}

                    {tx.source === 'rule' ? (
                        <Tooltip title={tx.rule ? t('scrape:report.status.ruleTooltip', { rule: tx.rule }) : t('scrape:report.status.ruleMatchTooltip')}>
                            <Chip size="small" label={t('scrape:report.status.rule')} icon={<RuleIcon sx={{ fontSize: '10px !important' }} />} sx={{ height: 18, fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', bgcolor: 'var(--n-fill-291)', color: 'var(--n-ink-292)', '& .MuiChip-icon': { color: 'inherit' } }} />
                        </Tooltip>
                    ) : tx.source === 'cache' ? (
                        <Chip size="small" label={t('scrape:report.status.cache')} icon={<StorageIcon sx={{ fontSize: '10px !important' }} />} sx={{ height: 18, fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', bgcolor: 'var(--n-fill-293)', color: 'var(--n-ink-294)', '& .MuiChip-icon': { color: 'inherit' } }} />
                    ) : tx.source === 'scraper' ? (
                        <Chip size="small" label={t('scrape:report.status.scraper')} icon={<AutorenewIcon sx={{ fontSize: '10px !important' }} />} sx={{ height: 18, fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', bgcolor: 'var(--n-fill-295)', color: 'var(--n-ink-296)', '& .MuiChip-icon': { color: 'inherit' } }} />
                    ) : (!tx.isUpdate && !tx.isDuplicate) && (
                        <Chip size="small" label={t('scrape:report.status.saved')} sx={{ height: 18, fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', bgcolor: 'var(--n-fill-290)', color: 'var(--n-ink-268)' }} />
                    )}
                </Box>
            </td>
        </>
    );

    return (
        <Box sx={{ width: '100%', ...virtuosoStyles }}>
            {ownerChangedNotice}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 2, mb: 3 }}>
                <Paper elevation={0} sx={{ p: 2, bgcolor: 'var(--n-fill-274)', border: `1px solid ${'var(--n-line-275)'}`, borderRadius: 3, textAlign: 'center' }}>
                    <Typography variant="h4" sx={{ color: 'var(--n-ink-276)', fontWeight: 700, mb: 0.5 }}>{stats.savedTransactions || 0}</Typography>
                    <Typography variant="caption" sx={{ color: 'var(--n-ink-276)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('scrape:report.stats.new')}</Typography>
                </Paper>
                <Paper elevation={0} sx={{ p: 2, bgcolor: 'var(--n-fill-277)', border: `1px solid ${'var(--n-line-278)'}`, borderRadius: 3, textAlign: 'center' }}>
                    <Typography variant="h4" sx={{ color: 'var(--n-ink-279)', fontWeight: 700, mb: 0.5 }}>{stats.updatedTransactions || 0}</Typography>
                    <Typography variant="caption" sx={{ color: 'var(--n-ink-279)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('scrape:report.stats.updated')}</Typography>
                </Paper>
                <Paper elevation={0} sx={{ p: 2, bgcolor: 'var(--n-fill-280)', border: `1px solid ${'var(--n-line-281)'}`, borderRadius: 3, textAlign: 'center' }}>
                    <Typography variant="h4" sx={{ color: 'var(--n-ink-282)', fontWeight: 700, mb: 0.5 }}>{stats.duplicateTransactions || 0}</Typography>
                    <Typography variant="caption" sx={{ color: 'var(--n-ink-282)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('scrape:report.stats.duplicates')}</Typography>
                </Paper>
                <Paper elevation={0} sx={{ p: 2, bgcolor: 'var(--n-fill-283)', border: `1px solid ${'var(--n-line-284)'}`, borderRadius: 3, textAlign: 'center' }}>
                    <Typography variant="h4" sx={{ color: 'var(--n-ink-285)', fontWeight: 700, mb: 0.5 }}>{formatDuration(stats.durationSeconds)}</Typography>
                    <Typography variant="caption" sx={{ color: 'var(--n-ink-285)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('scrape:report.stats.time')}</Typography>
                </Paper>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 2, mb: 3 }}>
                <Paper elevation={0} sx={{ p: 1.5, bgcolor: 'var(--n-fill-297)', border: `1px solid ${'var(--n-line-298)'}`, borderRadius: 3, textAlign: 'center' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, mb: 0.5 }}>
                        <StorageIcon sx={{ fontSize: 16, color: 'var(--n-ink-299)' }} />
                        <Typography variant="h6" sx={{ color: 'var(--n-ink-299)', fontWeight: 700 }}>{stats.cachedCategories || 0}</Typography>
                    </Box>
                    <Typography variant="caption" sx={{ color: 'var(--n-ink-299)', fontWeight: 600, textTransform: 'uppercase', fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', letterSpacing: 0.5 }}>{t('scrape:report.stats.fromCache')}</Typography>
                </Paper>
                <Paper elevation={0} sx={{ p: 1.5, bgcolor: 'var(--n-fill-300)', border: `1px solid ${'var(--n-line-301)'}`, borderRadius: 3, textAlign: 'center' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, mb: 0.5 }}>
                        <RuleIcon sx={{ fontSize: 16, color: 'var(--n-ink-302)' }} />
                        <Typography variant="h6" sx={{ color: 'var(--n-ink-302)', fontWeight: 700 }}>{stats.ruleCategories || 0}</Typography>
                    </Box>
                    <Typography variant="caption" sx={{ color: 'var(--n-ink-302)', fontWeight: 600, textTransform: 'uppercase', fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', letterSpacing: 0.5 }}>{t('scrape:report.stats.fromRules')}</Typography>
                </Paper>
                <Paper elevation={0} sx={{ p: 1.5, bgcolor: 'var(--n-fill-303)', border: `1px solid ${'var(--n-line-304)'}`, borderRadius: 3, textAlign: 'center' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, mb: 0.5 }}>
                        <AutorenewIcon sx={{ fontSize: 16, color: 'var(--n-ink-305)' }} />
                        <Typography variant="h6" sx={{ color: 'var(--n-ink-305)', fontWeight: 700 }}>{stats.scraperCategories || 0}</Typography>
                    </Box>
                    <Typography variant="caption" sx={{ color: 'var(--n-ink-305)', fontWeight: 600, textTransform: 'uppercase', fontSize: 'max(var(--n-font-min, 0px), 0.65rem)', letterSpacing: 0.5 }}>{t('scrape:report.stats.fromScraper')}</Typography>
                </Paper>
            </Box>

            <Paper elevation={0} sx={{ border: `1px solid ${theme.palette.divider}`, borderRadius: 3, overflow: 'hidden', bgcolor: theme.palette.background.paper }}>
                <Box sx={{ borderBottom: `1px solid ${theme.palette.divider}` }}>
                    <Tabs
                        value={activeTab}
                        onChange={(_, v) => setActiveTab(v)}
                        variant="fullWidth"
                        sx={{
                            minHeight: 48,
                            '& .MuiTab-root': { textTransform: 'none', fontSize: '0.9rem', fontWeight: 500, minHeight: 48 },
                            '& .Mui-selected': { fontWeight: 700 }
                        }}
                    >
                        <Tab label={t('scrape:report.tabs.all')} />
                        <Tab label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                {t('scrape:report.tabs.new')}
                                {counts.new > 0 && <Chip label={counts.new} size="small" sx={{ height: 20, fontSize: 'max(var(--n-font-min, 0px), 0.7rem)', bgcolor: 'var(--n-fill-306)', color: 'var(--n-ink-307)' }} />}
                            </Box>
                        } />
                        <Tab label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                {t('scrape:report.tabs.updated')}
                                {counts.updated > 0 && <Chip label={counts.updated} size="small" sx={{ height: 20, fontSize: 'max(var(--n-font-min, 0px), 0.7rem)', bgcolor: 'var(--n-fill-308)', color: 'var(--n-ink-288)' }} />}
                            </Box>
                        } />
                        <Tab label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                {t('scrape:report.tabs.skipped')}
                                {counts.duplicates > 0 && <Chip label={counts.duplicates} size="small" sx={{ height: 20, fontSize: 'max(var(--n-font-min, 0px), 0.7rem)', bgcolor: 'var(--n-fill-309)', color: 'var(--n-ink-310)' }} />}
                            </Box>
                        } />
                    </Tabs>
                </Box>

                <Box sx={{ height: 600, overflow: 'hidden' }}>
                    {filteredTransactions.length === 0 ? (
                        <Box sx={{ p: 4, textAlign: 'center', color: 'var(--n-ink-245)' }}>
                            <Typography variant="body2">{t('scrape:report.empty.noTransactionsInCategory')}</Typography>
                        </Box>
                    ) : (
                        <TableVirtuoso
                            style={{ height: 600 }}
                            data={filteredTransactions}
                            components={VirtuosoTableComponents}
                            fixedHeaderContent={renderTableHeader}
                            itemContent={(idx, tx) => renderRow(idx, tx)}
                        />
                    )}
                </Box>
                <Box sx={{ p: 1, bgcolor: 'var(--n-fill-311)', borderTop: `1px solid ${theme.palette.divider}`, display: 'flex', justifyContent: 'center' }}>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        {t('scrape:report.footer', { filtered: filteredTransactions.length, total: report.length })}
                    </Typography>
                </Box>
            </Paper>
        </Box>
    );
}
