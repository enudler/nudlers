import { describe, it, expect } from 'vitest';
import { THEMES, getTheme } from '../styles/themes';
import { CLASSIC_COLOURS } from '../styles/themes/classicColours';
import { parseColour } from '../styles/themes/recolour';

const luminance = (colour: string) => {
    const { r, g, b } = parseColour(colour)!;
    const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

describe.each(['light', 'dark'] as const)('departures %s', (mode) => {
    const c = getTheme('departures').tokens[mode].colours;

    it('text reads on ground and surface', () => {
        for (const colour of [c.text, c.textQuiet, c.income, c.warning, c.error]) {
            expect(ratio(colour, c.ground)).toBeGreaterThanOrEqual(4.5);
            expect(ratio(colour, c.surface)).toBeGreaterThanOrEqual(4.5);
        }
        expect(ratio(c.onAccent, c.accent)).toBeGreaterThanOrEqual(4.5);
    });

    it('controls and chart series reach 3:1', () => {
        for (const colour of [c.controlBorder, c.text, ...c.series]) {
            expect(ratio(colour, c.ground)).toBeGreaterThanOrEqual(3);
            expect(ratio(colour, c.surface)).toBeGreaterThanOrEqual(3);
        }
    });

    it('never paints text amber on light ground', () => {
        const vars = getTheme('departures').tokens.light.vars;
        const amberText = Object.entries(vars).filter(([k, v]) => /^--n-(ink|text)/.test(k) && v.includes(c.accent));
        expect(amberText).toEqual([]);
    });
});

// Classic is kept as it was, so its failing pairs are listed and may not get worse.
it('classic stays no worse than today', () => {
    const { light, dark } = getTheme('classic').tokens;
    expect(ratio(light.colours.textMuted, light.colours.surface)).toBeGreaterThanOrEqual(2.6);
    expect(ratio(light.colours.income, light.colours.surface)).toBeGreaterThanOrEqual(2.5);
    expect(ratio(light.colours.warning, light.colours.surface)).toBeGreaterThanOrEqual(2.1);
    expect(ratio(light.colours.error, light.colours.surface)).toBeGreaterThanOrEqual(3.7);
    expect(ratio(dark.colours.textMuted, dark.colours.surface)).toBeGreaterThanOrEqual(3.5);
});

it('every theme defines every variable Classic has', () => {
    const wanted = [...Object.keys(CLASSIC_COLOURS), ...Object.keys(getTheme('classic').tokens.light.vars)];
    for (const theme of THEMES) {
        for (const mode of ['light', 'dark'] as const) {
            const vars = theme.tokens[mode].vars;
            // spacing, radii and transitions apart from colours are also carried over
            expect(wanted.filter((k) => !(k in vars) && !/^--n-(space|radius|transition)/.test(k))).toEqual([]);
        }
    }
});

// Classic's screens pair a repainted fill with a repainted ink; the pair must still read.
it.each(['light', 'dark'] as const)('departures %s keeps repainted fill and ink pairs readable', (mode) => {
    const { vars } = getTheme('departures').tokens[mode];
    const pairs = [
        ['--n-ink-1', '--n-fill-271'], ['--n-ink-1', '--n-fill-272'], // close buttons over screenshots
        ['--n-ink-288', '--n-fill-308'], ['--n-ink-310', '--n-fill-309'], // scrape report counts
        ['--n-ink-30', '--n-fill-110'],
    ];
    const unreadable = pairs.filter(([ink, fill]) => ratio(vars[ink], vars[fill]) < 4.5);
    expect(unreadable).toEqual([]);
});
