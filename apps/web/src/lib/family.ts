/**
 * My Family starts from a child: `/family` lists the children, and
 * `/family?learnerId=…` is one child with their classes, records and requests.
 * A child is only ever addressed by id, never by name.
 */

/** Parts of one child's page that an address can open. */
export const childSections = [
  'overview',
  'field-trips',
  'course-changes',
  'messages',
  'attendance',
  'report-cards',
  'transcripts',
  'graduation',
  'credentials',
  'released',
  'transfer',
  'corrections',
  'sharing',
  'health',
  'pickup',
  'programs',
] as const;
export type ChildSection = (typeof childSections)[number];

/** The one part of My Family that is about the family, not one child. */
export const familySections = ['overview', 'applications'] as const;

export const childSectionLabels: Record<
  Exclude<ChildSection, 'overview'>,
  string
> = {
  'field-trips': 'field trip permission',
  'course-changes': 'class changes',
  messages: 'messages with staff',
  attendance: 'attendance',
  'report-cards': 'report cards',
  transcripts: 'transcripts',
  graduation: 'graduation',
  credentials: 'certificates and badges',
  released: 'released records',
  transfer: 'records transfers',
  corrections: 'record corrections',
  sharing: 'record sharing',
  health: 'health information',
  pickup: 'pickup list',
  programs: 'program progress',
};

export function familyPath(learnerId?: string, section?: ChildSection): string {
  const query = new URLSearchParams();
  if (learnerId) query.set('learnerId', learnerId);
  if (section && section !== 'overview') query.set('section', section);
  const text = query.toString();
  return text ? `/family?${text}` : '/family';
}

export interface Child {
  personId: string;
  name: string;
}

/** One person can be linked by several relationships; list each once. */
export function familyChildren(
  dependents: readonly {
    personId: string;
    givenName: string;
    familyName: string;
  }[],
): Child[] {
  return [
    ...new Map(
      dependents.map((item) => [
        item.personId,
        {
          personId: item.personId,
          name: `${item.givenName} ${item.familyName}`,
        },
      ]),
    ).values(),
  ];
}

export type ChildChoice =
  | { kind: 'directory' }
  | { kind: 'child'; child: Child; implied: boolean }
  | { kind: 'unavailable' };

/**
 * Which child an address means. A part of a child's page without a child,
 * such as an older address or a notification, opens the child the account is
 * acting for, or the only child; with several children the person chooses.
 */
export function chooseChild(
  children: readonly Child[],
  address: { learnerId: string | null; section: ChildSection },
  representedPersonId?: string,
): ChildChoice {
  if (address.learnerId) {
    const child = children.find((item) => item.personId === address.learnerId);
    return child
      ? { kind: 'child', child, implied: false }
      : { kind: 'unavailable' };
  }
  if (address.section === 'overview') return { kind: 'directory' };
  const child =
    children.find((item) => item.personId === representedPersonId) ??
    (children.length === 1 ? children[0] : undefined);
  return child
    ? { kind: 'child', child, implied: true }
    : { kind: 'directory' };
}

export interface ChildClass {
  classId: string;
  title: string;
  current: boolean;
}

/**
 * A child's classes: the current ones by name, then earlier placements, which
 * the API does not name, shown by their program.
 */
export function childClasses(
  learnerId: string,
  current: readonly {
    classId: string;
    classTitle: string;
    personId: string;
  }[],
  placements: readonly { classId: string; enrollmentId: string }[],
  enrollments: readonly {
    enrollmentId: string;
    personId: string;
    deploymentName: string;
  }[],
): ChildClass[] {
  const classes = new Map<string, ChildClass>();
  for (const item of current)
    if (item.personId === learnerId)
      classes.set(item.classId, {
        classId: item.classId,
        title: item.classTitle,
        current: true,
      });
  const programs = new Map(
    enrollments
      .filter((item) => item.personId === learnerId)
      .map((item) => [item.enrollmentId, item.deploymentName]),
  );
  for (const item of placements) {
    const program = programs.get(item.enrollmentId);
    if (program && !classes.has(item.classId))
      classes.set(item.classId, {
        classId: item.classId,
        title: `Class in ${program}`,
        current: false,
      });
  }
  return [...classes.values()];
}

export interface GuardianAuthority {
  authorityId: string;
  personId: string;
  scope: Record<string, unknown>;
  verifiedBy: string;
  validFrom: string | null;
  validTo: string | null;
}

export function authorityState(
  item: Pick<GuardianAuthority, 'validFrom' | 'validTo'>,
  now = Date.now(),
): 'active' | 'scheduled' | 'expired' {
  if (item.validTo && Date.parse(item.validTo) <= now) return 'expired';
  if (item.validFrom && Date.parse(item.validFrom) > now) return 'scheduled';
  return 'active';
}

/** Whether a current authority for the child covers a purpose. Presentation
 * only: the API decides every read and request. */
export function holdsAuthority(
  authorities: readonly GuardianAuthority[],
  learnerId: string,
  purpose: string,
  now = Date.now(),
): boolean {
  return authorities.some(
    (item) =>
      item.personId === learnerId &&
      item.scope[purpose] === true &&
      authorityState(item, now) === 'active',
  );
}

/** Whether a guardian may read what staff and the child write to each other. */
export function mayReadChildMessages(
  authorities: readonly GuardianAuthority[],
  learnerId: string,
  now = Date.now(),
): boolean {
  return ['instruction', 'learning', 'enrollment', 'custody'].some((purpose) =>
    holdsAuthority(authorities, learnerId, purpose, now),
  );
}

const purposeLabels: Record<string, string> = {
  academic_records: 'academic records',
  attendance: 'attendance',
  conference: 'conferences',
  credentials: 'certificates and badges',
  custody: 'custody',
  enrollment: 'enrollment and requests',
  gradebook: 'grades',
  health: 'health information',
  instruction: 'classes and teachers',
  learning: 'learning',
  purchase: 'purchases',
  support: 'support',
};

/** The purposes an authority covers, in words. */
export function authorityPurposes(scope: Record<string, unknown>): string {
  const purposes = Object.entries(scope)
    .filter(([, value]) => value === true)
    .map(([key]) => purposeLabels[key] ?? key.replaceAll('_', ' '))
    .sort();
  const text = purposes.join(', ');
  return text
    ? text.charAt(0).toUpperCase() + text.slice(1)
    : 'No purpose recorded';
}
