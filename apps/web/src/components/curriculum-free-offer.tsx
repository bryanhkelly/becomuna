import { Drawer, Notice } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import {
  useManagedListings,
  usePublishedCurriculum,
} from '../lib/curriculum-distribution-queries.js';
import { curriculumSchoolNeeded } from '../lib/curriculum-school.js';
import { formText } from '../lib/operation-draft.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm } from './operation-form.js';

/** The organization that owns a published course offers it to others itself,
 * free of charge: its offering, a price of zero and the listing in one step. */
export function CurriculumFreeOfferDrawer({
  organizationId,
  open,
  onClose,
}: {
  organizationId: string;
  open: boolean;
  onClose: () => void;
}) {
  const { client, operationId } = useScopedSdk();
  const curriculum = usePublishedCurriculum(organizationId);
  const listings = useManagedListings(organizationId);
  const headers = { 'x-becomuna-organization': organizationId };
  const offered = new Set(
    (listings.data?.items ?? [])
      .filter(
        (listing) =>
          listing.distributorId === organizationId && !listing.withdrawnAt,
      )
      .map((listing) => listing.courseVersionId),
  );
  const courses = (curriculum.data?.items ?? []).flatMap((course) =>
    course.publishedVersionId && !offered.has(course.publishedVersionId)
      ? [
          {
            value: course.publishedVersionId,
            label: `${course.title} · version ${course.publishedRevision}`,
            title: course.title,
          },
        ]
      : [],
  );
  const schoolNeeded = curriculumSchoolNeeded(operationId, 1);
  return (
    <Drawer
      title="Offer a course for free"
      description="Other organizations find the course in the marketplace and ask for a license. You issue each license yourself."
      open={open}
      onClose={onClose}
    >
      {schoolNeeded ? (
        <Notice tone="info">{schoolNeeded}</Notice>
      ) : (
        <OperationForm
          compact
          draftKey={`curriculum-free-offer:${organizationId}`}
          before={() => (
            <Notice tone="info">
              Everyone who may shop the marketplace sees the course as soon as
              you offer it. By offering it you confirm that your organization
              may license the course and all of its files, staff files included.
            </Notice>
          )}
          fields={[
            {
              name: 'courseVersionId',
              label: 'Course',
              type: 'select',
              required: true,
              description: curriculum.loading
                ? 'Loading your published courses.'
                : courses.length
                  ? 'Your published courses that you do not offer yet.'
                  : 'You have no other published course. Publish one under Curriculum first.',
              options: courses,
            },
          ]}
          submitLabel="Offer this course"
          successLabel="The course is in the marketplace. Requests for it appear under Sales and payouts."
          refresh={[listings.refetch]}
          renderResult={() => null}
          onSubmit={async (values) => {
            const courseVersionId = formText(values['courseVersionId']);
            const title =
              courses.find((course) => course.value === courseVersionId)
                ?.title ?? 'Course';
            const key = values.idempotencyKey;
            // Each step answers the same when it is asked again, so a try that
            // stopped half way is finished by the next one.
            const { offeringVersionId } = unwrap(
              await client.POST('/api/v1/offerings/publications', {
                headers,
                body: {
                  operationId: operationId ?? '',
                  programTitle: title,
                  offeringTitle: title,
                  description: `${title}, for organizations that teach it.`,
                  revision: 1,
                  creditEligible: false,
                  courseVersionIds: [courseVersionId],
                  idempotencyKey: `${key}:offering`,
                },
              }),
            );
            const { priceId } = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices',
                {
                  headers,
                  params: { path: { organizationId, offeringVersionId } },
                  body: {
                    amount: '0.00',
                    currency: 'USD',
                    validFrom: null,
                    idempotencyKey: `${key}:price`,
                  },
                },
              ),
            );
            return unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/curriculum-listings',
                {
                  headers,
                  params: { path: { organizationId } },
                  body: {
                    distributorId: organizationId,
                    courseVersionId,
                    offeringVersionId,
                    priceId,
                    licenseValidTo: null,
                    mandateValidTo: null,
                    revenueShareAgreementId: null,
                    idempotencyKey: `${key}:listing`,
                  },
                },
              ),
            );
          }}
        />
      )}
    </Drawer>
  );
}
