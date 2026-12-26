import { classic } from './classic';
import { departures } from './departures';
import type { ThemeDefinition, ThemeId } from './types';

export * from './types';

/** Adding a theme: add its data here. */
export const THEMES: ThemeDefinition[] = [classic, departures];
export const DEFAULT_THEME: ThemeId = 'classic';
export const isThemeId = (value: unknown): value is ThemeId => THEMES.some((t) => t.id === value);
export const getTheme = (id: ThemeId): ThemeDefinition => THEMES.find((t) => t.id === id) ?? classic;

export const MODE_KEY = 'themeMode';
export const THEME_KEY = 'themeName';
