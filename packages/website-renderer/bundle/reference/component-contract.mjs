/** The bounded shared component vocabulary, not a list of pack identities.
 * New compositions select existing variants; new variants require implementation.
 * Legacy bind scope/mode values remain advisory metadata, not executable bindings.
 */
const definitions = {
  "masthead": [
    "auto",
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
  "footer": [
    "auto",
    "default"
  ],
  "hero": [
    "atlas",
    "bright",
    "campus",
    "classic",
    "commons",
    "community",
    "conversion",
    "focus",
    "folio",
    "heritage",
    "immersive",
    "modern",
    "narrative",
    "split",
    "summit"
  ],
  "home-support": [
    "auto",
    "hub",
    "workspace",
    "band",
    "bar",
    "columns",
    "index",
    "pillars",
    "pills"
  ],
  "page-intro": [
    "default",
    "category",
    "collection",
    "comparison",
    "directory",
    "information",
    "schedule"
  ],
  "item-collection": [
    "default",
    "cinematic",
    "compact",
    "editorial",
    "editorial-related",
    "faceted",
    "featured",
    "grid",
    "grouped",
    "index",
    "list",
    "rows",
    "search-results",
    "tiles",
    "destinations",
    "alternating",
    "blocks",
    "columns",
    "contents",
    "dense",
    "kinds",
    "media-list",
    "mosaic",
    "panel",
    "panorama",
    "register"
  ],
  "detail-hero": [
    "editorial",
    "immersive",
    "product",
    "split",
    "structured"
  ],
  "article": [
    "feature",
    "longform",
    "magazine",
    "multimedia"
  ],
  "people-grid": [
    "featured",
    "grouped",
    "list",
    "portrait"
  ],
  "contact": [
    "directory",
    "location",
    "split"
  ],
  "form-block": [
    "guided",
    "single",
    "split"
  ],
  "schedule": [
    "agenda",
    "calendar"
  ],
  "search": [
    "scoped",
    "unified"
  ],
  "comparison": [
    "cards",
    "matrix"
  ],
  "multimedia": [
    "library",
    "player"
  ],
  "information": [
    "faq",
    "resource"
  ],
  "campaign": [
    "impact",
    "seasonal"
  ],
  "item-spotlight": [
    "default",
    "presenter"
  ],
  "fact-row": [
    "default"
  ],
  "filter-chips": [
    "faceted",
    "grouped",
    "scope",
    "topics"
  ],
  "media-band": [
    "cinematic",
    "immersive"
  ],
  "breadcrumb": [
    "minimal",
    "default"
  ],
  "link-rail": [
    "contextual",
    "default"
  ],
  "item-row": [
    "default"
  ],
  "composition-ref": [
    "default"
  ]
};
const slug = value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function componentDefinitions() {
  return Object.entries(definitions).flatMap(([component,variants])=>variants.map(variant=>({component,variant,implemented:true})));
}

export function validateComponentNode(node) {
  if(!record(node))return ['invalid component node'];
  const errors=[];
  for(const key of Object.keys(node))if(!['component','variant','bind','ref','region','repeat','children'].includes(key))errors.push('unknown component field: '+key);
  const type=node.component, variant=node.variant??'default';
  if(typeof type!=='string'||!Object.hasOwn(definitions,type))errors.push('unimplemented component '+String(type));
  else if(typeof variant!=='string'||!definitions[type].includes(variant))errors.push('unknown component variant: '+type+'/'+String(variant));
  if(node.children!==undefined&&!Array.isArray(node.children))errors.push('invalid component children');
  if(node.repeat!==undefined&&node.repeat!=='page-items')errors.push('unsupported repeat: '+String(node.repeat));
  if(node.bind!==undefined&&(!record(node.bind)||Object.keys(node.bind).some(k=>k==='scope'?!['page','site','related'].includes(node.bind[k]):k==='mode'?!['home','landing'].includes(node.bind[k]):true)))errors.push('unsupported binding metadata');
  if(type==='composition-ref') {
    if(!slug(node.ref)||node.region!==undefined&&!slug(node.region))errors.push('invalid composition reference');
    if(node.repeat!==undefined||node.children!==undefined)errors.push('composition reference cannot have repeat or children');
  } else if(node.ref!==undefined||node.region!==undefined)errors.push('reference fields require composition-ref');
  return errors;
}

export function assertComponentNode(node) {
  const errors=validateComponentNode(node);
  if(errors.length)throw new Error(errors.join('; '));
}

export function assertRegion(region) {
  if(!record(region)||!slug(region.id)||!Array.isArray(region.components))throw new Error('Invalid composition region');
}
