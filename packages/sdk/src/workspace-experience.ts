/** Presentation eligibility only. The API remains the authorization authority. */
export type WorkspaceExperience =
  | 'learner'
  | 'family'
  | 'instructional'
  | 'teacher'
  | 'scorer'
  | 'administrative';

export interface WorkspaceExperienceContext {
  roles: readonly string[];
  capabilities: readonly string[];
}

export function hasWorkspaceExperience(
  workspace: WorkspaceExperienceContext | null | undefined,
  kind: WorkspaceExperience,
): boolean {
  if (!workspace) return false;
  switch (kind) {
    case 'learner':
      return workspace.capabilities.includes('read_learner');
    case 'family':
      return workspace.capabilities.includes('guardian_relationship');
    case 'teacher':
      return workspace.roles.some((role) =>
        /teacher|instructor|educator/i.test(role),
      );
    case 'scorer':
      return workspace.roles.some((role) =>
        /teacher|scorer|assessor/i.test(role),
      );
    case 'instructional':
      return workspace.roles.some((role) =>
        /teacher|instructor|educator|facilitator|scorer|assessor|supervisor/i.test(
          role,
        ),
      );
    case 'administrative':
      return workspace.roles.some((role) =>
        /admin|registrar|operator/i.test(role),
      );
  }
}
