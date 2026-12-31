import {
  Button,
  Field,
  Notice,
  RecordList,
  RecordRow,
  Select,
  Stack,
} from '@becomuna/brentwood';
import {
  ClassRegistrationPage,
  type DiscoveryDetailAdmission,
} from '@becomuna/brentwood/pages';
import { Link } from 'react-router-dom';
import { AdmissionState } from '../components/admission-application-state.js';
import { formatDate } from '../lib/format.js';
import type { loadDeployment } from '../lib/learner-data.js';
import { learningDestination } from '../lib/learning-destination.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Deployment = Awaited<ReturnType<typeof loadDeployment>>;

/**
 * Applying to a program that takes applications and carries no credit: who
 * applies, the application with its next step, and the classes an admitted
 * person chooses from.
 */
export function ProgramApplicationPage({
  deployment,
}: {
  deployment: Deployment;
}) {
  const name = deployment.name || 'this program';
  return (
    <AdmissionState
      deploymentId={deployment.id}
      submissionOpen={deployment.applicationsOpen}
      opportunity={name}
    >
      {(admission) => (
        <ApplicationView
          deployment={deployment}
          name={name}
          admission={admission}
        />
      )}
    </AdmissionState>
  );
}

function ApplicationView({
  deployment,
  name,
  admission,
}: {
  deployment: Deployment;
  name: string;
  admission: DiscoveryDetailAdmission;
}) {
  const { context } = useScopedSdk();
  if (admission.kind === 'switch-context')
    return (
      <ClassRegistrationPage
        frameId="main-content"
        state={{ kind: 'loading' }}
        contextRequired={{
          message:
            'You apply as yourself. Guardians can choose their child after switching to their own account.',
          switchAllowed: admission.canSwitch && !admission.switching,
          switching: admission.switching,
          onSwitch: admission.onSwitch,
        }}
      />
    );
  const open = deployment.applicationsOpen;
  const { timezone } = deployment;
  const classes = deployment.classes.filter((item) => item.state === 'active');
  return (
    <ClassRegistrationPage
      frameId="main-content"
      actions={
        <>
          <Button asChild variant="secondary">
            <Link to="?show=classes">Classes and prices</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link to="/discover">Back to discovery</Link>
          </Button>
        </>
      }
      state={{
        kind: 'ready',
        data: {
          title: name,
          subtitle: 'Apply first. Once you are admitted, you choose a class.',
          status: open
            ? { label: 'Applications open', tone: 'success' }
            : { label: 'Applications closed', tone: 'neutral' },
          availability: [
            {
              label: 'Starts',
              value: formatDate(deployment.startsAt, {
                timeZone: timezone,
                empty: 'Not set',
              }),
            },
            {
              label: 'Ends',
              value: formatDate(deployment.endsAt, {
                timeZone: timezone,
                empty: 'Not set',
              }),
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
                  status={
                    <Button asChild size="sm" variant="secondary">
                      <Link
                        to={learningDestination(
                          `/register/${item.id}`,
                          context,
                        )}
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
      }}
    />
  );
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
