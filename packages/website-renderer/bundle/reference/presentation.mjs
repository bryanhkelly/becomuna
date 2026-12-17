/** Shared, bounded presentation vocabulary. No template identity dispatch or arbitrary CSS. */
const FONTS = new Set(["Lora","Source Sans 3","Nunito Sans","Nunito","IBM Plex Sans","Fredoka","Inter","Playfair Display","Libre Baskerville","Libre Franklin","Merriweather","Lato","Newsreader","DM Sans","Public Sans"]);
const TOKEN_VARIANTS = {
  "masthead": [
    "heritage",
    "community",
    "compact",
    "expressive",
    "immersive",
    "classic",
    "journal",
    "search",
    "minimal",
    "action",
    "hub"
  ],
  "heroTone": [
    "editorial",
    "warm",
    "workspace",
    "playful",
    "cinematic",
    "institutional",
    "mosaic",
    "discovery",
    "typographic",
    "offering",
    "hub"
  ],
  "card": [
    "editorial",
    "soft",
    "dense",
    "tiles",
    "cinematic",
    "pillars",
    "mosaic",
    "rows",
    "typographic",
    "product",
    "destinations"
  ]
};
const STYLE_VARIANTS = {
  "width": [
    "editorial",
    "wide",
    "bleed",
    "journal",
    "reading"
  ],
  "heroGrid": [
    "ruled",
    "sidebar",
    "balanced"
  ],
  "display": [
    "semibold"
  ],
  "cardSurface": [
    "accent-edge",
    "tinted",
    "elevated"
  ],
  "alignment": [
    "centered"
  ],
  "support": [
    "three-column",
    "destination"
  ],
  "itemSurface": [
    "outlined"
  ],
  "button": [
    "pill-accent",
    "block"
  ],
  "heroHeading": [
    "large",
    "compact"
  ],
  "heroFrame": [
    "immersive"
  ],
  "mastheadEdge": [
    "accent"
  ],
  "intro": [
    "centered-ruled"
  ],
  "pillar": [
    "centered"
  ],
  "collection": [
    "mosaic",
    "grouped-grid"
  ],
  "search": [
    "prominent"
  ],
  "list": [
    "centered"
  ],
  "article": [
    "reading"
  ],
  "itemHeading": [
    "display"
  ],
  "detail": [
    "top-aligned"
  ],
  "factSurface": [
    "accent"
  ]
};

export function validatePresentation(p) {
  const errors = [];
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['missing presentation'];
  const allowed = new Set(['fonts','masthead','heroTone','card','radius','spacing','displayScale','variants']);
  for (const key of Object.keys(p)) if (!allowed.has(key)) errors.push('unknown presentation field: ' + key);
  if (!Array.isArray(p.fonts) || p.fonts.length !== 2 || !p.fonts.every(f => FONTS.has(f))) errors.push('invalid fonts');
  for (const [key, options] of Object.entries(TOKEN_VARIANTS)) {
    if (!options.includes(p[key])) errors.push('invalid ' + key);
  }
  if (typeof p.radius !== 'string' || !/^(0|[1-9][0-9]?px)$/.test(p.radius) || parseInt(p.radius, 10) > 48) errors.push('invalid radius');
  for (const key of ['spacing','displayScale']) {
    if (typeof p[key] !== 'string' || !/^[0-9](?:[.][0-9]{1,3})?$/.test(p[key]) || Number(p[key]) < 0.8 || Number(p[key]) > 1.5) errors.push('invalid ' + key);
  }
  if (!p.variants || typeof p.variants !== 'object' || Array.isArray(p.variants)) errors.push('invalid presentation variants');
  else for (const [role, variant] of Object.entries(p.variants)) {
    if (!Object.hasOwn(STYLE_VARIANTS, role) || !STYLE_VARIANTS[role].includes(variant)) errors.push('unknown presentation variant: ' + role + '/' + variant);
  }
  return errors;
}

export function requirePresentation(pack) {
  const p = pack?.presentation;
  const errors = validatePresentation(p);
  if (errors.length) throw new Error('Invalid pack presentation: ' + errors.join('; '));
  return p;
}

export function presentationClasses(pack) {
  return Object.entries(requirePresentation(pack).variants).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([role, variant]) => 'wt-style-' + role + '-' + variant).join(' ');
}

export function presentationCss() {
  return `
.wt-style-width-editorial .wt-main{width:min(1040px,100% - 2.5rem)}
.wt-style-heroGrid-ruled .wt-hero__grid{border-bottom:1px solid var(--wt-line);padding-bottom:2rem}
.wt-style-display-semibold .wt-display{font-weight:600}
.wt-style-cardSurface-accent-edge .wt-card{border-left:4px solid var(--wt-accent)}
.wt-style-alignment-centered .wt-main{text-align:center}
.wt-style-alignment-centered .wt-hero__actions{justify-content:center}
.wt-style-alignment-centered .wt-person{text-align:center}
.wt-style-cardSurface-tinted .wt-card{background:color-mix(in srgb,var(--wt-accent) 8%, var(--wt-canvas))}
.wt-style-width-wide .wt-main{width:min(1200px,100% - 1.5rem)}
@media(min-width:800px){.wt-style-heroGrid-sidebar .wt-hero__grid{grid-template-columns:minmax(0,280px) minmax(0,1fr)}}
@media(min-width:800px){.wt-style-support-three-column .wt-home-support .wt-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
.wt-style-itemSurface-outlined .wt-item{border-radius:var(--wt-radius);border:1px solid var(--wt-line)}
.wt-style-button-pill-accent .wt-btn{border-radius:999px;border-color:var(--wt-accent);background:var(--wt-accent);color:var(--wt-accent-ink)}
.wt-style-heroHeading-large .wt-hero{--wt-hero-min:2rem;--wt-hero-fluid:3.4vw;--wt-hero-max:4rem}
.wt-style-cardSurface-elevated .wt-card{box-shadow:0 12px 30px color-mix(in srgb,var(--wt-ink) 8%, transparent)}
.wt-style-width-bleed .wt-main{width:100%;max-width:none;padding:0}
.wt-style-heroFrame-immersive .wt-region[data-region="hero"] .wt-hero{margin:0;padding:0 0 2rem}
.wt-style-heroFrame-immersive .wt-hero--cinematic{color:var(--wt-ink)}
.wt-style-heroFrame-immersive .wt-hero--cinematic .wt-btn{background:var(--wt-ink);color:var(--wt-canvas)}
.wt-style-mastheadEdge-accent .wt-masthead{border-top:4px solid var(--wt-accent)}
.wt-style-intro-centered-ruled .wt-page-intro{text-align:center;border-bottom:1px solid var(--wt-line);padding-bottom:1rem}
.wt-style-pillar-centered .wt-pillar{display:grid;gap:.5rem;text-align:center}
.wt-style-width-journal .wt-main{width:min(1140px,100% - 2rem)}
@media(min-width:800px){.wt-style-heroGrid-balanced .wt-hero__grid{grid-template-columns:1.2fr .8fr}}
@media(min-width:800px){.wt-style-collection-mosaic .wt-collection--grid{grid-template-columns:repeat(12,minmax(0,1fr))}
.wt-style-collection-mosaic .wt-collection--grid .wt-item{grid-column:span 4}
.wt-style-collection-mosaic .wt-collection--grid .wt-item:nth-child(1){grid-column:span 7}
.wt-style-collection-mosaic .wt-collection--grid .wt-item:nth-child(2){grid-column:span 5}}
.wt-style-search-prominent .wt-search__input{max-width:none;border-width:2px}
.wt-style-heroHeading-compact .wt-hero{--wt-hero-min:1.5rem;--wt-hero-fluid:1.6vw;--wt-hero-max:2.25rem}
.wt-style-list-centered .wt-collection--list .wt-item{align-items:center}
.wt-style-width-reading .wt-main{width:min(720px,100% - 2rem)}
.wt-style-article-reading .wt-article{font-size:1.12rem}
.wt-style-itemHeading-display .wt-item--typographic h2{font-family:var(--wt-font-display)}
.wt-style-detail-top-aligned .wt-detail__grid{align-items:start}
.wt-style-button-block .wt-btn{width:100%;justify-content:center;max-width:18rem}
.wt-style-factSurface-accent .wt-facts .wt-card{border-color:var(--wt-accent)}
.wt-style-support-destination .wt-home-support .wt-card{min-height:8rem;display:flex;flex-direction:column;justify-content:center}
.wt-style-collection-grouped-grid .wt-collection--grouped{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))}
`.trim();
}
