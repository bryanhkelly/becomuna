import {
  EmptyState,
  PageSection,
  Panel,
  ProgressBar,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import {
  credentialLine,
  pathwayGroups,
  pathwaySummary,
  stepDetail,
  stepLabel,
  stepTone,
  type Pathway,
  type PathwayStep,
} from '../../lib/program-pathway.js';

/**
 * One learner's program: how far they are, each requirement in order, and what
 * finishing earns. The learner, their family and staff read the same panel.
 */
export function PathwayPanel({
  title,
  pathway,
  stepHref,
  actions,
}: {
  title: string;
  pathway: Pathway;
  /** Where a step's class opens, for a reader who may open it. */
  stepHref?: (step: PathwayStep) => string | undefined;
  actions?: (step: PathwayStep) => ReactNode;
}) {
  return (
    <Panel title={title}>
      <Stack>
        {pathway.needed ? (
          <ProgressBar
            label="Program progress"
            value={pathway.met}
            max={pathway.needed}
            valueText={pathwaySummary(pathway)}
          />
        ) : (
          <EmptyState
            title="No requirements yet"
            description="Requirements appear here once the program has them."
          />
        )}
        {pathwayGroups(pathway).map((group) => (
          <PageSection
            key={group.id}
            title={group.title}
            description={group.note}
            headingLevel="h3"
          >
            <RecordList label={group.title} presentation="plain">
              {group.steps.map((step) => {
                const href = stepHref?.(step);
                return (
                  <RecordRow
                    key={step.assignmentId}
                    title={step.title}
                    {...(href ? { href } : {})}
                    context={
                      step.classTitle && step.classTitle !== step.title
                        ? step.classTitle
                        : undefined
                    }
                    detail={stepDetail(step)}
                    status={
                      <StatusBadge tone={stepTone(step)}>
                        {stepLabel(step)}
                      </StatusBadge>
                    }
                  >
                    {step.description ? <p>{step.description}</p> : null}
                    {actions?.(step)}
                  </RecordRow>
                );
              })}
            </RecordList>
          </PageSection>
        ))}
        {pathway.credentials.length ? (
          <RecordList
            label="What finishing earns"
            headingLevel="h3"
            presentation="plain"
          >
            {pathway.credentials.map((credential) => (
              <RecordRow
                key={`${credential.title}:${credential.kind}`}
                title={credential.title}
                detail={credentialLine(credential)}
                status={
                  credential.earnedOn ? (
                    <StatusBadge tone="success">Earned</StatusBadge>
                  ) : undefined
                }
              />
            ))}
          </RecordList>
        ) : null}
      </Stack>
    </Panel>
  );
}
