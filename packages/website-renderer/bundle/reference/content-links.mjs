import { escapeHtml, pageItems } from './util.mjs';
import { pageForIntent, itemDestination } from './links.mjs';

/** Select only published page records; never manufacture links, claims or contact channels. */
export function topicDestinations(ctx, limit = 4) {
  const { website, page } = ctx;
  const eligible = new Set(['category','collection','directory','editorial','information','schedule','search','multimedia']);
  const available = (website.pages ?? []).filter(p => p.id !== page.id && eligible.has(p.intent));
  const byId = new Map(available.map(p=>[p.id,p]));
  const ordered = [];
  function walk(nodes) {
    for (const n of nodes ?? []) {
      if (byId.has(n.id)) { ordered.push(byId.get(n.id)); byId.delete(n.id); }
      walk(n.children);
    }
  }
  walk(website.nav);
  ordered.push(...byId.values());
  return ordered.slice(0,limit).map(p=>({label:p.title ?? p.id,href:ctx.pageHref(p.id),description:p.description})).filter(p=>p.href);
}

export function relatedDestinations(ctx, limit = 3) {
  const seen = new Set();
  const out = [];
  for(const item of pageItems(ctx.page,ctx.website,ctx.websiteIndex)) {
    const page = itemDestination(ctx.website,item,ctx.websiteIndex);
    if(!page || page.id===ctx.page.id || seen.has(page.id)) continue;
    const href=ctx.pageHref(page.id);
    if(!href)continue;
    seen.add(page.id);out.push({label:item.title ?? page.title,href,description:item.summary});
    if(out.length===limit)break;
  }
  return out;
}

export function contentFacts(ctx) {
  const {website,page}=ctx;
  const lead=pageItems(page,website)[0];
  const rows=[];
  const offerings=(website.items??[]).filter(i=>['class','program','course'].includes(i.kind));
  const contact=pageForIntent(website,['form','contact'],page.id);
  if(offerings.length) rows.push(['Learning options',String(offerings.length)]);
  if(Number.isFinite(lead?.durationMinutes)&&lead.durationMinutes>0) rows.push(['Featured session',String(lead.durationMinutes)+' min']);
  if(contact) rows.push(['Next step',contact.title ?? 'Contact']);
  return rows;
}

export function destinationList(items, className='') {
  if(!items.length)return '';
  return '<ul'+(className?' class="'+escapeHtml(className)+'"':'')+'>'+items.map(item=>'<li><a href="'+item.href+'" data-activity-action="website.related.navigate">'+escapeHtml(item.label)+'</a></li>').join('')+'</ul>';
}
