import { createTheme } from '@mui/material/styles';
import { getTheme, DEFAULT_THEME } from './themes';
import type { ColorMode, LayoutVariant, ThemeId } from './themes';

declare module '@mui/material/styles' {
    interface Theme { layout: LayoutVariant }
    interface ThemeOptions { layout?: LayoutVariant }
}

type Direction = 'ltr' | 'rtl';

export const buildTheme = (themeId: ThemeId, mode: ColorMode, direction: Direction = 'ltr') => {
    const definition = getTheme(themeId);
    return createTheme({
        ...definition.mui(definition.tokens[mode], mode),
        direction,
        layout: definition.layout,
    });
};

export const lightTheme = buildTheme(DEFAULT_THEME, 'light');
export const darkTheme = buildTheme(DEFAULT_THEME, 'dark');
