import type { SiteSetupDetailsDraft } from '@becomuna/brentwood';
import { unwrap } from './api.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useSdkQuery } from './query.js';
import { formErrors, useAdministrationForm } from './administration-form.js';

type Address = Record<string, unknown> | null;

const emptyAddress: SiteSetupDetailsDraft['address'] = {
  line1: '',
  line2: '',
  locality: '',
  region: '',
  postalCode: '',
  country: '',
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The saved address as the form's fields; the API calls the locality `city`. */
function addressDraft(address: Address): SiteSetupDetailsDraft['address'] {
  if (!address) return emptyAddress;
  return {
    line1: text(address['line1']),
    line2: text(address['line2']),
    locality: text(address['city']),
    region: text(address['region']),
    postalCode: text(address['postalCode']),
    country: text(address['country']),
  };
}

/** Empty optional parts are left out; the API refuses empty text. */
function addressBody(address: SiteSetupDetailsDraft['address']) {
  const part = (value: string) => value.trim();
  return {
    line1: part(address.line1),
    city: part(address.locality),
    country: part(address.country).toUpperCase(),
    ...(part(address.line2) ? { line2: part(address.line2) } : {}),
    ...(part(address.region) ? { region: part(address.region) } : {}),
    ...(part(address.postalCode)
      ? { postalCode: part(address.postalCode) }
      : {}),
  };
}

const optional = (value: string) => value.trim() || null;

/**
 * The site's setup details form. Launch Studio's form sections and site
 * settings both render it, read the same site profile and save through the
 * same command, so neither can overwrite a change made in the other: the
 * command checks the profile revision the form was read from.
 */
export function useSiteSetupDetails(
  organizationId: string,
  siteId: string,
  enabled = true,
  /** Other reads that show the site's kind or address. */
  refresh: readonly (() => Promise<void>)[] = [],
) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId, siteId };
  const profile = useSdkQuery(
    `${scopeKey}:site-profile:/organizations/${organizationId}/sites/${siteId}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
              { headers, signal, params: { path } },
            ),
          )
        : null,
  );
  const saved = profile.data;
  const form = useAdministrationForm<
    SiteSetupDetailsDraft,
    NonNullable<typeof profile.data>
  >({
    initial: {
      kind: saved?.kind === 'virtual' ? 'virtual' : 'physical',
      address: addressDraft(saved?.address ?? null),
      description: saved?.details.description ?? '',
      communityServed: saved?.details.communityServed ?? '',
      contactEmail: saved?.details.contactEmail ?? '',
      contactPhone: saved?.details.contactPhone ?? '',
      websiteUrl: saved?.details.websiteUrl ?? '',
    },
    draftKey: `${organizationId}:${siteId}:${saved?.profileRevision ?? ''}`,
    accepted: 'Site details saved.',
    validate: (draft) => {
      const address = draft.address;
      const email = draft.contactEmail.trim();
      const phone = draft.contactPhone.trim();
      const url = draft.websiteUrl.trim();
      return formErrors<SiteSetupDetailsDraft>({
        kind: undefined,
        address:
          draft.kind !== 'physical'
            ? undefined
            : !address.line1.trim() || !address.locality.trim()
              ? 'Enter the street address and city.'
              : !/^[A-Za-z]{2}$/.test(address.country.trim())
                ? 'Choose a country.'
                : undefined,
        description: undefined,
        communityServed: undefined,
        contactEmail:
          email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
            ? 'Enter an email address like name@example.org.'
            : undefined,
        contactPhone:
          phone && !/^[0-9+() .-]{3,40}$/.test(phone)
            ? 'Use digits, spaces and + ( ) . - only.'
            : undefined,
        websiteUrl:
          url && !/^https:\/\/[^\s@/]+\S*$/.test(url)
            ? 'Enter an address that starts with https://.'
            : undefined,
      });
    },
    submit: async (draft, idempotencyKey) => {
      if (!saved) throw new Error('Site details are not loaded.');
      return unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/setup-details',
          {
            headers,
            params: { path },
            body: {
              id: idempotencyKey,
              expected: {
                siteId,
                organizationId,
                profileRevision: saved.profileRevision,
                status: saved.status,
              },
              kind: draft.kind,
              address:
                draft.kind === 'physical' ? addressBody(draft.address) : null,
              description: optional(draft.description),
              communityServed: optional(draft.communityServed),
              contactEmail: optional(draft.contactEmail),
              contactPhone: optional(draft.contactPhone),
              websiteUrl: optional(draft.websiteUrl),
            },
          },
        ),
      );
    },
    onAccepted: (result) => profile.setData(result),
    refresh,
  });
  const editable = saved ? ['active', 'draft'].includes(saved.status) : false;
  // A site with in-person learning spaces can't be online only; the save
  // would be refused, so the form says why before the person tries.
  const onlineBlocked =
    saved && saved.kind !== 'virtual' && saved.inPersonSpaces > 0
      ? {
          message: `This site has ${saved.inPersonSpaces === 1 ? 'an in-person learning space' : `${saved.inPersonSpaces} in-person learning spaces`}, so it can't be online only. Retire them first.`,
          action: {
            label: 'Learning spaces',
            href: `/organizations/${organizationId}/sites/${siteId}/settings`,
          },
        }
      : undefined;
  return {
    profile,
    onlineBlocked,
    /** Present while the details can be changed. */
    form: editable ? form : undefined,
    locked:
      saved && !editable
        ? `Site details can't be changed while the site is ${saved.status}.`
        : undefined,
  };
}
