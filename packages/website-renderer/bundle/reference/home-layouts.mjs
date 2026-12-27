/** Shared home-page arrangements for page links and content entries.
 *
 * Compositions select an arrangement by name, so any pack can use any of them and no rule depends on
 * pack identity. Every arrangement keeps the same entry markup, order, links and offers.
 */
export const HOME_COLLECTIONS = Object.freeze(['alternating','blocks','columns','contents','dense','kinds','media-list','mosaic','panel','panorama','register']);
export const HOME_LINK_LAYOUTS = Object.freeze(['band','bar','columns','index','pillars','pills']);

const KIND_HEADINGS = { class: 'Classes', article: 'Stories', person: 'People', resource: 'Resources', event: 'Events', program: 'Programs' };

/** Group already rendered entries by their authored kind, in first-appearance order. */
export function groupByKind(items, cards) {
  const groups = new Map();
  items.forEach((item, index) => {
    if (!groups.has(item.kind)) groups.set(item.kind, []);
    groups.get(item.kind).push(cards[index]);
  });
  return [...groups].map(([kind, entries]) => ({ heading: Object.hasOwn(KIND_HEADINGS, kind) ? KIND_HEADINGS[kind] : 'More to explore', entries }));
}

export function homeLayoutCss() {
  return `
.wt-collection--home{display:grid;gap:clamp(1rem,2.5vw,2rem);text-align:start}
.wt-shell .wt-main .wt-collection--home p{margin-inline:0}
.wt-collection--home .wt-media{width:100%}
.wt-collection--home>.wt-item{background:none;border:0;border-radius:0;padding:0}
.wt-collection--home .wt-item__body h2{font-size:clamp(1.2rem,1rem + .8vw,1.75rem)}

/* Labels on a tinted surface use the full text colour to keep their contrast. */
:is(.wt-collection--alternating,.wt-collection--blocks,.wt-collection--panel,.wt-collection--kinds) :is(.wt-item__meta,.wt-offer dt){color:var(--wt-ink)}

/* Two ruled columns, picture above text. */
.wt-collection--columns{grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))}
.wt-collection--columns .wt-media{aspect-ratio:3/2;object-fit:cover}

/* Picture and text swap sides on each entry. */
.wt-collection--alternating>.wt-item{background:color-mix(in srgb,var(--wt-accent) 10%,var(--wt-canvas));border-radius:var(--wt-radius);overflow:hidden;gap:0}
.wt-collection--alternating .wt-item__body{padding:clamp(1.25rem,3vw,2.5rem);align-content:center}
.wt-collection--alternating .wt-media{height:100%;aspect-ratio:16/10;object-fit:cover;border-radius:0}

/* Tight outlined table of entries. */
.wt-collection--dense{gap:0;border:1px solid var(--wt-line);border-radius:var(--wt-radius);overflow:hidden}
.wt-collection--dense>.wt-item{display:grid;grid-template-columns:minmax(0,1fr);gap:.75rem;padding:.85rem 1rem}
.wt-collection--dense>.wt-item+.wt-item{border-top:1px solid var(--wt-line)}
.wt-collection--dense .wt-item__body h2{font-size:1.1rem}
.wt-collection--dense .wt-item__media{max-width:9rem}
.wt-collection--dense .wt-media{aspect-ratio:4/3;object-fit:cover}

/* Filled blocks with a full-width picture. */
.wt-collection--blocks{grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))}
.wt-collection--blocks>.wt-item{background:color-mix(in srgb,var(--wt-accent) 32%,var(--wt-canvas));border-radius:var(--wt-radius);overflow:hidden;gap:0;align-content:start}
.wt-collection--blocks>.wt-item:nth-child(even){background:color-mix(in srgb,var(--wt-ink) 12%,var(--wt-canvas))}
.wt-collection--blocks .wt-item__body{padding:clamp(1rem,2.5vw,1.75rem)}
.wt-collection--blocks .wt-media{border-radius:0;aspect-ratio:16/10;object-fit:cover}

/* Wide pictures with an overlapping text panel. */
.wt-collection--panorama{gap:clamp(1.5rem,4vw,3.5rem)}
.wt-collection--panorama>.wt-item{gap:0}
.wt-collection--panorama .wt-media{border-radius:0;aspect-ratio:21/9;object-fit:cover}
.wt-collection--panorama .wt-item__body{position:relative;background:var(--wt-ink);color:var(--wt-canvas);padding:clamp(1.25rem,3vw,2.25rem)}
.wt-collection--panorama .wt-item__body h2 a,.wt-collection--panorama .wt-item__meta,.wt-collection--panorama .wt-offer dt{color:var(--wt-canvas)}
.wt-collection--panorama .wt-item__body :focus-visible{outline-color:var(--wt-canvas)}
.wt-collection--panorama .wt-offer__action{background:var(--wt-canvas);color:var(--wt-ink);border-color:var(--wt-canvas)}

/* Formal register: type of entry, text, small picture. */
.wt-collection--register{gap:0;border-block:1px solid var(--wt-ink)}
.wt-collection--register>.wt-item{padding-block:clamp(1.1rem,2.5vw,1.75rem)}
.wt-collection--register>.wt-item+.wt-item{border-top:1px solid var(--wt-line)}
.wt-collection--register .wt-item__media{max-width:16rem}
.wt-collection--register .wt-media{aspect-ratio:4/3;object-fit:cover}

/* Uneven, staggered pairs. */
.wt-collection--mosaic .wt-media{aspect-ratio:4/3;object-fit:cover}

/* Boxed entries with a small leading picture. */
.wt-collection--media-list{grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:1rem}
.wt-collection--media-list>.wt-item{border:1px solid var(--wt-line);border-radius:var(--wt-radius);padding:.85rem}
.wt-collection--media-list>.wt-item:has(.wt-item__media){display:grid;grid-template-columns:minmax(0,7rem) minmax(0,1fr);gap:1rem}
.wt-collection--media-list .wt-item__body h2{font-size:1.15rem}
.wt-collection--media-list .wt-media{aspect-ratio:1;object-fit:cover}

/* Text-only contents page. */
.wt-collection--contents{gap:0;border-top:1px solid var(--wt-ink)}
.wt-collection--contents>.wt-item{padding-block:clamp(1.25rem,3vw,2.25rem);border-bottom:1px solid var(--wt-line)}
.wt-collection--contents>.wt-item:last-child{border-bottom:0}
.wt-collection--contents .wt-item__media{display:none}
.wt-collection--contents .wt-item__body h2{font-size:clamp(1.5rem,1.1rem + 2vw,2.5rem)}

/* One decision panel, then the remaining entries as rows. */
.wt-collection--panel>.wt-item{border-top:1px solid var(--wt-line);padding-top:1rem}
.wt-collection--panel>.wt-item .wt-item__media{max-width:12rem}
.wt-collection--panel>.wt-item:first-child{border:2px solid var(--wt-ink);border-radius:var(--wt-radius);padding:clamp(1rem,3vw,2rem);background:color-mix(in srgb,var(--wt-accent) 10%,var(--wt-canvas))}
.wt-collection--panel>.wt-item:first-child .wt-item__media{max-width:none}
.wt-collection--panel .wt-media{aspect-ratio:16/10;object-fit:cover}

/* Entries under a heading for their type. */
.wt-collection--kinds{grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))}
.wt-kind{min-width:0;display:grid;align-content:start;gap:1rem;background:color-mix(in srgb,var(--wt-canvas) 92%,var(--wt-ink));border-radius:var(--wt-radius);padding:clamp(1rem,2.5vw,1.5rem)}
.wt-main .wt-kind__heading{margin:0;padding-bottom:.6rem;border-bottom:2px solid var(--wt-accent);font-size:clamp(1.3rem,1rem + 1vw,1.75rem)}
.wt-main .wt-kind .wt-item__body h3{font-size:1.1rem;line-height:1.3;margin:0}
.wt-kind .wt-item__body h3 a{color:var(--wt-ink);text-decoration:none}
.wt-kind .wt-item__body h3 a:hover,.wt-kind .wt-item__body h3 a:focus-visible{text-decoration:underline}
.wt-kind .wt-media{aspect-ratio:16/9;object-fit:cover}

@media(min-width:800px){
.wt-collection--columns:has(>:nth-child(2)){grid-template-columns:repeat(2,minmax(0,1fr))}
.wt-collection--columns>.wt-item:nth-child(even){border-inline-start:1px solid var(--wt-line);padding-inline-start:clamp(1rem,2.5vw,2rem)}
.wt-collection--alternating>.wt-item:has(.wt-item__media){display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.wt-collection--alternating>.wt-item:nth-child(even) .wt-item__media{order:2}
.wt-collection--dense>.wt-item:has(.wt-item__media){display:grid;grid-template-columns:minmax(0,9rem) minmax(0,1fr);align-items:center}
.wt-collection--panorama .wt-item__media+.wt-item__body{width:min(34rem,100% - 3rem);margin-top:-5rem;margin-inline-start:1.5rem}
.wt-collection--panorama>.wt-item:nth-child(even) .wt-item__media+.wt-item__body{margin-inline:auto 1.5rem}
.wt-collection--register>.wt-item:has(.wt-item__media){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,14rem);align-items:start;gap:2rem}
.wt-collection--register .wt-item__media{order:2}
.wt-collection--register .wt-item__body{grid-template-columns:minmax(0,9rem) minmax(0,1fr);column-gap:2rem}
.wt-collection--register .wt-item__body:has(>.wt-offer__actions){display:grid}
.wt-collection--register .wt-item__body>*{grid-column:2}
.wt-collection--register .wt-item__body>.wt-item__meta{grid-column:1;grid-row:1;flex-direction:column}
.wt-collection--mosaic{grid-template-columns:repeat(12,minmax(0,1fr));align-items:start}
.wt-collection--mosaic>.wt-item{grid-column:span 5}
.wt-collection--mosaic>.wt-item:nth-child(4n+1),.wt-collection--mosaic>.wt-item:nth-child(4n){grid-column:span 7}
.wt-collection--mosaic>.wt-item:nth-child(2){margin-top:4rem}
.wt-collection--panel>.wt-item:has(.wt-item__media){display:grid;grid-template-columns:minmax(0,12rem) minmax(0,1fr);align-items:center;gap:1.5rem}
.wt-collection--panel>.wt-item:first-child:has(.wt-item__media){grid-template-columns:minmax(0,1fr) minmax(0,.8fr)}
.wt-collection--panel>.wt-item:first-child .wt-item__media{order:2}
}

/* Page links. */
.wt-links{list-style:none;margin:0;padding:0}
.wt-links a{display:flex;align-items:center;min-height:44px;font-weight:600;color:var(--wt-ink);text-decoration:none}
.wt-links a:hover{text-decoration:underline}
.wt-links p{margin:0 0 .75rem;color:var(--wt-muted)}
.wt-links--index{border-top:1px solid var(--wt-ink);text-align:start}
.wt-links--index>li{border-bottom:1px solid var(--wt-line);padding-block:.35rem}
.wt-links--index a{font-family:var(--wt-font-display);font-size:1.15rem;justify-content:space-between}
.wt-links--index a::after{content:"\\2192" / ""}
.wt-links--columns{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:1.5rem}
.wt-links--columns>li{border-top:3px solid var(--wt-ink);padding-top:.35rem}
.wt-links--columns a{font-family:var(--wt-font-display);font-size:1.1rem}
.wt-links--bar{display:flex;flex-wrap:wrap;border:1px solid var(--wt-line);border-radius:var(--wt-radius)}
.wt-links--bar>li{flex:1 1 11rem;padding:.15rem 1rem}
.wt-links--band{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:.25rem 2rem;background:var(--wt-ink);color:var(--wt-canvas);padding:clamp(1rem,3vw,2rem)}
.wt-links--band a{color:var(--wt-canvas);font-family:var(--wt-font-display);font-size:1.15rem}
.wt-links--band a:focus-visible{outline-color:var(--wt-canvas)}
.wt-links--band p{color:var(--wt-canvas)}
.wt-links--pillars{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:1.5rem;text-align:center}
.wt-links--pillars>li{border-top:1px solid var(--wt-line);padding-top:.75rem}
.wt-links--pillars a{justify-content:center;font-family:var(--wt-font-display);font-size:1.25rem;color:var(--wt-link);text-decoration:underline;text-underline-offset:.2em}
.wt-shell .wt-main .wt-links--pillars p{margin-inline:auto}
.wt-links--pills{display:flex;flex-wrap:wrap;gap:.75rem}
.wt-links--pills a{border:2px solid var(--wt-ink);border-radius:999px;padding:.5rem 1.25rem}
.wt-links--pills>li{max-width:100%}
`.trim();
}
