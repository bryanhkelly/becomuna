import { isHostPageBase } from './links.mjs';
import { normalizeSession } from './schedule.mjs';
import { WEBSITE_LIMITS } from './validate-website.mjs';

const roles = new Set(['hero','card','detail','editorial','band','portrait']);
const record = v => v && typeof v === 'object' && !Array.isArray(v);
const text = (v,max) => typeof v === 'string' && v.length <= max;
const route = v => isHostPageBase(v) && v !== '/';
const fail = message => { throw new Error('Invalid host binding: '+message); };

/**
 * Operational values come from the host after it has resolved the published
 * site/authorized preview, never from the authorable website spec.
 * Media URLs are same-origin published asset routes, never signed private URLs.
 * Inquiry submission is a host-owned HTML POST endpoint (not the JSON API).
 */
export function compileHostBindings(binding, website, index) {
  const mediaLibrary = {bindings:new Map()};
  const schedules = new Map();
  const inquiries = new Map();
  if (binding === undefined) return {mediaLibrary,schedules,inquiries};
  if (!record(binding) || Object.keys(binding).some(k=>!['media','schedules','inquiries'].includes(k))) fail('record');
  const media = binding.media ?? [];
  if (!Array.isArray(media) || media.length > 4096) fail('media inventory');
  for (const entry of media) {
    if (!record(entry)) fail('media record');
    const {page,item,role,src,width,height,alt,focalPoint={x:.5,y:.5}} = entry;
    const selector = page !== undefined ? 'page' : 'item';
    const id = page ?? item;
    if ((page !== undefined && item !== undefined) || !(selector==='page'?index.pages:index.items).has(id)
      || !roles.has(role) || !route(src) || ![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=8192)
      || !text(alt,1024) || !record(focalPoint) || ![focalPoint.x,focalPoint.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))
      fail('media target or asset');
    const key = JSON.stringify([website.id,selector,id,role]);
    if (mediaLibrary.bindings.has(key)) fail('duplicate media');
    mediaLibrary.bindings.set(key,{src,width,height,alt,focalPoint:{x:focalPoint.x,y:focalPoint.y}});
  }
  const scheduleRows = binding.schedules ?? [];
  if (!Array.isArray(scheduleRows) || scheduleRows.length > WEBSITE_LIMITS.pages) fail('schedule inventory');
  for (const row of scheduleRows) {
    if (!record(row) || index.pages.get(row.pageId)?.intent !== 'schedule' || schedules.has(row.pageId)
      || !Array.isArray(row.sessions) || row.sessions.length > WEBSITE_LIMITS.sessionsPerPage) fail('schedule target');
    const ids = new Set();
    const sessions = row.sessions.map(s=>{
      if (!record(s) || !text(s.id,128) || ids.has(s.id) || !['start','end'].every(k=>text(s[k],40)&&/(?:Z|[+-]\d{2}:\d{2})$/.test(s[k]))
        || !text(s.timezone,128) || !['modality','availability'].every(k=>s[k]===undefined||text(s[k],256))) fail('schedule session');
      ids.add(s.id);
      return normalizeSession({id:s.id,item:s.item,start:s.start,end:s.end,timezone:s.timezone,modality:s.modality,availability:s.availability},index.items);
    });
    schedules.set(row.pageId,sessions);
  }
  const inquiryRows = binding.inquiries ?? [];
  if (!Array.isArray(inquiryRows) || inquiryRows.length > WEBSITE_LIMITS.pages) fail('inquiry inventory');
  for (const row of inquiryRows) {
    if (!record(row) || index.pages.get(row.pageId)?.intent !== 'form' || inquiries.has(row.pageId)
      || !route(row.action) || !text(row.submissionToken,512) || row.submissionToken.length < 32
      || !/^[A-Za-z0-9_-]+$/.test(row.submissionToken) || !text(row.consentText??'',4096)) fail('inquiry target or submission token');
    inquiries.set(row.pageId,{action:row.action,submissionToken:row.submissionToken,consentText:row.consentText??''});
  }
  return {mediaLibrary,schedules,inquiries};
}
