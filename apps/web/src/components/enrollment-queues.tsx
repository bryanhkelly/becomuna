import { ContentTabs, Panel } from '@becomuna/brentwood';
import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  availableQueues,
  enrollmentQueueLabels,
  enrollmentQueues,
} from '../lib/enrollment-queues.js';
import { useUrlChoice } from '../lib/url-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { ApplicationProgressPanel } from './application-progress.js';
import { ClassWaitlists } from './class-waitlists.js';
import { DeferredEnrollments } from './deferred-enrollments.js';
import { GuardianConfirmations } from './guardian-confirmations.js';
import { ProspectFollowUp } from './prospect-follow-up.js';
import { ProgramReachPanel } from './program-reach.js';
import { ProgramAgeExceptions } from './program-age-exceptions.js';
import { RecognitionRequests } from './recognition-requests.js';
import { RegistrarAdmissionQueue } from './registrar-admission-queue.js';
import {
  CourseChangeReviewPanel,
  HealthReviewPanel,
} from './registrar-school-panels.js';

/**
 * What waits on enrollment staff, in the order it usually arrives. Each
 * queue is read only while it is open, and shown only to those who may
 * work it.
 */
export function EnrollmentQueues() {
  const { session, operationId } = useScopedSdk();
  const [params] = useSearchParams();
  const [queue, setQueue] = useUrlChoice(
    'queue',
    enrollmentQueues,
    'applications',
  );
  const available = availableQueues(
    session?.workspace.capabilities ?? [],
    operationId,
  );
  const selected = available.includes(queue) ? queue : 'applications';
  const container = useRef<HTMLDivElement>(null);
  const named = params.has('queue');
  const arrived = useRef(false);
  // The queues sit below the placements, so an address that names one opens there.
  useEffect(() => {
    if (!named || arrived.current) return;
    arrived.current = true;
    container.current?.scrollIntoView({ block: 'start' });
  }, [named]);
  const contents = {
    inquiries: (
      <>
        <ProspectFollowUp operationId={operationId} />
        <ProgramReachPanel operationId={operationId} />
      </>
    ),
    applications: (
      <>
        <RegistrarAdmissionQueue review />
        <ProgramAgeExceptions />
      </>
    ),
    waitlists: <ClassWaitlists operationId={operationId} />,
    deferred: <DeferredEnrollments operationId={operationId} />,
    recognition: <RecognitionRequests operationId={operationId} />,
    progress: <ApplicationProgressPanel operationId={operationId} />,
    guardians: <GuardianConfirmations />,
    'course-changes': (
      <Panel title="Class changes">
        <CourseChangeReviewPanel operationId={operationId} />
      </Panel>
    ),
    health: (
      <Panel title="Health updates">
        <HealthReviewPanel operationId={operationId} />
      </Panel>
    ),
  };
  return (
    <div ref={container}>
      <ContentTabs
        label="Enrollment queues"
        selected={selected}
        onChange={(id) => {
          const next = available.find((item) => item === id);
          if (next) setQueue(next);
        }}
        tabs={available.map((id) => ({
          id,
          label: enrollmentQueueLabels[id],
          content: id === selected ? contents[id] : null,
        }))}
      />
    </div>
  );
}
