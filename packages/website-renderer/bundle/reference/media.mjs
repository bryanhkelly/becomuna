import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { escapeHtml } from './util.mjs';
import { inspectJpeg } from './jpeg.mjs';
import { inspectWebp } from './webp.mjs';

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ROLES = new Set(['hero','card','detail','editorial','band','portrait']);
export const MEDIA_LIMITS = Object.freeze({ vectorBytes:64*1024, photoBytes:256*1024, libraryBytes:16*1024*1024, pageEmbeddedChars:4*1024*1024 });
const key = (website, selector, id, role) => JSON.stringify([website,selector,id,role]);

function safeSvg(source) {
  // Only original static vector primitives. No entities, links, CSS, event handlers,
  // external resources, namespaces other than the SVG root, or executable elements.
  const tags = /<\/?(?:svg|g|rect|circle|ellipse|path|line|polyline|polygon)(?=[\s/>])[^<>]*>/g;
  const remainder = source.replace(tags, '');
  if (remainder.trim() || !/^<svg\s/.test(source) || !/<\/svg>\s*$/.test(source)) return false;
  const attrs = /\s+([A-Za-z][A-Za-z0-9-]*)="([^"]*)"/g;
  const allowed = new Set(['xmlns','viewBox','width','height','x','y','cx','cy','r','rx','ry','d','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','x1','y1','x2','y2','points','opacity']);
  for (const tag of source.match(tags) ?? []) {
    const body = tag.replace(/^<\/?[a-z]+/,'').replace(/\/?\s*>$/,'');
    if (body.replace(attrs,'').trim()) return false;
    for (const [,name,value] of body.matchAll(attrs)) {
      if (!allowed.has(name)) return false;
      if (name === 'xmlns') { if (value !== 'http://www.w3.org/2000/svg') return false; }
      else if (!/^[A-Za-z0-9#.,+\s-]+$/.test(value) || /url|javascript/i.test(value)) return false;
    }
  }
  return true;
}

export function loadMediaLibrary(root, inventory) {
  if (!inventory) return { assets:new Map(), bindings:new Map(), records:[] };
  if (inventory.format !== 'website-templates-asset-inventory/v1' || !Array.isArray(inventory.assets) || !Array.isArray(inventory.bindings) || inventory.assets.length>256 || inventory.bindings.length>4096) throw new Error('Invalid asset inventory');
  const assets = new Map(), bindings = new Map();
  let totalBytes=0;
  for (const asset of inventory.assets) {
    if (!ID.test(asset.id ?? '') || assets.has(asset.id)) throw new Error('Invalid or duplicate asset identity');
    const vector=asset.mediaType==='image/svg+xml' && asset.path==='assets/illustrations/'+asset.id+'.svg';
    const jpeg=asset.mediaType==='image/jpeg' && asset.path==='assets/photography/'+asset.id+'.jpg';
    const webp=asset.mediaType==='image/webp' && asset.path==='assets/photography/'+asset.id+'.webp';
    const photo=jpeg||webp;
    if(!vector&&!photo) throw new Error('Invalid asset path or type: '+asset.id);
    if (![asset.width,asset.height].every(n=>Number.isInteger(n)&&n>0&&n<=4096)) throw new Error('Invalid asset dimensions');
    if (!['creator','source','permission','restrictions','alt','crop'].every(k=>typeof asset[k]==='string'&&asset[k].trim()&&asset[k].length<=1024)) throw new Error('Missing asset provenance or alt text');
    if (!asset.focalPoint || !['x','y'].every(k=>Number.isFinite(asset.focalPoint[k])&&asset.focalPoint[k]>=0&&asset.focalPoint[k]<=1)) throw new Error('Invalid asset focal point');
    if (!Array.isArray(asset.roles)||!asset.roles.length||!asset.roles.every(role=>ROLES.has(role))) throw new Error('Invalid asset roles');
    let file=root;
    for (const part of asset.path.split('/')) {
      file=join(file,part);
      if(lstatSync(file).isSymbolicLink()) throw new Error('Asset symlink rejected');
    }
    const stat=lstatSync(file);
    if(!stat.isFile()||stat.size<=0||stat.size>(vector?MEDIA_LIMITS.vectorBytes:MEDIA_LIMITS.photoBytes)||stat.size!==asset.bytes) throw new Error('Invalid asset size: '+asset.id);
    totalBytes+=stat.size;
    if(totalBytes>MEDIA_LIMITS.libraryBytes)throw new Error('Asset library byte budget exceeded');
    const bytes=readFileSync(file);
    if(createHash('sha256').update(bytes).digest('hex')!==asset.sha256) throw new Error('Asset digest mismatch: '+asset.id);
    if(vector) {
      if(!safeSvg(bytes.toString('utf8'))) throw new Error('Unsafe vector asset: '+asset.id);
    } else {
      const dimensions=jpeg?inspectJpeg(bytes):inspectWebp(bytes);
      if(dimensions.width!==asset.width||dimensions.height!==asset.height)throw new Error('Raster dimensions mismatch: '+asset.id);
    }
    assets.set(asset.id,{...asset,src:'data:'+asset.mediaType+';base64,'+bytes.toString('base64')});
  }
  for (const row of inventory.bindings) {
    const selector=row.page!==undefined?'page':'item';
    const id=row[selector];
    const asset=assets.get(row.asset);
    if(!ID.test(row.website??'')||!ID.test(id??'')||(row.page!==undefined&&row.item!==undefined)||!asset?.roles.includes(row.role)) throw new Error('Invalid asset binding');
    const k=key(row.website,selector,id,row.role);
    if(bindings.has(k)) throw new Error('Duplicate asset binding');
    bindings.set(k,asset);
  }
  return {assets,bindings,records:inventory.bindings};
}

export function validateMediaBindings(library, websites) {
  const errors=[];
  const map=new Map(websites.map(w=>[w.id,w]));
  for(const row of library?.records??[]) {
    const website=map.get(row.website);
    if(!website || (row.page!==undefined ? !website.pages?.some(p=>p.id===row.page) : !website.items?.some(i=>i.id===row.item))) errors.push('Unknown media binding target: '+row.website+'/'+(row.page??row.item));
  }
  return errors;
}

export function mediaFor(ctx, role, item=null, { page=true }={}) {
  const library=ctx.mediaLibrary;
  if(!library) return null;
  const w=ctx.website.id;
  return (page&&library.bindings.get(key(w,'page',ctx.page.id,role))) || (item&&library.bindings.get(key(w,'item',item.id,role))) || null;
}

export function mediaHtml(ctx, role, item=null, options={}) {
  const asset=mediaFor(ctx,role,item,options);
  if(!asset) return '';
  if(ctx.mediaBudget) {
    ctx.mediaBudget.embeddedChars+=asset.src.length;
    if(ctx.mediaBudget.embeddedChars>MEDIA_LIMITS.pageEmbeddedChars)throw new RangeError('Page embedded media budget exceeded');
  }
  const highPriority=role==='hero' && (!ctx.mediaBudget || !ctx.mediaBudget.heroSeen);
  if(highPriority&&ctx.mediaBudget)ctx.mediaBudget.heroSeen=true;
  const priority=highPriority?' loading="eager" fetchpriority="high"':' loading="lazy"';
  const focus=asset.focalPoint;
  return '<img class="wt-ph wt-media wt-media--'+role+'" src="'+escapeHtml(asset.src)+'" width="'+asset.width+'" height="'+asset.height+'" alt="'+escapeHtml(asset.alt)+'" style="object-position:'+Math.round(focus.x*100)+'% '+Math.round(focus.y*100)+'%"'+priority+' decoding="async"/>';
}
