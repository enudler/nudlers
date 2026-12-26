import React, { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { LineChart } from '@mui/x-charts/LineChart';
import { useTheme } from '@mui/material/styles';
import { useLocale } from '../../context/LocaleContext';
import { StatusContext } from '../../context/StatusContext';
import { THEMES } from '../../styles/themes';
import { LAYOUTS } from '../layouts/registry';
import BudgetRow from '../BudgetDashboard/BudgetRow';
import TransactionsTable from '../CategoryDashboard/components/TransactionsTable';
import VaultLockScreen from '../VaultLockScreen';
import ScopedTheme from './ScopedTheme';
import { BALANCE_LINE, TRANSACTIONS } from './mockData';

const lockedVault = {
    isVaultModalOpen: true, isVaultInitialized: true, needsMigration: false, hasPasskeys: false,
    supportsWebAuthn: false, setIsVaultModalOpen: () => { },
} as unknown as React.ContextType<typeof StatusContext>;

const money = (n: number) => `₪${Math.round(n).toLocaleString('en-US')}`;

const Part: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <Box component="section" sx={{ mb: 4 }}>
        <Typography variant="h6" component="h3" sx={{ mb: 1 }}>{title}</Typography>
        {children}
    </Box>
);

const Forecast: React.FC = () => {
    const theme = useTheme();
    return (
        <Box dir="ltr">
            <LineChart
                height={220}
                series={[{ data: BALANCE_LINE, curve: 'stepAfter', color: theme.palette.primary.main, label: 'Balance' }]}
                xAxis={[{ scaleType: 'point', data: ['1.1', '2.1', '5.1', '9.1', '10.1', '31.1'] }]}
            />
        </Box>
    );
};

const Sample: React.FC = () => {
    const { layout } = useTheme();
    const Summary = LAYOUTS[layout].Sample;
    return (
        <Box sx={{ p: { xs: 1.5, md: 3 } }}>
            <Part title="Summary"><Summary /></Part>
            <Part title="Transactions"><TransactionsTable transactions={TRANSACTIONS} hideActions /></Part>
            <Part title="Balance forecast"><Forecast /></Part>
            <Part title="Budget">
                {[[640, 2000], [1700, 2000], [2300, 2000]].map(([spent, limit]) => (
                    <BudgetRow
                        key={spent} category="Groceries" limit={limit} spent={spent} remaining={limit - spent}
                        percentUsed={(spent / limit) * 100} isOverBudget={spent > limit}
                        onEdit={() => { }} onDelete={() => { }} formatCurrency={money}
                    />
                ))}
            </Part>
            <Part title="Dialog">
                <Dialog open>
                    <DialogTitle>Edit budget</DialogTitle>
                    <DialogContent><TextField label="Monthly limit" defaultValue="2000" sx={{ mt: 2 }} /></DialogContent>
                    <DialogActions><Button>Cancel</Button><Button variant="contained">Save</Button></DialogActions>
                </Dialog>
            </Part>
            <Part title="Empty, loading and error">
                <Typography sx={{ mb: 1 }}>No payments expected in 30 days.</Typography>
                <CircularProgress aria-label="Loading" />
                <Alert severity="error" sx={{ mt: 1 }}>Could not load this section.</Alert>
            </Part>
            <Part title="Vault lock">
                <StatusContext.Provider value={lockedVault}>
                    <VaultLockScreen />
                </StatusContext.Provider>
            </Part>
        </Box>
    );
};

/** Every theme in both versions, with made-up data. Needs no database or vault. */
const DesignPreview: React.FC = () => {
    const { locale, setLocale } = useLocale();
    const [mounted, setMounted] = useState(false);
    React.useEffect(() => { queueMicrotask(() => setMounted(true)); }, []);
    if (!mounted) return null; // the saved theme and language exist only in the browser
    return (
        <Box component="main" sx={{ p: { xs: 1, md: 3 }, maxWidth: 1200, mx: 'auto' }}>
            <ToggleButtonGroup exclusive value={locale} onChange={(_, value) => value && setLocale(value)} aria-label="Language and direction" sx={{ mb: 2 }}>
                <ToggleButton value="en">English</ToggleButton>
                <ToggleButton value="he">עברית</ToggleButton>
            </ToggleButtonGroup>
            {THEMES.flatMap((theme) => (['light', 'dark'] as const).map((mode) => (
                <Box key={`${theme.id}-${mode}`} data-testid={`design-${theme.id}-${mode}`} sx={{ mb: 4 }}>
                    <Typography variant="h5" component="h2" sx={{ mb: 1 }}>{theme.id} / {mode}</Typography>
                    <ScopedTheme themeId={theme.id} mode={mode}><Sample /></ScopedTheme>
                </Box>
            )))}
        </Box>
    );
};

export default DesignPreview;
