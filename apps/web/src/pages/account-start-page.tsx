import { dayEverywhere } from '../lib/calendar-time.js';
import { Notice, Stack } from '@becomuna/brentwood';
import {
  AccountAccessPage,
  GuardianDashboardPage as GuardianDashboardView,
} from '@becomuna/brentwood/pages';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AddChild } from '../components/family/add-child.js';
import { MinorAccountRequests } from '../components/family/minor-accounts.js';
import { publicDocumentLinks } from '../content/public-documents.js';
import {
  accountStartHref,
  invitationToken,
  programPath,
} from '../lib/account-start.js';
import { publicApi, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { problemText } from '../lib/api-error.js';
import {
  confirmationChecklist,
  newPasswordErrors,
  passwordChecklist,
  type NewPasswordErrors,
} from '../lib/new-password.js';
import {
  rememberBirthDate,
  rememberedBirthDate,
  signUpAge,
} from '../lib/sign-up-age.js';
import { useAuthentication, useSession } from '../lib/session.js';

type Purpose = 'personal' | 'family';

const copy: Record<Purpose, { title: string; subtitle: string; have: string }> =
  {
    personal: {
      title: 'Create your account',
      subtitle:
        'One account works at every school, church and organization here. Creating an account does not enroll you.',
      have: 'Already have an account? Sign in instead.',
    },
    family: {
      title: 'Create your family account',
      subtitle:
        'For parents and guardians. Next, you add your children and find a school or program. Creating an account does not enroll anyone.',
      have: 'Already have an account? Sign in, then add your children in My Family.',
    },
  };

/**
 * Where someone starts without an invitation: they give their birthday, confirm
 * their email with a code, choose a password and return to the program they came
 * from. A child under 13 asks a parent instead.
 */
export function AccountStartPage() {
  const { session } = useSession();
  const [params] = useSearchParams();
  if (!session) return <AccountSignupForm purpose="personal" />;
  return <Navigate to={programPath(params.get('next')) ?? '/'} replace />;
}

/**
 * Where a family starts. Signed in, they add their first child, then go to
 * the program they came from. Someone already here as a family who came from
 * no program goes to My Family.
 */
export function FamilyStartPage() {
  const { session, reload } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = programPath(params.get('next'));
  if (!session) return <AccountSignupForm purpose="family" />;
  if (!next && hasWorkspaceExperience(session.workspace, 'family'))
    return <Navigate to="/family" replace />;
  return (
    <GuardianDashboardView
      frameId="main-content"
      heading="My Family"
      directory
      quickActions={
        <Stack gap="relaxed">
          <MinorAccountRequests refresh={reload} />
          <AddChild
            open
            onAdded={async () => {
              await reload();
              if (next) await navigate(next, { replace: true });
            }}
          />
        </Stack>
      }
      state={{ kind: 'ready', learner: { name: 'Your family', upcoming: [] } }}
      learners={[]}
    />
  );
}

function AccountSignupForm({ purpose }: { purpose: Purpose }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = programPath(params.get('next'));
  const { requestAccountSignup, requestChildAccount, completeAccountSignup } =
    useAuthentication();
  const today = dayEverywhere();
  const [birthDate, setBirthDate] = useState(rememberedBirthDate);
  const [birthDateError, setBirthDateError] = useState('');
  const [age, setAge] = useState(() => signUpAge(birthDate, today));
  const [guardianEmail, setGuardianEmail] = useState('');
  const [guardianError, setGuardianError] = useState('');
  const [askedGuardian, setAskedGuardian] = useState(false);
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [typedEmail, setEmail] = useState<string>();
  // Someone who was invited keeps the address the invitation was sent to.
  const invited = invitationToken(next);
  const invitation = useSdkQuery(
    `sign-up-invitation:${invited ?? ''}`,
    async (signal) =>
      invited
        ? unwrap(
            await publicApi().GET(
              '/api/v1/public/program-invitations/{token}',
              {
                params: { path: { token: invited } },
                signal,
                cache: 'no-store',
              },
            ),
          )
        : null,
  );
  const email = typedEmail ?? invitation.data?.email ?? '';
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const [nameErrors, setNameErrors] = useState<{
    firstNameError?: string;
    lastNameError?: string;
  }>({});
  const [passwordErrors, setPasswordErrors] = useState<NewPasswordErrors>({});

  async function sendCode() {
    setProblem('');
    const missing = {
      ...(givenName.trim() ? {} : { firstNameError: 'Enter your first name.' }),
      ...(familyName.trim() ? {} : { lastNameError: 'Enter your last name.' }),
    };
    setNameErrors(missing);
    const guardianProblem =
      age !== 'teen'
        ? ''
        : !guardianEmail.trim()
          ? "Enter a parent's or guardian's email."
          : guardianEmail.trim().toLowerCase() === email.trim().toLowerCase()
            ? "Enter your parent's or guardian's email, not your own."
            : '';
    setGuardianError(guardianProblem);
    if (Object.keys(missing).length || guardianProblem) return;
    setPending(true);
    try {
      const id = await requestAccountSignup({
        email: email.trim(),
        givenName: givenName.trim(),
        familyName: familyName.trim(),
        purpose: age === 'teen' ? 'personal' : purpose,
        birthDate,
        ...(age === 'teen' ? { guardianEmail: guardianEmail.trim() } : {}),
      });
      setCode('');
      setChallengeId(id);
    } catch (cause) {
      setProblem(problemText(cause, 'Could not send a code. Try again.'));
    } finally {
      setPending(false);
    }
  }

  async function submit() {
    if (pending) return;
    if (!challengeId) return sendCode();
    const invalid = newPasswordErrors(accessCode, confirmation);
    setPasswordErrors(invalid);
    if (invalid.error || invalid.confirmationError) return;
    setProblem('');
    setPending(true);
    try {
      await completeAccountSignup(challengeId, {
        email: email.trim(),
        code,
        accessCode,
      });
      await navigate(
        purpose === 'family' && age === 'adult'
          ? next
            ? accountStartHref('family', next)
            : '/family'
          : (next ?? '/'),
        { replace: true },
      );
    } catch (cause) {
      setProblem(
        problemText(cause, 'Your account was not created. Try again.'),
      );
    } finally {
      setPending(false);
    }
  }

  function checkAge() {
    const next = signUpAge(birthDate, today);
    setBirthDateError(next ? '' : 'Enter your birth date.');
    if (next === 'child') rememberBirthDate(birthDate);
    setAge(next);
  }

  async function askGuardian() {
    setProblem('');
    const missing = givenName.trim()
      ? {}
      : { firstNameError: 'Enter your first name.' };
    setNameErrors(missing);
    if ('firstNameError' in missing) return;
    setPending(true);
    try {
      await requestChildAccount({
        givenName: givenName.trim(),
        birthDate,
        guardianEmail: email.trim(),
      });
      setAskedGuardian(true);
    } catch (cause) {
      setProblem(problemText(cause, 'Could not ask them. Try again.'));
    } finally {
      setPending(false);
    }
  }

  const problemNotice = problem ? (
    <Notice tone="danger" announcement="assertive">
      {problem}
    </Notice>
  ) : null;
  const signInEntry = {
    id: 'sign-in',
    prompt: 'Already have an account?',
    label: 'Sign in',
    href: invited
      ? `${next}?sign-in`
      : (next ?? (purpose === 'family' ? '/family' : '/')),
  };

  if (!age)
    return (
      <AccountAccessPage
        footerLinks={publicDocumentLinks}
        frameId="main-content"
        title={copy[purpose].title}
        subtitle="First, when is your birthday?"
        method="age-check"
        birthDate={{
          value: birthDate,
          onChange: setBirthDate,
          ...(birthDateError ? { error: birthDateError } : {}),
        }}
        email=""
        onEmailChange={() => undefined}
        onSubmit={checkAge}
        entryPoints={[signInEntry]}
      />
    );
  if (age === 'child')
    return (
      <AccountAccessPage
        footerLinks={publicDocumentLinks}
        frameId="main-content"
        title="Ask a parent or guardian"
        subtitle="They set up your account with you. We email them your first name and nothing opens until they say yes."
        method="guardian-request"
        registration={{
          firstName: givenName,
          lastName: '',
          onFirstNameChange: setGivenName,
          onLastNameChange: () => undefined,
          ...nameErrors,
        }}
        email={email}
        onEmailChange={(value) => {
          setEmail(value);
          setAskedGuardian(false);
        }}
        onSubmit={() => void askGuardian()}
        pending={pending}
        pendingLabel="Asking"
        feedback={
          <>
            {askedGuardian && (
              <Notice tone="success" announcement="polite">
                We asked them. When they say yes, they choose a username and
                password with you.
              </Notice>
            )}
            {problemNotice}
          </>
        }
        entryPoints={[signInEntry]}
      />
    );

  return (
    <AccountAccessPage
      footerLinks={publicDocumentLinks}
      frameId="main-content"
      title={age === 'teen' ? copy.personal.title : copy[purpose].title}
      subtitle={
        age === 'teen'
          ? 'One account works at every school, church and organization here. A parent or guardian approves each program before you join it.'
          : copy[purpose].subtitle
      }
      method="site-registration"
      submitLabel={challengeId ? 'Create account' : 'Email me a code'}
      pendingLabel={challengeId ? 'Creating account' : 'Sending a code'}
      registration={{
        firstName: givenName,
        lastName: familyName,
        onFirstNameChange: setGivenName,
        onLastNameChange: setFamilyName,
        ...nameErrors,
        ...(age === 'teen'
          ? {
              guardianEmail: {
                value: guardianEmail,
                onChange: setGuardianEmail,
                ...(guardianError ? { error: guardianError } : {}),
              },
            }
          : {}),
      }}
      email={email}
      onEmailChange={setEmail}
      {...(challengeId
        ? {
            oneTimeCode: { value: code, onChange: setCode },
            newPassword: {
              value: accessCode,
              confirmation,
              onChange: (value) => {
                setAccessCode(value);
                setPasswordErrors({});
              },
              onConfirmationChange: (value) => {
                setConfirmation(value);
                setPasswordErrors({});
              },
              requirements: passwordChecklist(accessCode),
              confirmationRequirements: confirmationChecklist(
                accessCode,
                confirmation,
              ),
              ...passwordErrors,
            },
          }
        : {})}
      onSubmit={() => void submit()}
      pending={pending}
      feedback={
        <>
          {challengeId && (
            <Notice tone="info" announcement="polite">
              If {email.trim()} can be used for a new account, we sent it an
              8-digit code. Use the newest code within 10 minutes.{' '}
              {copy[purpose].have}
            </Notice>
          )}
          {problemNotice}
        </>
      }
      {...(challengeId
        ? {
            alternatives: [
              { label: 'Send a new code', onSelect: () => void sendCode() },
              {
                label: 'Change details',
                onSelect: () => {
                  setChallengeId('');
                  setProblem('');
                },
              },
            ],
          }
        : {
            entryPoints: [signInEntry],
          })}
    />
  );
}
