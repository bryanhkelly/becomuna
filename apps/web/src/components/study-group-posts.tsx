import { Notice, Panel, QueryState } from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { studyGroupPostMessages } from '../lib/study-group-posts.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { StudyGroupConversation } from './internal-messages-panel.js';
import { MessageThreadPanel } from './message-thread-panel.js';
import { formText, OperationForm } from './operation-form.js';

type Group =
  paths['/api/v1/classes/{classId}/study-groups/{groupId}']['get']['responses'][200]['content']['application/json'];

interface GroupScope {
  classId: string;
  groupId: string;
  /** The group detail's canManage: facilitators moderate posts. */
  canManage: boolean;
  active: boolean;
}

function errorOf(value: unknown) {
  return value instanceof Error ? value.message : undefined;
}

/**
 * Everything members say to each other inside one study group: the private
 * group conversation, the group's notice board and, for facilitators who also
 * administer the organization, the guardian participation policy binding.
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
      <StudyGroupPosts {...props} />
      {props.canManage && props.active && administers ? (
        <StudyGroupPolicyBinding
          classId={props.classId}
          groupId={props.groupId}
        />
      ) : null}
    </>
  );
}

/** The group's notice board: members post, facilitators hide with a reason. */
export function StudyGroupPosts({
  classId,
  groupId,
  canManage,
  active,
}: GroupScope) {
  const { client, context, scopeKey } = useScopedSdk();
  const headers = apiHeaders(context);
  const path = { classId, groupId };
  const query = useSdkQuery(
    `${scopeKey}:study-group-posts:${classId}:${groupId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/study-groups/{groupId}/posts',
              {
                headers,
                signal,
                params: {
                  path,
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  const refresh = () => void query.refetch();
  return (
    <QueryState
      loading={query.loading ? 'Loading group posts.' : undefined}
      error={errorOf(query.error)}
      onRetry={refresh}
    >
      {query.data ? (
        <MessageThreadPanel
          title="Group posts"
          noun={{ singular: 'post', plural: 'posts' }}
          postLabel="Add post"
          description={
            active
              ? 'Shared notes for everyone in the group. Facilitators can hide a post with a recorded reason.'
              : 'This group is closed. Posts remain readable and no new posts are accepted.'
          }
          messages={studyGroupPostMessages(query.data.items)}
          complete={query.data.complete}
          onRefresh={refresh}
          {...(active
            ? {
                onPost: async (body: string, idempotencyKey: string) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/classes/{classId}/study-groups/{groupId}/posts',
                      {
                        headers,
                        params: { path },
                        body: { body, idempotencyKey },
                      },
                    ),
                  ),
              }
            : {})}
          {...(canManage
            ? {
                onHide: async (
                  postId: string,
                  reason: string,
                  idempotencyKey: string,
                ) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/classes/{classId}/study-groups/{groupId}/posts/{postId}/moderation',
                      {
                        headers,
                        params: { path: { ...path, postId } },
                        body: { reason, idempotencyKey },
                      },
                    ),
                  ),
              }
            : {})}
        />
      ) : null}
    </QueryState>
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
        Enter the identifier of the organization's approved study group
        participation consent scope for this class. Binding it applies to
        current and future members; guardians record their decision from the
        guardian study group page.
      </Notice>
      <OperationForm
        compact
        fields={[
          {
            name: 'consentScopeId',
            label: 'Consent scope identifier',
            required: true,
          },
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
