/** Departures: a station board. Flat ground, thin rules, square corners, one amber for what leaves next. */
import type { ThemeOptions } from '@mui/material/styles';
import type { ColorMode, RoleColours, ThemeDefinition, TokenSet } from './types';
import { CLASSIC_COLOURS } from './classicColours';
import { BASE, LIGHT } from './classicVars';
import { recolour } from './recolour';

const FONT = "'Noto Sans Hebrew Variable', sans-serif";
const AMBER = '#F2B441';
const INK = '#0F2C35';

const darkColours: RoleColours = {
    ground: '#0F2C35', surface: '#163A45', text: '#E9F0EE', textQuiet: '#A3BCC1', textMuted: '#A3BCC1',
    rule: '#2D5866', controlBorder: '#7A9EA8', primary: '#E9F0EE', onPrimary: '#0F2C35',
    income: '#7BD8A6', warning: '#EDAEDD', error: '#FFABA1', info: '#82C8EE',
    accent: AMBER, onAccent: INK,
    series: ['#E9F0EE', '#82C8EE', '#7BD8A6', '#EDAEDD', '#FFABA1', '#BFC2FF'],
};

const lightColours: RoleColours = {
    ground: '#FFFFFF', surface: '#EEF3F3', text: INK, textQuiet: '#4A646B', textMuted: '#4A646B',
    rule: '#C3D2D5', controlBorder: '#5E7C84', primary: INK, onPrimary: '#FFFFFF',
    income: '#11663F', warning: '#862A70', error: '#B0231C', info: '#1D6996',
    accent: AMBER, onAccent: INK,
    series: [INK, '#1D6996', '#11663F', '#862A70', '#B0231C', '#544E9E'],
};

function vars(c: RoleColours, mode: ColorMode): Record<string, string> {
    const painted = Object.entries(CLASSIC_COLOURS).map(([name, [l, d]]) => {
        const role = name.split('-')[3];
        return [name, recolour(mode === 'light' ? l : d, role, l === d, c)];
    });
    const scales: Record<string, string> = {};
    // every shadow, gradient and named shade Classic defines gets a flat value here
    for (const key of Object.keys({ ...BASE, ...LIGHT })) {
        if (key.startsWith('--n-shadow')) scales[key] = 'none';
        else if (key.startsWith('--n-gradient')) scales[key] = `linear-gradient(${c.text}, ${c.text})`;
        else if (key.startsWith('--n-zinc')) scales[key] = Number(key.slice(9)) >= 600 ? c.surface : c.textQuiet;
        else if (key.startsWith('--n-primary')) scales[key] = c.primary;
    }
    const status = {
        success: c.income, error: c.error, warning: c.warning, info: c.info, syncing: c.info,
    };
    return {
        ...scales,
        ...Object.fromEntries(painted),
        '--n-bg-main': c.ground,
        '--n-bg-surface': c.surface,
        '--n-bg-surface-alt': c.surface,
        '--n-text-primary': c.text,
        '--n-text-secondary': c.textQuiet,
        '--n-text-muted': c.textMuted,
        '--n-border': c.rule,
        '--n-border-hover': c.controlBorder,
        '--n-glass-bg': c.surface,
        '--n-glass-border': c.rule,
        '--n-primary': c.primary,
        '--n-primary-hover': c.primary,
        '--n-primary-foreground': c.onPrimary,
        '--n-accent': c.accent,
        '--n-on-accent': c.onAccent,
        '--n-income': c.income,
        '--n-success': c.income,
        '--n-error': c.error,
        '--n-warning': c.warning,
        '--n-info': c.info,
        ...Object.fromEntries(Object.entries(status).map(([k, v]) => [`--status-${k}`, v])),
        '--modal-backdrop': c.surface,
        '--modal-backdrop-alt': c.surface,
        '--table-header-bg': c.ground,
        '--table-header-text': c.textQuiet,
        '--chip-background': c.surface,
        '--chip-border': c.rule,
        '--card-bg': c.ground,
        '--card-bg-alt': c.surface,
        '--action-card-bg': c.surface,
        '--action-card-border': c.rule,
        '--action-card-hover-border': c.controlBorder,
        '--action-card-hover-bg': c.surface,
        '--error-bg': c.surface,
        '--error-border': c.error,
        '--error-text': c.error,
        '--info-bg': c.surface,
        '--info-border': c.info,
        '--info-text': c.info,
        '--n-font-min': '14px',
        // beats Classic's gradient on the body, which globals.css sets per colour mode
        '--n-body-bg': c.ground,
        '--n-footer-font': FONT,
    };
}

const tokens = (c: RoleColours, mode: ColorMode): TokenSet => ({ colours: c, vars: vars(c, mode) });

// Every element here, except inside a nested preview of another theme.
const css = (scope: string, own = `*:not([data-look]:not(:root):not(${scope}) *)`) => `
${scope}, ${scope} body { font-family: ${FONT}; }
${scope} body { background: var(--n-bg-main); }
${scope} ${own}, ${scope} ${own}::before, ${scope} ${own}::after {
  border-radius: 0 !important; box-shadow: none !important; text-shadow: none !important;
  backdrop-filter: none !important; letter-spacing: 0 !important; text-transform: none !important;
}
${scope} input[type='radio'], ${scope} .MuiCircularProgress-root { border-radius: 50% !important; }
${scope} h1, ${scope} h2, ${scope} h3, ${scope} h4, ${scope} h5, ${scope} h6 { font-family: ${FONT}; }
${scope} .n-figure:not([data-look]:not(:root):not(${scope}) *), ${scope} td.MuiTableCell-root { font-variant-numeric: tabular-nums; }
${scope} .n-figure:not([data-look]:not(:root):not(${scope}) *) { font-family: ${FONT}; font-stretch: 62.5%; font-weight: 750; }
${scope} .n-amount { text-align: right !important; direction: ltr; unicode-bidi: isolate; font-variant-numeric: tabular-nums; }
${scope} .MuiButton-root, ${scope} .MuiIconButton-root, ${scope} .MuiMenuItem-root, ${scope} .MuiTab-root,
${scope} .MuiListItemButton-root, ${scope} .MuiToggleButton-root, ${scope} .MuiTableSortLabel-root,
${scope} .MuiChip-clickable { min-height: 44px; }
${scope} .MuiIconButton-root:not(.MuiSwitch-switchBase) { min-width: 44px; }
${scope} :focus-visible, ${scope} .Mui-focusVisible { outline: 3px solid var(--n-text-primary) !important; outline-offset: 2px; }
${scope} .n-accent :focus-visible { outline-color: var(--n-on-accent) !important; }
${scope} .n-nav-item[aria-current='page'] { border-inline-start: 3px solid var(--n-accent); font-weight: 800; }
${scope} .n-nav-item[aria-current='page'] .MuiTypography-root { font-weight: 800; }
${scope} .n-vault .MuiBackdrop-root { background-color: var(--n-bg-main) !important; }
${scope} .n-glow { display: none; }
/* No boxes on a screen: ground, one thin rule, and the surface for hover only. Menus and dialogs are outside main. */
${scope} .main-content :is(.MuiPaper-root:not(.MuiAlert-root):not(.n-filled), .n-card, .n-glass:not(select), .n-panel) {
  background: transparent !important; border-style: solid !important; border-color: var(--n-border) !important;
  border-width: 0 0 1px 0 !important;
}
${scope} .main-content .n-panel .n-panel { border-width: 0 !important; }
${scope} .main-content .n-flush { background: transparent !important; border: 0 !important; transform: none !important; }
${scope} .main-content .n-flush:hover { background: var(--n-bg-surface) !important; }
${scope} .main-content .n-row { background: transparent !important; border-width: 0 0 1px 0 !important; border-style: solid !important; border-color: var(--n-border) !important; }
/* one content edge for every section of the summary */
${scope} .main-content .n-cards { gap: 0; padding: 0 var(--n-edge, 16px); }
${scope} .main-content .n-cards .MuiPaper-root { padding-block: 4px; padding-inline: 0; }
/* the blocks inside a card card add no inset to the summary's edge */
${scope} .n-summary .n-row .n-flush, ${scope} .n-summary .n-row.n-flush { padding-inline: 0 !important; }
${scope} .n-summary .n-budgets .n-flush { padding-inline: var(--n-edge) !important; }
${scope} .n-summary .n-budgets .n-flush > .MuiBox-root { padding-inline: 0 !important; }
${scope} .main-content .n-list { padding-inline: 0 !important; }
/* one edge on a desktop: table cells bring the title's 16px, so the wrappers add none */
@media (min-width: 900px) {
  ${scope} .main-content .n-view-body { margin-top: 0 !important; padding: 0 !important; }
  ${scope} .main-content .n-view-body > .MuiPaper-root { padding: 0 !important; }
  ${scope} .main-content .n-view-body > .MuiBox-root { padding-inline: var(--n-edge, 16px) !important; }
}
/* one frame for a focused field, on the outer box and not also on the input inside it */
${scope} .MuiInputBase-input:focus-visible { outline: none !important; }
${scope} .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline { border-width: 3px; border-color: var(--n-text-primary) !important; }
${scope} .MuiInputBase-root.Mui-focused:not(.MuiOutlinedInput-root) { outline: 3px solid var(--n-text-primary); outline-offset: 2px; }
/* a switch is an outlined track and a solid thumb, readable when off or disabled */
${scope} .MuiSwitch-track { background-color: transparent !important; border: 2px solid var(--n-border-hover); box-sizing: border-box; opacity: 1 !important; }
${scope} .MuiSwitch-thumb { background-color: var(--n-border-hover); }
${scope} .MuiSwitch-switchBase.Mui-checked .MuiSwitch-thumb { background-color: var(--n-text-primary); }
${scope} .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track { border-color: var(--n-text-primary); }
${scope} .MuiSwitch-switchBase.Mui-disabled + .MuiSwitch-track { border-style: dashed; }
${scope} .n-card-chip, ${scope} .n-count-chip { background: transparent !important; color: var(--n-text-primary) !important; border: 1px solid var(--n-border); }
/* the vault: a condensed title and a 56px field and button */
${scope} .n-vault h4 { font-stretch: 62.5%; font-weight: 750; font-size: 2.5rem; }
${scope} .n-vault .MuiInputBase-root, ${scope} .n-vault .MuiButton-contained { min-height: 56px; }
@media (max-width: 899px) { ${scope} .MuiSnackbar-root { margin-bottom: calc(64px + env(safe-area-inset-bottom)); } }
${scope} .n-summary { padding: 0 !important; --n-edge: 16px; }
${scope} .n-summary .n-section { margin-inline: 0 !important; padding-inline: 0 !important; }
${scope} .n-summary .n-section.n-panel > .MuiBox-root:not(.n-divider) { padding-inline: var(--n-edge); }
${scope} .n-summary .n-grid { margin: 0; width: 100%; }
${scope} .n-summary .n-grid > * { padding-inline: 0 !important; }
${scope} .MuiLinearProgress-root { height: 8px !important; background-color: var(--n-border) !important; }
${scope} a { color: var(--n-text-primary); text-decoration: underline; }
${scope} ::selection { background: var(--n-text-primary); color: var(--n-bg-main); }
@media (prefers-reduced-motion: reduce) {
  ${scope} *, ${scope} *::before, ${scope} *::after { animation: none !important; transition: none !important; }
}
`;

function mui({ colours: c }: TokenSet, mode: ColorMode): ThemeOptions {
    const figure = { fontStretch: '62.5%', fontWeight: 750, fontVariantNumeric: 'tabular-nums' } as const;
    return {
        palette: {
            mode,
            primary: { main: c.primary, light: c.primary, dark: c.primary, contrastText: c.onPrimary },
            secondary: { main: c.textQuiet, contrastText: c.ground },
            success: { main: c.income, contrastText: c.ground },
            warning: { main: c.warning, contrastText: c.ground },
            error: { main: c.error, contrastText: c.ground },
            info: { main: c.info, contrastText: c.ground },
            background: { default: c.ground, paper: c.surface },
            text: { primary: c.text, secondary: c.textQuiet },
            divider: c.rule,
        },
        shape: { borderRadius: 0 },
        typography: {
            fontFamily: FONT,
            h1: figure, h2: figure, h3: figure, h4: figure,
            h5: { fontWeight: 700 }, h6: { fontWeight: 700 },
            body1: { fontSize: '1.0625rem' }, body2: { fontSize: '1rem' },
            caption: { fontSize: '0.875rem' }, overline: { fontSize: '0.875rem' },
            button: { textTransform: 'none', fontWeight: 700 },
        },
        components: {
            MuiButton: { defaultProps: { disableElevation: true } },
            MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
            MuiCard: {
                styleOverrides: {
                    root: { backgroundImage: 'none', backgroundColor: c.ground, boxShadow: 'none', borderBottom: `1px solid ${c.rule}` },
                },
            },
            MuiOutlinedInput: { styleOverrides: { notchedOutline: { borderColor: c.controlBorder } } },
            MuiChip: { styleOverrides: { root: { fontSize: '0.875rem', fontWeight: 600 } } },
            MuiTooltip: {
                styleOverrides: { tooltip: { fontSize: '0.875rem', backgroundColor: c.text, color: c.ground }, arrow: { color: c.text } },
            },
            MuiMenu: { styleOverrides: { paper: { border: `1px solid ${c.controlBorder}` } } },
            MuiTableCell: {
                styleOverrides: {
                    root: { borderBottom: `1px solid ${c.rule}`, fontSize: '1rem' },
                    head: { fontSize: '0.875rem', fontWeight: 600, color: c.textQuiet, backgroundColor: c.ground },
                },
            },
            MuiDialog: { styleOverrides: { paper: { backgroundColor: c.surface, border: `1px solid ${c.controlBorder}` } } },
            MuiDialogTitle: { styleOverrides: { root: { borderBottom: `1px solid ${c.rule}` } } },
            MuiBackdrop: {
                styleOverrides: {
                    root: { backgroundColor: `${c.ground}cc`, '&.MuiBackdrop-invisible': { backgroundColor: 'transparent' } },
                },
            },
        },
    };
}

export const departures: ThemeDefinition = {
    id: 'departures',
    nameKey: 'theme.departures',
    layout: 'board',
    tokens: { light: tokens(lightColours, 'light'), dark: tokens(darkColours, 'dark') },
    css,
    mui,
};
