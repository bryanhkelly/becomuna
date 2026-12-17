import { resolveFontStacks } from './brand-typography.mjs';

import { requirePresentation } from './presentation.mjs';
import { brandColors } from './brand-colors.mjs';

const TYPOGRAPHY_URL = {
  'Lora': 'Lora',
  'Source Sans 3': 'Source+Sans+3',
  'Nunito Sans': 'Nunito+Sans',
  Nunito: 'Nunito',
  'IBM Plex Sans': 'IBM+Plex+Sans',
  Fredoka: 'Fredoka',
  Inter: 'Inter',
  'Playfair Display': 'Playfair+Display',
  'Libre Baskerville': 'Libre+Baskerville',
  'Libre Franklin': 'Libre+Franklin',
  Merriweather: 'Merriweather',
  Lato: 'Lato',
  Newsreader: 'Newsreader',
  'DM Sans': 'DM+Sans',
  'Public Sans': 'Public+Sans',
};

export function packSkin(pack) {
  return requirePresentation(pack);
}

export function fontLinkForPack(packOrId, brand = null) {
  const skin = packSkin(packOrId);
  const fonts = brand ? resolveFontStacks(skin, brand) : skin.fonts;
  const families = [...new Set(fonts.map((f) => Object.hasOwn(TYPOGRAPHY_URL,f) ? TYPOGRAPHY_URL[f] : (() => { throw new Error('Invalid font'); })()))]
    .map((f) => `family=${f}:wght@400;500;600;700`)
    .join('&');
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}

export function cssVariables({ pack, brand }) {
  const skin = packSkin(pack);
  const fonts = brand ? resolveFontStacks(skin, brand) : skin.fonts;
  const { ink, canvas, accent, muted, line, link, accentInk, focus, controlBorder } = brandColors(brand);
  return {
    '--wt-ink': ink,
    '--wt-canvas': canvas,
    '--wt-accent': accent,
    '--wt-muted': muted,
    '--wt-line': line,
    '--wt-link': link,
    '--wt-accent-ink': accentInk,
    '--wt-focus': focus,
    '--wt-control-border': controlBorder,
    '--wt-radius': skin.radius,
    '--wt-space': skin.spacing,
    '--wt-display-scale': skin.displayScale,
    '--wt-font-display': `"${fonts[0]}", serif`,
    '--wt-font-body': `"${fonts[1] ?? fonts[0]}", sans-serif`,
    '--wt-brand-typography': brand?.typography && /^(formal-serif|neutral-sans|humanist-sans|expressive-display|editorial-serif|professional-sans)$/.test(brand.typography) ? brand.typography : 'pack-default',
    '--wt-masthead-variant': skin.masthead,
    '--wt-card-variant': skin.card,
  };
}

export function baseCss() {
  return `
*,*::before,*::after{box-sizing:border-box}
html{font-size:100%;scroll-behavior:smooth}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}
body{margin:0;font-family:var(--wt-font-body);line-height:1.6;overflow-wrap:anywhere;color:var(--wt-ink);background:var(--wt-canvas)}
img{max-width:100%;height:auto;display:block}
a{color:var(--wt-link);text-decoration-thickness:1px;text-underline-offset:.2em}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:3px solid var(--wt-focus);outline-offset:3px}
.wt-shell{min-height:100vh;display:flex;flex-direction:column}
.wt-main{flex:1;width:min(1120px,100% - 2rem);margin:0 auto;padding:1.5rem 0 3rem}
.wt-display{font-family:var(--wt-font-display);letter-spacing:-0.02em;line-height:1.08}
.wt-eyebrow{text-transform:uppercase;letter-spacing:.14em;font-size:.72rem;font-weight:600;color:var(--wt-muted)}
.wt-btn{display:inline-flex;align-items:center;gap:.35rem;padding:.65rem 1.1rem;border-radius:var(--wt-radius);border:1px solid var(--wt-ink);background:var(--wt-ink);color:var(--wt-canvas);font:inherit;font-weight:600;min-height:44px;cursor:pointer;text-decoration:none}
.wt-btn--ghost{background:transparent;color:var(--wt-ink)}
.wt-card{border:1px solid var(--wt-line);border-radius:var(--wt-radius);padding:1rem;background:color-mix(in srgb,var(--wt-canvas) 92%, var(--wt-ink))}
.wt-grid{display:grid;gap:calc(1rem * var(--wt-space))}
.wt-grid>*{min-width:0}
figure{margin:0;min-width:0}
fieldset{min-inline-size:0}
button,input,textarea,select{max-width:100%}
.wt-grid--2{grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}
.wt-grid--3{grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))}
.wt-muted{color:var(--wt-muted)}
.wt-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);border:0}
`.trim();
}