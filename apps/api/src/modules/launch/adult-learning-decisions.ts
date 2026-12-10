import { isDeepStrictEqual } from 'node:util';
import { assessAdultLearningDraft } from './adult-learning-compiler.js';

const editablePaths = [
  'name',
  'audience',
  'headline',
  'about',
  'brand.primaryColor',
  'brand.secondaryColor',
  'brand.font',
  'programs',
  'media',
  'community',
] as const;

type EditablePath = (typeof editablePaths)[number];

export interface ApprovedWebsiteDecision {
  path: EditablePath;
  sourceIds: readonly string[];
  approvedBy: string;
}

function readPath(
  specification: Record<string, unknown>,
  path: EditablePath,
): unknown {
  const [parent, child] = path.split('.');
  if (!parent) throw new Error('Invalid decision path');
  const value = specification[parent];
  if (!child) return value;
  if (typeof value !== 'object' || value === null) return undefined;
  return (value as Record<string, unknown>)[child];
}

/**
 * Compare server-loaded approved decisions against a proposed draft.
 * Approval metadata must come from the authorized owner, never the proposal.
 * Reapproval and persistence are separate owner commands.
 */
export function assertApprovedWebsiteDecisionsPreserved(
  previous: { schemaVersion: string; specification: Record<string, unknown> },
  proposed: { schemaVersion: string; specification: Record<string, unknown> },
  approved: readonly ApprovedWebsiteDecision[],
): void {
  assessAdultLearningDraft(previous);
  assessAdultLearningDraft(proposed);
  for (const decision of approved) {
    if (
      !editablePaths.includes(decision.path) ||
      !decision.approvedBy.trim() ||
      !decision.sourceIds.length ||
      decision.sourceIds.some((id) => !id.trim())
    ) {
      throw new Error('Invalid approved decision');
    }
    const before = readPath(previous.specification, decision.path);
    const after = readPath(proposed.specification, decision.path);
    if (before === undefined || !isDeepStrictEqual(before, after)) {
      throw new Error(`Approved decision changed: ${decision.path}`);
    }
  }
}
