import type { paths } from '@becomuna/sdk';

type Ok<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { 'application/json': infer T } } } };
}
  ? T
  : never;

export type ProspectPage = Ok<'/api/v1/operations/{operationId}/prospects'>;
export type Prospect = ProspectPage['items'][number];
export type ProspectRecord =
  Ok<'/api/v1/operations/{operationId}/prospects/{prospectId}'>;
export type ProgramReach = Ok<'/api/v1/operations/{operationId}/program-reach'>;
export type ReachSource = ProgramReach['sources'][number];

/** Where someone is, said for staff. Joining says more than any status. */
export function prospectState(
  item: Pick<Prospect, 'status' | 'applied' | 'enrolled'>,
): { label: string; tone: 'success' | 'info' | 'attention' | 'neutral' } {
  if (item.enrolled) return { label: 'Enrolled', tone: 'success' };
  if (item.applied) return { label: 'Applied', tone: 'info' };
  switch (item.status) {
    case 'new':
      return { label: 'Not answered', tone: 'attention' };
    case 'closed':
      return { label: 'Closed', tone: 'neutral' };
    case 'qualified':
      return { label: 'Likely to apply', tone: 'info' };
    case 'converted':
      return { label: 'Joined', tone: 'success' };
    default:
      return { label: 'Contacted', tone: 'neutral' };
  }
}

const sourceNames: Readonly<Record<string, string>> = {
  '': 'Came directly',
  other: 'Other places',
};

/** The place a visitor came from, or that they came directly. */
export function sourceName(
  item: Pick<ReachSource, 'source' | 'medium' | 'campaign'> & {
    known?: boolean;
  },
): string {
  if (item.known === false) return 'Not recorded';
  const place = sourceNames[item.source] ?? item.source;
  return [place, item.medium, item.campaign].filter(Boolean).join(', ');
}

export interface ReachTotals {
  programId: string;
  programTitle: string;
  visits: number;
  asked: number;
  applied: number;
  enrolled: number;
}

/** One line for each program, adding up the places its visitors came from. */
export function reachByProgram(
  sources: readonly ReachSource[],
): readonly ReachTotals[] {
  const totals = new Map<string, ReachTotals>();
  for (const item of sources) {
    const total = totals.get(item.programId) ?? {
      programId: item.programId,
      programTitle: item.programTitle,
      visits: 0,
      asked: 0,
      applied: 0,
      enrolled: 0,
    };
    for (const column of ['visits', 'asked', 'applied', 'enrolled'] as const)
      total[column] += item[column];
    totals.set(item.programId, total);
  }
  return [...totals.values()];
}
