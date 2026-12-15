import {
  requirementStages,
  validateRequirementGraph,
  type RequirementAdoptionDraft,
  type RequirementStage,
} from './requirement-adoption.js';

/** These records are read from the authorized canonical evidence/evaluation
 * projection, not supplied by applicants, reviewers or client requests.
 * The projection must resolve current evaluation and exception authority.
 */
export interface RequirementContext {
  programVersionId: string;
  personId: string;
  subjectKind: 'application' | 'enrollment';
  subjectId: string;
}

export interface RequirementFinding extends RequirementContext {
  adoptionId: string;
  requirementVersionId: string;
  state: 'pending' | 'satisfied' | 'unsatisfied' | 'waived' | 'expired';
  validUntil: string | null;
}

export type RequirementProgress =
  | 'missing'
  | 'pending'
  | 'not_met'
  | 'met'
  | 'waived'
  | 'expired'
  | 'blocked';

export interface RequirementStageResult {
  ready: boolean;
  invalid: boolean;
  items: {
    id: string;
    stage: RequirementStage;
    state: RequirementProgress;
    blocking: boolean;
  }[];
}

const satisfied = (state: RequirementProgress) =>
  state === 'met' || state === 'waived';

function sameContext(a: RequirementContext, b: RequirementContext) {
  return (
    a.programVersionId === b.programVersionId &&
    a.personId === b.personId &&
    a.subjectKind === b.subjectKind &&
    a.subjectId === b.subjectId
  );
}

const instantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

/** Project one pinned definition at a server-selected transition.
 * This does not evaluate raw evidence or authorize a waiver. All previous
 * stages are cumulative; later stages cannot block the selected transition.
 * Do not call with an unpinned draft or a client-provided finding.
 */
export function evaluateRequirementStage(
  definition: RequirementAdoptionDraft,
  context: RequirementContext,
  stage: RequirementStage,
  findings: readonly RequirementFinding[],
  now: Date,
): RequirementStageResult {
  const invalid = (): RequirementStageResult => ({
    ready: false,
    invalid: true,
    items: [],
  });
  const cutoff = requirementStages.indexOf(stage);
  if (
    cutoff < 0 ||
    !Number.isFinite(now.getTime()) ||
    !context.programVersionId ||
    !context.personId ||
    !context.subjectId ||
    !['application', 'enrollment'].includes(context.subjectKind) ||
    validateRequirementGraph(definition).length > 0
  ) {
    return invalid();
  }

  const requirements = new Map(
    definition.requirements.map((item) => [item.id, item]),
  );
  const groups = new Map(definition.groups.map((item) => [item.id, item]));
  const records = new Map<string, RequirementFinding>();
  for (const finding of findings) {
    const requirement = requirements.get(finding.adoptionId);
    if (
      !sameContext(context, finding) ||
      !requirement ||
      finding.requirementVersionId !== requirement.requirementVersionId ||
      records.has(finding.adoptionId) ||
      !['pending', 'satisfied', 'unsatisfied', 'waived', 'expired'].includes(
        finding.state,
      ) ||
      (finding.validUntil !== null &&
        (!instantPattern.test(finding.validUntil) ||
          !Number.isFinite(Date.parse(finding.validUntil))))
    ) {
      return invalid();
    }
    records.set(finding.adoptionId, finding);
  }

  const memo = new Map<string, RequirementProgress>();
  function stateFor(id: string): RequirementProgress {
    const cached = memo.get(id);
    if (cached) return cached;
    const requirement = requirements.get(id);
    const group = groups.get(id);
    let state: RequirementProgress;
    const dependencies = requirement?.dependsOn ?? group?.dependsOn ?? [];
    if (dependencies.some((dependency) => !satisfied(stateFor(dependency)))) {
      state = 'blocked';
    } else if (requirement) {
      const finding = records.get(id);
      if (!finding) {
        state = 'missing';
      } else if (
        finding.validUntil !== null &&
        Date.parse(finding.validUntil) <= now.getTime()
      ) {
        state = 'expired';
      } else {
        switch (finding.state) {
          case 'satisfied':
            state = 'met';
            break;
          case 'unsatisfied':
            state = 'not_met';
            break;
          case 'waived':
            state = 'waived';
            break;
          default:
            state = finding.state;
        }
      }
    } else if (group) {
      const states = group.members.map(stateFor);
      const minimum =
        group.mode === 'all'
          ? states.length
          : group.mode === 'any'
            ? 1
            : group.minimum!;
      const met = states.filter(satisfied).length;
      const unresolved = states.filter((item) =>
        ['missing', 'pending', 'blocked'].includes(item),
      ).length;
      state =
        met >= minimum
          ? 'met'
          : met + unresolved >= minimum
            ? 'pending'
            : 'not_met';
    } else {
      // Graph validation should make this unreachable.
      state = 'blocked';
    }
    memo.set(id, state);
    return state;
  }

  const items = [
    ...definition.requirements.map((item) => ({
      id: item.id,
      stage: item.stage,
      blocking: item.participation === 'required',
    })),
    ...definition.groups.map((item) => ({
      id: item.id,
      stage: item.stage,
      blocking: true,
    })),
  ]
    .filter((item) => requirementStages.indexOf(item.stage) <= cutoff)
    .map((item) => ({ ...item, state: stateFor(item.id) }));
  return {
    ready: items.every((item) => !item.blocking || satisfied(item.state)),
    invalid: false,
    items,
  };
}
