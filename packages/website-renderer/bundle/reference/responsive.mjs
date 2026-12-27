/** Shared responsive and accessible layout layer, independent of pack and brand identity. */
export function responsiveCss() {
  return `
.wt-main,.wt-region,.wt-region>*,.wt-item__body,.wt-card,.wt-hero__copy,.wt-detail__grid>*{min-width:0;max-width:100%}
.wt-region:not([data-region="masthead"]):not([data-region="footer"]){margin-block:clamp(1.25rem,3vw,3rem)}
.wt-region[data-region="hero"]{margin-top:0!important}
.wt-masthead--immersive,.wt-masthead--search{position:relative;background:var(--wt-canvas);border-bottom:1px solid var(--wt-line)}
.wt-masthead__inner{min-width:0}
.wt-brand{display:block;min-width:0;max-width:100%;overflow-wrap:anywhere;line-height:1.2}
.wt-nav a,.wt-subnav a{display:inline-flex;align-items:center;min-height:44px;max-width:100%;overflow-wrap:anywhere}
.wt-nav li{min-width:0;max-width:100%}
.wt-subnav a{font-size:.85rem;font-weight:500}
/* Sub-pages open on request at desktop widths; the script hides the list only when its toggle is available. */
.wt-subnav-toggle{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;margin-inline-start:-.35rem;padding:0;border:0;border-radius:var(--wt-radius);background:none;color:var(--wt-ink);cursor:pointer;vertical-align:middle}
.wt-subnav-toggle::after{content:"";width:.5rem;height:.5rem;border:solid currentColor;border-width:0 2px 2px 0;transform:translateY(-25%) rotate(45deg)}
.wt-subnav-toggle[aria-expanded=true]::after{transform:translateY(25%) rotate(225deg)}
.wt-nav>.is-current-section>a{text-decoration:underline;text-decoration-color:var(--wt-accent)}
@media(min-width:800px){
.wt-nav>li:has(>.wt-subnav-toggle:not([hidden])){position:relative;display:flex;align-items:center}
.wt-subnav-toggle:not([hidden])+.wt-subnav{position:absolute;top:100%;inset-inline-start:-.75rem;z-index:5;width:max-content;max-width:min(20rem,80vw);padding:.35rem .75rem;background:var(--wt-canvas);border:1px solid var(--wt-line);border-radius:var(--wt-radius);box-shadow:0 8px 24px color-mix(in srgb,var(--wt-ink) 16%,transparent);text-align:start}
.wt-subnav-toggle:not([hidden])+.wt-subnav[data-align=end]{inset-inline:auto 0}
}
.wt-nav-toggle{justify-self:end;align-self:center;white-space:nowrap}
@media(min-width:1080px){
.wt-masthead--compact .wt-masthead__inner,.wt-masthead--minimal .wt-masthead__inner,.wt-masthead--action .wt-masthead__inner,.wt-masthead--search .wt-masthead__inner{display:grid;grid-template-columns:minmax(10rem,1fr) fit-content(calc(100% - 11.5rem));align-items:center;gap:1.5rem}
.wt-masthead--compact .wt-nav,.wt-masthead--minimal .wt-nav,.wt-masthead--action .wt-nav,.wt-masthead--search .wt-nav{margin:0;justify-content:flex-end;gap:.2rem 1rem}
}
@media(min-width:800px){
.wt-masthead--classic .wt-brand,.wt-masthead--journal .wt-brand{text-align:center}
.wt-masthead--classic .wt-nav,.wt-masthead--journal .wt-nav,.wt-masthead--community .wt-nav{justify-content:center}
.wt-masthead--journal .wt-nav{border-top:1px solid var(--wt-line);padding-top:.5rem}
}
.wt-display,h1,h2,h3{overflow-wrap:anywhere;text-wrap:balance}
.wt-main h1{font-size:clamp(1.8rem,calc(1.4rem + 2.2vw * var(--wt-display-scale)),calc(3.4rem * var(--wt-display-scale)));line-height:1.12;margin-block:.35em .5em}
.wt-hero--typographic{--wt-hero-min:2rem;--wt-hero-fluid:3.8vw;--wt-hero-max:4.25rem}
.wt-main .wt-hero h1{font-size:clamp(var(--wt-hero-min,1.8rem),calc(1.3rem + var(--wt-hero-fluid,2.2vw) * var(--wt-display-scale)),calc(var(--wt-hero-max,3.4rem) * var(--wt-display-scale)))}
.wt-main h2{font-size:clamp(1.15rem,1rem + .6vw,1.6rem);line-height:1.3;margin-block:.5em}
.wt-main p{max-width:70ch}
.wt-hero__stack p,.wt-style-alignment-centered .wt-main>section p,.wt-style-alignment-centered .wt-hero p{margin-inline:auto}
.wt-hero__grid,.wt-detail__grid,.wt-detail__split,.wt-detail__product-grid,.wt-landing__split,.wt-form__split{gap:clamp(1rem,3vw,2.5rem)}
.wt-collection--grid,.wt-collection--faceted,.wt-collection__rest,.wt-people--featured-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
.wt-people:not(.wt-people--list):not(.wt-people--featured-grid){grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr))}
.wt-collection--tiles,.wt-hero__destinations{grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr))}
.wt-collection--grouped,.wt-collection--cinematic,.wt-collection--editorial,.wt-collection--featured,.wt-collection--tiles{display:grid;gap:1.25rem}
.wt-collection--cinematic,.wt-collection--editorial{grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))}
.wt-collection--list .wt-item{grid-template-columns:minmax(0,160px) minmax(0,1fr)}
.wt-item{min-width:0}
.wt-person__avatar,.wt-item__media{min-width:0}
.wt-person__avatar .wt-ph{aspect-ratio:1;object-fit:cover;max-width:100%}
.wt-ph{display:block;max-width:100%;height:auto}
.wt-form input,.wt-form textarea,.wt-search__input,.wt-schedule__controls select{color:var(--wt-ink);background:var(--wt-canvas);border-color:var(--wt-control-border);min-height:44px}
.wt-chip{min-height:44px;border-color:var(--wt-control-border)}
.wt-chip:disabled,.wt-btn:disabled{cursor:not-allowed;opacity:.7}
.wt-comparison__cards{grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}
.wt-table-scroll{max-width:100%;overflow-x:auto}
.wt-table-scroll .wt-table{min-width:28rem}
.wt-hero__overlay{margin-top:0;padding:clamp(1rem,3vw,2rem);background:var(--wt-canvas);color:var(--wt-ink)}
.wt-style-width-bleed .wt-region:not([data-region="hero"]){width:min(1120px,100% - 2rem);margin-inline:auto}
.wt-style-width-bleed .wt-region[data-region="hero"]>:not(.wt-hero):not(.wt-media-band){width:min(1120px,100% - 2rem);margin-inline:auto}
.wt-style-width-bleed .wt-hero__overlay{width:min(1120px,100% - 2rem);margin-inline:auto}
.wt-style-alignment-centered .wt-article,.wt-style-alignment-centered .wt-form,.wt-style-alignment-centered .wt-information{text-align:start}
.wt-media{display:block;width:100%;height:auto;object-fit:contain;background:var(--wt-canvas)}
.wt-media--card{aspect-ratio:16/10;object-fit:cover}
.wt-media--portrait{aspect-ratio:1;object-fit:cover}
.wt-hero__immersive .wt-media,.wt-detail__immersive-band .wt-media{max-height:520px;object-fit:cover}
.wt-hero--playful .wt-hero__media--round .wt-media{object-fit:cover;aspect-ratio:1}
.wt-hero__collage .wt-media{aspect-ratio:16/10;object-fit:cover}
.wt-hero__mosaic .wt-media{height:auto;object-fit:cover}
.wt-hero__collage:has(> :only-child),.wt-hero__mosaic:has(> :only-child),.wt-hero__grid:has(> :only-child),.wt-detail__split:has(> :only-child),.wt-landing__split:has(> :only-child),.wt-collection--list .wt-item:not(:has(.wt-item__media)),.wt-people--list .wt-person--list:not(:has(.wt-person__avatar)){grid-template-columns:minmax(0,1fr)}
@media(min-width:800px){
.wt-hero__mosaic:has(> :nth-child(2):last-child){grid-template-columns:minmax(0,1.2fr) minmax(0,1fr)}
}
@media(min-width:900px){
.wt-hero__workspace:not(:has(.wt-media)){grid-template-columns:minmax(0,160px) minmax(0,1fr)}
}
@media(max-width:799px){
.wt-main{width:calc(100% - 2rem)}
.wt-style-width-editorial .wt-main,.wt-style-width-journal .wt-main{width:calc(100% - 2rem)}
.wt-style-collection-mosaic .wt-collection--grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
.wt-masthead__inner{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.75rem}
.wt-masthead__inner>nav{grid-column:1/-1;min-width:0}
.wt-masthead__inner:has(.wt-nav-toggle[hidden]){grid-template-columns:minmax(0,1fr)}
.wt-masthead__inner .wt-brand{text-align:start}
.wt-nav{display:grid;gap:0;margin:0}
.wt-nav>li{border-top:1px solid var(--wt-line)}
.wt-nav a,.wt-subnav a{display:flex;padding:.25rem 0}
.wt-subnav{padding-left:1rem}
.wt-hero__grid,.wt-hero__workspace,.wt-hero__mosaic,.wt-detail__grid,.wt-detail__split,.wt-detail__product-grid,.wt-landing__split,.wt-form__split{grid-template-columns:minmax(0,1fr)}
.wt-hero--cinematic{padding:0 0 1rem;min-height:0}
.wt-hero__immersive .wt-ph{min-height:0}
}
@media(max-width:480px){
.wt-collection--list .wt-item,.wt-people--list .wt-person--list,.wt-hero__collage{grid-template-columns:minmax(0,1fr)}
.wt-contact__directory li{flex-direction:column;gap:.25rem}
.wt-hero__actions .wt-btn{max-width:100%;justify-content:center}
.wt-calendar__day{min-height:36px}
}

.wt-hero__topics{list-style:none;padding:0}
.wt-hero__topics a{display:inline-flex;align-items:center;min-height:44px;border:1px solid var(--wt-control-border);border-radius:999px;padding:.4rem .85rem;color:var(--wt-link);text-decoration:none}
.wt-hero__topics a:hover{text-decoration:underline}
.wt-hero__rail a{display:block;padding:.25rem 0}
.wt-hero__pillars .wt-pillar{border-top:1px solid var(--wt-line);padding-top:1rem}
.wt-hero__pillars p{margin-inline:auto}
.wt-detail__grid:has(> :only-child),.wt-detail__product-grid:has(> :only-child){grid-template-columns:minmax(0,1fr)}
.wt-facts dd{margin:0;font-weight:600;overflow-wrap:anywhere}

/* Shared editorial layouts: content remains in document order at every width. */
.wt-article{margin-inline:auto;min-width:0;overflow-wrap:anywhere}
.wt-article--magazine,.wt-article--feature,.wt-article--multimedia{max-width:64rem}
.wt-article__body{max-width:70ch}
.wt-article__figure{margin:clamp(1rem,3vw,2rem) 0;max-width:100%;min-width:0}
.wt-article__figure .wt-media{width:100%;height:auto;max-height:32rem;object-fit:contain}
.wt-article .wt-dek{font-size:clamp(1.05rem,1rem + .45vw,1.35rem);line-height:1.5;color:var(--wt-muted)}
.wt-article .wt-article__lead{font-size:clamp(1.2rem,1rem + .7vw,1.6rem);line-height:1.55;font-family:var(--wt-font-display);border-left:3px solid var(--wt-accent);padding-inline-start:1rem}
.wt-article__mag-columns{column-count:1}
@media(min-width:960px){.wt-article__mag-columns{column-width:18rem;column-count:2;column-gap:clamp(1.5rem,4vw,3rem)}}
.wt-article__mag-columns p{margin-block:0 1em}

/* Shared detail content; variant controls arrangement, not content availability. */
.wt-detail{min-width:0;overflow-wrap:anywhere}
.wt-detail__copy,.wt-detail__support,.wt-detail__sku,.wt-detail__person{min-width:0}
.wt-detail__copy{max-width:70ch}
.wt-detail__media{margin:0;min-width:0;max-width:100%}
.wt-detail__media .wt-media{max-height:32rem;object-fit:contain}
.wt-detail__immersive-band .wt-media{object-fit:cover}
.wt-detail__facts{display:flex;flex-wrap:wrap;gap:.75rem;margin:1rem 0}
.wt-detail__facts>div{border-top:1px solid var(--wt-line);padding-top:.65rem;min-width:7rem}
.wt-detail__facts dt{color:var(--wt-muted);font-size:.875rem}
.wt-detail__facts dd{margin:0;font-size:1.125rem;font-weight:600}
.wt-detail__actions{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:1.25rem}
.wt-detail__support,.wt-detail__sku{display:grid;gap:1rem;align-content:start}
.wt-detail__person{border-top:1px solid var(--wt-line);padding-top:1rem}
.wt-detail__person p{margin-bottom:0}
.wt-detail--editorial{max-width:54rem;margin-inline:auto}
.wt-detail--editorial .wt-lead{font-family:var(--wt-font-display);font-size:clamp(1.15rem,1rem + .6vw,1.6rem);line-height:1.55}
.wt-detail--editorial .wt-detail__support,.wt-detail__immersive-copy{margin-top:1.5rem}

/* Shared discovery card hierarchy, with no pack-specific rules. */
.wt-item{min-width:0;align-content:start;overflow-wrap:anywhere}
.wt-item__body{display:grid;align-content:start;gap:.4rem;min-width:0}
.wt-item__body h2,.wt-item__body p{margin:0}
.wt-item__body h2 a{color:var(--wt-ink);text-decoration:none}
.wt-item__body h2 a:hover,.wt-item__body h2 a:focus-visible{text-decoration:underline}
.wt-item__meta{display:flex;flex-wrap:wrap;gap:.35rem .7rem;align-items:baseline;color:var(--wt-muted);font-size:.78rem;font-weight:600}
.wt-item__meta>span:first-child{text-transform:capitalize}
.wt-item__duration{font-variant-numeric:tabular-nums;white-space:nowrap}
.wt-item__summary{line-height:1.55}
.wt-collection--grid>.wt-item,.wt-collection--faceted>.wt-item,.wt-collection__rest>.wt-item,.wt-collection--grouped>.wt-item{border:1px solid var(--wt-line);border-radius:var(--wt-radius);padding:clamp(.85rem,2vw,1.25rem)}
.wt-collection--list>.wt-item{border-bottom:1px solid var(--wt-line);padding-block:1rem}
.wt-collection--featured>.wt-item:first-child,.wt-collection--cinematic>.wt-item:first-child{border-bottom:1px solid var(--wt-line);padding-bottom:clamp(1rem,3vw,2rem)}
.wt-collection--tiles .wt-item__meta{justify-content:center}
@media(min-width:800px){
.wt-collection--featured>.wt-item:first-child:has(.wt-item__media),.wt-collection--cinematic>.wt-item:first-child:has(.wt-item__media){grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);align-items:center;gap:clamp(1rem,3vw,2rem)}
.wt-collection--featured>.wt-item:first-child h2,.wt-collection--cinematic>.wt-item:first-child h2{font-size:clamp(1.5rem,2.4vw,2.25rem)}
}
`.trim();
}
