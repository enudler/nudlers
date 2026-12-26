import React, { useMemo } from 'react';
import { Box } from '@mui/material';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { ColorModeContext } from '../../context/ThemeContext';
import { useLocale } from '../../context/LocaleContext';
import { buildTheme } from '../../styles/theme';
import type { ColorMode, ThemeId } from '../../styles/themes';

/** Paints its children in one theme and version, whatever the app around it uses. */
const ScopedTheme: React.FC<{ themeId: ThemeId; mode: ColorMode; children: React.ReactNode }> = ({ themeId, mode, children }) => {
    const { direction } = useLocale();
    const theme = useMemo(
        // dialogs stay inside, so they take the scoped tokens and trap no focus
        () => createTheme(buildTheme(themeId, mode, direction), {
            components: { MuiDialog: { defaultProps: { disablePortal: true, hideBackdrop: true, disableEnforceFocus: true, disableAutoFocus: true, disableScrollLock: true } } },
        }),
        [themeId, mode, direction],
    );
    const context = useMemo(() => ({ mode, themeId, toggleColorMode: () => { }, setThemeId: () => { } }), [mode, themeId]);
    return (
        <ColorModeContext.Provider value={context}>
            <ThemeProvider theme={theme}>
                <Box
                    data-look={themeId}
                    data-theme={mode}
                    sx={{
                        backgroundColor: 'var(--n-bg-main)',
                        color: 'var(--n-text-primary)',
                        fontFamily: theme.typography.fontFamily,
                        // keeps a dialog inside its sample
                        '& .MuiDialog-root': { position: 'static' },
                        '& .MuiDialog-container': { height: 'auto' },
                    }}
                >
                    {children}
                </Box>
            </ThemeProvider>
        </ColorModeContext.Provider>
    );
};

export default ScopedTheme;
