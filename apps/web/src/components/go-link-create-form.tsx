import { OperationForm, formText } from './operation-form.js';
import { recordField } from './record-selectors.js';
import { unwrap } from '../lib/api.js';
import { goLinkCodeError } from '../lib/go-links.js';
import {
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** Creates a managed Go Link that opens exactly one site or one class. */
export function GoLinkCreateForm({
  organizationId,
  onCreated,
}: {
  organizationId: string;
  onCreated: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return (
    <OperationForm
      draftKey={`go-link:${organizationId}`}
      fields={[
        {
          name: 'code',
          label: 'Code',
          required: true,
          validate: goLinkCodeError,
        },
        { name: 'title', label: 'Title', required: true },
        {
          name: 'kind',
          label: 'Opens',
          type: 'select',
          required: true,
          initialValue: 'site',
          options: [
            { value: 'site', label: 'A site' },
            { value: 'class', label: 'A class' },
          ],
        },
        recordField(
          { name: 'siteId', label: 'Site (when it opens a site)' },
          organizationId,
          'site',
        ),
        recordField(
          { name: 'classId', label: 'Class (when it opens a class)' },
          organizationId,
          'class',
        ),
        {
          name: 'startsAt',
          label: 'Opens from',
          type: 'datetime-local',
          required: true,
          initialValue: localDateTimeInput(new Date().toISOString()),
        },
        {
          name: 'expiresAt',
          label: 'Closes at (optional)',
          type: 'datetime-local',
        },
      ]}
      submitLabel="Create Go Link"
      successLabel="Go Link created."
      refresh={[onCreated]}
      onSubmit={async (values) => {
        const kind = formText(values['kind']);
        const siteId = formText(values['siteId']).trim();
        const classId = formText(values['classId']).trim();
        const target = kind === 'class' ? classId : siteId;
        if (!target)
          throw new Error(
            kind === 'class' ? 'Choose a class.' : 'Choose a site.',
          );
        const expires = formText(values['expiresAt']).trim();
        return unwrap(
          await client.POST('/api/v1/organizations/{organizationId}/go-links', {
            headers,
            params: { path: { organizationId } },
            body: {
              code: formText(values['code']).trim(),
              title: formText(values['title']).trim(),
              siteId: kind === 'class' ? null : siteId,
              classId: kind === 'class' ? classId : null,
              startsAt: localDateTimeInstant(values['startsAt']),
              expiresAt: expires ? localDateTimeInstant(expires) : null,
              idempotencyKey: formText(values.idempotencyKey),
            },
          }),
        );
      }}
    />
  );
}
