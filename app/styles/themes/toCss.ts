import { THEMES, DEFAULT_THEME, MODE_KEY, THEME_KEY } from './index';
import type { ThemeDefinition } from './types';

/**
 * Variables only another theme defines would be inherited by a preview nested in that theme.
 * `:where` has no specificity, so any rule that does define one still wins.
 */
function reset(theme: ThemeDefinition, themes: ThemeDefinition[]): string {
    const names = (t: ThemeDefinition) => [...Object.keys(t.tokens.light.vars), ...Object.keys(t.tokens.dark.vars)];
    const own = new Set(names(theme));
    const foreign = [...new Set(themes.flatMap(names))].filter((name) => !own.has(name));
    return `:where([data-look='${theme.id}']){${foreign.map((name) => `${name}:initial;`).join('')}}\n`;
}

export function themeCss(themes: ThemeDefinition[] = THEMES): string {
    return themes.map((theme) => {
        const blocks = (['light', 'dark'] as const).map((mode) => {
            const decls = Object.entries(theme.tokens[mode].vars).map(([k, v]) => `${k}:${v};`).join('');
            return `[data-look='${theme.id}'][data-theme='${mode}']{${decls}}`;
        });
        return reset(theme, themes) + blocks.join('\n') + theme.css(`[data-look='${theme.id}']`);
    }).join('\n');
}

/** Runs before the first paint. It reads the saved choice and puts nothing of it into markup. */
export function themeScript(): string {
    const ids = JSON.stringify(THEMES.map((t) => t.id));
    return `(function(){var m,t;try{m=localStorage.getItem('${MODE_KEY}');t=localStorage.getItem('${THEME_KEY}')}catch(e){}
if(m!=='light'&&m!=='dark'){m=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}
if(${ids}.indexOf(t)<0){t='${DEFAULT_THEME}'}
var r=document.documentElement;r.setAttribute('data-theme',m);r.setAttribute('data-look',t)})();`;
}
