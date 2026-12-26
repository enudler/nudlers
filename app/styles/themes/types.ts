import type { ThemeOptions } from '@mui/material/styles';

export type ThemeId = 'classic' | 'departures';
export type ColorMode = 'light' | 'dark';
export type LayoutVariant = 'classic' | 'board';

/** The colours every theme must define. They are real values, because MUI computes with them. */
export interface RoleColours {
    ground: string;
    surface: string;
    text: string;
    textQuiet: string;
    textMuted: string;
    rule: string;
    controlBorder: string;
    primary: string;
    onPrimary: string;
    income: string;
    warning: string;
    error: string;
    info: string;
    /** Fill for the one thing that matters now. */
    accent: string;
    onAccent: string;
    series: string[];
}

export interface TokenSet {
    colours: RoleColours;
    /** CSS custom properties. */
    vars: Record<string, string>;
}

export interface ThemeDefinition {
    id: ThemeId;
    /** i18n key in settings.json */
    nameKey: string;
    layout: LayoutVariant;
    tokens: Record<ColorMode, TokenSet>;
    /** Rules that only apply under this theme. `scope` is the attribute selector of the theme. */
    css(scope: string): string;
    mui(tokens: TokenSet, mode: ColorMode): ThemeOptions;
}
