import { CurriculumLibraryPage as CurriculumLibraryView } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { CurriculumAssetUpload } from '../components/curriculum-asset-upload.js';
import { CurriculumPlanImport } from '../components/curriculum-plan-import.js';
import { useSession } from '../lib/session.js';
import { CurriculumStructureEditor } from '../components/curriculum-structure-editor.js';
import { parseCurriculumUnits } from '../lib/curriculum-input.js';
import { OperationForm } from '../components/operation-form';
import { choiceField } from '../components/record-choice.js';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { curriculumSchoolNeeded } from '../lib/curriculum-school.js';
import { curriculumPath } from '../lib/organization-curriculum.js';

export function CurriculumPage() {
  const { scopeKey } = useSession();
  return <CurriculumWorkspace key={scopeKey} />;
}

function CurriculumWorkspace() {
  const { context, configured, client: api } = useApiContext();
  const { operations } = useSession();
  const [assetId, setAssetId] = useState('');
  const unavailable = configured
    ? curriculumSchoolNeeded(context.operationId, operations.length)
    : 'Sign in to work on curriculum.';
  if (unavailable)
    return (
      <CurriculumLibraryView
        frameId="main-content"
        title="Create curriculum"
        subtitle="Upload its files, set their rights and write the draft. Review, publishing and use in classes happen on the curriculum itself."
        unavailable={unavailable}
      />
    );

  return (
    <CurriculumLibraryView
      frameId="main-content"
      title="Create curriculum"
      subtitle="Upload its files, set their rights and write the draft. Review, publishing and use in classes happen on the curriculum itself."
      workflow={{
        importPlan: {
          form: <CurriculumPlanImport />,
        },
        assetUpload: {
          form: <CurriculumAssetUpload onActivated={setAssetId} />,
        },
        assetRegistration: {
          form: (
            <OperationForm
              compact
              fields={[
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
                      operationId: context.operationId,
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
                choiceField(
                  {
                    name: 'assetId',
                    label: 'File',
                    required: true,
                    initialValue: assetId,
                    description:
                      'Files registered here that have no rights yet.',
                  },
                  context.organizationId ?? '',
                  'registered_file',
                ),
              ]}
              submitLabel="Grant rights"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST('/api/v1/curriculum/rights', {
                    headers: apiHeaders(context),
                    body: {
                      operationId: context.operationId,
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
                    'Build units, lessons and activities. Only add files you have the right to use.',
                },
              ]}
              submitLabel="Create draft"
              nextActions={(draft: { courseId: string }) => [
                {
                  href: `${curriculumPath(draft.courseId)}?tab=versions`,
                  label: 'Open it to review and publish',
                },
              ]}
              onSubmit={async (values) => {
                const units = parseCurriculumUnits(String(values['units']));
                const record = unwrap(
                  await api.POST('/api/v1/curriculum/drafts', {
                    headers: apiHeaders(context),
                    body: {
                      operationId: context.operationId,
                      title: String(values['title']),
                      code: String(values['code']),
                      revision: Number(values['revision']),
                      units,
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                );
                return record;
              }}
            />
          ),
        },
      }}
      unavailable="Blueprint authoring, plan revisions, publishing imported courses, export, teacher guides, and standards mapping require additional registered API operations."
    />
  );
}
