import React from 'react';
import { Box, Button, IconButton, ToggleButton, ToggleButtonGroup, Tooltip, useMediaQuery } from '@mui/material';
import RtlProvider from '@mui/system/RtlProvider';
import { useTheme } from '@mui/material/styles';
import { LineChart } from '@mui/x-charts/LineChart';
import { ChartsReferenceLine } from '@mui/x-charts/ChartsReferenceLine';
import AddIcon from '@mui/icons-material/Add';
import BlockIcon from '@mui/icons-material/Block';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../context/LocaleContext';
import { buildBoard } from '../../utils/board';
import DepartureBoard from '../summary/DepartureBoard';
import type { ProjectionData } from '../ProjectionView';

export interface ForecastBodyProps {
    data: ProjectionData[];
    accounts: { account_number: string; nickname?: string }[];
    selected: string;
    onSelect: (account: string) => void;
    onAdd: () => void;
    onExclude: (name: string, account: string) => void;
}

const heading = { fontSize: '20px', fontWeight: 700, paddingBlock: '8px', paddingInline: 'var(--n-edge, 16px)' } as const;

/** The forecast as a step line, then the coming movements as board rows. */
const BoardForecast: React.FC<ForecastBodyProps> = ({ data, accounts, selected, onSelect, onAdd, onExclude }) => {
    const theme = useTheme();
    const desktop = useMediaQuery(theme.breakpoints.up('md'));
    // about 8 dates on a desktop and 5 on a phone
    const step = Math.max(1, Math.ceil(data.length / (desktop ? 8 : 5)));
    const { t } = useTranslation('views');
    const { locale } = useLocale();
    const tag = locale === 'he' ? 'he-IL' : 'en-US';
    const total = selected === 'total';
    const balances = data.map((d) => (total ? d.totalBalance : d.balances[selected] ?? 0));
    const mine = <T extends { account_number: string }>(list: T[]) => list.filter((m) => total || m.account_number === selected);
    const { rows } = buildBoard({
        summary: { startingBalance: balances[0] ?? 0 },
        accounts,
        projection: data.map((d) => ({ date: d.date, bankRecurring: mine(d.bankRecurring), ccPayments: mine(d.ccPayments) })),
    });
    const money = (n: number) => new Intl.NumberFormat(tag, { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(n);
    const tick = { fill: theme.palette.text.secondary, fontSize: 14 };

    return (
        <Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, justifyContent: 'space-between', paddingInline: 'var(--n-edge, 16px)', paddingBlock: '8px' }}>
                <ToggleButtonGroup exclusive size="small" value={selected} onChange={(_, value) => value && onSelect(value)} sx={{ flexWrap: 'wrap' }}>
                    <ToggleButton value="total">{t('projection.unifiedView')}</ToggleButton>
                    {accounts.map((a) => <ToggleButton key={a.account_number} value={a.account_number}>{a.nickname || a.account_number}</ToggleButton>)}
                </ToggleButtonGroup>
                <Button variant="outlined" startIcon={<AddIcon />} onClick={onAdd}>{t('projection.addRecurring')}</Button>
            </Box>
            <Box component="h2" sx={heading}>{t('projection.balanceProjection')}</Box>
            <Box dir="ltr" data-testid="forecast-chart" sx={{ borderBottom: '1px solid', borderColor: 'divider' }}>
                {/* the chart flips its text anchors in RTL, which lays labels over the axis; it is drawn left to right */}
                <RtlProvider value={false}>
                <LineChart
                    height={300}
                    hideLegend
                    margin={{ left: 4, right: 16, top: 16, bottom: 8 }}
                    xAxis={[{
                        scaleType: 'point',
                        data: data.map((d) => new Date(d.date).toLocaleDateString(tag, { day: '2-digit', month: '2-digit' })),
                        tickLabelStyle: tick,
                        // the default 25px cannot hold 14px text, and the chart then drops every label
                        height: 36,
                        tickLabelInterval: (_, index) => index % step === 0,
                    }]}
                    yAxis={[{ width: 72, tickLabelStyle: tick, valueFormatter: (v: number) => v.toLocaleString(tag) }]}
                    series={[{
                        data: balances,
                        label: t('projection.totalBalance'),
                        curve: 'stepAfter',
                        area: false,
                        showMark: false,
                        color: theme.palette.text.primary,
                        valueFormatter: (v: number | null) => money(v ?? 0),
                    }]}
                    sx={{
                        '& .MuiLineElement-root, & .MuiLineChart-line': { strokeWidth: 2, fill: 'none' },
                        '& .MuiChartsAxis-tickLabel, & .MuiChartsAxis-tickLabel tspan': { fill: `${theme.palette.text.secondary} !important` },
                        '& .MuiChartsAxis-line, & .MuiChartsAxis-tick': { stroke: theme.palette.text.secondary },
                    }}
                >
                    <ChartsReferenceLine y={0} lineStyle={{ stroke: theme.palette.error.main, strokeDasharray: '6 4' }} />
                </LineChart>
                </RtlProvider>
            </Box>
            <Box component="h2" sx={{ ...heading, mt: 2 }}>{t('projection.upcomingMovements')}</Box>
            <DepartureBoard
                rows={rows}
                action={(row) => row.kind === 'recurring' && (
                    <Tooltip title={t('projection.stopProjectingTooltip')}>
                        <IconButton aria-label={t('projection.stopProjectingTooltip')} onClick={() => onExclude(row.name, row.account ?? '')}>
                            <BlockIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                )}
            />
        </Box>
    );
};

export default BoardForecast;
