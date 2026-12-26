/**
 * Repaints a colour Classic's screens use with another theme's roles. What the colour was for
 * (the role in the token name) and its hue say which role takes its place. One rule keeps text
 * readable: what Classic painted dark enough for white text stays a fill that ground-coloured
 * text reads on.
 */
import type { RoleColours } from './types';

interface Rgba { r: number; g: number; b: number; a: number }

const COLOUR = /#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|\bwhite\b|\bblack\b/;

export function parseColour(value: string): Rgba | null {
    const v = value.trim();
    if (v === 'white') return { r: 255, g: 255, b: 255, a: 1 };
    if (v === 'black') return { r: 0, g: 0, b: 0, a: 1 };
    if (v.startsWith('#')) {
        let h = v.slice(1);
        if (h.length <= 4) h = [...h].map((c) => c + c).join('');
        const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
        return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
    }
    const m = /^rgba?\(([^)]*)\)$/.exec(v);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r, g, b, a };
}

type Family = 'neutral' | 'error' | 'warning' | 'income' | 'info' | 'primary';

function describe({ r, g, b }: Rgba): { family: Family; light: number } {
    const max = Math.max(r, g, b) / 255;
    const min = Math.min(r, g, b) / 255;
    const light = (max + min) / 2;
    const d = max - min;
    let h = 0;
    if (d) {
        if (max === r / 255) h = (((g - b) / 255 / d) + 6) % 6;
        else if (max === g / 255) h = (b - r) / 255 / d + 2;
        else h = (r - g) / 255 / d + 4;
        h *= 60;
    }
    const sat = d ? d / (1 - Math.abs(2 * light - 1)) : 0;
    // greys, including the blue-grey slates used for dark surfaces and pale backgrounds
    const slate = h >= 200 && h <= 260 && (sat < 0.5 && (light < 0.5 || light > 0.9));
    if (sat < 0.25 || slate || d < 0.08) return { family: 'neutral', light };
    if (h < 15 || h >= 340) return { family: 'error', light };
    if (h < 65) return { family: 'warning', light };
    if (h < 180) return { family: 'income', light };
    if (h < 228) return { family: 'info', light };
    if (h < 290) return { family: 'primary', light };
    return { family: 'warning', light };
}

const mix = (colour: string, percent: number) => `color-mix(in srgb, ${colour} ${percent}%, transparent)`;

export function recolour(value: string, role: string, isStatic: boolean, c: RoleColours): string {
    const flat = (colour: string) => `linear-gradient(${colour}, ${colour})`;
    if (role === 'cliptext') return flat(c.text);
    const bare = parseColour(value);
    if (role === 'shadow') return bare ? 'transparent' : 'none';
    if (value.startsWith('var(')) return value;

    const found = COLOUR.exec(value);
    const rgba = bare ?? (found ? parseColour(found[0]) : null);
    if (!rgba) return value;
    const { family, light } = describe(rgba);
    const own = family === 'neutral' ? c.text : family === 'primary' ? c.primary : c[family];
    const white = rgba.r === 255 && rgba.g === 255 && rgba.b === 255;

    if (role === 'grad') {
        if (value.startsWith('radial')) return 'none';
        if (rgba.a < 0.4 || light > 0.85) return flat(c.surface);
        if (family === 'neutral') return flat(isStatic && light < 0.45 ? c.text : c.surface);
        return flat(own);
    }

    let out: string;
    if (role === 'fill') {
        if (white && rgba.a < 0.4 && isStatic) out = mix(c.ground, 15);
        else if (family === 'neutral') {
            if (isStatic && light < 0.35 && rgba.a > 0.6) out = c.text;
            else out = white && rgba.a === 1 ? c.ground : c.surface;
        } else out = rgba.a < 0.4 || light > 0.85 ? c.surface : own;
    } else if (role === 'line') {
        out = family === 'neutral' || rgba.a < 0.5 || light > 0.8 ? c.rule : own;
    } else if (white && isStatic) {
        out = c.ground;
    } else if (family === 'neutral') {
        out = light > 0.3 && light < 0.75 ? c.textQuiet : c.text;
    } else {
        out = own;
    }
    // A token may hold a whole declaration such as "1px solid #fff".
    return bare ? out : value.replace(COLOUR, out);
}
