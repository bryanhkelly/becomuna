import { staticPageFile } from './links.mjs';
import { normalizeSession } from './schedule.mjs';
import { LIMITS } from './limits.mjs';
import { offerError } from './offer.mjs';

export const WEBSITE_LIMITS=Object.freeze({
  pages:256, items:4096, navigationNodes:512, navigationDepth:12,
  arrayEntries:4096, objectFields:128, jsonDepth:20, jsonNodes:100000,
  textChars:2*1024*1024, sessionsPerPage:512,
});
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const slug=v=>typeof v==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
const text=v=>typeof v==='string'&&v.trim().length>0;
const safeList=v=>v===undefined?[]:v;
function assertBoundedJson(root){
  const active=new Set();
  let nodes=0,chars=0;
  function visit(value,depth){
    if(++nodes>WEBSITE_LIMITS.jsonNodes||depth>WEBSITE_LIMITS.jsonDepth)throw Error('Website JSON budget exceeded');
    if(typeof value==='string'){
      chars+=value.length;
      if(value.length>LIMITS.maxStringLength||chars>WEBSITE_LIMITS.textChars)throw Error('Website text budget exceeded');
      return;
    }
    if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return;
    if(!value||typeof value!=='object')throw Error('Website must contain JSON data only');
    if(active.has(value))throw Error('Cyclic website data');
    const array=Array.isArray(value);
    if(!array&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw Error('Website must contain plain JSON records');
    if(array&&value.length>WEBSITE_LIMITS.arrayEntries)throw Error('Website array budget exceeded');
    const keys=Object.keys(value);
    if(keys.length>(array?WEBSITE_LIMITS.arrayEntries:WEBSITE_LIMITS.objectFields))throw Error('Website record budget exceeded');
    if(array&&keys.length!==value.length)throw Error('Website arrays must be dense JSON arrays');
    if(Object.getOwnPropertySymbols(value).length)throw Error('Website symbol fields are not supported');
    active.add(value);
    for(const key of keys){
      if(array&&!/^(0|[1-9][0-9]*)$/.test(key))throw Error('Website array contains non-index field');
      if(['__proto__','constructor','prototype'].includes(key))throw Error('Unsafe website field: '+key);
      const descriptor=Object.getOwnPropertyDescriptor(value,key);
      if(!descriptor||!Object.hasOwn(descriptor,'value'))throw Error('Website accessor fields are not supported');
      chars+=key.length;
      if(chars>WEBSITE_LIMITS.textChars)throw Error('Website text budget exceeded');
      visit(descriptor.value,depth+1);
    }
    active.delete(value);
  }
  visit(root,0);
}
export function validateWebsiteSpec(website) {
  const errors=[];
  const fail=message=>{if(errors.length<100)errors.push(message);};
  const result=()=>({status:errors.length?'failed':'passed',errors,websiteId:record(website)?Object.getOwnPropertyDescriptor(website,'id')?.value:undefined});
  try{assertBoundedJson(website);}catch(err){fail(err.message);return result();}
  if(!record(website)){fail('Invalid website record');return result();}
  if(!slug(website.id))fail('Invalid website id');
  if(website.name!==undefined&&!text(website.name))fail('Invalid website name');
  for(const key of ['notice','brandConcept','tagline'])if(website[key]!==undefined&&typeof website[key]!=='string')fail('Invalid website '+key);
  const items=safeList(website.items),pages=safeList(website.pages),nav=safeList(website.nav);
  if(!Array.isArray(items)||items.length>WEBSITE_LIMITS.items)fail('Invalid website item inventory');
  if(!Array.isArray(pages)||!pages.length||pages.length>WEBSITE_LIMITS.pages)fail('Invalid website page inventory');
  if(!Array.isArray(nav))fail('Invalid website navigation');
  if(errors.length)return result();
  const itemMap=new Map();
  for(const item of items){
    if(!record(item)||!slug(item.id)){fail('Invalid item id');continue;}
    if(itemMap.has(item.id))fail('duplicate item id '+item.id);
    itemMap.set(item.id,item);
    if(!text(item.kind)||!text(item.title))fail('Invalid item kind or title: '+item.id);
    if(item.summary!==undefined&&typeof item.summary!=='string')fail('Invalid item summary: '+item.id);
    if(item.durationMinutes!==undefined&&(!Number.isFinite(item.durationMinutes)||item.durationMinutes<=0))fail('Invalid item duration: '+item.id);
    if(item.body!==undefined&&(!Array.isArray(item.body)||!item.body.every(p=>typeof p==='string')))fail('Invalid item body: '+item.id);
    if(item.offer!==undefined){const problem=offerError(item.offer);if(problem)fail(problem+': '+item.id);}
  }
  const pageIds=new Set();
  const arrayOf=(v,predicate)=>v===undefined||Array.isArray(v)&&v.every(predicate);
  for(const page of pages){
    if(!record(page)){fail('Invalid page record');continue;}
    try{staticPageFile(page.id);}catch(err){fail(err.message);continue;}
    if(pageIds.has(page.id))fail('duplicate page id '+page.id);
    pageIds.add(page.id);
    if(!text(page.intent)||!text(page.title))fail('Invalid page intent or title: '+page.id);
    if(page.compositionId!==undefined&&!slug(page.compositionId))fail('Invalid page composition: '+page.id);
    for(const key of ['query','description'])if(page[key]!==undefined&&typeof page[key]!=='string')fail('Invalid page '+key+': '+page.id);
    if(page.footerNavigation!==undefined&&typeof page.footerNavigation!=='boolean')fail('Invalid footer navigation: '+page.id);
    if(page.inquiryFormId!==undefined&&(page.intent!=='form'||typeof page.inquiryFormId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(page.inquiryFormId)))fail('Invalid inquiry form binding: '+page.id);
    if(!arrayOf(page.items,ref=>typeof ref==='string'&&itemMap.has(ref)))fail('page '+page.id+' references unknown item or invalid item list');
    const sessions=safeList(page.syntheticSessions);
    if(!Array.isArray(sessions)||sessions.length>WEBSITE_LIMITS.sessionsPerPage)fail('Invalid session inventory: '+page.id);
    else{
      const ids=new Set();
      for(const session of sessions)try{
        if(!record(session))throw Error('Invalid session record');
        normalizeSession(session,itemMap);
        if(ids.has(session.id))throw Error('Duplicate session id: '+session.id);
        ids.add(session.id);
        for(const key of ['modality','availability','action'])if(session[key]!==undefined&&typeof session[key]!=='string')throw Error('Invalid session '+key);
      }catch(err){fail('page '+page.id+': '+err.message);}
    }
    if(!arrayOf(page.facts,f=>record(f)&&text(f.label)&&Array.isArray(f.values)&&f.values.every(v=>v===null||['number','string','boolean'].includes(typeof v))))fail('Invalid comparison facts: '+page.id);
    if(!arrayOf(page.questions,q=>record(q)&&text(q.question)&&typeof q.answer==='string'))fail('Invalid questions: '+page.id);
    if(page.media!==undefined){
      const m=page.media;
      if(!record(m)||!arrayOf(m.transcript,p=>typeof p==='string')||!arrayOf(m.chapters,c=>record(c)&&text(c.label)&&Number.isFinite(c.startSeconds)&&c.startSeconds>=0))fail('Invalid media transcript or chapters: '+page.id);
    }
  }
  let navCount=0;
  function walk(nodes,depth){
    if(!Array.isArray(nodes)||depth>WEBSITE_LIMITS.navigationDepth){fail('Invalid or too-deep navigation');return;}
    for(const node of nodes){
      if(++navCount>WEBSITE_LIMITS.navigationNodes){fail('Navigation node budget exceeded');return;}
      if(!record(node)||!pageIds.has(node.id)){fail('nav references unknown page');continue;}
      if(node.children!==undefined)walk(node.children,depth+1);
      if(navCount>WEBSITE_LIMITS.navigationNodes)return;
    }
  }
  walk(nav,1);
  return result();
}

export function requireWebsiteSpec(website){
  const result=validateWebsiteSpec(website);
  if(result.status!=='passed')throw new Error('Invalid website specification: '+result.errors.join('; '));
  return website;
}
