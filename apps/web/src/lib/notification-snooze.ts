import type { ProductNotificationLink } from '@becomuna/brentwood';
import type { ComponentProps } from 'react';
import { addDays, dayOf, momentAt } from './calendar-time.js';

/** What the feed's menu can ask for, as the design system names it. */
export type ManagementAction = Parameters<
  NonNullable<
    NonNullable<
      ComponentProps<typeof ProductNotificationLink>['feed']
    >['onManage']
  >
>[1];

/**
 * When a snoozed notification comes back: in an hour, or at eight the next
 * morning in the viewer's time zone. Null shows it again now.
 */
export function snoozeUntil(
  action: ManagementAction,
  now: Date,
): Date | null | undefined {
  if (action === 'resume') return null;
  if (action === 'snooze') return new Date(now.getTime() + 60 * 60_000);
  if (action !== 'snooze-tomorrow') return undefined;
  return momentAt(addDays(dayOf(now), 1), '08:00');
}
