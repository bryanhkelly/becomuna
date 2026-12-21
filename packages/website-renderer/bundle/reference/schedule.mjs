import { escapeHtml, itemMap, pageItems } from './util.mjs';
import { LIMITS } from './limits.mjs';

const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const labels = { local: 'In person', 'live-online': 'Live online', hybrid: 'Hybrid', 'self-paced': 'Self-paced' };

// Offset-free values in the reference fixture contract are local wall-clock values,
// not timestamps in the host machine's timezone. Offset-qualified values are instants.
export function sessionWallTime(value, timezone) {
  if (typeof timezone !== 'string' || !timezone) throw new Error('Missing session timezone');
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const match = typeof value === 'string' && value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/);
  if (!match) throw new Error('Invalid session datetime');
  const local = match[1] + 'T' + match[2] + ':' + (match[3] ?? '00');
  const probe = new Date(local + 'Z');
  if (!Number.isFinite(probe.getTime()) || probe.toISOString().slice(0, 19) !== local) throw new Error('Invalid session datetime');
  if (!match[4]) return local;
  const instant = new Date(local + match[4]);
  if (!Number.isFinite(instant.getTime())) throw new Error('Invalid session offset');
  const p = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
  return p.year.padStart(4, '0') + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second;
}

export function normalizeSession(session, items) {
  if (!session?.id || typeof session.id !== 'string') throw new Error('Missing session id');
  if (!items.has(session.item)) throw new Error('Unknown session item: ' + session.item);
  const start = sessionWallTime(session.start, session.timezone);
  const end = sessionWallTime(session.end, session.timezone);
  const qualified = value => /(?:Z|[+-]\d{2}:\d{2})$/.test(value);
  if (qualified(session.start) !== qualified(session.end)) throw new Error('Mixed timestamp conventions');
  if (qualified(session.start) ? Date.parse(session.end) <= Date.parse(session.start) : end <= start) {
    throw new Error('Session end must follow start');
  }
  return { ...session, localStart: start, localEnd: end, date: start.slice(0, 10), itemRecord: items.get(session.item) };
}

export function calendarDays(month) {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) throw new Error('Invalid month');
  const first = new Date(month + '-01T00:00:00Z');
  const next = new Date(first);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const count = Math.round((next - first) / 86400000);
  return [...Array(first.getUTCDay()).fill(null), ...Array.from({ length: count }, (_, i) => month + '-' + String(i + 1).padStart(2, '0'))];
}

function monthLabel(month) {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(month + '-01T00:00:00Z'));
}

function dateLabel(date) {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(date + 'T00:00:00Z'));
}

function clock(value) {
  const hour = Number(value.slice(11, 13));
  return (hour % 12 || 12) + ':' + value.slice(14, 16) + (hour < 12 ? ' AM' : ' PM');
}

function itemHref(ctx, item) {
  const detail = ctx.website.pages?.find(p => p.intent === 'detail' && p.items?.[0] === item.id);
  return detail && ctx.pageHref ? ctx.pageHref(detail.id) : null;
}

export function scheduleInnerHtml(variant, ctx) {
  const all = (ctx.page.syntheticSessions ?? []).map(s => normalizeSession(s, itemMap(ctx.website)))
    .sort((a, b) => order(a.localStart, b.localStart) || order(a.id, b.id));
  const rows = all.slice(0, LIMITS.maxCollectionItems);
  const months = [...new Set(rows.map(s => s.date.slice(0, 7)))];
  const modes = [...new Set(rows.map(s => s.modality).filter(Boolean))].sort(order);
  const isCalendar = variant === 'calendar' && rows.length > 0;
  const title = escapeHtml(ctx.page.title ?? 'Schedule');
  const calendars = isCalendar ? months.map(month => {
    const counts = new Map();
    for (const s of rows) counts.set(s.date, (counts.get(s.date) ?? 0) + 1);
    return '<div class="wt-calendar" data-wt-calendar-month="' + month + '"><h2>' + monthLabel(month) + '</h2><div class="wt-calendar__grid">'
      + ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day => '<span class="wt-calendar__weekday">' + day + '</span>').join('')
      + calendarDays(month).map(date => {
        if (!date) return '<span aria-hidden="true"></span>';
        const count = counts.get(date) ?? 0;
        const day = Number(date.slice(-2));
        return count ? '<button type="button" disabled class="wt-calendar__day is-highlight" data-activity-action="website.schedule.date" data-wt-date="' + date + '" aria-pressed="false" aria-label="' + dateLabel(date) + ', ' + count + (count === 1 ? ' session' : ' sessions') + '">' + day + '<small>' + count + '</small></button>'
          : '<span class="wt-calendar__day">' + day + '</span>';
      }).join('') + '</div></div>';
  }).join('') : '';
  const controls = rows.length ? '<div class="wt-schedule__controls" data-wt-schedule-controls hidden>'
    + (isCalendar ? '<label>Month <select data-wt-month data-activity-action="website.schedule.month" data-activity-trigger="change">' + months.map(m => '<option value="' + m + '">' + monthLabel(m) + '</option>').join('') + '</select></label><button type="button" class="wt-btn wt-btn--ghost" data-wt-clear-date data-activity-action="website.schedule.clear">All dates in month</button>' : '')
    + (modes.length ? '<label>Format <select data-wt-mode data-activity-action="website.schedule.format" data-activity-trigger="change"><option value="">All formats</option>' + modes.map(m => '<option value="' + escapeHtml(m) + '">' + escapeHtml(Object.hasOwn(labels, m) ? labels[m] : m) + '</option>').join('') + '</select></label>' : '') + '</div>' : '';
  const list = rows.map(s => {
    const href = itemHref(ctx, s.itemRecord);
    const name = escapeHtml(s.itemRecord.title);
    const endDate = s.localEnd.slice(0, 10);
    const end = (endDate !== s.date ? dateLabel(endDate) + ' ' : '') + clock(s.localEnd);
    const mode = Object.hasOwn(labels, s.modality) ? labels[s.modality] : s.modality;
    return '<li class="wt-card wt-schedule__session" data-wt-session data-date="' + s.date + '" data-mode="' + escapeHtml(s.modality ?? '') + '"><strong>'
      + (href ? '<a href="' + href + '" data-activity-action="website.schedule.open">' + name + '</a>' : name) + '</strong><span>' + dateLabel(s.date) + ' · ' + clock(s.localStart) + ' – ' + end + '</span><span class="wt-muted">' + escapeHtml([s.timezone, mode, s.availability].filter(Boolean).join(' · ')) + '</span></li>';
  }).join('');
  const undated = !rows.length ? pageItems(ctx.page, ctx.website).slice(0, LIMITS.maxCollectionItems).map(item =>
    '<li class="wt-card"><strong>' + escapeHtml(item.title) + '</strong><p>' + escapeHtml(item.summary ?? '') + '</p><span class="wt-muted">Date not scheduled</span></li>').join('') : '';
  return '<section class="wt-schedule wt-schedule--' + escapeHtml(variant) + '" data-wt-schedule><h1 class="wt-display">' + title + '</h1>'
    + controls + calendars + '<p role="status" aria-live="polite" data-wt-schedule-status>' + (rows.length ? rows.length + ' scheduled sessions' : 'No dated sessions listed.') + '</p>'
    + '<ol class="wt-schedule__list">' + list + undated + '</ol>'
    + (all.length > rows.length ? '<p class="wt-muted">Showing the first ' + rows.length + ' of ' + all.length + ' sessions.</p>' : '')
    + '<p class="wt-muted">Times are local to each listed session. Sample schedule only; registration is not available.</p></section>';
}

export function initializeSchedules(doc) {
  for (const root of doc.querySelectorAll('[data-wt-schedule]')) {
    const controls = root.querySelector('[data-wt-schedule-controls]');
    if (!controls) continue;
    const month = root.querySelector('[data-wt-month]');
    const mode = root.querySelector('[data-wt-mode]');
    const status = root.querySelector('[data-wt-schedule-status]');
    const calendars = Array.from(root.querySelectorAll('[data-wt-calendar-month]'));
    const dates = Array.from(root.querySelectorAll('[data-wt-date]'));
    const sessions = Array.from(root.querySelectorAll('[data-wt-session]'));
    let date = '';
    function apply() {
      let count = 0;
      for (const cal of calendars) cal.hidden = cal.dataset.wtCalendarMonth !== month.value;
      for (const button of dates) button.setAttribute('aria-pressed', String(button.dataset.wtDate === date));
      for (const row of sessions) {
        row.hidden = Boolean((month && !row.dataset.date.startsWith(month.value)) || (date && row.dataset.date !== date) || (mode?.value && row.dataset.mode !== mode.value));
        if (!row.hidden) count++;
      }
      status.textContent = count === 0 ? 'No sessions match the selected filters.' : count + (count === 1 ? ' session' : ' sessions');
    }
    month?.addEventListener('change', () => { date = ''; apply(); });
    mode?.addEventListener('change', apply);
    root.querySelector('[data-wt-clear-date]')?.addEventListener('click', () => { date = ''; apply(); });
    for (const button of dates) {
      button.disabled = false;
      button.addEventListener('click', () => { date = date === button.dataset.wtDate ? '' : button.dataset.wtDate; apply(); });
    }
    controls.hidden = false;
    apply();
  }
}

export function scheduleInteractionScript() {
  return '(' + initializeSchedules.toString() + ')(document);';
}
