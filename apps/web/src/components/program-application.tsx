import {
  Button,
  Field,
  Notice,
  RecordList,
  RecordRow,
  Select,
  Stack,
} from '@becomuna/brentwood';
import type {
  ClassRegistrationPage,
  DiscoveryDetailAdmission,
} from '@becomuna/brentwood/pages';
import type { ComponentProps } from 'react';
import { Link } from 'react-router-dom';
import { meetingLine } from '../lib/class-meetings.js';
import { formatDate } from '../lib/format.js';
import { deadlineText, opensLater } from '../lib/registration-dates.js';
import type { loadDeployment } from '../lib/learner-data.js';
import { learningDestination } from '../lib/learning-destination.js';

type Deployment = Awaited<ReturnType<typeof loadDeployment>>;

/** What a program is called when it has no name yet. */
export const programName = (deployment: Deployment) =>
  deployment.name || 'this program';

/**
 * Applying to a program that takes applications and carries no credit: who
 * applies, the application with its next step, and the classes an admitted
 * person chooses from.
 */
export function programApplicationPage(
  deployment: Deployment,
  admission: DiscoveryDetailAdmission,
  context: Parameters<typeof learningDestination>[1],
): ComponentProps<typeof ClassRegistrationPage> {
  if (admission.kind === 'switch-context')
    return {
      frameId: 'main-content',
      state: { kind: 'loading' },
      contextRequired: {
        message:
          'You apply as yourself. Guardians can choose their child after switching to their own account.',
        switchAllowed: admission.canSwitch && !admission.switching,
        switching: admission.switching,
        onSwitch: admission.onSwitch,
      },
    };
  const open = deployment.applicationsOpen;
  const { applicationDates: dates } = deployment;
  const timeZone = deployment.timezone || dates?.timeZone;
  const day = (at: string | null | undefined) =>
    formatDate(at, { ...(timeZone ? { timeZone } : {}), empty: 'Not set' });
  const classes = deployment.classes.filter((item) => item.state === 'active');
  return {
    frameId: 'main-content',
    actions: (
      <>
        <Button asChild variant="secondary">
          <Link to="?show=classes">Classes and prices</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link to="/discover">Back to discovery</Link>
        </Button>
      </>
    ),
    state: {
      kind: 'ready',
      data: {
        title: programName(deployment),
        subtitle: 'Apply first. Once you are admitted, you choose a class.',
        status: open
          ? { label: 'Applications open', tone: 'success' }
          : {
              label: opensLater(deployment.applicationDates)
                ? 'Applications not open yet'
                : 'Applications closed',
              tone: 'neutral',
            },
        availability: [
          ...(dates?.opensAt && opensLater(dates)
            ? [
                {
                  label: 'Applications open',
                  value: deadlineText(dates.opensAt, dates.timeZone),
                },
              ]
            : []),
          ...(dates?.closesAt
            ? [
                {
                  label:
                    open || opensLater(dates)
                      ? 'Applications close'
                      : 'Applications closed',
                  value: deadlineText(dates.closesAt, dates.timeZone),
                },
              ]
            : []),
          {
            label: 'Starts',
            value: day(deployment.startsAt),
          },
          {
            label: 'Ends',
            value: day(deployment.endsAt),
          },
          { label: 'Classes', value: classes.length },
        ],
        participant: <Applicant admission={admission} />,
        registrationStatus:
          admission.allowed && admission.authority === 'ready' ? (
            admission.workspace
          ) : (
            <Notice tone="info">
              Choose who is applying to see their application.
            </Notice>
          ),
        participationTitle: 'Classes for admitted people',
        participation: classes.length ? (
          <RecordList label="Classes" presentation="plain">
            {classes.map((item) => (
              <RecordRow
                key={item.id}
                title={item.title}
                detail={meetingLine(item.deliveryMode, item.meetings)}
                status={
                  <Button asChild size="sm" variant="secondary">
                    <Link
                      to={learningDestination(`/register/${item.id}`, context)}
                      aria-label={`Open registration for ${item.title}`}
                    >
                      Open registration
                    </Link>
                  </Button>
                }
              />
            ))}
          </RecordList>
        ) : (
          <p>No class is set up yet. You can still apply.</p>
        ),
      },
    },
  };
}

/** The signed-in person, or a child whose enrollment they handle. */
function Applicant({
  admission,
}: {
  admission: Extract<DiscoveryDetailAdmission, { kind: 'application' }>;
}) {
  if (!admission.applicantOptions) return <p>Myself</p>;
  return (
    <Stack>
      <Field label="Who is applying">
        <Select
          value={admission.applicant}
          onChange={(event) => admission.onApplicantChange(event.target.value)}
        >
          <option value="">Myself</option>
          {admission.applicantOptions.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </Select>
      </Field>
      {admission.authority === 'failed' ? (
        <Notice tone="attention">
          Your children could not be loaded.{' '}
          <Button
            type="button"
            variant="secondary"
            onClick={admission.onRetryAuthority}
          >
            Try again
          </Button>
        </Notice>
      ) : null}
    </Stack>
  );
}
