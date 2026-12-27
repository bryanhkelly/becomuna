import { Notice, Panel } from '@becomuna/brentwood';
import { type paths } from '@becomuna/sdk';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { StudyGroupConversation } from './internal-messages-panel.js';
import { formText, OperationForm } from './operation-form.js';
import { choiceField } from './record-choice.js';

type Group =
  paths['/api/v1/classes/{classId}/study-groups/{groupId}']['get']['responses'][200]['content']['application/json'];

interface GroupScope {
  classId: string;
  groupId: string;
  /** The group detail's canManage: facilitators moderate posts. */
  canManage: boolean;
  active: boolean;
}

/**
 * Everything members say to each other inside one study group: the private
 * group conversation (facilitators hide messages there with a reason) and,
 * for facilitators who also administer the organization, the guardian
 * participation policy binding.
 */
export function StudyGroupCollaboration({
  group,
}: {
  group: Pick<Group, 'classId' | 'groupId' | 'canManage' | 'state'>;
}) {
  const props: GroupScope = {
    classId: group.classId,
    groupId: group.groupId,
    canManage: group.canManage,
    active: group.state === 'active',
  };
  const { session } = useScopedSdk();
  const workspace = session?.workspace;
  const administers =
    workspace?.state === 'resolved' &&
    workspace.capabilities.includes('manage_organization');
  return (
    <>
      <StudyGroupConversation classId={props.classId} groupId={props.groupId} />
      {props.canManage && props.active && administers ? (
        <StudyGroupPolicyBinding
          classId={props.classId}
          groupId={props.groupId}
        />
      ) : null}
    </>
  );
}

/**
 * Bind the organization's approved guardian participation policy to the
 * group. Learners whose guardian has not granted consent under it cannot
 * take part until consent is recorded.
 */
function StudyGroupPolicyBinding({
  classId,
  groupId,
}: {
  classId: string;
  groupId: string;
}) {
  const { client, context } = useScopedSdk();
  const headers = apiHeaders(context);
  return (
    <Panel
      title="Guardian participation policy"
      description="Require guardian consent before dependent learners take part in this group."
    >
      <Notice tone="info">
        Choose the organization's approved study group participation policy for
        this class. It applies to current and future members; guardians record
        their decision from the guardian study group page.
      </Notice>
      <OperationForm
        compact
        fields={[
          choiceField(
            { name: 'consentScopeId', label: 'Policy', required: true },
            context.organizationId ?? '',
            'participation_policy',
            { relatedId: classId },
          ),
        ]}
        submitLabel="Bind policy"
        successLabel="Participation policy bound to this group."
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/study-groups/{groupId}/consent-policy',
              {
                headers,
                params: { path: { classId, groupId } },
                body: {
                  consentScopeId: formText(values['consentScopeId']).trim(),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          )
        }
      />
    </Panel>
  );
}
