import {
  Notice,
  Panel,
  ProgressBar,
  QueryState,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo, type ReactNode } from 'react';
import { formatDate, formatDateTime } from '../../lib/format.js';
import {
  useEnrollmentRequirementDetails,
  useOfferingRequirements,
  useRequirementAssignments,
} from '../../lib/learning-requirement-queries.js';
import {
  assignmentStateLabels,
  assignmentTone,
  requirementDescription,
  requirementEvidence,
  requirementProgress,
  requirementTitle,
  unassignedRequirements,
  type LearningRequirement,
  type RequirementAssignment,
} from '../../lib/learning-requirements.js';
import { queryView } from '../../lib/page-state.js';

export interface RequirementRowContext {
  assignment: RequirementAssignment;
  title: string;
  refresh: () => Promise<void>;
}

/**
 * Progress toward a program: each requirement assigned to the enrollment and
 * whether it is met. The same panel serves staff, learners and guardians;
 * only staff receive `actions` and `commands`.
 */
export function EnrollmentRequirementsPanel({
  enrollmentId,
  offeringVersionId,
  title = 'Program requirements',
  actions,
  commands,
}: {
  enrollmentId: string;
  offeringVersionId: string | undefined;
  title?: string;
  actions?: (row: RequirementRowContext) => ReactNode;
  commands?: (context: {
    unassigned: readonly LearningRequirement[] | undefined;
    refresh: () => Promise<void>;
  }) => ReactNode;
}) {
  const assignments = useRequirementAssignments(enrollmentId);
  const requirements = useOfferingRequirements(offeringVersionId);
  // The enrollment's own read names each requirement for learners and
  // guardians, who cannot read the offering's catalog.
  const details = useEnrollmentRequirementDetails(enrollmentId);
  const byId = useMemo(() => {
    const map = new Map<
      string,
      Pick<
        LearningRequirement,
        | 'rule'
        | 'requiredCourseVersionId'
        | 'competencyVersionId'
        | 'refreshAfterDays'
      >
    >();
    for (const item of details.data?.items ?? []) {
      map.set(item.requirementId, {
        rule: {
          ...(item.title ? { title: item.title } : {}),
          ...(item.description ? { description: item.description } : {}),
        },
        requiredCourseVersionId: item.requiredCourseVersionId,
        competencyVersionId: item.competencyVersionId,
        refreshAfterDays: item.refreshAfterDays,
      });
    }
    for (const item of requirements.data?.items ?? [])
      map.set(item.requirementId, item);
    return map;
  }, [requirements.data, details.data]);
  const items = assignments.data?.items ?? [];
  const progress = requirementProgress(items);
  const refreshAssignments = assignments.refetch;
  const refresh = async () => {
    await refreshAssignments();
  };
  return (
    <>
      <Panel
        title={title}
        description="Requirements are met by class outcomes recorded for this learner, or waived by the program's registrar."
      >
        <QueryState
          state={queryView(assignments, 'Loading requirement progress.')}
          onRetry={() => void assignments.refetch()}
        >
          {progress.total ? (
            <ProgressBar
              label="Requirements met"
              value={progress.met}
              max={progress.total}
              valueText={`${progress.met} of ${progress.total} met`}
            />
          ) : null}
          <p>{progress.summary}</p>
          <RecordList
            label={title}
            presentation="plain"
            empty="No requirements are assigned yet."
          >
            {items.map((assignment) => {
              const requirement = byId.get(assignment.requirementId);
              const name = requirementTitle(requirement);
              return (
                <RecordRow
                  key={assignment.assignmentId}
                  title={name}
                  context={
                    requirement ? requirementEvidence(requirement) : undefined
                  }
                  detail={[
                    assignment.dueAt
                      ? `Due ${formatDateTime(assignment.dueAt)}`
                      : 'No due date',
                    `Assigned ${formatDate(assignment.createdAt)}`,
                  ].join(' · ')}
                  status={
                    <StatusBadge tone={assignmentTone(assignment.state)}>
                      {assignmentStateLabels[assignment.state]}
                    </StatusBadge>
                  }
                >
                  {requirementDescription(requirement) ? (
                    <p>{requirementDescription(requirement)}</p>
                  ) : null}
                  {actions?.({ assignment, title: name, refresh })}
                </RecordRow>
              );
            })}
          </RecordList>
          {assignments.data && !assignments.data.complete ? (
            <Notice tone="attention">
              Only the first requirements are shown.
            </Notice>
          ) : null}
        </QueryState>
      </Panel>
      {commands?.({
        unassigned: requirements.data
          ? unassignedRequirements(requirements.data.items, items)
          : undefined,
        refresh,
      })}
    </>
  );
}
