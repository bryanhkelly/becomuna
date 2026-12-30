import type { NotificationPreference } from '@becomuna/brentwood';
import {
  alertPreviewPurpose,
  marketingEmailPurpose,
  notificationChannelPolicy,
  notificationPreferenceGroups,
} from '@becomuna/sdk';

/** Row wording for each preference group the SDK derives from the classes. */
const groupText: Record<string, { label: string; description: string }> = {
  security: {
    label: 'Security and account',
    description: 'Sign-in and account changes. Always sent by email.',
  },
  emergency: {
    label: 'Emergencies',
    description:
      'Closures, lockdowns and other urgent notices from your school, and new safety reports if you review them. Always sent by email.',
  },
  action_required: {
    label: 'Needs your attention',
    description:
      'Absences, missing work, schedule changes and upcoming appointments or sessions. Email is on unless you turn it off.',
  },
  'activity:Learning': {
    label: 'Learning updates',
    description:
      'Grades and feedback for you or a learner you support. Email is off until you turn it on.',
  },
  'activity:Communications': {
    label: 'Messages',
    description:
      'New messages in your Class conversations and class announcements. Email is off until you turn it on.',
  },
  transactional: {
    label: 'Receipts, confirmations and records',
    description:
      'Enrollment changes, absence excuse decisions, report cards, credentials, bookings and purchases. Always sent by email.',
  },
};

const inApp = {
  id: 'in_app',
  label: 'In the app',
  description: 'Always on, so nothing that needs you is missed.',
  mandatory: true,
} as const;
const email = { id: 'email', label: 'Email' } as const;
const push = {
  id: 'push',
  label: 'Push',
  description: 'On browsers where you turned on push.',
} as const;
const requiredPush = { ...push, mandatory: true } as const;
const requiredEmail = {
  id: 'email',
  label: 'Email',
  description: 'Always sent.',
  mandatory: true,
} as const;

/** A saved email or push choice by purpose. */
export type EmailChoices = ReadonlyMap<string, { id: string; on: boolean }>;
export type PushChoices = EmailChoices;

/**
 * Preference rows by message class (docs/engineering/NOTIFICATION-CHANNEL-STANDARD.md).
 * In-app notifications are always on. Email for security, emergency and
 * transactional classes is always sent; email for things that need attention
 * is on unless its choice is turned off; activity email is per category and
 * off until turned on. Push is always on for security and emergencies, never
 * for transactional messages, and otherwise on unless turned off.
 * `purposeOf` maps each row with an email or push choice to its
 * `communication_preferences` purpose.
 */
export function notificationPreferenceRows(
  emailChoices: EmailChoices,
  pushChoices: PushChoices = new Map(),
): {
  items: NotificationPreference[];
  purposeOf: Map<string, string>;
} {
  const purposeOf = new Map<string, string>();
  const items: NotificationPreference[] = notificationPreferenceGroups().map(
    (group) => {
      const text = groupText[group.id] ?? {
        label: group.categories.join(', '),
        description: '',
      };
      const policy = notificationChannelPolicy[group.messageClass];
      const purpose = group.emailPurpose;
      const pushRule = policy.push;
      if (!purpose)
        return {
          id: group.id,
          ...text,
          channels:
            pushRule === 'always'
              ? [inApp, requiredEmail, requiredPush]
              : [inApp, requiredEmail],
          enabled:
            pushRule === 'always'
              ? [inApp.id, email.id, push.id]
              : [inApp.id, email.id],
        };
      purposeOf.set(group.id, purpose);
      const emailChoice = emailChoices.get(purpose);
      const emailOn = emailChoice
        ? emailChoice.on
        : policy.email === 'default_on';
      const pushChoice = pushChoices.get(purpose);
      const pushOn = pushChoice ? pushChoice.on : pushRule === 'default_on';
      return {
        id: group.id,
        ...text,
        channels: pushRule === 'never' ? [inApp, email] : [inApp, email, push],
        enabled: [
          inApp.id,
          ...(emailOn ? [email.id] : []),
          ...(pushOn && pushRule !== 'never' ? [push.id] : []),
        ],
      };
    },
  );
  purposeOf.set('previews', alertPreviewPurpose);
  items.push({
    id: 'previews',
    label: 'Show message previews',
    description:
      'Email and push say who sent a message or announcement. Turn this on to also show how it starts. Anyone who can see your screen or inbox can read it.',
    channels: [email, push],
    enabled: [
      ...(emailChoices.get(alertPreviewPurpose)?.on ? [email.id] : []),
      ...(pushChoices.get(alertPreviewPurpose)?.on ? [push.id] : []),
    ],
  });
  purposeOf.set('marketing', marketingEmailPurpose);
  items.push({
    id: 'marketing',
    label: 'News and offers',
    description:
      'Organization announcements and offers by email. An organization also needs your marketing consent before it can send them.',
    channels: [email],
    enabled: emailChoices.get(marketingEmailPurpose)?.on ? [email.id] : [],
  });
  return { items, purposeOf };
}
