import { Notice, Panel, RecordFacts } from '@becomuna/brentwood';
import { useState } from 'react';
import { publicApi, unwrap } from '../lib/api.js';
import {
  publicationHostname,
  type ProfilePublication,
} from '../lib/professional-profile-publication.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

/**
 * Consent to show the saved profile version on one organization's site
 * website, and withdraw that consent. Publishing a newer version later
 * replaces the earlier consent for the same website.
 */
export function ProfessionalProfilePublication({
  profileVersionId,
  revision,
}: {
  profileVersionId: string;
  revision: number;
}) {
  const { client } = useScopedSdk();
  const [published, setPublished] = useState<ProfilePublication[]>([]);
  const current = (websiteId: string) =>
    published.find((item) => item.websiteId === websiteId && !item.withdrawn);
  return (
    <Panel
      title="Profile publication"
      description={`Publish saved version ${revision} on a site website that lists contributors. Only your name, title, biography and expertise are shown, and you can withdraw at any time.`}
    >
      <OperationForm
        compact
        draftKey={`publish:${profileVersionId}`}
        fields={[
          {
            name: 'hostname',
            label: 'Website address',
            description:
              'The public address of the site website, for example learn.example.org.',
            required: true,
            validate: (value) =>
              publicationHostname(formText(value))
                ? undefined
                : 'Enter a website address such as learn.example.org.',
          },
          {
            name: 'accepted',
            label:
              'I agree to publish this saved version of my profile on this website.',
            type: 'checkbox',
            required: true,
          },
        ]}
        submitLabel="Publish saved profile"
        successLabel="Profile published on the website."
        onSubmit={async (values) => {
          const hostname = publicationHostname(formText(values['hostname']));
          if (!hostname || values['accepted'] !== true)
            throw new Error('Enter the website address and confirm consent.');
          const site = unwrap(
            await publicApi().GET('/api/v1/public/websites/{hostname}', {
              params: { path: { hostname } },
            }),
          );
          const prior = current(site.websiteId);
          const result = unwrap(
            await client.POST(
              '/api/v1/me/professional-profile/publication-grants',
              {
                body: {
                  websiteId: site.websiteId,
                  profileVersionId,
                  expectedConsentId: prior?.consentId ?? null,
                  accepted: true,
                  idempotencyKey: values.idempotencyKey,
                },
              },
            ),
          );
          setPublished((items) => [
            ...items.filter((item) => item.websiteId !== site.websiteId),
            {
              websiteId: site.websiteId,
              hostname,
              consentId: result.id,
              revision,
              withdrawn: false,
            },
          ]);
          return result;
        }}
      />
      {published.length === 0 ? (
        <Notice tone="info">
          Only publications made since you opened this page are listed. A
          website that already shows an earlier version of your profile refuses
          a new publication from here.
        </Notice>
      ) : (
        <RecordFacts
          items={published.map((item) => ({
            label: item.hostname,
            value: item.withdrawn
              ? 'Withdrawn'
              : `Published (version ${item.revision})`,
          }))}
        />
      )}
      {published.some((item) => !item.withdrawn) ? (
        <OperationForm
          compact
          fields={[
            {
              name: 'consentId',
              label: 'Website',
              type: 'select',
              required: true,
              options: published
                .filter((item) => !item.withdrawn)
                .map((item) => ({
                  value: item.consentId,
                  label: item.hostname,
                })),
            },
          ]}
          submitLabel="Withdraw publication"
          submitTone="danger"
          successLabel="Publication withdrawn. The website no longer shows your profile."
          onSubmit={async (values) => {
            const consentId = formText(values['consentId']);
            const result = unwrap(
              await client.POST(
                '/api/v1/me/professional-profile/publication-grants/{consentId}/revocation',
                {
                  params: { path: { consentId } },
                  body: { idempotencyKey: values.idempotencyKey },
                },
              ),
            );
            setPublished((items) =>
              items.map((item) =>
                item.consentId === consentId
                  ? { ...item, withdrawn: true }
                  : item,
              ),
            );
            return result;
          }}
        />
      ) : null}
    </Panel>
  );
}
