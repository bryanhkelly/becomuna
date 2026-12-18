import { CurriculumLibraryPage as CurriculumLibraryView } from '@becomuna/brentwood';
import { useState } from 'react';
import { CurriculumAssetUpload } from '../components/curriculum-asset-upload.js';
import { useSession } from '../lib/session.js';
import { CurriculumStructureEditor } from '../components/curriculum-structure-editor.js';
import { parseCurriculumUnits } from '../lib/curriculum-input.js';
import { OperationForm } from '../components/operation-form';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';

export function CurriculumPage() {
  const { scopeKey } = useSession();
  return <CurriculumWorkspace key={scopeKey} />;
}

function CurriculumWorkspace() {
  const { context, configured, client: api } = useApiContext();
  const [assetId, setAssetId] = useState('');
  const [draftVersion, setDraftVersion] = useState('');
  const [reviewedVersion, setReviewedVersion] = useState('');
  const [publishedVersion, setPublishedVersion] = useState('');
  if (!configured)
    return (
      <CurriculumLibraryView
        frameId="main-content"
        title="Curriculum Studio"
        subtitle="Governed asset rights, independent review, immutable versions, and explicit Class adoption."
        unavailable="Connect an authorized session. Authoring, review, publication, and adoption are protected operations."
      />
    );

  return (
    <CurriculumLibraryView
      frameId="main-content"
      title="Curriculum Studio"
      subtitle="Governed asset rights, independent review, immutable versions, and explicit Class adoption."
      workflow={{
        importPlan: {
          form: <CurriculumAssetUpload manifest onActivated={setAssetId} />,
          notice:
            'File preparation is available. Creating native curriculum drafts from the uploaded plan and loading content batches require the pending ingestion API. Grant content rights before importing.',
        },
        assetUpload: {
          form: <CurriculumAssetUpload onActivated={setAssetId} />,
        },
        assetRegistration: {
          form: (
            <OperationForm
              compact
              fields={[
                {
                  name: 'operationId',
                  label: 'Operation ID',
                  required: true,
                  initialValue: context.operationId,
                },
                { name: 'storageKey', label: 'Storage key', required: true },
                { name: 'mimeType', label: 'MIME type', required: true },
                { name: 'digest', label: 'Content digest', required: true },
              ]}
              submitLabel="Register asset"
              onSubmit={async (values) => {
                const record = unwrap(
                  await api.POST('/api/v1/curriculum/assets', {
                    headers: apiHeaders(context),
                    body: {
                      operationId: String(values['operationId']),
                      storageKey: String(values['storageKey']),
                      mimeType: String(values['mimeType']),
                      digest: String(values['digest']),
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                );
                setAssetId(record.assetId);
                return record;
              }}
            />
          ),
        },

        rights: {
          form: (
            <OperationForm
              key={assetId}
              compact
              fields={[
                {
                  name: 'operationId',
                  label: 'Operation ID',
                  required: true,
                  initialValue: context.operationId,
                },
                {
                  name: 'assetId',
                  label: 'Asset ID',
                  required: true,
                  initialValue: assetId,
                },
              ]}
              submitLabel="Grant rights"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST('/api/v1/curriculum/rights', {
                    headers: apiHeaders(context),
                    body: {
                      operationId: String(values['operationId']),
                      assetId: String(values['assetId']),
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                )
              }
            />
          ),
        },

        authoring: {
          form: (
            <OperationForm
              compact
              fields={[
                {
                  name: 'operationId',
                  label: 'Operation ID',
                  required: true,
                  initialValue: context.operationId,
                },
                { name: 'title', label: 'Curriculum title', required: true },
                { name: 'code', label: 'Course code', required: true },
                {
                  name: 'revision',
                  label: 'Revision',
                  required: true,
                  type: 'number',
                  initialValue: 1,
                },
                {
                  name: 'units',
                  label: 'Curriculum structure',
                  required: true,
                  renderControl: ({ id, value, onChange, disabled }) => (
                    <CurriculumStructureEditor
                      id={id}
                      value={String(value)}
                      onChange={onChange}
                      disabled={disabled}
                    />
                  ),
                  initialValue: JSON.stringify(
                    [
                      {
                        title: 'Unit 1',
                        lessons: [
                          {
                            title: 'Lesson 1',
                            activities: [
                              { title: 'Reading activity', kind: 'reading' },
                            ],
                          },
                        ],
                      },
                    ],
                    null,
                    2,
                  ),
                  description:
                    'Build units, lessons and activities. Optional asset references must have authorized content rights.',
                },
              ]}
              submitLabel="Create draft"
              onSubmit={async (values) => {
                const units = parseCurriculumUnits(String(values['units']));
                const record = unwrap(
                  await api.POST('/api/v1/curriculum/drafts', {
                    headers: apiHeaders(context),
                    body: {
                      operationId: String(values['operationId']),
                      title: String(values['title']),
                      code: String(values['code']),
                      revision: Number(values['revision']),
                      units,
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                );
                setDraftVersion(record.courseVersionId);
                setReviewedVersion('');
                setPublishedVersion('');
                return record;
              }}
            />
          ),
        },

        review: {
          form: (
            <OperationForm
              key={draftVersion}
              compact
              fields={[
                {
                  name: 'operationId',
                  label: 'Operation ID',
                  required: true,
                  initialValue: context.operationId,
                },
                {
                  name: 'courseVersionId',
                  label: 'Course version ID',
                  required: true,
                  initialValue: draftVersion,
                },
                {
                  name: 'decision',
                  label: 'Decision',
                  required: true,
                  type: 'select',
                  options: [
                    { value: 'approved', label: 'Approve' },
                    { value: 'rejected', label: 'Reject' },
                  ],
                },
              ]}
              submitLabel="Record review"
              onSubmit={async (values) => {
                const record = unwrap(
                  await api.POST('/api/v1/curriculum/reviews', {
                    headers: apiHeaders(context),
                    body: {
                      operationId: String(values['operationId']),
                      courseVersionId: String(values['courseVersionId']),
                      decision: String(values['decision']) as
                        'approved' | 'rejected',
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                );
                setReviewedVersion(
                  record.decision === 'approved' ? record.courseVersionId : '',
                );
                return record;
              }}
            />
          ),
        },

        publication: {
          form: (
            <OperationForm
              key={reviewedVersion}
              compact
              fields={[
                {
                  name: 'operationId',
                  label: 'Operation ID',
                  required: true,
                  initialValue: context.operationId,
                },
                {
                  name: 'courseVersionId',
                  label: 'Course version ID',
                  required: true,
                  initialValue: reviewedVersion,
                },
              ]}
              submitLabel="Publish version"
              onSubmit={async (values) => {
                const record = unwrap(
                  await api.POST('/api/v1/curriculum/publications', {
                    headers: apiHeaders(context),
                    body: {
                      operationId: String(values['operationId']),
                      courseVersionId: String(values['courseVersionId']),
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                );
                setPublishedVersion(
                  record.state === 'published' ? record.courseVersionId : '',
                );
                return record;
              }}
            />
          ),
        },

        adoption: {
          form: (
            <OperationForm
              key={publishedVersion}
              compact
              fields={[
                { name: 'classId', label: 'Class ID', required: true },
                {
                  name: 'courseVersionId',
                  label: 'Published course version ID',
                  required: true,
                  initialValue: publishedVersion,
                },
              ]}
              submitLabel="Adopt for Class"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST(
                    '/api/v1/classes/{classId}/curriculum-adoptions',
                    {
                      params: { path: { classId: String(values['classId']) } },
                      headers: apiHeaders(context),
                      body: {
                        courseVersionId: String(values['courseVersionId']),
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    },
                  ),
                )
              }
            />
          ),
        },

        withdrawal: {
          form: (
            <OperationForm
              compact
              submitTone="danger"
              fields={[
                {
                  name: 'courseVersionId',
                  label: 'Course version ID',
                  required: true,
                },
                {
                  name: 'reason',
                  label: 'Reason',
                  required: true,
                  type: 'textarea',
                },
              ]}
              submitLabel="Withdraw version"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST('/api/v1/curriculum/withdrawals', {
                    headers: apiHeaders(context),
                    body: {
                      courseVersionId: String(values['courseVersionId']),
                      reason: String(values['reason']),
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                )
              }
            />
          ),
        },

        supplement: {
          form: (
            <OperationForm
              compact
              fields={[
                { name: 'classId', label: 'Class ID', required: true },
                {
                  name: 'courseVersionId',
                  label: 'Course version ID',
                  required: true,
                },
                { name: 'title', label: 'Supplement title', required: true },
              ]}
              submitLabel="Publish supplement"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST('/api/v1/curriculum/supplements', {
                    headers: apiHeaders(context),
                    body: {
                      classId: String(values['classId']),
                      courseVersionId: String(values['courseVersionId']),
                      title: String(values['title']),
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                )
              }
            />
          ),
        },
      }}
      unavailable="Blueprint authoring, native plan ingestion, content batch fulfillment, export, teacher guides, and standards mapping require additional registered API operations."
    />
  );
}
