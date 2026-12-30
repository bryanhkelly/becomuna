import { createHash } from 'node:crypto';
import { renderPage } from './render.mjs';
import { requireWebsiteSpec } from './validate-website.mjs';
import { loadReferenceRegistry } from './registry.mjs';

/**
 * Optional host-side cache for immutable published snapshots. The host must
 * resolve public publication and its current asset permissions before every
 * invocation; this does not cache authorization, redirects, or HTTP responses.
 * Use one instance per immutable renderer release/registry.
 * Preview, search, inquiry, and schedule pages always bypass this cache.
 */
export function createHostPageCache({registry=loadReferenceRegistry(),maxEntries=64,maxBytes=16*1024*1024}={}) {
  if (!Number.isSafeInteger(maxEntries)||maxEntries<1||maxEntries>256||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>64*1024*1024)
    throw new Error('Invalid host page cache budget');
  const entries=new Map();
  let bytes=0;
  function render({visibility,publicationId,pack,brand,website,pageId,pageBase,hostOrigin,viewport=1280,searchQuery,hostBindings}) {
    if (!['published','preview'].includes(visibility)) throw new Error('Host visibility is required');
    if (!Number.isFinite(viewport)||viewport<240||viewport>3840) throw new Error('Invalid viewport');
    const options={registry,pack,brand,website,pageId,pageBase,hostOrigin,viewport,searchQuery,hostBindings,linkMode:'host'};
    requireWebsiteSpec(website);
    const page=website.pages.find(p=>p.id===pageId);
    const eligible=visibility==='published' && typeof publicationId==='string' && publicationId.length>0 && publicationId.length<=128
      && page && !['search','form','schedule'].includes(page.intent)
      && !searchQuery && hostBindings?.inquiries===undefined && hostBindings?.schedules===undefined;
    if(!eligible) return {...renderPage(options),cacheStatus:'bypass'};
    // Include the exact render inputs, not just tenant, slug, or pack name.
    // This invalidates on content, brand, canonical URL and public asset changes.
    const key=createHash('sha256').update(JSON.stringify({publicationId,pack,brand,website,pageId,pageBase,hostOrigin,viewport,hostBindings})).digest('hex');
    const cached=entries.get(key);
    if(cached) {
      entries.delete(key);entries.set(key,cached);
      return {...structuredClone(cached.result),cacheStatus:'hit'};
    }
    const result=renderPage(options);
    // Bound UTF-16 storage conservatively, including key and result metadata.
    const size=2*(JSON.stringify(result).length+key.length);
    if(size<=maxBytes) {
      while(entries.size && (entries.size>=maxEntries || bytes+size>maxBytes)) {
        const oldest=entries.keys().next().value;
        bytes-=entries.get(oldest).size;entries.delete(oldest);
      }
      entries.set(key,{result:structuredClone(result),size});bytes+=size;
    }
    return {...result,cacheStatus:'miss'};
  }
  return {render,clear(){entries.clear();bytes=0;},get size(){return entries.size;}};
}
