import type {
  DiscoveryDetailClass,
  DiscoveryDetailRegistration,
} from '@becomuna/brentwood/pages';
import {
  meetingPlaces,
  meetingTimes,
  type ClassMeetings,
} from './class-meetings.js';
import { codeLabel, formatDate, formatDateTime } from './format.js';
import type { DeploymentDetail } from './learner-data.js';
import { deliveryLabels } from './program-detail.js';
import type { ProgramAccess, RegistrationPolicy } from './program-access.js';
import { deadlineText, opensLater } from './registration-dates.js';

/** How people get in. Without a chosen rule, credit programs take applications. */
export const programPolicy = (
  program: Pick<DeploymentDetail, 'takesApplications'>,
  access: Pick<ProgramAccess, 'policy'> | null | undefined,
): RegistrationPolicy =>
  access?.policy ?? (program.takesApplications ? 'admission' : 'open');

const labels: Record<RegistrationPolicy, string> = {
  open: 'Open registration',
  admission: 'Apply first',
  approval: 'Approval needed',
  invitation: 'By invitation',
};

/** What the reader does next. The server holds everyone to the same order. */
function nextSentence(
  policy: RegistrationPolicy,
  step: ProgramAccess['step'] | undefined,
): string {
  switch (step) {
    case 'answer_offer':
      return 'You have an offer. Accept it below, then choose a class.';
    case 'wait_for_decision':
      return 'The organization is looking at your request. You can choose a class once it says yes.';
    case 'accept_invitation':
      return 'You are invited. Accept the invitation first, then choose a class.';
    case 'wait_until_open':
      return 'Registration is not open yet.';
    case 'wait_for_class':
      return 'No class is open for registration yet.';
    case 'closed':
      return 'Registration is closed.';
    case 'join_waitlist':
      return 'The classes are full. You can join a waitlist.';
    case 'purchase':
      return 'Buy a place first, then choose a class.';
    case 'register':
      if (policy === 'admission')
        return 'You are accepted, so you can choose a class.';
      if (policy === 'approval')
        return 'The organization said yes, so you can choose a class.';
      if (policy === 'invitation')
        return 'You are invited, so you can choose a class.';
      break;
  }
  return {
    open: 'Choose a class and register. No application is needed.',
    admission:
      'Send an application. You can register for a class once you accept an offer.',
    approval:
      'Ask for a place. You can register for a class once the organization says yes and you confirm it.',
    invitation:
      'This program is for people who were invited. Use the link in your invitation to join. If you have none, ask the organization to invite you.',
  }[policy];
}

/** Whether it is open, from the program's own dates. */
function openStatus(
  program: Pick<DeploymentDetail, 'applicationsOpen' | 'applicationDates'>,
  policy: RegistrationPolicy,
  access: ProgramAccess | null | undefined,
): DiscoveryDetailRegistration['status'] {
  if (policy === 'invitation') return undefined;
  if (policy !== 'open') {
    const { applicationsOpen, applicationDates: dates } = program;
    if (applicationsOpen)
      return {
        label: dates?.closesAt
          ? `Applications open until ${deadlineText(dates.closesAt, dates.timeZone)}`
          : 'Applications open',
        tone: 'success',
      };
    return dates?.opensAt && opensLater(dates)
      ? {
          label: `Applications open ${deadlineText(dates.opensAt, dates.timeZone)}`,
          tone: 'info',
        }
      : { label: 'Applications closed', tone: 'neutral' };
  }
  if (!access) return undefined;
  const zone = access.timeZone;
  switch (access.step) {
    case 'closed':
      return { label: 'Closed', tone: 'neutral' };
    case 'wait_until_open':
      return access.opensAt && zone
        ? {
            label: `Opens ${deadlineText(access.opensAt, zone)}`,
            tone: 'info',
          }
        : { label: 'Not open yet', tone: 'info' };
    case 'wait_for_class':
      return undefined;
    default:
      return access.closesAt && zone
        ? {
            label: `Open until ${deadlineText(access.closesAt, zone)}`,
            tone: 'success',
          }
        : { label: 'Open', tone: 'success' };
  }
}

/** How to join, for the program page. */
export function registrationSummary(
  program: Pick<
    DeploymentDetail,
    'takesApplications' | 'applicationsOpen' | 'applicationDates'
  >,
  access: ProgramAccess | null | undefined,
): DiscoveryDetailRegistration {
  const policy = programPolicy(program, access);
  const status = openStatus(program, policy, access);
  return {
    label: labels[policy],
    detail: nextSentence(policy, access?.step),
    ...(status ? { status } : {}),
    ...(access?.step === 'accept_invitation' && access.invitationToken
      ? {
          action: {
            label: 'Open your invitation',
            href: `/program-invitations/${access.invitationToken}`,
          },
        }
      : {}),
  };
}

const waitNotes: Partial<Record<ProgramAccess['step'], string>> = {
  apply: 'You can register once you accept an offer.',
  answer_offer: 'Accept your offer first.',
  wait_for_decision: 'You can register once the organization says yes.',
  ask_for_place: 'You can register once the organization says yes.',
  accept_invitation: 'Accept your invitation first.',
  needs_invitation: 'By invitation only.',
};

/** Why this person may not choose a class yet, or undefined when they may. */
export const classWaitNote = (access: ProgramAccess | null | undefined) =>
  access ? waitNotes[access.step] : undefined;

const classDays = ({ startsAt, endsAt, sessions, timeZone }: ClassMeetings) => {
  if (!startsAt) return undefined;
  const zone = { timeZone };
  if (sessions === 1) return formatDateTime(startsAt, zone);
  if (!endsAt) return `From ${formatDate(startsAt, zone)}`;
  const [first, last] = [formatDate(startsAt, zone), formatDate(endsAt, zone)];
  return first === last ? first : `${first} to ${last}`;
};

type ProgramClass = DeploymentDetail['classes'][number];

/** A class with its days, times and place, and its register link or the
 * reason there is none yet. */
export function programClass(
  item: ProgramClass,
  register: { href: string } | { note: string },
): DiscoveryDetailClass {
  const { meetings } = item;
  const when =
    meetings &&
    [
      classDays(meetings),
      meetings.sessions === 1 ? undefined : meetingTimes(meetings),
    ]
      .filter(Boolean)
      .join(' · ');
  const place = meetings && meetingPlaces(meetings);
  return {
    id: item.id,
    title: item.title,
    state: item.state === 'active' ? 'Open' : codeLabel(item.state),
    deliveryMode:
      deliveryLabels[item.deliveryMode] ?? codeLabel(item.deliveryMode),
    sessionCount: item.sessionCount,
    capacity: item.capacity,
    ...(when ? { when } : {}),
    ...(place ? { place } : {}),
    ...('href' in register
      ? { registrationHref: register.href, registrationLabel: 'Register' }
      : { registrationNote: register.note }),
  };
}

/** What a program's live public page adds: who offers it, for whom, at what
 * price. A program without one simply says less. */
export interface ProgramPage {
  organizationName: string;
  summary: string | null;
  ages: string;
  free: boolean;
}

/** Dates, times, place and price: what a person decides by. */
export function programFacts(
  program: Pick<
    DeploymentDetail,
    'startsAt' | 'endsAt' | 'timezone' | 'creditEligible' | 'classes'
  >,
  page: ProgramPage | null | undefined,
  price: string | undefined,
): { label: string; value: string }[] {
  const zone = { timeZone: program.timezone };
  const [first] = program.classes;
  // With several classes each card says when and where it meets.
  const only = program.classes.length === 1 ? first?.meetings : undefined;
  const dates = program.startsAt
    ? program.endsAt
      ? `${formatDate(program.startsAt, zone)} to ${formatDate(program.endsAt, zone)}`
      : `From ${formatDate(program.startsAt, zone)}`
    : undefined;
  const facts: [string, string | undefined][] = [
    ['Dates', dates],
    ['Meets', only ? meetingTimes(only) : undefined],
    ['Place', only ? meetingPlaces(only) : undefined],
    ['Offered by', page?.organizationName],
    ['Ages', page?.ages],
    ['Price', price ?? (page?.free ? 'Free' : undefined)],
    ['Credit', program.creditEligible ? 'For credit' : 'Not for credit'],
  ];
  return facts.flatMap(([label, value]) => (value ? [{ label, value }] : []));
}
