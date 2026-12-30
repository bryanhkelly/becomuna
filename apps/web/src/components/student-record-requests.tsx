import { Panel, RecordList, RecordRow, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CollectionState } from './collection-state.js';
import { GradeAverage } from './grade-average.js';
import { GraduationProgress } from './graduation.js';
import {
  CredentialReleasePanel,
  DiplomaPanel,
  RecordsTransferPanel,
} from './registrar-school-panels.js';

interface StudentRecord {
  id: string;
  personId: string;
}

/** The student's records leaving the school: diploma, releases and transfers. */
export function StudentRecordRequests({
  learnerId,
  studentRecordIds,
}: {
  learnerId: string;
  studentRecordIds: readonly string[];
}) {
  const { session, operationId } = useScopedSdk();
  const can = (capability: string) =>
    session?.workspace.capabilities.includes(capability) === true;
  if (!operationId) return null;
  return (
    <Stack>
      {can('issue_academic_record') ? (
        <>
          {studentRecordIds.map((id) => (
            <Panel key={id} title="Grade point average and standing">
              <GradeAverage
                operationId={operationId}
                studentRecordId={id}
                canDecide
              />
            </Panel>
          ))}
          {studentRecordIds.map((id) => (
            <Panel key={id} title="Graduation progress">
              <GraduationProgress
                operationId={operationId}
                studentRecordId={id}
                canConfirm
              />
            </Panel>
          ))}
          <Panel
            title="Diploma"
            description="Issued once an approved graduation decision is recorded."
          >
            <DiplomaPanel
              operationId={operationId}
              studentRecordIds={studentRecordIds}
            />
          </Panel>
          <Panel
            title="Release a record"
            description="Lets this student or a guardian open an issued record for a limited time."
          >
            <CredentialReleasePanel
              operationId={operationId}
              learnerId={learnerId}
            />
          </Panel>
        </>
      ) : null}
      {can('write_academic_record') || can('write_enrollment') ? (
        <Panel title="Records transfer">
          <RecordsTransferPanel
            operationId={operationId}
            learnerId={learnerId}
          />
        </Panel>
      ) : null}
    </Stack>
  );
}

/** Approved graduates without a diploma; each opens the student. */
export function GraduatesAwaitingDiploma({
  students,
}: {
  students: readonly StudentRecord[];
}) {
  const { client, headers, scopeKey, session, operationId } = useScopedSdk();
  const allowed =
    Boolean(operationId) &&
    session?.workspace.capabilities.includes('issue_academic_record') === true;
  const candidates = useSdkQuery(
    `${scopeKey}:diploma-candidates:${allowed ? operationId : 'none'}`,
    async (signal) =>
      allowed
        ? unwrap(
            await client.GET('/api/v1/diploma-candidates', {
              headers,
              signal,
              params: { query: { operationId } },
            }),
          ).items
        : [],
  );
  if (!allowed) return null;
  const people = new Map(students.map((item) => [item.id, item.personId]));
  return (
    <Panel
      title="Graduates awaiting a diploma"
      description="Open the student to issue it."
    >
      <CollectionState
        query={{
          data: candidates.data ? { complete: true } : undefined,
          loading: candidates.loading,
          error: candidates.error,
          refetch: candidates.refetch,
        }}
        itemCount={candidates.data?.length ?? 0}
        loadingLabel="Loading graduates."
        emptyLabel="No approved graduate is waiting for a diploma."
        incompleteLabel=""
      >
        <RecordList label="Graduates awaiting a diploma" presentation="plain">
          {(candidates.data ?? []).map((item) => {
            const personId = people.get(item.studentRecordId);
            return (
              <RecordRow
                key={item.decisionId}
                title={item.studentName}
                context={`Student number ${item.studentNumber}`}
                detail={`Approved ${formatDateTime(item.decidedAt)}`}
                {...(personId ? { href: studentRecordPath(personId) } : {})}
              />
            );
          })}
        </RecordList>
      </CollectionState>
    </Panel>
  );
}

function studentRecordPath(personId: string) {
  return `/registrar?learnerId=${encodeURIComponent(personId)}`;
}
