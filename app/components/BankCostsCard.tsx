import React, { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import { useTranslation } from 'react-i18next';

import AccountDisplay from './AccountDisplay';
import { formatCurrencyILS } from './CategoryDashboard/utils/format';
import { useLocale } from '../context/LocaleContext';
import { logger } from '../utils/client-logger';
import { selectRows, sumRows } from '../utils/bankFees';
import type { FeeAccount, FeeReport, FeeRow, Kind, RowFilter, Totals } from '../utils/bankFees';

const COLUMNS: { field: keyof Totals; kind?: Kind }[] = [
    { field: 'card_fee', kind: 'card_fee' },
    { field: 'account_fee', kind: 'account_fee' },
    { field: 'fx_fee', kind: 'fx_fee' },
    { field: 'interest', kind: 'interest' },
    { field: 'total' },
    { field: 'interestReceived', kind: 'interest_received' },
];

/** What the dialog lists: the rows behind one amount, or (no filter) every row. */
interface Drill {
    filter?: RowFilter;
    title: string;
}

const Money: React.FC<{ value: number }> = ({ value }) => <bdi>{formatCurrencyILS(value)}</bdi>;

const AmountButton: React.FC<{ value: number; label: string; onClick: () => void; large?: boolean }> =
    ({ value, label, onClick, large }) => (
        <Button
            variant="text"
            size="small"
            onClick={onClick}
            aria-label={`${label}: ${formatCurrencyILS(value)}`}
            sx={{
                minWidth: 0,
                px: 0.5,
                whiteSpace: 'nowrap',
                color: 'var(--n-text-primary)',
                ...(large ? { fontSize: '1.75rem', fontWeight: 700 } : {}),
            }}
        >
            <Money value={value} />
        </Button>
    );

const AccountLabel: React.FC<{ account: FeeAccount }> = ({ account }) => {
    // AccountDisplay shows only a dash for a card without a number.
    if (account.transactionType === 'credit_card' && !account.accountNumber) {
        return <span>{account.nickname || account.vendor}</span>;
    }
    const display = (
        <AccountDisplay
            compact
            transaction={{
                vendor: account.vendor,
                account_number: account.accountNumber,
                transaction_type: account.transactionType,
                vendor_nickname: account.nickname,
            }}
        />
    );
    // For a bank account with a nickname AccountDisplay shows no number, and two
    // accounts under one login would look the same.
    if (account.transactionType !== 'bank' || !account.nickname || !account.accountNumber) return display;
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {display}
            <Typography variant="caption" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>
                <bdi>•••• {account.accountNumber.slice(-4)}</bdi>
            </Typography>
        </Box>
    );
};

const BankCostsCard: React.FC = () => {
    const { t } = useTranslation(['views', 'misc']);
    const { locale } = useLocale();
    const dateLocale = locale === 'he' ? 'he-IL' : 'en-US';

    const [report, setReport] = useState<FeeReport | null>(null);
    const [failed, setFailed] = useState(false);
    const [selected, setSelected] = useState('all');
    const [drill, setDrill] = useState<Drill | null>(null);

    const load = useCallback(async () => {
        try {
            // The API allows a short browser cache; a refresh must not be answered from it.
            const res = await fetch('/api/reports/bank-fees', { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            setReport(await res.json());
            setFailed(false);
        } catch (err) {
            logger.error('Failed to load the bank fees report', err as Error);
            setFailed(true);
        }
    }, []);

    useEffect(() => {
        queueMicrotask(load);
        window.addEventListener('dataRefresh', load);
        return () => window.removeEventListener('dataRefresh', load);
    }, [load]);

    const formatDate = (iso: string, options: Intl.DateTimeFormatOptions) =>
        new Date(`${iso}T00:00:00`).toLocaleDateString(dateLocale, options);
    const day = (iso: string) => formatDate(iso, { day: 'numeric', month: 'short', year: 'numeric' });
    const monthName = (month: string) => formatDate(`${month}-01`, { month: 'long', year: 'numeric' });
    const columnName = (field: keyof Totals) => t(`views:feeReport.columns.${field}`);

    const card = (children: React.ReactNode) => (
        <Box
            component="section"
            className="n-panel" sx={{
                p: 2.5,
                mb: 3,
                background: 'var(--n-bg-surface)',
                border: '1px solid var(--n-border)',
                borderRadius: 'var(--n-radius-lg)',
            }}
        >
            <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
                {t('views:feeReport.title')}
            </Typography>
            {children}
        </Box>
    );

    if (failed) return card(<Alert severity="error">{t('views:feeReport.loadFailed')}</Alert>);
    if (!report) {
        return card(
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
                <CircularProgress size={24} aria-label={t('views:feeReport.loading')} />
            </Box>,
        );
    }

    const hiddenNote = report.hiddenRowsExcluded > 0 && (
        <Alert severity="info" sx={{ mt: 1.5 }}>
            {t('views:feeReport.hiddenNote', { number: report.hiddenRowsExcluded })}
        </Alert>
    );

    if (report.rows.length === 0) {
        return card(
            <>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t('views:feeReport.empty')}
                </Typography>
                {hiddenNote}
            </>,
        );
    }

    const accountByKey = new Map(report.accounts.map((a) => [a.key, a]));
    // A refresh can remove the account that was picked.
    const picked = accountByKey.get(selected);
    const pickedKey = picked?.key;
    const period = `${day(report.period.from)} – ${day(report.period.to)}`;
    // The account in words, for button labels and dialog titles.
    const accountName = (a: FeeAccount) => {
        const name = a.nickname || (a.transactionType === 'bank'
            ? t(`misc:accountDisplay.banks.${a.vendor}`, t('misc:accountDisplay.fallbackBank'))
            : a.vendor);
        return `${name} ${a.accountNumber?.slice(-4) ?? ''}`.trim();
    };

    const cells = (totals: Totals, name: string, filter: RowFilter) => COLUMNS.map(({ field, kind }) => (
        <TableCell key={field} align="right">
            <AmountButton
                value={totals[field]}
                label={`${columnName(field)}, ${name}`}
                onClick={() => setDrill({ filter: { ...filter, kind }, title: `${columnName(field)} · ${name}` })}
            />
        </TableCell>
    ));

    const table = (label: string, firstColumn: string, body: React.ReactNode) => (
        <TableContainer sx={{ overflowX: 'auto' }}>
            <Table size="small" aria-label={label}>
                <TableHead>
                    <TableRow>
                        <TableCell>{firstColumn}</TableCell>
                        {COLUMNS.map(({ field }) => (
                            <TableCell key={field} align="right">{columnName(field)}</TableCell>
                        ))}
                    </TableRow>
                </TableHead>
                <TableBody>{body}</TableBody>
            </Table>
        </TableContainer>
    );

    const drillRows: FeeRow[] = !drill ? []
        : drill.filter ? selectRows(report.rows, drill.filter) : report.rows;

    return card(
        <>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t('views:feeReport.paidLabel')} · {period}
            </Typography>
            <AmountButton
                large
                value={report.totals.total}
                label={t('views:feeReport.paidLabel')}
                onClick={() => setDrill({ filter: {}, title: t('views:feeReport.paidLabel') })}
            />
            <Typography variant="body2" sx={{ mb: 2 }}>
                {t('views:feeReport.receivedLabel')}:{' '}
                <AmountButton
                    value={report.totals.interestReceived}
                    label={t('views:feeReport.receivedLabel')}
                    onClick={() => setDrill({
                        filter: { kind: 'interest_received' },
                        title: t('views:feeReport.receivedLabel'),
                    })}
                />
            </Typography>

            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{t('views:feeReport.byAccount')}</Typography>
            {table(t('views:feeReport.byAccount'), t('views:feeReport.account'), report.accounts.map((a) => (
                <TableRow key={a.key}>
                    <TableCell><AccountLabel account={a} /></TableCell>
                    {cells(a, accountName(a), { accountKey: a.key })}
                </TableRow>
            )))}

            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 1, mt: 3, mb: 1 }}>
                <Typography variant="subtitle2">{t('views:feeReport.byMonth')}</Typography>
                <TextField
                    select
                    size="small"
                    label={t('views:feeReport.account')}
                    value={pickedKey ?? 'all'}
                    onChange={(e) => setSelected(e.target.value)}
                    sx={{ minWidth: 220 }}
                >
                    <MenuItem value="all">{t('views:feeReport.allAccounts')}</MenuItem>
                    {report.accounts.map((a) => (
                        <MenuItem key={a.key} value={a.key}><AccountLabel account={a} /></MenuItem>
                    ))}
                </TextField>
            </Box>
            {table(t('views:feeReport.byMonth'), t('views:feeReport.month'), (picked ?? report).months.map((m) => (
                <TableRow key={m.month}>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{monthName(m.month)}</TableCell>
                    {cells(m, monthName(m.month), { month: m.month, accountKey: pickedKey })}
                </TableRow>
            )))}

            <Button size="small" sx={{ mt: 1.5 }} onClick={() => setDrill({ title: t('views:feeReport.allRows') })}>
                {t('views:feeReport.showAll')}
            </Button>
            {hiddenNote}

            <Dialog open={!!drill} onClose={() => setDrill(null)} maxWidth="md" fullWidth>
                <DialogTitle>{drill?.title}</DialogTitle>
                <DialogContent>
                    <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>
                        {t('views:feeReport.signNote')}
                    </Typography>
                    {drill && !drill.filter ? (
                        <>
                            <Typography variant="subtitle2">
                                {t('views:feeReport.paidLabel')}: <Money value={report.totals.total} />
                            </Typography>
                            <Typography variant="subtitle2" sx={{ mb: 1 }}>
                                {t('views:feeReport.receivedLabel')}: <Money value={report.totals.interestReceived} />
                            </Typography>
                        </>
                    ) : (
                        <Typography variant="subtitle2" sx={{ mb: 1 }}>
                            {t('views:feeReport.countedSum')}: <Money value={sumRows(drillRows)} />
                        </Typography>
                    )}
                    {drillRows.length === 0 ? (
                        <Typography variant="body2">{t('views:feeReport.noRows')}</Typography>
                    ) : (
                        <TableContainer sx={{ overflowX: 'auto' }}>
                            <Table size="small">
                                <TableHead>
                                    <TableRow>
                                        <TableCell>{t('views:feeReport.date')}</TableCell>
                                        <TableCell>{t('views:feeReport.description')}</TableCell>
                                        <TableCell>{t('views:feeReport.account')}</TableCell>
                                        <TableCell align="right">{t('views:feeReport.amount')}</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {drillRows.map((row) => {
                                        const account = accountByKey.get(row.accountKey);
                                        return (
                                            <TableRow key={`${row.vendor}|${row.identifier}`}>
                                                <TableCell sx={{ whiteSpace: 'nowrap' }}>{day(row.date)}</TableCell>
                                                <TableCell>
                                                    <bdi>{row.name}</bdi>
                                                    {row.duplicateOf && (
                                                        <Box>
                                                            <Chip size="small" variant="outlined" label={t('views:feeReport.duplicate')} />
                                                        </Box>
                                                    )}
                                                </TableCell>
                                                <TableCell>{account && <AccountLabel account={account} />}</TableCell>
                                                <TableCell
                                                    align="right"
                                                    sx={{
                                                        whiteSpace: 'nowrap',
                                                        ...(row.duplicateOf ? { color: 'text.secondary', textDecoration: 'line-through' } : {}),
                                                    }}
                                                >
                                                    <Money value={row.amount} />
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDrill(null)}>{t('views:feeReport.close')}</Button>
                </DialogActions>
            </Dialog>
        </>,
    );
};

export default BankCostsCard;
