import React from 'react';
import { Box, FormControlLabel, LinearProgress, Radio, RadioGroup, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useColorMode } from '../context/ThemeContext';
import { THEMES, isThemeId } from '../styles/themes';
import ScopedTheme from './design/ScopedTheme';

/** Device-only choice: it is saved in the browser and applies at once. */
const ThemePicker: React.FC = () => {
    const { t } = useTranslation('settings');
    const { mode, themeId, setThemeId } = useColorMode();
    return (
        <Box sx={{ mb: 3 }}>
            <Typography id="theme-picker-label" variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>{t('theme.section')}</Typography>
            <RadioGroup
                aria-labelledby="theme-picker-label"
                name="theme"
                value={themeId}
                onChange={(event) => { if (isThemeId(event.target.value)) setThemeId(event.target.value); }}
                sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}
            >
                {THEMES.map((theme) => (
                    <Box key={theme.id} sx={{ border: '1px solid', borderColor: theme.id === themeId ? 'text.primary' : 'divider', p: 1 }}>
                        <FormControlLabel value={theme.id} control={<Radio />} label={t(theme.nameKey)} sx={{ minHeight: 44 }} />
                        <Box aria-hidden>
                            <ScopedTheme themeId={theme.id} mode={mode}>
                                <Box sx={{ p: 1.5 }}>
                                    <Typography variant="h4" className="n-figure" component="div"><span dir="ltr">12,480</span></Typography>
                                    <Box className="n-figure n-accent" sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, px: 1, py: 0.5, my: 1, backgroundColor: 'var(--n-accent, var(--n-bg-surface))', color: 'var(--n-on-accent, var(--n-text-primary))' }}>
                                        <span>{t('theme.sample')}</span>
                                        <span dir="ltr">−4,200</span>
                                    </Box>
                                    <LinearProgress variant="determinate" value={62} aria-label={t('theme.budget')} />
                                </Box>
                            </ScopedTheme>
                        </Box>
                    </Box>
                ))}
            </RadioGroup>
        </Box>
    );
};

export default ThemePicker;
