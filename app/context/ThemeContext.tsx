import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { buildTheme } from '../styles/theme';
import { DEFAULT_THEME, MODE_KEY, THEME_KEY, isThemeId } from '../styles/themes';
import type { ColorMode, ThemeId } from '../styles/themes';
import { useLocale } from './LocaleContext';

export interface ColorModeContextType {
    mode: ColorMode;
    toggleColorMode: () => void;
    themeId: ThemeId;
    setThemeId: (id: ThemeId) => void;
}

export const ColorModeContext = createContext<ColorModeContextType>({
    mode: 'dark', // Default to dark because it looks cooler
    toggleColorMode: () => { },
    themeId: DEFAULT_THEME,
    setThemeId: () => { },
});

export const useColorMode = () => useContext(ColorModeContext);

// Storage can be unavailable (private windows, blocked site data): the choice then lasts for the visit.
const read = (key: string): string | null => {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
};
const save = (key: string, value: string) => {
    try {
        localStorage.setItem(key, value);
    } catch {
        // not saved
    }
};

function initialMode(): ColorMode {
    if (typeof window === 'undefined') return 'dark';
    const saved = read(MODE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function initialTheme(): ThemeId {
    const saved = typeof window === 'undefined' ? null : read(THEME_KEY);
    return isThemeId(saved) ? saved : DEFAULT_THEME;
}

export const AppThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { direction } = useLocale();
    const [mode, setMode] = useState<ColorMode>(initialMode);
    const [themeId, setTheme] = useState<ThemeId>(initialTheme);

    const value = useMemo(
        () => ({
            mode,
            toggleColorMode: () => {
                setMode((prevMode) => {
                    const newMode = prevMode === 'light' ? 'dark' : 'light';
                    save(MODE_KEY, newMode);
                    return newMode;
                });
            },
            themeId,
            setThemeId: (id: ThemeId) => {
                save(THEME_KEY, id);
                setTheme(id);
            },
        }),
        [mode, themeId],
    );

    const theme = useMemo(() => buildTheme(themeId, mode, direction), [themeId, mode, direction]);

    // Sync with Global CSS Variables
    useEffect(() => {
        const root = document.documentElement;
        root.setAttribute('data-theme', mode);
        root.setAttribute('data-look', themeId);
    }, [mode, themeId]);

    // Another tab changed the choice
    useEffect(() => {
        const onStorage = (event: StorageEvent) => {
            if (event.key === THEME_KEY) setTheme(initialTheme());
            if (event.key === MODE_KEY) setMode(initialMode());
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, []);

    return (
        <ColorModeContext.Provider value={value}>
            <ThemeProvider theme={theme}>
                <CssBaseline />
                {children}
            </ThemeProvider>
        </ColorModeContext.Provider>
    );
};
