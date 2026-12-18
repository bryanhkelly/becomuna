/**
 * launch-brief/v1: the typed contract for private launch briefs.
 *
 * A brief is private working material. It never replaces the institutional
 * record that owns a fact, and approving it publishes nothing.
 */

export const workstreamKeys = [
  'site_identity',
  'delivery',
  'network_affiliation',
  'website_brand',
  'programs_curriculum',
  'faculty_staffing',
  'outreach_recruitment',
  'enrollment_registration',
  'operational_readiness',
  'opening_readiness_review',
  'site_operations_transition',
] as const;
export type WorkstreamKey = (typeof workstreamKeys)[number];

export const workstreamStates = [
  'not_started',
  'in_progress',
  'blocked',
  'ready_for_review',
  'approved',
] as const;
export type WorkstreamState = (typeof workstreamStates)[number];

export const fieldTypes = [
  'text',
  'long_text',
  'text_list',
  'choice',
  'color',
  'count',
  'date',
] as const;

export interface FieldDefinition {
  label: string;
  type: (typeof fieldTypes)[number];
  required: boolean;
  options?: readonly string[];
}

export const basisValues = [
  'source',
  'inferred',
  'recommended',
  'user_confirmed',
] as const;

/** Offsets count Unicode characters (code points), not UTF-16 units. */
export interface Evidence {
  inputId: string;
  start?: number;
  end?: number;
}

export interface BriefField {
  state: 'known' | 'unknown' | 'conflicted';
  value?: unknown;
  basis?: (typeof basisValues)[number];
  evidence?: Evidence[];
  note?: string;
  alternatives?: { value?: unknown; evidence?: Evidence[] }[];
}

export interface BriefChanges {
  set: Record<string, BriefField>;
  clear: string[];
}

export const findingKinds = [
  'contradiction',
  'missing_information',
  'uncertain_inference',
  'recommendation',
  'question',
] as const;

export interface Finding {
  kind: (typeof findingKinds)[number];
  message: string;
  path?: string;
  options?: string[];
  evidence?: Evidence[];
}

/** Identifies exactly what produced an assistant proposal. */
export interface ProposalGenerator {
  provider: string;
  model: string;
  task: string;
  inputDigest: string;
}

const field = (
  label: string,
  type: FieldDefinition['type'],
  required = false,
  options?: readonly string[],
): FieldDefinition => ({
  label,
  type,
  required,
  ...(options ? { options } : {}),
});
const REQUIRED = true;

export const briefFields: Record<
  WorkstreamKey,
  Readonly<Record<string, FieldDefinition>>
> = {
  site_identity: {
    'site.name': field('Site name', 'text', REQUIRED),
    'site.organization': field('Responsible organization', 'text', REQUIRED),
    'site.description': field('What the site is', 'long_text', REQUIRED),
    'community.served': field('Community served', 'text', REQUIRED),
    'location.address': field('Street address', 'long_text'),
    'contact.email': field('Public contact email', 'text'),
    'contact.phone': field('Public contact phone', 'text'),
  },
  delivery: {
    'delivery.mode': field('How learning is delivered', 'choice', REQUIRED, [
      'physical',
      'digital',
      'both',
    ]),
    'delivery.facility': field('Physical facility', 'long_text'),
    'delivery.platform': field('Online platform', 'text'),
    'delivery.schedulePattern': field('Typical schedule', 'long_text'),
    'delivery.accessibility': field('Access and accommodations', 'long_text'),
  },
  network_affiliation: {
    'network.choice': field('Network affiliation', 'choice', REQUIRED, [
      'independent',
      'affiliate',
    ]),
    'network.name': field('Network to join', 'text'),
    'network.reason': field('Why this choice', 'long_text'),
  },
  website_brand: {
    'institution.name': field('Institution name', 'text', REQUIRED),
    'audience.primary': field('Primary audience', 'text', REQUIRED),
    'hero.headline': field('Headline', 'text', REQUIRED),
    'hero.summary': field('Headline summary', 'long_text'),
    'about.summary': field('About the institution', 'long_text', REQUIRED),
    'contact.callToAction': field('Main call to action', 'text', REQUIRED),
    'brand.primaryColor': field('Primary brand color', 'color', REQUIRED),
    'brand.accentColor': field('Accent brand color', 'color'),
    'brand.typography': field('Typography', 'choice', false, [
      'editorial',
      'humanist',
    ]),
    'programs.featured': field('Featured programs', 'text_list'),
    'community.story': field('Community story', 'long_text'),
    'media.direction': field('Photography and media direction', 'long_text'),
  },
  programs_curriculum: {
    'program.title': field('Program title', 'text', REQUIRED),
    'program.audience': field('Learners served', 'text', REQUIRED),
    'program.purpose': field('Program purpose', 'long_text', REQUIRED),
    'program.outcomes': field('Learning outcomes', 'text_list', REQUIRED),
    'program.format': field('Delivery format', 'choice', REQUIRED, [
      'in_person',
      'online',
      'hybrid',
    ]),
    'program.durationWeeks': field('Duration in weeks', 'count'),
    'program.credential': field('Intended credential', 'text'),
    'courses.outline': field('Course outline', 'text_list', REQUIRED),
    'assessment.approach': field('Assessment approach', 'long_text', REQUIRED),
    'standards.alignment': field('Standards alignment', 'text_list'),
  },
  faculty_staffing: {
    'roles.leadership': field('Site leadership role', 'text', REQUIRED),
    'roles.required': field('Roles to fill', 'text_list', REQUIRED),
    'qualifications.required': field(
      'Required qualifications',
      'text_list',
      REQUIRED,
    ),
    'hiring.plan': field('Hiring plan', 'long_text', REQUIRED),
    'hiring.startDate': field('Hiring start date', 'date'),
  },
  outreach_recruitment: {
    'audience.segments': field('Audience segments', 'text_list', REQUIRED),
    'message.core': field('Core message', 'long_text', REQUIRED),
    'channels.planned': field('Planned channels', 'text_list', REQUIRED),
    'events.planned': field('Planned events', 'text_list'),
    'calendar.startDate': field('Outreach start date', 'date'),
    'goals.inquiries': field('Inquiry goal', 'count'),
  },
  enrollment_registration: {
    'admissions.criteria': field('Admission criteria', 'text_list', REQUIRED),
    'admissions.documents': field('Required documents', 'text_list'),
    'registration.opensOn': field('Registration opens', 'date', REQUIRED),
    'registration.closesOn': field('Registration closes', 'date'),
    'capacity.seats': field('Seats available', 'count', REQUIRED),
    'tuition.approach': field('Tuition approach', 'long_text', REQUIRED),
    'support.contact': field('Enrollment contact role', 'text'),
  },
  operational_readiness: {
    'facility.plan': field('Facility plan', 'long_text', REQUIRED),
    'safety.plan': field('Safety plan', 'long_text', REQUIRED),
    'technology.plan': field('Technology plan', 'long_text', REQUIRED),
    'policies.required': field('Required policies', 'text_list', REQUIRED),
    'schedule.daily': field('Daily schedule', 'long_text'),
  },
  opening_readiness_review: {
    'review.summary': field('Review summary', 'long_text', REQUIRED),
    'review.reviewers': field('Reviewer roles', 'text_list', REQUIRED),
    'review.openItems': field('Open items', 'text_list'),
    'opening.targetDate': field('Target opening date', 'date', REQUIRED),
  },
  site_operations_transition: {
    'transition.ownerRole': field('Site operations owner', 'text', REQUIRED),
    'handoff.summary': field('Handoff summary', 'long_text', REQUIRED),
    'handoff.openItems': field('Open items at handoff', 'text_list'),
    'support.plan': field('Support plan', 'long_text', REQUIRED),
  },
};

/** PostgreSQL cannot store NUL or unpaired surrogates without altering text. */
export function isStorableText(value: string): boolean {
  return value.isWellFormed() && !value.includes('\0');
}

function isText(value: unknown, max: number): boolean {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    [...value].length <= max &&
    isStorableText(value)
  );
}

function isCalendarDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function valueProblem(
  definition: FieldDefinition,
  value: unknown,
): string | undefined {
  switch (definition.type) {
    case 'text':
      return isText(value, 200)
        ? undefined
        : 'must be text of 1–200 characters';
    case 'long_text':
      return isText(value, 5000)
        ? undefined
        : 'must be text of 1–5,000 characters';
    case 'text_list':
      return Array.isArray(value) &&
        value.length >= 1 &&
        value.length <= 30 &&
        value.every((item) => isText(item, 500))
        ? undefined
        : 'must list 1–30 items of 1–500 characters';
    case 'choice':
      return definition.options?.includes(value as string)
        ? undefined
        : `must be one of: ${(definition.options ?? []).join(', ')}`;
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)
        ? undefined
        : 'must be a lowercase hex color such as #1a2b3c';
    case 'count':
      return Number.isInteger(value) &&
        (value as number) >= 1 &&
        (value as number) <= 100000
        ? undefined
        : 'must be a whole number from 1 to 100,000';
    case 'date':
      return isCalendarDate(value)
        ? undefined
        : 'must be a calendar date such as 2027-08-15';
  }
}

function fieldProblem(
  definition: FieldDefinition,
  entry: BriefField,
): string | undefined {
  if (entry.note !== undefined && !isText(entry.note, 1000)) {
    return 'note must be text of 1–1,000 characters';
  }
  switch (entry.state) {
    case 'known':
      if (entry.alternatives) return 'a known value cannot list alternatives';
      if (!entry.basis) return 'a known value needs a basis';
      if (entry.basis === 'source' && !entry.evidence?.length) {
        return 'a value based on a source needs evidence';
      }
      return valueProblem(definition, entry.value);
    case 'unknown':
      return entry.value === undefined &&
        !entry.basis &&
        !entry.evidence &&
        !entry.alternatives
        ? undefined
        : 'an unknown value can only carry a note';
    case 'conflicted': {
      if (entry.value !== undefined || entry.basis || entry.evidence) {
        return 'a conflicted value can only list alternatives and a note';
      }
      const alternatives = entry.alternatives ?? [];
      if (alternatives.length < 2 || alternatives.length > 5) {
        return 'a conflicted value needs 2–5 alternatives';
      }
      for (const alternative of alternatives) {
        const problem = valueProblem(definition, alternative.value);
        if (problem) return problem;
      }
      return undefined;
    }
  }
}

/** Returns problems by path; an empty object means the changes are valid. */
export function briefChangeProblems(
  workstream: WorkstreamKey,
  changes: BriefChanges,
): Record<string, string[]> {
  const definitions = briefFields[workstream];
  const problems: Record<string, string[]> = {};
  const set = Object.entries(changes.set);
  if (set.length + changes.clear.length === 0) {
    return { changes: ['must name at least one field'] };
  }
  for (const [path, entry] of set) {
    const definition = Object.hasOwn(definitions, path)
      ? definitions[path]
      : undefined;
    const problem = definition
      ? fieldProblem(definition, entry)
      : 'is not a field of this workstream';
    if (problem) problems[path] = [problem];
  }
  for (const path of changes.clear) {
    if (!Object.hasOwn(definitions, path)) {
      problems[path] = ['is not a field of this workstream'];
    } else if (Object.hasOwn(changes.set, path)) {
      problems[path] = ['cannot be set and cleared together'];
    }
  }
  return problems;
}

/**
 * Whether a brief is complete enough to start private generation. It says
 * nothing about publishing or operating, which other domains authorize.
 */
export function generationReadiness(
  workstream: WorkstreamKey,
  fields: Record<string, BriefField>,
  decidedPaths: readonly string[],
) {
  const required = Object.entries(briefFields[workstream])
    .filter(([, definition]) => definition.required)
    .map(([path]) => path);
  const missing = required.filter((path) => fields[path] === undefined);
  const unresolved = Object.entries(fields)
    .filter(([, entry]) => entry.state !== 'known')
    .map(([path]) => path)
    .sort();
  const undecided = required.filter(
    (path) => fields[path]?.state === 'known' && !decidedPaths.includes(path),
  );
  return {
    ready: missing.length + unresolved.length + undecided.length === 0,
    missing,
    unresolved,
    undecided,
  };
}
