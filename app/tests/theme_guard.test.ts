import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

/** Components take colours from the tokens and never ask which theme or version is on. */
const RULES: [string, RegExp][] = [
    ['hex colour', /['"`\s(]#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z])/],
    ['rgb()/hsl()', /\b(?:rgba?|hsla?)\(\s*\d/],
    ['palette.mode', /palette\.mode/],
    ['theme id', /\bthemeId\b|data-look/],
    ['font size under 14px', /fontSize:\s*(?:['"](?:0\.(?:[0-7]\d*|8[0-6]\d*|8(?!\d))rem|(?:\d|1[0-3])px)['"]|(?:\d|1[0-3])\b(?!\.))/],
];

// Each with its reason.
const EXCEPTIONS: Record<string, string> = {
    'components/CardVendorsModal.tsx': 'card brands keep their own logo colours',
    'components/NumberEasterEgg.tsx': 'confetti is drawn on a canvas, which cannot read CSS variables',
    'components/ThemePicker.tsx': 'the picker chooses the theme',
    'components/ScreenshotViewer.tsx': 'shows a picture, over a fixed backdrop',
    'components/design/ScopedTheme.tsx': 'sets the theme attributes for /design',
    'components/design/DesignPreview.tsx': 'loops over the themes',
};

const root = path.resolve(__dirname, '..');
const files = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const file = `${dir}/${e.name}`;
    if (e.isDirectory()) return file === 'pages/api' ? [] : files(file);
    return /\.tsx?$/.test(e.name) ? [file] : [];
});

describe('theme guard', () => {
    it.each([
        ['hex colour', "color: '#fff'"],
        ['rgb()/hsl()', "background: 'rgba(0, 0, 0, 0.1)'"],
        ['palette.mode', "theme.palette.mode === 'dark'"],
        ['theme id', 'if (themeId === x)'],
        ['font size under 14px', "fontSize: '0.75rem'"],
    ])('the %s rule fires', (name, sample) => {
        expect(RULES.find(([rule]) => rule === name)![1].test(sample)).toBe(true);
    });

    it('holds for components and pages', () => {
        const found = [...files('components'), ...files('pages')]
            // _document writes the theme attributes before the first paint
            .filter((file) => !EXCEPTIONS[file] && file !== 'pages/_document.tsx')
            .flatMap((file) => fs.readFileSync(path.join(root, file), 'utf8').split('\n').flatMap((line, i) =>
                RULES.filter(([, re]) => re.test(line)).map(([rule]) => `${file}:${i + 1} ${rule}: ${line.trim().slice(0, 100)}`)));
        expect(found).toEqual([]);
    });
});
