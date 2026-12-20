import {
  DisclosureSection,
  Panel,
  QueryState,
  StatusTimeline,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { viewerTimeZone } from '../../lib/format.js';
import {
  useClassPlacementLifecycle,
  useProgramLifecycle,
} from '../../lib/learning-requirement-queries.js';
import { lifecycleEntries } from '../../lib/enrollment-lifecycle.js';
import { queryView } from '../../lib/page-state.js';

export interface PlacementSummary {
  classEnrollmentId: string;
  classTitle: string;
}

/**
 * The recorded history of a program enrollment and of each class placement
 * in it: creation, withdrawal, transfer and completion, as the server
 * recorded them. Nothing is inferred from the current state.
 */
export function EnrollmentHistoryPanel({
  enrollmentId,
  placements,
}: {
  enrollmentId: string;
  placements: readonly PlacementSummary[];
}) {
  const program = useProgramLifecycle(enrollmentId);
  return (
    <Panel
      title="Enrollment history"
      description="Each change to this enrollment and its class placements, newest first."
    >
      <QueryState
        state={queryView(program, 'Loading enrollment history.')}
        onRetry={() => void program.refetch()}
      >
        <StatusTimeline
          label="Program enrollment history"
          emptyMessage="No changes are recorded for this enrollment."
          timeZone={viewerTimeZone()}
          entries={lifecycleEntries(program.data?.items ?? [], 'Enrollment')}
        />
      </QueryState>
      {placements.map((placement) => (
        <PlacementHistory key={placement.classEnrollmentId} {...placement} />
      ))}
    </Panel>
  );
}

function PlacementHistory({ classEnrollmentId, classTitle }: PlacementSummary) {
  const [open, setOpen] = useState(false);
  const history = useClassPlacementLifecycle(classEnrollmentId, open);
  return (
    <DisclosureSection
      title={`${classTitle} placement`}
      collapsedSummary="Placement, transfer and withdrawal history"
      headingLevel="h3"
      open={open}
      onOpenChange={setOpen}
    >
      <QueryState
        state={queryView(history, 'Loading placement history.')}
        onRetry={() => void history.refetch()}
      >
        <StatusTimeline
          label={`${classTitle} placement history`}
          emptyMessage="No changes are recorded for this placement."
          timeZone={viewerTimeZone()}
          entries={lifecycleEntries(
            history.data?.items ?? [],
            'Class placement',
          )}
        />
      </QueryState>
    </DisclosureSection>
  );
}
