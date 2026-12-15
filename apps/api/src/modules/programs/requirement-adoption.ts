/**
 * Publication-time validation for references to the existing requirement_versions
 * authority. This is not an evidence evaluator or a persistence model.
 * The publishing service must supply current, authorized version records from
 * the same transaction; it must never accept the catalog from the request.
 */
export const requirementStages = [
  'before_application',
  'submission',
  'decision',
  'start',
  'participation',
  'completion',
] as const;

export type RequirementStage = (typeof requirementStages)[number];

export interface RequirementAdoption {
  id: string;
  requirementVersionId: string;
  stage: RequirementStage;
  participation: 'required' | 'optional' | 'choice';
  dependsOn: readonly string[];
}

export interface RequirementGroup {
  id: string;
  stage: RequirementStage;
  mode: 'all' | 'any' | 'choose_n';
  members: readonly string[];
  minimum?: number;
  dependsOn: readonly string[];
}

export interface RequirementAdoptionDraft {
  requirements: readonly RequirementAdoption[];
  groups: readonly RequirementGroup[];
}

export interface AuthorizedRequirementVersion {
  id: string;
  state: 'draft' | 'published' | 'retired';
}

export interface AdoptionProblem {
  code:
    | 'duplicate_id'
    | 'duplicate_adoption'
    | 'unavailable_version'
    | 'invalid_stage'
    | 'invalid_participation'
    | 'invalid_group'
    | 'invalid_dependency'
    | 'dependency_cycle'
    | 'definition_limit';
  nodeId: string;
}

const stageIndex = (stage: RequirementStage) =>
  requirementStages.indexOf(stage);

const hasDuplicates = (ids: readonly string[]) =>
  new Set(ids).size !== ids.length;

/** Validate a typed, schema-parsed draft against the authorized catalog.
 * Choice groups own their members; a mandatory node can depend on a group,
 * but not on an individual optional or choice requirement.
 * Groups are intentionally flat; dependencies may span stages forward.
 */
export function validateRequirementAdoption(
  draft: RequirementAdoptionDraft,
  authorizedVersions: readonly AuthorizedRequirementVersion[],
): AdoptionProblem[] {
  return validateRequirementGraph(
    draft,
    new Set(
      authorizedVersions
        .filter((version) => version.state === 'published')
        .map((version) => version.id),
    ),
  );
}

/** Structural checks also apply to an already pinned historical definition.
 * Only publication validation resolves current published catalog authority. */
export function validateRequirementGraph(
  draft: RequirementAdoptionDraft,
  availableVersions?: ReadonlySet<string>,
): AdoptionProblem[] {
  const problems: AdoptionProblem[] = [];
  const add = (code: AdoptionProblem['code'], nodeId: string) =>
    problems.push({ code, nodeId });
  if (draft.requirements.length + draft.groups.length > 500) {
    return [{ code: 'definition_limit', nodeId: 'definition' }];
  }

  const requirements = new Map(
    draft.requirements.map((requirement) => [requirement.id, requirement]),
  );
  const nodes = new Map<
    string,
    {
      stage: RequirementStage;
      participation: RequirementAdoption['participation'];
      dependencies: readonly string[];
    }
  >();
  const memberships = new Set<string>();
  const stageVersions = new Set<string>();
  const insert = (
    id: string,
    stage: RequirementStage,
    participation: RequirementAdoption['participation'],
    dependencies: readonly string[],
  ) => {
    if (!id || nodes.has(id)) add('duplicate_id', id);
    else nodes.set(id, { stage, participation, dependencies });
    if (stageIndex(stage) < 0) add('invalid_stage', id);
    if (hasDuplicates(dependencies)) add('invalid_dependency', id);
  };

  for (const requirement of draft.requirements) {
    insert(
      requirement.id,
      requirement.stage,
      requirement.participation,
      requirement.dependsOn,
    );
    if (!['required', 'optional', 'choice'].includes(requirement.participation))
      add('invalid_participation', requirement.id);
    if (
      availableVersions &&
      !availableVersions.has(requirement.requirementVersionId)
    )
      add('unavailable_version', requirement.id);
    // Do not count the same version twice at one stage, including across groups.
    // Reusing a version at a different stage remains possible.
    const stageVersion = JSON.stringify([
      requirement.stage,
      requirement.requirementVersionId,
    ]);
    if (stageVersions.has(stageVersion))
      add('duplicate_adoption', requirement.id);
    stageVersions.add(stageVersion);
  }

  for (const group of draft.groups) {
    insert(group.id, group.stage, 'required', group.dependsOn);
    if (
      !group.members.length ||
      hasDuplicates(group.members) ||
      !['all', 'any', 'choose_n'].includes(group.mode) ||
      (group.mode === 'choose_n'
        ? group.minimum === undefined ||
          !Number.isInteger(group.minimum) ||
          group.minimum < 1 ||
          group.minimum > group.members.length
        : group.minimum !== undefined)
    ) {
      add('invalid_group', group.id);
    }

    const versionIds = new Set<string>();
    for (const id of group.members) {
      const requirement = requirements.get(id);
      if (
        !requirement ||
        requirement.stage !== group.stage ||
        requirement.participation !== 'choice' ||
        memberships.has(id) ||
        versionIds.has(requirement.requirementVersionId)
      ) {
        add('invalid_group', group.id);
        continue;
      }
      memberships.add(id);
      versionIds.add(requirement.requirementVersionId);
    }
  }

  for (const requirement of draft.requirements) {
    if (
      requirement.participation === 'choice' &&
      !memberships.has(requirement.id)
    )
      add('invalid_group', requirement.id);
  }

  for (const [id, node] of nodes) {
    for (const targetId of node.dependencies) {
      const target = nodes.get(targetId);
      if (
        !target ||
        id === targetId ||
        stageIndex(target.stage) > stageIndex(node.stage) ||
        (node.participation !== 'optional' &&
          target.participation !== 'required')
      ) {
        add('invalid_dependency', id);
      }
    }
  }

  // A group depends on its members for graph validation, even for any/choose-N.
  // Reject every cycle rather than silently dropping a prerequisite edge.
  const groupMembers = new Map(
    draft.groups.map((group) => [group.id, group.members]),
  );
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) {
      add('dependency_cycle', id);
      return;
    }
    const node = nodes.get(id);
    if (!node || visited.has(id)) return;
    visiting.add(id);
    for (const dependency of [
      ...node.dependencies,
      ...(groupMembers.get(id) ?? []),
    ]) {
      visit(dependency);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of nodes.keys()) visit(id);
  return problems;
}
