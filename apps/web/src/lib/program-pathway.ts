import type { paths } from '@becomuna/sdk';
import { formatDate } from './format.js';
import type { StatusTone } from './person-record.js';

/**
 * A program's pathway in words. Where a learner stands, what counts and who is
 * on track are the API's answers; nothing here works them out again.
 */

type Read<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { 'application/json': infer T } } } };
}
  ? T
  : never;

export type Pathway = Read<'/api/v1/me/program-pathways'>['items'][number];
export type PathwayStep = Pathway['steps'][number];
export type PathwaySetup = Read<'/api/v1/deployments/{deploymentId}/pathway'>;
export type SetupRequirement = PathwaySetup['requirements'][number];
export type ProgramProgressPage =
  Read<'/api/v1/deployments/{deploymentId}/program-progress'>;
export type ProgressStatus = ProgramProgressPage['items'][number]['status'];

export function stepLabel(
  step: Pick<PathwayStep, 'status' | 'registrationOpen' | 'late'>,
): string {
  if (step.late) return 'Past due';
  switch (step.status) {
    case 'completed':
      return 'Completed';
    case 'recognized':
      return 'Recognized';
    case 'waived':
      return 'Waived';
    case 'in_progress':
      return 'In progress';
    case 'registered':
      return 'Registered';
    case 'not_needed':
      return 'Not needed';
    case 'available':
      return step.registrationOpen ? 'Open for registration' : 'Upcoming';
    case 'waiting':
      return 'Upcoming';
  }
}

export function stepTone(
  step: Pick<PathwayStep, 'status' | 'registrationOpen' | 'late'>,
): StatusTone {
  if (step.late) return 'attention';
  if (step.status === 'completed' || step.status === 'recognized')
    return 'success';
  if (step.status === 'waived') return 'info';
  if (step.status === 'in_progress' || step.status === 'registered')
    return 'info';
  return 'neutral';
}

/** The dates and what comes first, in the order a learner needs them. */
export function stepDetail(step: PathwayStep): string {
  if (step.status === 'not_needed') return '';
  const parts: string[] = [];
  if (step.completedOn) parts.push(`Completed ${formatDate(step.completedOn)}`);
  if (step.status === 'recognized') {
    if (step.recognizedFrom) parts.push(`Learned at ${step.recognizedFrom}`);
    if (step.recognizedOn)
      parts.push(`Recognized ${formatDate(step.recognizedOn)}`);
    return parts.join(' · ');
  }
  if (step.waitingFor.length) parts.push(`After ${step.waitingFor.join(', ')}`);
  if (step.classStartsOn && step.status !== 'in_progress')
    parts.push(`Class starts ${formatDate(step.classStartsOn)}`);
  if (step.classEndsOn && step.status === 'in_progress')
    parts.push(
      `Class ${step.late ? 'ended' : 'ends'} ${formatDate(step.classEndsOn)}`,
    );
  if (
    (step.status === 'available' || step.status === 'waiting') &&
    !step.classId
  )
    parts.push('No class is open for registration yet');
  if (step.dueOn && !step.completedOn && step.status !== 'waived')
    parts.push(`Due ${formatDate(step.dueOn)}`);
  if (step.plannedOn) parts.push(`Planned for ${formatDate(step.plannedOn)}`);
  return parts.join(' · ');
}

/** What a learner still has to start, in the order of the program. */
export function openSteps(steps: readonly PathwayStep[]): PathwayStep[] {
  return steps.filter(
    (step) => step.status === 'available' || step.status === 'waiting',
  );
}

export interface PathwayGroup {
  id: string;
  title: string;
  note: string;
  steps: PathwayStep[];
}

/** What everyone completes, then each section in the author's order. */
export function pathwayGroups(
  pathway: Pick<Pathway, 'sections' | 'steps'>,
): PathwayGroup[] {
  const groups: PathwayGroup[] = [];
  const everyone = pathway.steps.filter((step) => step.sectionId === null);
  if (everyone.length)
    groups.push({
      id: 'required',
      title: 'Required',
      note: 'Complete all of these.',
      steps: everyone,
    });
  for (const section of pathway.sections)
    groups.push({
      id: section.sectionId,
      title: section.title,
      note:
        section.choose === null
          ? 'Complete all of these.'
          : `Complete ${section.needed} of these.`,
      steps: pathway.steps.filter(
        (step) => step.sectionId === section.sectionId,
      ),
    });
  return groups;
}

export function pathwaySummary(
  pathway: Pick<Pathway, 'met' | 'needed' | 'complete'>,
): string {
  if (!pathway.needed) return 'This program has no requirements yet.';
  if (pathway.complete) return 'Program finished.';
  return `${pathway.met} of ${pathway.needed} requirements met`;
}

const credentialKinds: Record<Pathway['credentials'][number]['kind'], string> =
  {
    completion_certificate: 'Certificate',
    digital_badge: 'Badge',
  };

export function credentialLine(
  credential: Pathway['credentials'][number],
): string {
  const kind = credentialKinds[credential.kind];
  if (credential.earnedOn)
    return `${kind} · Earned ${formatDate(credential.earnedOn)}`;
  if (!credential.followsPathway)
    return `${kind} · Awarded for the classes the school chose`;
  return credential.automatic
    ? `${kind} · Awarded when you finish this program`
    : `${kind} · Awarded by the school after this program is finished`;
}

export const progressLabels: Record<ProgressStatus, string> = {
  on_track: 'On track',
  late: 'Past due',
  behind_plan: 'Behind their plan',
  paused: 'Paused',
  stalled: 'Stalled',
  not_started: 'Not started',
  completed: 'Finished',
  left: 'Left the program',
  no_requirements: 'No requirements',
};

export const progressTones: Record<ProgressStatus, StatusTone> = {
  on_track: 'info',
  late: 'attention',
  behind_plan: 'attention',
  paused: 'neutral',
  stalled: 'attention',
  not_started: 'neutral',
  completed: 'success',
  left: 'neutral',
  no_requirements: 'neutral',
};

/** Those who may need help first. */
export const progressOrder: readonly ProgressStatus[] = [
  'late',
  'behind_plan',
  'stalled',
  'not_started',
  'on_track',
  'paused',
  'completed',
  'left',
  'no_requirements',
];

export function progressDetail(
  item: ProgramProgressPage['items'][number],
): string {
  return [
    item.needed
      ? `${item.met} of ${item.needed} requirements met`
      : 'No requirements given yet',
    item.lateTitle
      ? `Past due: ${item.lateTitle}`
      : item.currentTitle
        ? `Now: ${item.currentTitle}`
        : null,
    item.returnsOn ? `Expected back ${formatDate(item.returnsOn)}` : null,
    item.plannedTitle && item.plannedOn
      ? `Planned: ${item.plannedTitle}, ${formatDate(item.plannedOn)}`
      : null,
    item.lastCompletedOn
      ? `Last finished one ${formatDate(item.lastCompletedOn)}`
      : item.enrolledOn
        ? `Enrolled ${formatDate(item.enrolledOn)}`
        : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export interface SetupGroup {
  id: string;
  title: string;
  note: string;
  section?: PathwaySetup['sections'][number];
  requirements: SetupRequirement[];
}

/** The author's view in the same order learners read it, empty sections too. */
export function setupGroups(
  setup: Pick<PathwaySetup, 'sections' | 'requirements'>,
): SetupGroup[] {
  const inSection = (id: string | null) =>
    setup.requirements.filter((item) => item.sectionId === id);
  return [
    {
      id: 'required',
      title: 'Required of everyone',
      note: 'Learners complete all of these.',
      requirements: inSection(null),
    },
    ...setup.sections.map((section) => {
      const requirements = inSection(section.sectionId);
      return {
        id: section.sectionId,
        title: section.title,
        note:
          section.choose === null
            ? 'Learners complete all of these.'
            : section.choose > requirements.length
              ? `Learners complete ${section.choose} of these. Add more so there is a choice.`
              : `Learners complete ${section.choose} of these.`,
        section,
        requirements,
      };
    }),
  ];
}

/** What an author reads beside a requirement. */
export function setupDetail(
  requirement: SetupRequirement,
  titles: ReadonlyMap<string, string>,
): string {
  const earlier = requirement.after.flatMap((id) => titles.get(id) ?? []);
  return [
    earlier.length ? `After ${earlier.join(', ')}` : null,
    requirement.metBy === 'competency'
      ? 'Met by demonstrating a competency'
      : requirement.classes === 0
        ? 'No class teaches this yet'
        : `${requirement.classes} ${requirement.classes === 1 ? 'class teaches' : 'classes teach'} this`,
    requirement.renewAfterDays
      ? `Renew every ${requirement.renewAfterDays} days`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
