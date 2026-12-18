import {
  Notice,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import {
  authorityAreas,
  personRecordHref,
  readableCode,
  stateTone,
  type PersonAuthority,
  type PersonRecord,
} from '../../lib/person-record.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { GuardianAuthorityGrant } from '../guardian-authority-grant.js';
import { OperationForm } from '../operation-form.js';

function AuthorityRows({
  organizationId,
  label,
  items,
  empty,
  refresh,
}: {
  organizationId: string;
  label: string;
  items: readonly PersonAuthority[];
  empty: string;
  refresh: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  return (
    <RecordList label={label} presentation="plain" empty={empty}>
      {items.map((item) => {
        const name = `${item.givenName} ${item.familyName}`;
        return (
          <RecordRow
            key={item.authorityId}
            title={name}
            href={personRecordHref(organizationId, item.personId)}
            context={`Authorized for ${authorityAreas(item.scope)}`}
            detail={
              item.revokedAt
                ? `Revoked ${formatDate(item.revokedAt)}`
                : `Since ${formatDate(item.validFrom)}${item.validTo ? ` until ${formatDate(item.validTo)}` : ''}`
            }
            status={
              <StatusBadge tone={stateTone(item.state)}>
                {readableCode(item.state)}
              </StatusBadge>
            }
            actions={
              item.revocable ? (
                <OperationForm
                  compact
                  draftKey={item.authorityId}
                  fields={[]}
                  submitTone="danger"
                  submitLabel={`Revoke authority for ${name}`}
                  successLabel="Guardian authority revoked."
                  refresh={[refresh]}
                  onSubmit={async () =>
                    unwrap(
                      await client.POST(
                        '/api/v1/guardian-authorities/{authorityId}/revocation',
                        { params: { path: { authorityId: item.authorityId } } },
                      ),
                    )
                  }
                />
              ) : undefined
            }
          />
        );
      })}
    </RecordList>
  );
}

/**
 * Guardians and dependents. Authority is explicit and scoped: an adult learner
 * has no guardian unless one is granted under the program's policy.
 */
export function PersonRelationshipsTab({
  record,
  refresh,
}: {
  record: PersonRecord;
  refresh: () => Promise<void>;
}) {
  const name = `${record.givenName} ${record.familyName}`;
  const isLearner = record.roles.some(
    (role) =>
      role.roleCode === 'learner' &&
      (role.state === 'active' || role.state === 'pending'),
  );
  return (
    <>
      <Panel
        title="Guardians"
        description={`People with authority to act for ${name}, and the areas each may see or manage.`}
      >
        <AuthorityRows
          organizationId={record.organizationId}
          label={`Guardians of ${name}`}
          items={record.guardians}
          empty={
            isLearner
              ? 'No guardian authority. Learners manage their own records unless a guardian is granted authority.'
              : 'No guardian authority.'
          }
          refresh={refresh}
        />
      </Panel>
      <Panel
        title="Dependents"
        description={`Learners ${name} has authority to act for.`}
      >
        <AuthorityRows
          organizationId={record.organizationId}
          label={`Dependents of ${name}`}
          items={record.dependents}
          empty="Not a guardian of anyone you can see."
          refresh={refresh}
        />
      </Panel>
      {record.canManage ? (
        <GuardianAuthorityGrant
          organizationId={record.organizationId}
          {...(isLearner
            ? { dependentId: record.personId }
            : { guardianId: record.personId })}
          onGranted={refresh}
        />
      ) : (
        <Notice tone="info">
          Guardian authority is granted by an organization manager.
        </Notice>
      )}
    </>
  );
}
