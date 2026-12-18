/**
 * Personal activity the browser may report, with the label My Activity shows.
 * It must equal the API allowlist and the database identifier registry
 * (forward 0126), and every action must be tagged by exactly the control it
 * names with `data-activity-action`; tests/activity-registry.test.ts checks
 * all three. Add an entry in all of them, never only here.
 */
export const personalActivityActions = {
  'me.activity': {
    'me.activity.previous': 'Viewed the previous page of class history',
    'me.activity.next': 'Viewed the next page of class history',
    'me.activity.refresh': 'Refreshed recorded activity',
    'me.activity.export': 'Downloaded recorded activity',
    'me.activity.clear': 'Asked to clear recorded activity',
  },
  'me.settings': {
    'me.settings.sessions.show-activity': 'Reviewed activity for a sign-in',
  },
  'me.events': {},
  'me.calendar': {
    'me.calendar.previous': 'Moved the calendar back',
    'me.calendar.next': 'Moved the calendar forward',
    'me.calendar.today': 'Returned the calendar to today',
    'me.calendar.refresh': 'Refreshed the calendar',
    'me.calendar.download': 'Downloaded the calendar',
    'me.calendar.new-appointment': 'Started a new appointment',
  },
  'me.calendar.events.new': {},
  'me.calendar.events.by-event-id': {},
} as const satisfies Record<string, Record<string, string>>;

export type PersonalActivityPage = keyof typeof personalActivityActions;

export const personalActivityPageLabels: Record<PersonalActivityPage, string> =
  {
    'me.activity': 'Opened My Activity',
    'me.settings': 'Opened Settings',
    'me.events': 'Opened My events',
    'me.calendar': 'Opened My calendar',
    'me.calendar.events.new': 'Opened a new appointment',
    'me.calendar.events.by-event-id': 'Opened an appointment',
  };

/** True when the action is registered on that page. */
export function isRegisteredPersonalAction(
  pageId: string,
  actionId: string,
): boolean {
  const actions: Record<string, string> | undefined =
    personalActivityActions[pageId as PersonalActivityPage];
  return actions !== undefined && actionId in actions;
}

/** Label for a registered action, wherever it was recorded. */
export function personalActionLabel(actionId: string): string | undefined {
  for (const actions of Object.values(personalActivityActions)) {
    const label = (actions as Record<string, string>)[actionId];
    if (label) return label;
  }
  return undefined;
}
