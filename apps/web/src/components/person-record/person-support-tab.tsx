import { Notice, Stack } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { personName, type PersonRecord } from '../../lib/person-record.js';
import {
  canManageSupport,
  supportCaseloadPath,
} from '../../lib/student-support.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { LearnerSupport } from '../student-support/learner-support.js';

/**
 * The learner's student support in the selected operation: referrals,
 * support plans and plan actions, managed as in Restricted services.
 */
export function PersonSupportTab({
  record,
  organizationId,
}: {
  record: PersonRecord;
  organizationId: string;
}) {
  const { session } = useScopedSdk();
  const operationId = session?.workspace.operationId || '';
  if (!operationId)
    return (
      <Notice tone="info">
        Select an operation workspace to see this learner&apos;s student
        support.
      </Notice>
    );
  return (
    <Stack>
      {canManageSupport(session?.workspace.capabilities ?? []) ? (
        <Link to={supportCaseloadPath}>Open the support caseload</Link>
      ) : null}
      <LearnerSupport
        operationId={operationId}
        organizationId={organizationId}
        learner={{ personId: record.personId, name: personName(record) }}
      />
    </Stack>
  );
}
